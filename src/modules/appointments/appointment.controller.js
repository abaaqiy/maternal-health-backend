import mongoose from "mongoose";
import Appointment from "./appointment.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Facility from "../facilities/facility.model.js";
import User from "../auth/user.model.js";
import Reminder from "../follow-ups/reminder.model.js";

// 1. Mother requests an appointment
export const createAppointment = async (req, res) => {
  try {
    const { healthcareWorkerId, facilityId, scheduledAt, durationMinutes, reason } = req.body;

    if (!healthcareWorkerId || !facilityId || !scheduledAt || !reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: "Healthcare worker, facility, date, and reason are required" });
    }

    if (!mongoose.isValidObjectId(healthcareWorkerId) || !mongoose.isValidObjectId(facilityId)) {
      return res.status(400).json({ success: false, message: "Invalid IDs" });
    }

    const appointmentDate = new Date(scheduledAt);
    if (Number.isNaN(appointmentDate.getTime()) || appointmentDate <= new Date()) {
      return res.status(400).json({ success: false, message: "Appointment must have a valid future date and time" });
    }

    const facility = await Facility.findOne({ _id: facilityId, isActive: true });
    if (!facility) return res.status(404).json({ success: false, message: "Active facility not found" });

    const duration = durationMinutes || 30;
    const requestedEnd = new Date(appointmentDate.getTime() + duration * 60000);
    const earliestPossibleStart = new Date(appointmentDate.getTime() - 120 * 60000);

    const session = await mongoose.startSession();
    let appointment;

    try {
      await session.withTransaction(async () => {
        const lockedWorker = await HealthcareWorker.findOneAndUpdate(
          { _id: healthcareWorkerId, facility: facilityId, isVerified: true, availabilityStatus: "AVAILABLE" },
          { $inc: { bookingVersion: 1 } },
          { returnDocument: "after", session }
        );

        if (!lockedWorker) {
          const error = new Error("Verified and available healthcare worker not found");
          error.statusCode = 404;
          throw error;
        }

        const existingAppointments = await Appointment.find({
          healthcareWorker: healthcareWorkerId,
          status: { $in: ["PENDING", "ACCEPTED"] },
          scheduledAt: { $gte: earliestPossibleStart, $lt: requestedEnd }
        }).session(session);

        const hasConflict = existingAppointments.some((existing) => {
          const existingEnd = new Date(existing.scheduledAt.getTime() + existing.durationMinutes * 60000);
          return (existing.scheduledAt < requestedEnd && existingEnd > appointmentDate);
        });

        if (hasConflict) {
          const error = new Error("Healthcare worker already has an appointment during this time");
          error.statusCode = 409;
          throw error;
        }

        const [createdAppointment] = await Appointment.create(
          [{
            mother: req.user.userId,
            healthcareWorker: healthcareWorkerId,
            facility: facilityId,
            scheduledAt: appointmentDate,
            durationMinutes: duration,
            reason,
            status: "PENDING" // <-- New flow starts as PENDING
          }],
          { session }
        );

        appointment = createdAppointment;
      });
    } finally {
      await session.endSession();
    }

    return res.status(201).json({ success: true, message: "Appointment requested successfully", appointment });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Unable to create appointment" });
  }
};

// 2. Healthcare worker schedules an appointment for an existing patient
export const createWorkerAppointment = async (req, res) => {
  try {
    const { motherId, scheduledAt, durationMinutes, reason } = req.body;

    if (!motherId || !scheduledAt || !reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: "Mother, date, and reason are required" });
    }

    const appointmentDate = new Date(scheduledAt);
    if (Number.isNaN(appointmentDate.getTime()) || appointmentDate <= new Date()) {
      return res.status(400).json({ success: false, message: "Appointment must have a valid future date" });
    }

    const worker = await HealthcareWorker.findOne({ user: req.user.userId, isVerified: true });
    if (!worker) return res.status(404).json({ success: false, message: "Verified worker profile not found" });

    const mother = await User.findOne({ _id: motherId, role: "MOTHER", isActive: true });
    if (!mother) return res.status(404).json({ success: false, message: "Active mother not found" });

    if (!mother.facility) return res.status(403).json({ success: false, message: "Mother is not registered under any facility" });
    if (mother.facility.toString() !== worker.facility.toString()) {
      return res.status(403).json({ success: false, message: "You can only schedule for mothers at your facility" });
    }

    const facility = await Facility.findOne({ _id: worker.facility, isActive: true });
    if (!facility) return res.status(404).json({ success: false, message: "Active facility not found" });

    const duration = durationMinutes || 30;
    const requestedEnd = new Date(appointmentDate.getTime() + duration * 60000);
    const earliestPossibleStart = new Date(appointmentDate.getTime() - 120 * 60000);

    const session = await mongoose.startSession();
    let appointment;

    try {
      await session.withTransaction(async () => {
        const lockedWorker = await HealthcareWorker.findOneAndUpdate(
          { _id: worker._id, isVerified: true, availabilityStatus: "AVAILABLE" },
          { $inc: { bookingVersion: 1 } },
          { returnDocument: "after", session }
        );

        if (!lockedWorker) {
          const error = new Error("Worker is not currently available");
          error.statusCode = 409;
          throw error;
        }

        const existingAppointments = await Appointment.find({
          healthcareWorker: worker._id,
          status: { $in: ["PENDING", "ACCEPTED"] },
          scheduledAt: { $gte: earliestPossibleStart, $lt: requestedEnd }
        }).session(session);

        const hasConflict = existingAppointments.some((existing) => {
          const existingEnd = new Date(existing.scheduledAt.getTime() + existing.durationMinutes * 60000);
          return (existing.scheduledAt < requestedEnd && existingEnd > appointmentDate);
        });

        if (hasConflict) {
          const error = new Error("Worker already has an appointment during this time");
          error.statusCode = 409;
          throw error;
        }

        const [createdAppointment] = await Appointment.create(
          [{
            mother: motherId,
            healthcareWorker: worker._id,
            facility: worker.facility,
            scheduledAt: appointmentDate,
            durationMinutes: duration,
            reason,
            initiatedBy: "HEALTH_WORKER",
            status: "ACCEPTED" // Worker-initiated appointments are auto-accepted
          }],
          { session }
        );

        appointment = createdAppointment;
      });
    } finally {
      await session.endSession();
    }

    return res.status(201).json({ success: true, message: "Appointment scheduled successfully", appointment });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: "Unable to schedule appointment" });
  }
};

// 3. Mother views her appointments
export const getMyAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({ mother: req.user.userId })
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName" }
      })
      .populate("facility", "name")
      .sort({ scheduledAt: 1 });

    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve appointments" });
  }
};

// 4. Healthcare worker views assigned appointments
export const getWorkerAppointments = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(200).json({ success: true, count: 0, appointments: [] });

    const appointments = await Appointment.find({ healthcareWorker: worker._id })
      .populate("mother", "fullName email phone")
      .populate("facility", "name address phone")
      .sort({ scheduledAt: 1 });

    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve appointments" });
  }
};

// 5. Healthcare worker responds to an appointment (Accept/Reject/Attend/Miss)
export const updateAppointmentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid ID" });

    const allowedStatuses = ["ACCEPTED", "REJECTED", "ATTENDED", "MISSED"];
    if (!allowedStatuses.includes(status)) return res.status(400).json({ success: false, message: "Invalid status" });

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(404).json({ success: false, message: "Worker profile not found" });

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = status;
    await appointment.save();

    return res.status(200).json({ success: true, message: `Appointment ${status.toLowerCase()}`, appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update appointment" });
  }
};

// 6. Healthcare worker marks missed
export const markAppointmentAsMissed = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid ID" });

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(404).json({ success: false, message: "Worker profile not found" });

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = "MISSED";
    await appointment.save();

    return res.status(200).json({ success: true, message: "Appointment marked as missed", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update appointment" });
  }
};

// 7. Mother responds to worker proposal
export const respondToWorkerAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid ID" });
    if (!["ACCEPTED", "REJECTED"].includes(status)) return res.status(400).json({ success: false, message: "Invalid status" });

    const appointment = await Appointment.findOne({ _id: id, mother: req.user.userId, initiatedBy: "HEALTH_WORKER" });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = status;
    await appointment.save();

    return res.status(200).json({ success: true, message: `Appointment ${status.toLowerCase()}`, appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to respond to appointment" });
  }
};

// 8. Mother cancels her appointment (RESTORED)
export const cancelAppointment = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid appointment ID" });
    }

    const appointment = await Appointment.findOne({ _id: id, mother: req.user.userId });

    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }

    if (!["PENDING", "ACCEPTED"].includes(appointment.status)) {
      return res.status(400).json({ success: false, message: "This appointment cannot be cancelled" });
    }

    appointment.status = "CANCELLED";
    await appointment.save();

    // Cancel any pending reminders for this appointment.
    await Reminder.updateMany(
      { appointment: appointment._id, status: "PENDING" },
      { $set: { status: "CANCELLED" } }
    );

    return res.status(200).json({ success: true, message: "Appointment cancelled successfully", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to cancel appointment" });
  }
};

// 9. Admin views all appointments
export const getAllAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find()
      .populate("mother", "fullName email phone")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
      .populate("facility", "name")
      .sort({ scheduledAt: -1 });

    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve appointments" });
  }
};