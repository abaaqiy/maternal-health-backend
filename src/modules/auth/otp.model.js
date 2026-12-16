import mongoose from "mongoose";

const otpSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    purpose: {
      type: String,
      enum: ["SIGNUP", "RESET_PASSWORD"],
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

    // Used only for RESET_PASSWORD — the user being reset
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },

    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpSchema.index({ email: 1, purpose: 1 });

export default mongoose.model("Otp", otpSchema);