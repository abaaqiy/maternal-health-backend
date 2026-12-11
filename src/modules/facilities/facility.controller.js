import User from "../auth/user.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Appointment from "../appointments/appointment.model.js";
import Facility from "./facility.model.js";
import bcrypt from "bcryptjs";

// 1. Get Workers for THIS facility
export const getMyFacilityWorkers = async (req, res) => {
  try {
    // Find the Facility Admin's profile to get their facility ID
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) {
      return res.status(403).json({ success: false, message: "No facility assigned to this admin" });
    }

    const workers = await HealthcareWorker.find({ facility: admin.facility })
      .populate("user", "fullName email phone isActive")
      .sort({ createdAt: -1 });

    return res.status(200).json({ success: true, count: workers.length, workers });
  } catch (error) {
    console.error("Get facility workers error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve workers" });
  }
};

// 2. Get Appointments for THIS facility
export const getMyFacilityAppointments = async (req, res) => {
  try {
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) {
      return res.status(403).json({ success: false, message: "No facility assigned to this admin" });
    }

    const appointments = await Appointment.find({ facility: admin.facility })
      .populate("mother", "fullName phone")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
      .sort({ scheduledAt: -1 });

    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) {
    console.error("Get facility appointments error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve appointments" });
  }
};

// 3. Create a Worker (Onboard)
export const createFacilityWorker = async (req, res) => {
  try {
    const { fullName, email, phone, password, professionalRole } = req.body;

    if (!fullName || !email || !password || !professionalRole) {
      return res.status(400).json({ success: false, message: "Required fields missing" });
    }

    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) {
      return res.status(403).json({ success: false, message: "No facility assigned to this admin" });
    }

    // 1. Check if email exists
    const existingUser = await User.findOne({ email: email.trim().toLowerCase() });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    // 2. Hash password
    const passwordHash = await bcrypt.hash(password, 12);

    // 3. Create User
    const newUser = await User.create({
      fullName,
      email: email.trim().toLowerCase(),
      phone,
      passwordHash,
      role: "HEALTH_WORKER",
      facility: admin.facility,
      isActive: true,
    });

    // 4. Create HealthcareWorker Profile
    const worker = await HealthcareWorker.create({
      user: newUser._id,
      facility: admin.facility,
      professionalRole,
      isVerified: true,
      availabilityStatus: "AVAILABLE",
    });

    return res.status(201).json({ success: true, message: "Worker onboarded successfully", worker });
  } catch (error) {
    console.error("Create facility worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to onboard worker" });
  }
};

// 4. Deactivate a Worker
export const deactivateFacilityWorker = async (req, res) => {
  try {
    const { id } = req.params;

    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) {
      return res.status(403).json({ success: false, message: "No facility assigned to this admin" });
    }

    // Find the worker profile to ensure they belong to this facility
    const worker = await HealthcareWorker.findOne({ _id: id, facility: admin.facility });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found in your facility" });
    }

    // Deactivate the User account
    const user = await User.findByIdAndUpdate(worker.user, { isActive: false }, { new: true });

    return res.status(200).json({ success: true, message: "Worker deactivated successfully", user });
  } catch (error) {
    console.error("Deactivate facility worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to deactivate worker" });
  }
};