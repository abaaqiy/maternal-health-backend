import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    phone: { type: String, trim: true }, // optional — no unique/sparse here
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["MOTHER", "HEALTH_WORKER", "FACILITY_ADMIN", "ADMIN"],
      required: true,
    },
    facility: { type: mongoose.Schema.Types.ObjectId, ref: "Facility" },
    state: { type: String, trim: true },
    city: { type: String, trim: true },
    isValidated: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },

    // --- Onboarding / profile fields ---
    // Signup-level status (from SignUpPage): Pregnant / Nursing Mother
    status: {
      type: String,
      enum: ["Pregnant", "Nursing Mother", null],
      default: null,
    },
    age: { type: Number, min: 12, max: 60 },
    // Onboarding Step 2 status (4-option select)
    maternalStatus: {
      type: String,
      enum: [
        "CURRENTLY_PREGNANT",
        "RECENTLY_GIVEN_BIRTH",
        "CURRENTLY_BREASTFEEDING",
        "PREGNANT_AND_BREASTFEEDING",
        null,
      ],
      default: null,
    },
    preferredChannel: {
      type: String,
      enum: ["SMS", "EMAIL", "WHATSAPP", "PHONE_CALL", null],
      default: null,
    },
    healthTopics: { type: [String], default: [] },
    onboardingComplete: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Correct: partial unique index — only enforce uniqueness when phone is a real string
userSchema.index(
  { phone: 1 },
  {
    unique: true,
    partialFilterExpression: { phone: { $type: "string" } },
  }
);

export default mongoose.model("User", userSchema);