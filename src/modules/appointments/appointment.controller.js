import mongoose from "mongoose";
import Appointment from "./appointment.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Facility from "../facilities/facility.model.js";
import User from "../auth/user.model.js";
import Reminder from "../follow-ups/reminder.model.js";
import Conversation from "../messaging/conversation.model.js";
import nodemailer from "nodemailer";
import { BrevoClient } from '@getbrevo/brevo';
import cron from 'node-cron'; 

// --- EMAIL CONFIGURATION ---

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 10000,
});

const brevo = new BrevoClient({
  apiKey: process.env.BREVO_API_KEY || 'dummy_key_to_prevent_crash_if_missing'
});

const sendEmailViaBrevo = async (toEmail, toName, doctorName, date, time, facilityName) => {
  try {
    console.log(`Attempting to send email via Brevo to ${toEmail}...`);

    const result = await brevo.transactionalEmails.sendTransacEmail({
      subject: "Appointment Confirmed - MamaCare+",
      htmlContent: `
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
      `,
      sender: { name: "MamaCare+", email: process.env.EMAIL_USER },
      to: [{ email: toEmail, name: toName }],
    });

    console.log("Email sent successfully via Brevo! Message ID:", result.messageId);
    return true;
  } catch (error) {
    console.error("BREVO EMAIL SEND FAILED:", error.message);
    return false;
  }
};

// --- APPOINTMENT CONTROLLERS ---

// 1. Mother requests an appointment
export const createAppointment = async (req, res) => {
  try {
    const { healthcareWorkerId, facilityId, scheduledAt, durationMinutes, reason } = req.body;

    if (!healthcareWorkerId || !facilityId || !scheduledAt || !reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: "Required fields missing" });
    }

    const appointmentDate = new Date(scheduledAt);
    if (Number.isNaN(appointmentDate.getTime()) || appointmentDate <= new Date()) {
      return res.status(400).json({ success: false, message: "Appointment must be in the future" });
    }

    const facility = await Facility.findOne({ _id: facilityId, isActive: true });
    if (!facility) return res.status(404).json({ success: false, message: "Active facility not found" });

    const worker = await HealthcareWorker.findOne({ _id: healthcareWorkerId, facility: facilityId, isVerified: true });
    if (!worker) return res.status(404).json({ success: false, message: "Verified doctor not found" });

    const appointment = await Appointment.create({
      mother: req.user.userId,
      healthcareWorker: healthcareWorkerId,
      facility: facilityId,
      scheduledAt: appointmentDate,
      durationMinutes: durationMinutes || 30,
      reason,
      status: "PENDING"
    });

    return res.status(201).json({ success: true, message: "Appointment requested successfully", appointment });
  } catch (error) {
    console.error("Create appointment error:", error.message);
    return res.status(500).json({ success: false, message: error.message || "Unable to create appointment" });
  }
};

// 2. Healthcare worker schedules an appointment
export const createWorkerAppointment = async (req, res) => {
  try {
    const { motherId, scheduledAt, reason } = req.body;
    const worker = await HealthcareWorker.findOne({ user: req.user.userId, isVerified: true });

    const appointment = await Appointment.create({
      mother: motherId,
      healthcareWorker: worker._id,
      facility: worker.facility,
      scheduledAt: new Date(scheduledAt),
      reason,
      initiatedBy: "HEALTH_WORKER",
      status: "ACCEPTED"
    });

    return res.status(201).json({ success: true, message: "Appointment scheduled", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to schedule appointment" });
  }
};

// 3. Mother views her appointments
export const getMyAppointments = async (req, res) => {
  try {
    const appointments = await Appointment.find({ mother: req.user.userId })
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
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

// 5. Healthcare worker responds to an appointment
export const updateAppointmentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const worker = await HealthcareWorker.findOne({ user: req.user.userId }).populate("user", "fullName");
    if (!worker) {
      return res.status(404).json({ success: false, message: "Healthcare worker profile not found" });
    }

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id })
      .populate("mother", "fullName email")
      .populate("facility", "name");

    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }

    appointment.status = status;
    await appointment.save();

    if (status === "ACCEPTED") {
      // --- 1. CREATE CHAT ROOM AUTOMATICALLY ---
      try {
        const existingConv = await Conversation.findOne({
          mother: appointment.mother._id,
          healthcareWorker: appointment.healthcareWorker._id
        });

        if (!existingConv) {
          await Conversation.create({
            mother: appointment.mother._id,
            healthcareWorker: appointment.healthcareWorker._id
          });
          console.log("Chat room created automatically between Doctor and Patient.");
        }
      } catch (chatErr) {
        console.error("Failed to create chat room:", chatErr.message);
      }

      // --- 2. SEND EMAIL ---
      if (appointment.mother?.email) {
        const dateStr = new Date(appointment.scheduledAt).toLocaleDateString();
        const timeStr = new Date(appointment.scheduledAt).toLocaleTimeString([], { timeStyle: 'short' });

        if (process.env.BREVO_API_KEY) {
          await sendEmailViaBrevo(
            appointment.mother.email,
            appointment.mother.fullName,
            worker.user.fullName,
            dateStr,
            timeStr,
            appointment.facility?.name || 'MamaCare Clinic'
          );
        } else {
          try {
            await transporter.sendMail({
              from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
              to: appointment.mother.email,
              subject: "Appointment Confirmed - MamaCare+",
              html: `<p>Hi ${appointment.mother.fullName}, your appointment with Dr. ${worker.user.fullName} on ${dateStr} at ${timeStr} is confirmed.</p>`,
            });
            console.log("Email sent via Nodemailer (Local)");
          } catch (err) {
            console.error("Nodemailer failed:", err.message);
          }
        }
      }
    }

    return res.status(200).json({ success: true, message: `Appointment ${status.toLowerCase()}`, appointment });
  } catch (error) {
    console.error("Update status error:", error);
    return res.status(500).json({ success: false, message: "Unable to update appointment" });
  }
};

// 6. Healthcare worker marks missed
export const markAppointmentAsMissed = async (req, res) => {
  try {
    const { id } = req.params;
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Healthcare worker profile not found" });
    }

    const appointment = await Appointment.findOne({ _id: id, healthcareWorker: worker._id });

    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }

    appointment.status = "MISSED";
    await appointment.save();

    return res.status(200).json({ success: true, message: "Marked as missed", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update" });
  }
};

// 7. Mother responds to worker proposal — FIXED: 404 on miss
export const respondToWorkerAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowedStatuses = ["ACCEPTED", "REJECTED", "CANCELLED"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }

    const appointment = await Appointment.findOne({ _id: id, mother: req.user.userId });
    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }

    appointment.status = status;
    await appointment.save();

    return res.status(200).json({ success: true, message: "Responded", appointment });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to respond" });
  }
};

// 8. Mother cancels — FIXED: 404 on miss + status guard
export const cancelAppointment = async (req, res) => {
  try {
    const { id } = req.params;

    const appointment = await Appointment.findOne({ _id: id, mother: req.user.userId });
    if (!appointment) {
      return res.status(404).json({ success: false, message: "Appointment not found" });
    }

    // Only PENDING or ACCEPTED appointments can be cancelled
    if (!["PENDING", "ACCEPTED"].includes(appointment.status)) {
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

export const sendDailyReminders = async () => {
  try {
    console.log("[Cron] Starting daily appointment reminder check...");
    const today = new Date();
    
    // Get start and end of "today"
    const startOfDay = new Date(today.setHours(0, 0, 0, 0));
    const endOfDay = new Date(today.setHours(23, 59, 59, 999));

    // Find all ACCEPTED appointments scheduled for today
    const appointments = await Appointment.find({
      scheduledAt: { $gte: startOfDay, $lte: endOfDay },
      status: "ACCEPTED"
    })
      .populate("mother", "fullName email")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName" }
      })
      .populate("facility", "name");

    if (appointments.length === 0) {
      console.log("[Cron] No appointments for today. No reminders sent.");
      return;
    }

    console.log(`[Cron] Found ${appointments.length} appointments for today. Sending emails...`);

    for (const apt of appointments) {
      if (!apt.mother?.email) continue;

      const dateStr = new Date(apt.scheduledAt).toLocaleDateString();
      const timeStr = new Date(apt.scheduledAt).toLocaleTimeString([], { timeStyle: 'short' });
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

      // Use Brevo if available (Production), otherwise Nodemailer (Local)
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