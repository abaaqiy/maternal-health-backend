import User from "../auth/user.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Appointment from "../appointments/appointment.model.js";
import Facility from "./facility.model.js";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

// ==========================================
// PLATFORM ADMIN FUNCTIONS (Original)
// ==========================================

// 1. Create a facility
export const createFacility = async (req, res) => {
  try {
    const { name, facilityType, address, phone, email } = req.body;
    
    if (!name || !facilityType || !address || !phone) {
      return res.status(400).json({ success: false, message: "Required fields missing" });
    }

    const facility = await Facility.create({
      name,
      facilityType,
      address,
      phone,
      email,
      createdBy: req.user.userId,
      isActive: true
    });

    return res.status(201).json({ success: true, message: "Facility created successfully", facility });
  } catch (error) {
    console.error("Create facility error:", error);
    return res.status(500).json({ success: false, message: "Unable to create facility" });
  }
};

// 2. Get all facilities (Public / Signup dropdown)
export const getFacilities = async (req, res) => {
  try {
    const filter = { isActive: true };
    
    // Optional location filtering
    if (req.query.state) filter["address.state"] = req.query.state;
    if (req.query.city) filter["address.city"] = req.query.city;

    const facilities = await Facility.find(filter).sort({ name: 1 });
    return res.status(200).json({ success: true, count: facilities.length, facilities });
  } catch (error) {
    console.error("Get facilities error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve facilities" });
  }
};

// 3. Get facility by ID
export const getFacilityById = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid facility ID" });
    }
    const facility = await Facility.findById(req.params.id);
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    
    return res.status(200).json({ success: true, facility });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve facility" });
  }
};

// 4. Update facility
export const updateFacility = async (req, res) => {
  try {
    const facility = await Facility.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    
    return res.status(200).json({ success: true, message: "Facility updated", facility });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update facility" });
  }
};

// 5. Delete facility
export const deleteFacility = async (req, res) => {
  try {
    // Soft delete (deactivate) instead of removing
    const facility = await Facility.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    
    return res.status(200).json({ success: true, message: "Facility deactivated" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to deactivate facility" });
  }
};


// ==========================================
// FACILITY ADMIN FUNCTIONS (New)
// ==========================================

// 6. Get Workers for THIS facility
export const getMyFacilityWorkers = async (req, res) => {
  try {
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

// 7. Get Appointments for THIS facility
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

// 8. Create a Worker (Onboard)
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

    const existingUser = await User.findOne({ email: email.trim().toLowerCase() });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const newUser = await User.create({
      fullName,
      email: email.trim().toLowerCase(),
      phone,
      passwordHash,
      role: "HEALTH_WORKER",
      facility: admin.facility,
      isActive: true,
    });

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

// 9. Deactivate a Worker
export const deactivateFacilityWorker = async (req, res) => {
  try {
    const { id } = req.params;

    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) {
      return res.status(403).json({ success: false, message: "No facility assigned to this admin" });
    }

    const worker = await HealthcareWorker.findOne({ _id: id, facility: admin.facility });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Worker not found in your facility" });
    }

    const user = await User.findByIdAndUpdate(worker.user, { isActive: false }, { new: true });

    return res.status(200).json({ success: true, message: "Worker deactivated successfully", user });
  } catch (error) {
    console.error("Deactivate facility worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to deactivate worker" });
  }
};
export default router;