import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    mother: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    healthcareWorker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HealthcareWorker",
      // optional — facility-first bookings have no doctor yet
    },
    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Facility",
      required: true,
      index: true,
    },
    scheduledAt: {
      type: Date,
      required: true,
      index: true,
    },
    durationMinutes: {
      type: Number,
      default: 30,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "ASSIGNED", "ACCEPTED", "REJECTED", "ATTENDED", "MISSED", "CANCELLED"],
      default: "PENDING",
      index: true,
    },
    initiatedBy: {
      type: String,
      enum: ["MOTHER", "HEALTH_WORKER", "FACILITY_ADMIN"],
      default: "MOTHER",
    },
  },
  { timestamps: true }
);

// Helpful indexes
appointmentSchema.index({ healthcareWorker: 1, scheduledAt: 1 });
appointmentSchema.index({ facility: 1, scheduledAt: 1 });

const Appointment = mongoose.model("Appointment", appointmentSchema);
export default Appointment;