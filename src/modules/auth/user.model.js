import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    phone: { type: String, trim: true, sparse: true, unique: true }, // optional — for WhatsApp/profile only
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
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);