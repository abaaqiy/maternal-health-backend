import mongoose from "mongoose";
import HealthcareWorker from "./healthcare-worker.model.js";
import User from "../auth/user.model.js";
import Facility from "../facilities/facility.model.js";
import Appointment from "../appointments/appointment.model.js";
import Conversation from "../messaging/conversation.model.js";
import Message from "../messaging/message.model.js";

// 1. Get all healthcare workers (supports ?facility=ID for the booking flow)
export const getHealthcareWorkers = async (req, res) => {
  try {
    const filter = {};
    const facilityParam = req.query.facility || req.query.facilityId;
    if (facilityParam) {
      if (!mongoose.isValidObjectId(facilityParam)) {
        return res.status(400).json({ success: false, message: "Invalid facility ID" });
      }
      filter.facility = facilityParam;
    }

    const workers = await HealthcareWorker.find(filter)
      .select(
        "user facility specialty professionalRole availabilityStatus workingHours isVerified"
      )
      .populate("user", "fullName email phone isActive")
      .populate("facility", "name address city state")
      .sort({ createdAt: -1 });

    const activeWorkers = workers.filter((w) => w.user?.isActive !== false);

    return res.status(200).json({
      success: true,
      count: activeWorkers.length,
      workers: activeWorkers,
    });
  } catch (error) {
    console.error("Get healthcare workers error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve workers" });
  }
};

// 2. Get a single healthcare worker by ID
export const getHealthcareWorkerById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid worker ID" });
    }

    const worker = await HealthcareWorker.findById(req.params.id)
      .select(
        "user facility specialty professionalRole availabilityStatus workingHours isVerified"
      )
      .populate("user", "fullName email phone isActive")
      .populate("facility", "name address city state");

    if (!worker) {
      return res.status(404).json({ success: false, message: "Healthcare worker not found" });
    }

    return res.status(200).json({ success: true, worker });
  } catch (error) {
    console.error("Get healthcare worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve healthcare worker" });
  }
};

// 3. Get the logged-in doctor's own profile — includes workingHours
export const getMyProfile = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findOne({ user: req.user.userId })
      .populate("user", "fullName email phone")
      .populate("facility", "name address");

    if (!worker) return res.status(404).json({ success: false, message: "Profile not found" });

    return res.status(200).json({ success: true, worker });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve profile" });
  }
};

// 3b. Update the logged-in doctor's OWN profile
export const updateMyProfile = async (req, res) => {
  try {
    const { fullName, phone, specialty, availabilityStatus } = req.body || {};

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker profile not found" });
    }

    if (specialty !== undefined) {
      worker.specialty = specialty ? String(specialty).trim() : undefined;
    }

    if (availabilityStatus !== undefined) {
      if (!["AVAILABLE", "UNAVAILABLE"].includes(availabilityStatus)) {
        return res.status(400).json({ success: false, message: "Invalid availability status" });
      }
      worker.availabilityStatus = availabilityStatus;
    }

    await worker.save();

    if (fullName !== undefined || phone !== undefined) {
      const user = await User.findById(worker.user);
      if (user) {
        if (fullName !== undefined && fullName.trim()) user.fullName = fullName.trim();
        if (phone !== undefined) {
          const cleaned = String(phone).trim();
          user.phone = cleaned === "" ? undefined : cleaned;
        }
        await user.save();
      }
    }

    const populated = await HealthcareWorker.findById(worker._id)
      .populate("user", "fullName email phone isActive")
      .populate("facility", "name address");

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      worker: populated,
    });
  } catch (error) {
    console.error("Update my profile error:", error);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "This phone number is already in use." });
    }
    return res.status(500).json({ success: false, message: "Unable to update profile" });
  }
};

// 4. Create a healthcare worker profile (Platform Admin path)
export const createHealthcareWorker = async (req, res) => {
  try {
    const { userId, facilityId, professionalRole, specialty } = req.body;
    const role = professionalRole || specialty;

    if (!userId || !facilityId || !role) {
      return res.status(400).json({ success: false, message: "User ID, Facility ID, and Role are required" });
    }

    const user = await User.findOne({ _id: userId, role: "HEALTH_WORKER" });
    if (!user) return res.status(404).json({ success: false, message: "Valid Healthcare Worker user not found" });

    const facility = await Facility.findById(facilityId);
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });

    const existingWorker = await HealthcareWorker.findOne({ user: userId });
    if (existingWorker) return res.status(400).json({ success: false, message: "Profile already exists" });

    const worker = await HealthcareWorker.create({
      user: userId,
      facility: facilityId,
      professionalRole: role,
      isVerified: true,
      availabilityStatus: "AVAILABLE",
    });

    return res.status(201).json({ success: true, message: "Worker profile created", worker });
  } catch (error) {
    console.error("Create worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to create worker profile" });
  }
};

// 5. Update healthcare worker (Platform Admin)
export const updateHealthcareWorker = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid worker ID" });
    }

    const { facilityId, professionalRole, specialty, isVerified, availabilityStatus, fullName, phone } = req.body;

    const worker = await HealthcareWorker.findById(req.params.id);
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });

    if (facilityId !== undefined) {
      if (!mongoose.isValidObjectId(facilityId)) {
        return res.status(400).json({ success: false, message: "Invalid facility ID" });
      }
      const facility = await Facility.findById(facilityId);
      if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
      worker.facility = facilityId;
    }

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

    await worker.save();

    if (fullName !== undefined || phone !== undefined) {
      const user = await User.findById(worker.user);
      if (user) {
        if (fullName !== undefined && fullName.trim()) user.fullName = fullName.trim();
        if (phone !== undefined) user.phone = phone;
        await user.save();
      }
    }

    const populated = await HealthcareWorker.findById(worker._id)
      .populate("user", "fullName email phone")
      .populate("facility", "name address");

    return res.status(200).json({ success: true, message: "Worker updated", worker: populated });
  } catch (error) {
    console.error("Update worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to update worker" });
  }
};

// 6. Update worker availability (Platform Admin)
export const updateWorkerAvailability = async (req, res) => {
  try {
    const { availabilityStatus } = req.body;
    const worker = await HealthcareWorker.findById(req.params.id);
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });

    worker.availabilityStatus = availabilityStatus;
    await worker.save();

    return res.status(200).json({ success: true, message: "Availability updated", worker });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update availability" });
  }
};

// 7. Update worker's OWN availability (Doctor)
export const updateMyAvailability = async (req, res) => {
  try {
    const { availabilityStatus } = req.body;
    if (!["AVAILABLE", "UNAVAILABLE"].includes(availabilityStatus)) {
      return res.status(400).json({ success: false, message: "Invalid availability status" });
    }

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(404).json({ success: false, message: "Worker profile not found" });

    worker.availabilityStatus = availabilityStatus;
    await worker.save();

    return res.status(200).json({ success: true, message: "Your availability updated", worker });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update availability" });
  }
};

// 8. Verify worker (Platform Admin)
export const verifyHealthcareWorker = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findById(req.params.id);
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });

    worker.isVerified = true;
    await worker.save();

    return res.status(200).json({ success: true, message: "Worker verified", worker });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to verify worker" });
  }
};

// 9. Get mothers for the doctor (scoped to this doctor's appointments)
export const getMyMothers = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker profile not found" });
    }

    const motherIds = await Appointment.distinct("mother", {
      healthcareWorker: worker._id,
    });

    const mothers = await User.find({
      _id: { $in: motherIds },
      role: "MOTHER",
      isActive: true,
    })
      .select("fullName email phone facility")
      .sort({ fullName: 1 });

    return res.status(200).json({ success: true, count: mothers.length, mothers });
  } catch (error) {
    console.error("Get my mothers error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve mothers" });
  }
};

// 10. Delete worker (Platform Admin) — with cascade cleanup
export const deleteHealthcareWorker = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid worker ID" });
    }

    const worker = await HealthcareWorker.findById(req.params.id);
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });

    const conversationIds = await Conversation.find({
      healthcareWorker: worker._id,
    }).distinct("_id");

    if (conversationIds.length > 0) {
      await Message.deleteMany({ conversation: { $in: conversationIds } });
      await Conversation.deleteMany({ _id: { $in: conversationIds } });
    }

    await Appointment.deleteMany({ healthcareWorker: worker._id });
    await User.findByIdAndDelete(worker.user).catch(() => {});
    await HealthcareWorker.findByIdAndDelete(worker._id);

    return res.status(200).json({ success: true, message: "Worker and associated account removed" });
  } catch (error) {
    console.error("Delete worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to delete worker" });
  }
};

// Helper: validate working hours
const validateWorkingHours = (workingHours) => {
  if (!workingHours || typeof workingHours !== "object") {
    return "workingHours must be an object";
  }
  const validDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

  for (const day of validDays) {
    const entry = workingHours[day];
    if (!entry) continue;
    if (!entry.isAvailable) continue;

    if (!entry.start || !timeRegex.test(entry.start)) {
      return `${day}: start must be a valid HH:MM time`;
    }
    if (!entry.end || !timeRegex.test(entry.end)) {
      return `${day}: end must be a valid HH:MM time`;
    }
    if (entry.start >= entry.end) {
      return `${day}: end time must be after start time`;
    }
  }
  return null;
};

// 11. Update working hours (Doctor)
export const updateWorkingHours = async (req, res) => {
  try {
    const { workingHours } = req.body;

    const validationError = validateWorkingHours(workingHours);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found" });
    }

    const validDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    const cleanSchedule = {};
    for (const day of validDays) {
      const entry = workingHours[day];
      if (!entry) continue;
      cleanSchedule[day] = {
        start: entry.start,
        end: entry.end,
        isAvailable: !!entry.isAvailable,
      };
    }

    worker.workingHours = cleanSchedule;
    await worker.save();

    return res.status(200).json({
      success: true,
      message: "Working hours updated",
      workingHours: worker.workingHours,
    });
  } catch (error) {
    console.error("Update hours error:", error);
    return res.status(500).json({ success: false, message: "Unable to update working hours" });
  }
};