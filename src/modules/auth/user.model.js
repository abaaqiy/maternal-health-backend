import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["MOTHER", "HEALTH_WORKER", "FACILITY_ADMIN", "ADMIN"],
      required: true,
    },
    facility: { type: mongoose.Schema.Types.ObjectId, ref: "Facility" },
    state: { type: String, trim: true },
    city: { type: String, trim: true }, // Stores LGA from signup/profile
    isValidated: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },

    // --- Signup & Onboarding Profile Fields ---
    status: {
      type: String,
      enum: ["Pregnant", "Nursing Mother", null],
      default: null,
    },
    dateOfBirth: { type: String, default: null },
    age: { type: Number, min: 0, max: 120 },
    maternalStatus: {
      type: String,
      enum: [
        "Currently Pregnant",
        "Recently given birth",
        "Currently Breastfeeding",
        "Pregnant and Breastfeeding",
        null,
      ],
      default: null,
    },
    weeksPregnant: { type: Number, min: 1, max: 42 },
    hasPriorBirth: { type: Boolean, default: false },
    lastBirthDate: { type: String, default: null },
    firstVisit: { type: String, enum: ["yes", "no", null], default: null },
    preferredChannel: {
      type: String,
      enum: ["SMS", "Email", "WhatsApp", "Phone call", null],
      default: null,
    },
    healthTopics: { type: [String], default: [] },
    onboardingComplete: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Unique phone only when it's a non-empty string
userSchema.index(
  { phone: 1 },
  {
    unique: true,
    partialFilterExpression: { phone: { $type: "string", $ne: "" } },
  }
);

export default mongoose.model("User", userSchema);