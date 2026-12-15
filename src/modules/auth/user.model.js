import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["MOTHER", "HEALTH_WORKER", "FACILITY_ADMIN", "ADMIN"],
      required: true,
    },
    facility: { type: mongoose.Schema.Types.ObjectId, ref: "Facility" },
    state: { type: String, trim: true },
    city: { type: String, trim: true },
    // Canonical (normalized) keys for reliable location matching
    _stateKey: { type: String, index: true },
    _cityKey: { type: String, index: true },
    isValidated: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);