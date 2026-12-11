import User from "../auth/user.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Appointment from "../appointments/appointment.model.js";
import Facility from "./facility.model.js";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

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
      return res.status(400).json({ success: false, message: "Admin email and password are required to create a facility." });
    }

    const existingUser = await User.findOne({ email: adminEmail.trim().toLowerCase() });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "This admin email is already registered." });
    }

    const facility = await Facility.create({ 
      name, facilityType, address, phone, email, 
      createdBy: req.user.userId, 
      isActive: true 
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

    return res.status(201).json({ 
      success: true, 
      message: "Facility and Facility Admin created successfully", 
      facility,
      adminUser 
    });
  } catch (error) {
    console.error("Create facility error:", error);
    return res.status(500).json({ success: false, message: "Unable to create facility" });
  }
};

export const getFacilities = async (req, res) => {
  try {
    const filter = { isActive: true };
    if (req.query.state) filter["address.state"] = req.query.state;
    if (req.query.city) filter["address.city"] = req.query.city;
    
    const facilities = await Facility.find(filter).sort({ name: 1 });
    return res.status(200).json({ success: true, count: facilities.length, facilities });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to retrieve facilities" });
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
    
    // FIXED: new: true changed to returnDocument: 'after'
    const facility = await Facility.findByIdAndUpdate(
      req.params.id, 
      updateData, 
      { returnDocument: 'after', runValidators: true }
    );
    
    if (!facility) return res.status(404).json({ success: false, message: "Facility not found" });
    return res.status(200).json({ success: true, message: "Facility updated", facility });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update facility" });
  }
};

export const deleteFacility = async (req, res) => {
  try {
    // FIXED: new: true changed to returnDocument: 'after'
    const facility = await Facility.findByIdAndUpdate(
      req.params.id, 
      { isActive: false }, 
      { returnDocument: 'after' }
    );
    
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
    const workers = await HealthcareWorker.find({ facility: admin.facility }).populate("user", "fullName email phone isActive isValidated").sort({ createdAt: -1 });
    return res.status(200).json({ success: true, count: workers.length, workers });
  } catch (error) { return res.status(500).json({ success: false, message: "Unable to retrieve workers" }); }
};

export const getMyFacilityAppointments = async (req, res) => {
  try {
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const appointments = await Appointment.find({ facility: admin.facility })
      .populate("mother", "fullName phone")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
      .sort({ scheduledAt: -1 });
    return res.status(200).json({ success: true, count: appointments.length, appointments });
  } catch (error) { return res.status(500).json({ success: false, message: "Unable to retrieve appointments" }); }
};

export const createFacilityWorker = async (req, res) => {
  try {
    const { fullName, email, phone, password, professionalRole } = req.body;
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const existingUser = await User.findOne({ email: email.trim().toLowerCase() });
    if (existingUser) return res.status(409).json({ success: false, message: "Email is already registered" });
    const passwordHash = await bcrypt.hash(password, 12);
    const newUser = await User.create({ fullName, email: email.trim().toLowerCase(), phone, passwordHash, role: "HEALTH_WORKER", facility: admin.facility, isActive: false, isValidated: false });
    const worker = await HealthcareWorker.create({ user: newUser._id, facility: admin.facility, professionalRole, isVerified: false });
    return res.status(201).json({ success: true, message: "Worker onboarded. Pending validation.", worker });
  } catch (error) { return res.status(500).json({ success: false, message: "Unable to onboard worker" }); }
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
  } catch (error) { return res.status(500).json({ success: false, message: "Unable to validate worker" }); }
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
  } catch (error) { return res.status(500).json({ success: false, message: "Unable to deactivate worker" }); }
};

export const assignDoctorToAppointment = async (req, res) => {
  try {
    const { appointmentId, doctorId } = req.body;
    const admin = await User.findById(req.user.userId);
    if (!admin || !admin.facility) return res.status(403).json({ success: false, message: "No facility assigned" });
    const appointment = await Appointment.findOne({ _id: appointmentId, facility: admin.facility });
    if (!appointment) return res.status(404).json({ success: false, message: "Appointment not found" });
    const worker = await HealthcareWorker.findOne({ _id: doctorId, facility: admin.facility });
    if (!worker) return res.status(404).json({ success: false, message: "Doctor not found in this facility" });
    appointment.healthcareWorker = doctorId;
    appointment.status = "ASSIGNED";
    await appointment.save();
    return res.status(200).json({ success: true, message: "Doctor assigned successfully", appointment });
  } catch (error) { return res.status(500).json({ success: false, message: "Unable to assign doctor" }); }
};