import User from "../auth/user.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Appointment from "../appointments/appointment.model.js";
import Facility from "./facility.model.js";
import Conversation from "../messaging/conversation.model.js";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import { BrevoClient } from "@getbrevo/brevo";
import { validatePassword } from "../../utils/passwordPolicy.js";

// --- EMAIL ---
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  connectionTimeout: 10000,
});
const brevo = new BrevoClient({
  apiKey: process.env.BREVO_API_KEY || "dummy_key_to_prevent_crash_if_missing",
});

const sendAssignmentEmail = async (patientEmail, patientName, doctorName, dateStr, timeStr, facilityName) => {
  const emailHtml = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2 style="color: #00765d;">Appointment Confirmed!</h2>
      <p>Dear ${patientName},</p>
      <p>Your appointment at <strong>${facilityName}</strong> has been confirmed.</p>
      <p>You have been scheduled with <strong>Dr. ${doctorName}</strong>.</p>
      <div style="background-color: #f9f9f9; padding: 15px; border-radius: 8px;">
        <p><strong>Date:</strong> ${dateStr}</p>
        <p><strong>Time:</strong> ${timeStr}</p>
      </div>
      <p>Please log in to your dashboard to view more details or send a message to your doctor.</p>
      <p>Best regards,<br/>The MamaCare+ Team</p>
    </div>
  `;
  if (process.env.BREVO_API_KEY) {
    await brevo.transactionalEmails.sendTransacEmail({
      subject: "Appointment Confirmed - MamaCare+",
      htmlContent: emailHtml,
      sender: { name: "MamaCare+", email: process.env.EMAIL_USER },
      to: [{ email: patientEmail, name: patientName }],
    });
  } else {
    await transporter.sendMail({
      from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
      to: patientEmail,
      subject: "Appointment Confirmed - MamaCare+",
      html: emailHtml,
    });
  }
};

// --- LOCATION NORMALIZATION ---
export const canonicalLocation = (value) => {
  if (!value) return "";
  let v = String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
  v = v.replace(/state$/, "");
  const aliases = {
    fctabuja: "fct",
    abuja: "fct",
    federalcapitalterritory: "fct",
  };
  return aliases[v] || v;
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ==========================================
// AVAILABILITY CHECK
// ==========================================
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

const isDoctorAvailable = (worker, scheduledAt) => {
  if (worker.availabilityStatus === "UNAVAILABLE") {
    return { available: false, reason: "Doctor's status is set to UNAVAILABLE." };
  }
  const date = new Date(scheduledAt);
  const dayName = date.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
  const daySchedule = worker.workingHours?.[dayName];

  if (!daySchedule) {
    return { available: false, reason: `Doctor has no schedule for ${dayName}.` };
  }
  if (!daySchedule.isAvailable) {
    return { available: false, reason: `Doctor is not available on ${dayName}s.` };
  }

  const apptMinutes = date.getHours() * 60 + date.getMinutes();
  const start = toMinutes(daySchedule.start);
  const end = toMinutes(daySchedule.end);

  if (apptMinutes < start || apptMinutes >= end) {
    return {
      available: false,
      reason: `Doctor works ${daySchedule.start}–${daySchedule.end} on ${dayName}s. Selected time is outside those hours.`,
    };
  }

  return { available: true };
};

// ==========================================
// PLATFORM ADMIN FUNCTIONS
// ==========================================
export const createFacility = async (req, res) => {
  try {
    const { name, facilityType, address, phone, email, adminEmail, adminPassword } = req.body;
    if (!name || !facilityType || !address || !phone) {
      return res.status(400).json({ success: false, message: "Required facility fields missing" });
    }
    if (!adminEmail || !adminPassword) {
      return res.status(400).json({ success: false, message: "Admin email and password required." });
    }
    if (!address.city || !address.state) {
      return res.status(400).json({ success: false, message: "Facility address must include both city and state." });
    }

    const adminPolicyError = validatePassword(adminPassword, { email: adminEmail });
    if (adminPolicyError) {
      return res.status(400).json({ success: false, message: `Admin password: ${adminPolicyError}` });
    }

    const existingUser = await User.findOne({ email: adminEmail.trim().toLowerCase() });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "This admin email is already registered." });
    }

    const normalizedAddress = {
      ...address,
      state: address.state.trim(),
      city: address.city.trim(),
      _stateKey: canonicalLocation(address.state),
      _cityKey: canonicalLocation(address.city),
    };

    const facility = await Facility.create({
      name, facilityType, address: normalizedAddress, phone, email,
      createdBy: req.user.userId, isActive: true,
    });

    const passwordHash = await bcrypt.hash(adminPassword, 12);
    const adminUser = await User.create({
      fullName: `${name} Admin`,
      email: adminEmail.trim().toLowerCase(),
      passwordHash,
      role: "FACILITY_ADMIN",
      facility: facility._id,
      isActive: true,
      isValidated: true,
    });

    return res.status(201).json({ success: true, message: "Facility and Facility Admin created", facility, adminUser });
  } catch (error) {
    console.error("Create facility error:", error);
    return res.status(500).json({ success: false, message: "Unable to create facility" });
  }
};

export const getFacilities = async (req, res) => {
  try {
    const { state, city, includeInactive } = req.query;
    const baseFilter = includeInactive === "true" ? {} : { isActive: true };

    if (!state && !city) {
      const facilities = await Facility.find(baseFilter).sort({ name: 1 });
      return res.status(200).json({ success: true, count: facilities.length, facilities });
    }

    let facilities = [];
    if (state && city) {
      const stateKey = canonicalLocation(state);
      const cityKey = canonicalLocation(city);
      facilities = await Facility.find({
        ...baseFilter,
        $and: [
          {
            $or: [
              { "address._stateKey": stateKey },
              { "address.state": { $regex: `^${escapeRegex(state.trim())}$`, $options: "i" } },
            ],
          },
          {
            $or: [
              { "address._cityKey": cityKey },
              { "address.city": { $regex: `^${escapeRegex(city.trim())}$`, $options: "i" } },
            ],
          },
        ],
      }).sort({ name: 1 });
    }

    if (facilities.length === 0 && state) {
      const stateKey = canonicalLocation(state);
      facilities = await Facility.find({
        ...baseFilter,
        $or: [
          { "address._stateKey": stateKey },
          { "address.state": { $regex: `^${escapeRegex(state.trim())}$`, $options: "i" } },
        ],
      }).sort({ name: 1 });
      if (facilities.length > 0) {
        return res.status(200).json({ success: true, count: facilities.length, facilities, fallback: "state" });
      }
    }

    return res.status(200).json({ success: true, count: facilities.length, facilities });
  } catch (error) {
    console.error("Get facilities error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve facilities" });
  }
};

export const getFacilityCities = async (req, res) => {
  try {
    const { state } = req.query;
    if (!state) {
      return res.status(400).json({ success: false, message: "State is required" });
    }

    const stateKey = canonicalLocation(state);
    const facilities = await Facility.find({
      isActive: true,
      $or: [
        { "address._stateKey": stateKey },
        { "address.state": { $regex: `^${escapeRegex(state.trim())}$`, $options: "i" } },
      ],
    }).select("address.city");

    const cities = Array.from(
      new Set(
        facilities
          .map((f) => f.address?.city)
          .filter((c) => c && c.trim())
      )
    ).sort();

    return res.status(200).json({ success: true, count: cities.length, cities });
  } catch (error) {
    console.error("Get facility cities error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve cities" });
  }
};

export const getFacilityById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid ID" });
    const facility = await Facility.findById(req.params.id);
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    return res.status(200).json({ success: true, facility });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve facility" });
  }
};

export const updateFacility = async (req, res) => {
  try {
    const { adminEmail, adminPassword, ...updateData } = req.body;
    if (updateData.address) {
      updateData.address = {
        ...updateData.address,
        _stateKey: canonicalLocation(updateData.address.state),
        _cityKey: canonicalLocation(updateData.address.city),
      };
    }
    const facility = await Facility.findByIdAndUpdate(req.params.id, updateData, { returnDocument: "after", runValidators: true });
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    return res.status(200).json({ success: true, message: "Facility updated", facility });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update facility" });
  }
};

export const deleteFacility = async (req, res) => {
  try {
    const facility = await Facility.findByIdAndUpdate(req.params.id, { isActive: false }, { returnDocument: "after" });
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    return res.status(200).json({ success: true, message: "Facility deactivated" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to deactivate facility" });
  }
};

// ==========================================
// FACILITY ADMIN FUNCTIONS
// ==========================================
export const getMyFacilityWorkers = async (req, res) => {
  try {
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const workers = await HealthcareWorker.find({ facility: admin.facility })
      .populate("user", "fullName email phone isActive isValidated")
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, count: workers.length, workers });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve workers" });
  }
};

export const getMyFacilityAppointments = async (req, res) => {
  try {
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const appointments = await Appointment.find({ facility: admin.facility })
      .populate("mother", "fullName phone email")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
      .populate("facility", "name")
      .sort({ scheduledAt: -1 });
    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve appointments" });
  }
};

export const createFacilityWorker = async (req, res) => {
  try {
    const { fullName, email, phone, password, professionalRole, specialty } = req.body;
    if (!fullName || !email || !password || !professionalRole) {
      return res.status(400).json({ success: false, message: "Required fields missing" });
    }

    const policyError = validatePassword(password, { email, fullName });
    if (policyError) return res.status(400).json({ success: false, message: policyError });

    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });

    const existingUser = await User.findOne({ email: email.trim().toLowerCase() });
    if (existingUser) return res.status(409).json({ success: false, message: "Email is already registered" });

    const passwordHash = await bcrypt.hash(password, 12);
    const newUser = await User.create({
      fullName, email: email.trim().toLowerCase(), phone, passwordHash,
      role: "HEALTH_WORKER", facility: admin.facility,
      isActive: false, isValidated: false,
    });
    const worker = await HealthcareWorker.create({
      user: newUser._id, facility: admin.facility, professionalRole,
      specialty: specialty ? specialty.trim() : undefined,
      isVerified: false,
    });
    return res.status(201).json({ success: true, message: "Worker onboarded. Pending validation.", worker });
  } catch (error) {
    console.error("Create facility worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to onboard worker" });
  }
};

export const validateFacilityWorker = async (req, res) => {
  try {
    const { id } = req.params;
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const worker = await HealthcareWorker.findOne({ _id: id, facility: admin.facility });
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });
    await User.findByIdAndUpdate(worker.user, { isValidated: true, isActive: true });
    await HealthcareWorker.findByIdAndUpdate(worker._id, { isVerified: true });
    return res.status(200).json({ success: true, message: "Worker validated and activated" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to validate worker" });
  }
};

export const deactivateFacilityWorker = async (req, res) => {
  try {
    const { id } = req.params;
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const worker = await HealthcareWorker.findOne({ _id: id, facility: admin.facility });
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });
    await User.findByIdAndUpdate(worker.user, { isActive: false });
    return res.status(200).json({ success: true, message: "Worker deactivated" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to deactivate worker" });
  }
};

export const updateFacilityWorker = async (req, res) => {
  try {
    const { id } = req.params;
    const { fullName, phone, professionalRole, specialty, isVerified, availabilityStatus, workingHours } = req.body;

    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });

    const worker = await HealthcareWorker.findOne({ _id: id, facility: admin.facility });
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });

    if (professionalRole !== undefined) {
      const validRoles = ["DOCTOR", "NURSE", "MIDWIFE", "OTHER"];
      if (!validRoles.includes(professionalRole)) {
        return res.status(400).json({ success: false, message: "Invalid professional role" });
      }
      worker.professionalRole = professionalRole;
    }

    if (specialty !== undefined) {
      worker.specialty = specialty ? specialty.trim() : undefined;
    }

    if (isVerified !== undefined) {
      worker.isVerified = !!isVerified;
    }

    if (availabilityStatus !== undefined) {
      if (!["AVAILABLE", "UNAVAILABLE"].includes(availabilityStatus)) {
        return res.status(400).json({ success: false, message: "Invalid availability status" });
      }
      worker.availabilityStatus = availabilityStatus;
    }

    if (workingHours !== undefined) {
      worker.workingHours = workingHours;
    }

    await worker.save();

    const userUpdates = {};
    if (fullName !== undefined && fullName.trim()) userUpdates.fullName = fullName.trim();
    if (phone !== undefined) userUpdates.phone = phone;
    if (Object.keys(userUpdates).length > 0) {
      await User.findByIdAndUpdate(worker.user, userUpdates);
    }

    const populated = await HealthcareWorker.findById(worker._id)
      .populate("user", "fullName email phone isActive isValidated")
      .populate("facility", "name address");

    return res.status(200).json({ success: true, message: "Worker updated successfully", worker: populated });
  } catch (error) {
    console.error("Update facility worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to update worker" });
  }
};

// ==========================================
// ASSIGN DOCTOR — assignment is final (auto-confirmed, no doctor approval)
// ==========================================
export const assignDoctorToAppointment = async (req, res) => {
  try {
    const { appointmentId, doctorId } = req.body;
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });

    const appointment = await Appointment.findOne({ _id: appointmentId, facility: admin.facility })
      .populate("mother", "fullName email").populate("facility", "name");
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });

    const worker = await HealthcareWorker.findOne({ _id: doctorId, facility: admin.facility })
      .populate("user", "fullName");
    if (!worker) return res.status(404).json({ success: false, message: "Doctor not found in this facility" });

    const availability = isDoctorAvailable(worker, appointment.scheduledAt);
    if (!availability.available) {
      return res.status(400).json({ success: false, message: `Cannot assign: ${availability.reason}` });
    }

    appointment.healthcareWorker = doctorId;
    appointment.status = "ACCEPTED"; // assignment is final — no doctor approval required
    await appointment.save();

    try {
      const existingConv = await Conversation.findOne({
        mother: appointment.mother._id,
        healthcareWorker: worker._id,
      });
      if (!existingConv) {
        await Conversation.create({
          mother: appointment.mother._id,
          healthcareWorker: worker._id,
          status: "ASSIGNED_DOCTOR",
        });
      } else {
        existingConv.status = "ASSIGNED_DOCTOR";
        await existingConv.save();
      }
    } catch (chatErr) {
      console.error("Chat room creation:", chatErr.message);
    }

    if (appointment.mother?.email) {
      try {
        const dateStr = new Date(appointment.scheduledAt).toLocaleDateString();
        const timeStr = new Date(appointment.scheduledAt).toLocaleTimeString([], { timeStyle: "short" });
        await sendAssignmentEmail(
          appointment.mother.email,
          appointment.mother.fullName,
          worker.user?.fullName || "Doctor",
          dateStr,
          timeStr,
          appointment.facility?.name || "MamaCare Clinic"
        );
      } catch (emailErr) {
        console.error("Email send:", emailErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Doctor assigned and appointment confirmed.",
      appointment,
    });
  } catch (error) {
    console.error("Assign doctor error:", error);
    return res.status(500).json({ success: false, message: "Unable to assign doctor" });
  }
};