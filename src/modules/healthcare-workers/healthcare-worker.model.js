import mongoose from "mongoose";

const healthcareWorkerSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true
    },

    facility: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Facility",
      required: true
    },

    professionalRole: {
      type: String,
      required: true,
      enum: [
        "DOCTOR",
        "MIDWIFE",
        "NURSE",
        "COMMUNITY_HEALTH_EXTENSION_WORKER",
        "OTHER"
      ]
    },

    registrationNumber: {
      type: String,
      trim: true,
      unique: true,
      sparse: true
    },

    qualifications: [{
      type: String,
      trim: true
    }],

    specialisations: [{
      type: String,
      trim: true
    }],

    yearsOfExperience: {
      type: Number,
      min: 0,
      default: 0
    },

    availabilityStatus: {
      type: String,
      enum: [
        "AVAILABLE",
        "UNAVAILABLE",
        "ON_LEAVE"
      ],
      default: "AVAILABLE"
    },

    // NEW: Weekly Working Hours
    workingHours: {
      monday: { start: { type: String, default: "09:00" }, end: { type: String, default: "17:00" }, isAvailable: { type: Boolean, default: true } },
      tuesday: { start: { type: String, default: "09:00" }, end: { type: String, default: "17:00" }, isAvailable: { type: Boolean, default: true } },
      wednesday: { start: { type: String, default: "09:00" }, end: { type: String, default: "17:00" }, isAvailable: { type: Boolean, default: true } },
      thursday: { start: { type: String, default: "09:00" }, end: { type: String, default: "17:00" }, isAvailable: { type: Boolean, default: true } },
      friday: { start: { type: String, default: "09:00" }, end: { type: String, default: "17:00" }, isAvailable: { type: Boolean, default: true } },
      saturday: { start: { type: String, default: "09:00" }, end: { type: String, default: "13:00" }, isAvailable: { type: Boolean, default: false } },
      sunday: { start: { type: String, default: "09:00" }, end: { type: String, default: "13:00" }, isAvailable: { type: Boolean, default: false } }
    },

    bookingVersion: {
      type: Number,
      default: 0
    },

    isVerified: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

const HealthcareWorker = mongoose.model(
  "HealthcareWorker",
  healthcareWorkerSchema
);

export default HealthcareWorker;