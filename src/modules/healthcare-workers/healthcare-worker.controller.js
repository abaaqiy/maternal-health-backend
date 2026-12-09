import mongoose from "mongoose";
import HealthcareWorker from "./healthcare-worker.model.js";
import User from "../auth/user.model.js";
import Facility from "../facilities/facility.model.js";

// 1. Get all healthcare workers
export const getHealthcareWorkers = async (req, res) => {
  try {
    const workers = await HealthcareWorker.find()
      .populate("user", "fullName email phone")
      .populate("facility", "name address")
      .sort({ createdAt: -1 });

    return res.status(200).json({ success: true, count: workers.length, workers });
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
      .populate("user", "fullName email phone")
      .populate("facility", "name address");

    if (!worker) {
      return res.status(404).json({ success: false, message: "Healthcare worker not found" });
    }

    return res.status(200).json({ success: true, worker });
  } catch (error) {
    console.error("Get healthcare worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve healthcare worker" });
  }
};

// NEW: Get the logged-in doctor's own profile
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

// 3. Create a healthcare worker profile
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
      availabilityStatus: "AVAILABLE"
    });

    return res.status(201).json({ success: true, message: "Worker profile created", worker });
  } catch (error) {
    console.error("Create worker error:", error);
    return res.status(500).json({ success: false, message: "Unable to create worker profile" });
  }
};

// 4. Update healthcare worker (Admin)
export const updateHealthcareWorker = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });
    return res.status(200).json({ success: true, message: "Worker updated", worker });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update worker" });
  }
};

// 5. Update worker availability (Admin)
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

// 6. Update worker's OWN availability (Doctor)
export const updateMyAvailability = async (req, res) => {
  try {
    const { availabilityStatus } = req.body;
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) return res.status(404).json({ success: false, message: "Worker profile not found" });

    worker.availabilityStatus = availabilityStatus;
    await worker.save();

    return res.status(200).json({ success: true, message: "Your availability updated", worker });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update availability" });
  }
};

// 7. Verify worker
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

// 8. Get mothers for the worker
export const getMyMothers = async (req, res) => {
  try {
    const mothers = await User.find({ role: "MOTHER" })
      .select("fullName email phone")
      .sort({ fullName: 1 });

    return res.status(200).json({ success: true, count: mothers.length, mothers });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve mothers" });
  }
};

// 9. Delete worker
export const deleteHealthcareWorker = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findByIdAndDelete(req.params.id);
    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });
    return res.status(200).json({ success: true, message: "Worker deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to delete worker" });
  }
};

// NEW: Update working hours (Doctor)
export const updateWorkingHours = async (req, res) => {
  try {
    const { workingHours } = req.body;
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });

    if (!worker) return res.status(404).json({ success: false, message: "Worker not found" });

    worker.workingHours = workingHours;
    await worker.save();

    return res.status(200).json({ success: true, message: "Working hours updated", workingHours: worker.workingHours });
  } catch (error) {
    console.error("Update hours error:", error);
    return res.status(500).json({ success: false, message: "Unable to update working hours" });
  }
};