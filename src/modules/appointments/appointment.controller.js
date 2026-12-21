import mongoose from "mongoose";
import Appointment from "./appointment.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Facility from "../facilities/facility.model.js";
import User from "../auth/user.model.js";
import Conversation from "../messaging/conversation.model.js";
import nodemailer from "nodemailer";
import { BrevoClient } from "@getbrevo/brevo";

// --- EMAIL CONFIGURATION ---
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  connectionTimeout: 10000,
});

const brevo = new BrevoClient({
  apiKey: process.env.BREVO_API_KEY || "dummy_key_to_prevent_crash_if_missing",
});

const DAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

function timeToMinutes(t) {
  if (!t) return 0;
  const [h, m] = String(t).split(":").map((n) => parseInt(n, 10));
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
}

const sendConfirmationEmail = async (toEmail, toName, doctorName, date, time, facilityName) => {
  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2 style="color: #00765d;">Appointment Confirmed!</h2>
      <p>Dear ${toName},</p>
      <p>Your appointment with <strong>Dr. ${doctorName}</strong> has been confirmed.</p>
      <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px;">
        <p><strong>Date:</strong> ${date}</p>
        <p><strong>Time:</strong> ${time}</p>
        <p><strong>Facility:</strong> ${facilityName}</p>
      </div>
      <p>Best regards,<br/>The MamaCare+ Team</p>
    </div>
  `;

  try {
    if (process.env.BREVO_API_KEY) {
      await brevo.transactionalEmails.sendTransacEmail({
        subject: "Appointment Confirmed - MamaCare+",
        htmlContent: html,
        sender: { name: "MamaCare+", email: process.env.EMAIL_USER },
        to: [{ email: toEmail, name: toName }],
      });
    } else {
      await transporter.sendMail({
        from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
        to: toEmail,
        subject: "Appointment Confirmed - MamaCare+",
        html,
      });
    }
  } catch (error) {
    console.error("Confirmation email failed:", error.message);
  }
};

// ==========================================
// 1. CREATE APPOINTMENT — Mother books directly with an available doctor
//    Appointment starts as PENDING so the doctor can Accept or Reject it.
// ==========================================
export const createAppointment = async (req, res) => {
  try {
    console.log("[createAppointment] body:", JSON.stringify(req.body));
    console.log("[createAppointment] user:", JSON.stringify(req.user));

    const {
      facilityId,
      healthcareWorkerId,
      doctorId,
      scheduledAt,
      durationMinutes,
      reason,
    } = req.body || {};

    const resolvedWorkerId = healthcareWorkerId || doctorId;

    if (!scheduledAt || !reason || !String(reason).trim()) {
      return res.status(400).json({
        success: false,
        message: "Date/time and reason are required to book an appointment.",
      });
    }

    if (!resolvedWorkerId) {
      return res.status(400).json({
        success: false,
        message: "Please select an available doctor for your appointment.",
      });
    }

    if (!mongoose.isValidObjectId(resolvedWorkerId)) {
      return res.status(400).json({ success: false, message: "Invalid doctor ID." });
    }

    const appointmentDate = new Date(scheduledAt);
    if (Number.isNaN(appointmentDate.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid date/time format." });
    }
    if (appointmentDate <= new Date()) {
      return res.status(400).json({ success: false, message: "Appointment must be in the future." });
    }

    const worker = await HealthcareWorker.findById(resolvedWorkerId).populate(
      "user",
      "fullName email phone isActive"
    );
    if (!worker) {
      return res.status(404).json({ success: false, message: "Selected doctor not found." });
    }
    if (worker.user && worker.user.isActive === false) {
      return res.status(400).json({ success: false, message: "This doctor's account is inactive." });
    }
    if (!worker.isVerified) {
      return res.status(400).json({
        success: false,
        message: "The selected doctor is not yet verified. Please pick another doctor.",
      });
    }

    // Sync: availability status (only enforced if explicitly set to UNAVAILABLE)
    if (worker.availabilityStatus && worker.availabilityStatus !== "AVAILABLE") {
      return res.status(400).json({
        success: false,
        message:
          "This doctor is currently marked unavailable. Please pick another doctor or time.",
      });
    }

    // Sync: working hours — only enforce if the doctor actually has a schedule configured
    const wh = worker.workingHours;
    const hasWorkingHours =
      wh &&
      typeof wh === "object" &&
      !Array.isArray(wh) &&
      Object.keys(wh).length > 0;

    if (hasWorkingHours) {
      const dayKey = DAY_NAMES[appointmentDate.getDay()];
      const daySchedule = wh[dayKey];

      if (!daySchedule || !daySchedule.isAvailable) {
        return res.status(400).json({
          success: false,
          message: `The selected doctor does not work on ${dayKey}. Please pick another day.`,
        });
      }

      const apptMinutes = appointmentDate.getHours() * 60 + appointmentDate.getMinutes();
      const startMin = timeToMinutes(daySchedule.start || "08:00");
      const endMin = timeToMinutes(daySchedule.end || "17:00");

      if (apptMinutes < startMin || apptMinutes >= endMin) {
        return res.status(400).json({
          success: false,
          message: `Selected time is outside the doctor's working hours (${daySchedule.start}–${daySchedule.end}) on ${dayKey}.`,
        });
      }
    }

    const resolvedFacilityId = facilityId || worker.facility;
    if (!resolvedFacilityId || !mongoose.isValidObjectId(resolvedFacilityId)) {
      return res.status(400).json({ success: false, message: "Invalid facility." });
    }

    const facility = await Facility.findOne({ _id: resolvedFacilityId, isActive: true });
    if (!facility) {
      return res.status(404).json({
        success: false,
        message: "The selected facility is not available.",
      });
    }

    const overlap = await Appointment.findOne({
      healthcareWorker: resolvedWorkerId,
      scheduledAt: appointmentDate,
      status: { $in: ["PENDING", "ASSIGNED", "ACCEPTED"] },
    });
    if (overlap) {
      return res.status(409).json({
        success: false,
        message: "This doctor is already booked at that time. Please choose a different slot.",
      });
    }

    const appointment = await Appointment.create({
      mother: req.user.userId,
      facility: resolvedFacilityId,
      healthcareWorker: resolvedWorkerId,
      scheduledAt: appointmentDate,
      durationMinutes: durationMinutes || 30,
      reason: String(reason).trim(),
      status: "PENDING",
      initiatedBy: "MOTHER",
    });

    return res.status(201).json({
      success: true,
      message: "Appointment requested. Waiting for the doctor to accept.",
      appointment,
    });
  } catch (error) {
    console.error("[createAppointment] ERROR:", error);

    if (error.name === "ValidationError") {
      const details = Object.values(error.errors || {})
        .map((e) => e.message)
        .join("; ");
      return res.status(400).json({
        success: false,
        message: `Appointment validation failed: ${details}`,
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This appointment slot has already been requested. Please try again.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Unable to create appointment. Please try again.",
    });
  }
};

// ==========================================
// 2. WORKER SCHEDULES AN APPOINTMENT
// ==========================================
export const createWorkerAppointment = async (req, res) => {
  try {
    const { motherId, scheduledAt, reason } = req.body;
    const worker = await HealthcareWorker.findOne({ user: req.user.userId, isVerified: true });
    if (!worker) return res.status(404).json({ success: false, message: "Worker profile not found" });

    if (worker.availabilityStatus === "UNAVAILABLE") {
      return res.status(400).json({
        success: false,
        message: "You are currently marked unavailable. Set yourself to AVAILABLE before scheduling.",
      });
    }

    const appointment = await Appointment.create({
      mother: motherId,
      healthcareWorker: worker._id,
      facility: worker.facility,
      scheduledAt: new Date(scheduledAt),
      reason,
      initiatedBy: "HEALTH_WORKER",
      status: "ACCEPTED",
    });

    return res.status(201).json({ success: true, message: "Appointment scheduled", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to schedule appointment" });
  }
};

// ==========================================
// 3. MOTHER VIEWS HER APPOINTMENTS
// ==========================================
export const getMyAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({ mother: req.user.userId })
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName phone" },
      })
      .populate("facility", "name")
      .sort({ scheduledAt: 1 });

    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve appointments" });
  }
};

// ==========================================
// 4. HEALTHCARE WORKER VIEWS ASSIGNED APPOINTMENTS
// ==========================================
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

// ==========================================
// 5. WORKER UPDATES STATUS — Accept / Reject / Attended / Missed
// ==========================================
export const updateAppointmentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowedFromDoctor = ["ACCEPTED", "REJECTED", "ATTENDED", "MISSED"];
    if (!allowedFromDoctor.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Doctors can mark an appointment as accepted, rejected, attended, or missed.",
      });
    }

    const worker = await HealthcareWorker.findOne({ user: req.user.userId }).populate(
      "user",
      "fullName"
    );
    if (!worker) return res.status(404).json({ success: false, message: "Healthcare worker profile not found" });

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id })
      .populate("mother", "fullName email")
      .populate("facility", "name");

    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = status;
    await appointment.save();

    if (status === "ACCEPTED") {
      try {
        await Conversation.findOneAndUpdate(
          { mother: appointment.mother._id, healthcareWorker: worker._id },
          { $setOnInsert: { mother: appointment.mother._id, healthcareWorker: worker._id } },
          { upsert: true, new: true }
        );
      } catch (err) {
        console.error("Conversation creation failed (non-blocking):", err.message);
      }

      try {
        if (appointment.mother?.email) {
          const dateStr = new Date(appointment.scheduledAt).toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          });
          const timeStr = new Date(appointment.scheduledAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          });
          await sendConfirmationEmail(
            appointment.mother.email,
            appointment.mother.fullName,
            worker.user?.fullName || "Doctor",
            dateStr,
            timeStr,
            appointment.facility?.name || "MamaCare Clinic"
          );
        }
      } catch (err) {
        console.error("Confirmation email failed (non-blocking):", err.message);
      }
    }

    if (status === "ATTENDED") {
      try {
        await Conversation.findOneAndUpdate(
          { mother: appointment.mother._id, healthcareWorker: worker._id },
          { $set: { status: "DONE" } }
        );
      } catch (err) {
        console.error("Conversation DONE update failed:", err.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: `Appointment ${status.toLowerCase()}`,
      appointment,
    });
  } catch (error) {
    console.error("Update status error:", error);
    return res.status(500).json({ success: false, message: "Unable to update appointment" });
  }
};

// ==========================================
// 6. WORKER MARKS MISSED
// ==========================================
export const markAppointmentAsMissed = async (req, res) => {
  try {
    const { id } = req.params;
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(404).json({ success: false, message: "Healthcare worker profile not found" });

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = "MISSED";
    await appointment.save();

    return res.status(200).json({ success: true, message: "Marked as missed", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update" });
  }
};

// ==========================================
// 7. MOTHER RESPONDS TO WORKER PROPOSAL
// ==========================================
export const respondToWorkerAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowedStatuses = ["ACCEPTED", "REJECTED", "CANCELLED"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }

    const appointment = await Appointment.findOne({ _id: id, mother: req.user.userId });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    appointment.status = status;
    await appointment.save();

    return res.status(200).json({ success: true, message: "Responded", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to respond" });
  }
};

// ==========================================
// 8. MOTHER CANCELS
// ==========================================
export const cancelAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const appointment = await Appointment.findOne({ _id: id, mother: req.user.userId });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    if (!["PENDING", "ASSIGNED", "ACCEPTED"].includes(appointment.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel an appointment with status ${appointment.status}`,
      });
    }

    appointment.status = "CANCELLED";
    await appointment.save();

    return res.status(200).json({ success: true, message: "Cancelled", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to cancel" });
  }
};

// ==========================================
// 9. ADMIN VIEWS ALL APPOINTMENTS
// ==========================================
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

// ==========================================
// 10. DAILY REMINDER CRON JOB
// ==========================================
export const sendDailyReminders = async () => {
  try {
    console.log("[Cron] Starting daily appointment reminder check...");
    const today = new Date();
    const startOfDay = new Date(today.setHours(0, 0, 0, 0));
    const endOfDay = new Date(today.setHours(23, 59, 59, 999));

    const appointments = await Appointment.find({
      scheduledAt: { $gte: startOfDay, $lte: endOfDay },
      status: { $in: ["ACCEPTED", "ASSIGNED"] },
    })
      .populate("mother", "fullName email")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
      .populate("facility", "name");

    if (appointments.length === 0) {
      console.log("[Cron] No appointments for today. No reminders sent.");
      return;
    }

    console.log(`[Cron] Found ${appointments.length} appointments for today. Sending emails...`);

    for (const apt of appointments) {
      if (!apt.mother?.email) continue;

      const timeStr = new Date(apt.scheduledAt).toLocaleTimeString([], { timeStyle: "short" });
      const doctorName = apt.healthcareWorker?.user?.fullName || "your doctor";
      const facilityName = apt.facility?.name || "MamaCare Clinic";

      const emailHtml = `
        <div style="font-family: Arial, sans-serif; padding: 20px;">
          <h2 style="color: #00765d;">Appointment Reminder</h2>
          <p>Dear ${apt.mother.fullName},</p>
          <p>This is a friendly reminder that you have an appointment scheduled for <strong>today</strong>.</p>
          <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px;">
            <p><strong>Doctor:</strong> Dr. ${doctorName}</p>
            <p><strong>Time:</strong> ${timeStr}</p>
            <p><strong>Facility:</strong> ${facilityName}</p>
          </div>
          <p>Please arrive 10 minutes early. If you need to cancel, please do so from your dashboard.</p>
          <p>Best regards,<br/>The MamaCare+ Team</p>
        </div>
      `;

      if (process.env.BREVO_API_KEY) {
        await brevo.transactionalEmails.sendTransacEmail({
          subject: "Reminder: Your Appointment is Today! - MamaCare+",
          htmlContent: emailHtml,
          sender: { name: "MamaCare+", email: process.env.EMAIL_USER },
          to: [{ email: apt.mother.email, name: apt.mother.fullName }],
        });
      } else {
        await transporter.sendMail({
          from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
          to: apt.mother.email,
          subject: "Reminder: Your Appointment is Today! - MamaCare+",
          html: emailHtml,
        });
      }

      console.log(`[Cron] Reminder sent to ${apt.mother.email}`);
    }
  } catch (error) {
    console.error("[Cron] Error sending daily reminders:", error);
  }
};