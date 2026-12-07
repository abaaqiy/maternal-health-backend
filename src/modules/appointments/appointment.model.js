
import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    mother: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    healthcareWorker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HealthcareWorker",
      required: true
    },

    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Facility",
      required: true
    },

    scheduledAt: {
      type: Date,
      required: true
    },

    durationMinutes: {
      type: Number,
      default: 30,
      min: 15,
      max: 120
    },

    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500
    },

    initiatedBy: {
  type: String,
  enum: ["MOTHER", "HEALTH_WORKER"],
  default: "MOTHER",
  required: true
},

          status: {
      type: String,
      enum: ["PENDING", "ACCEPTED", "REJECTED", "ATTENDED", "MISSED", "CANCELLED"],
      default: "PENDING" // <-- New bookings default to PENDING
    },
    
    responseNote: {
      type: String,
      trim: true,
      maxlength: 500
    },

    missedAt: {
      type: Date
    },

    missedNote: {
      type: String,
      trim: true,
      maxlength: 500
    }
  },

  {
    timestamps: true
  }
);

// Helps retrieve appointments for a healthcare worker
// in chronological order.
appointmentSchema.index({
  healthcareWorker: 1,
  scheduledAt: 1
});

// Helps retrieve appointments belonging to a mother.
appointmentSchema.index({
  mother: 1,
  scheduledAt: -1
});

const Appointment = mongoose.model(
  "Appointment",
  appointmentSchema
);

export default Appointment;
