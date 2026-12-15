import mongoose from "mongoose";

const timeSlotSchema = new mongoose.Schema(
  {
    start: { type: String, default: "09:00" },
    end: { type: String, default: "17:00" },
    isAvailable: { type: Boolean, default: false },
  },
  { _id: false }
);

const healthcareWorkerSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true, // unique index here — do NOT also declare via .index()
    },
    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Facility",
      required: true,
    },
    professionalRole: {
      type: String,
      enum: ["DOCTOR", "NURSE", "MIDWIFE", "OTHER"],
      required: true,
    },
    specialty: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    availabilityStatus: {
      type: String,
      enum: ["AVAILABLE", "UNAVAILABLE"],
      default: "AVAILABLE",
    },
    workingHours: {
      monday: { type: timeSlotSchema, default: () => ({}) },
      tuesday: { type: timeSlotSchema, default: () => ({}) },
      wednesday: { type: timeSlotSchema, default: () => ({}) },
      thursday: { type: timeSlotSchema, default: () => ({}) },
      friday: { type: timeSlotSchema, default: () => ({}) },
      saturday: { type: timeSlotSchema, default: () => ({}) },
      sunday: { type: timeSlotSchema, default: () => ({}) },
    },
  },
  { timestamps: true }
);

// Only non-duplicate indexes here:
healthcareWorkerSchema.index({ facility: 1 });
healthcareWorkerSchema.index({ specialty: 1 });

const HealthcareWorker = mongoose.model("HealthcareWorker", healthcareWorkerSchema);
export default HealthcareWorker;