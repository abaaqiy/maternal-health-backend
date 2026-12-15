import mongoose from "mongoose";

const otpSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    purpose: {
      type: String,
      enum: ["SIGNUP", "LOGIN"],
      required: true,
      index: true,
    },
    otpHash: { type: String, required: true },
    // Used only for SIGNUP — pending account data
    payload: {
      fullName: String,
      phone: String,
      passwordHash: String,
      role: { type: String, default: "MOTHER" },
      state: String,
      city: String,
      facilityId: String,
    },
    // Used only for LOGIN — the user being logged in
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// Auto-delete expired records (TTL)
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Fast lookup by email + purpose
otpSchema.index({ email: 1, purpose: 1 });

export default mongoose.model("Otp", otpSchema);