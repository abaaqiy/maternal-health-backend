import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    mother: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    
    // Changed to optional
    healthcareWorker: { type: mongoose.Schema.Types.ObjectId, ref: "HealthcareWorker" },
    
    facility: { type: mongoose.Schema.Types.ObjectId, ref: "Facility", required: true },
    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 30 },
    reason: { type: String, required: true },
    status: {
      type: String,
      enum: ["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "ATTENDED", "MISSED", "CANCELLED"],
      default: "PENDING",
    },
    initiatedBy: { type: String, enum: ["MOTHER", "HEALTH_WORKER", "FACILITY_ADMIN"], default: "MOTHER" },
  },
  { timestamps: true }
);

export default mongoose.model("Appointment", appointmentSchema);