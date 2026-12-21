import mongoose from "mongoose";
import MaternalRecord from "./maternal-record.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import User from "../auth/user.model.js";
import Appointment from "../appointments/appointment.model.js";

// ==========================================
// 1. CREATE RECORD (Doctor / Health Worker)
// POST /api/v1/maternal-records
// ==========================================
export const createRecord = async (req, res) => {
  try {
    const {
      motherId,
      appointmentId,
      bloodPressure,
      weight,
      temperature,
      fetalHeartRate,
      gestationalAge,
      clinicalNotes,
      notes,
      nextVisitDate,
    } = req.body || {};

    const userId = req.user?.userId || req.user?.id;

    if (!motherId || !mongoose.isValidObjectId(motherId)) {
      return res.status(400).json({ success: false, message: "Valid patient ID is required" });
    }

    const mother = await User.findOne({ _id: motherId, role: "MOTHER" });
    if (!mother) {
      return res.status(404).json({ success: false, message: "Patient not found" });
    }

    let worker = null;
    if (req.user?.role === "HEALTH_WORKER") {
      worker = await HealthcareWorker.findOne({ user: userId });
    }

    const record = await MaternalRecord.create({
      mother: motherId,
      healthcareWorker: worker?._id || undefined,
      appointment: appointmentId || undefined,
      bloodPressure: bloodPressure || undefined,
      weight: weight !== undefined && weight !== "" ? Number(weight) : undefined,
      temperature: temperature !== undefined && temperature !== "" ? Number(temperature) : undefined,
      fetalHeartRate:
        fetalHeartRate !== undefined && fetalHeartRate !== ""
          ? Number(fetalHeartRate)
          : undefined,
      gestationalAge: gestationalAge || undefined,
      clinicalNotes: clinicalNotes || notes || undefined,
      nextVisitDate: nextVisitDate ? new Date(nextVisitDate) : undefined,
      recordedBy: userId,
    });

    const populated = await MaternalRecord.findById(record._id)
      .populate("mother", "fullName email phone")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } });

    return res.status(201).json({
      success: true,
      message: "Medical record saved",
      record: populated,
    });
  } catch (error) {
    console.error("[createRecord] ERROR:", error);
    if (error.name === "ValidationError") {
      const details = Object.values(error.errors || {})
        .map((e) => e.message)
        .join("; ");
      return res.status(400).json({ success: false, message: details });
    }
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to save record",
    });
  }
};

// ==========================================
// 2. GET MY RECORDS (Patient)
// GET /api/v1/maternal-records/my-records
// ==========================================
export const getMyRecords = async (req, res) => {
  try {
    const userId = req.user?.userId || req.user?.id;

    const records = await MaternalRecord.find({ mother: userId })
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName" },
      })
      .sort({ createdAt: -1, date: -1 });

    return res.status(200).json({
      success: true,
      count: records.length,
      records,
    });
  } catch (error) {
    console.error("[getMyRecords] ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve records" });
  }
};

// ==========================================
// 3. GET RECORDS FOR WORKER'S PATIENTS (Doctor)
// GET /api/v1/maternal-records/worker-records
// ==========================================
export const getWorkerRecords = async (req, res) => {
  try {
    const userId = req.user?.userId || req.user?.id;

    const worker = await HealthcareWorker.findOne({ user: userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Healthcare worker profile not found" });
    }

    const records = await MaternalRecord.find({ healthcareWorker: worker._id })
      .populate("mother", "fullName email phone")
      .sort({ createdAt: -1, date: -1 });

    return res.status(200).json({
      success: true,
      count: records.length,
      records,
    });
  } catch (error) {
    console.error("[getWorkerRecords] ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve worker records" });
  }
};

// ==========================================
// 4. GET RECORDS FOR A SPECIFIC PATIENT (Doctor/Admin)
// GET /api/v1/maternal-records/mother/:motherId
// ==========================================
export const getRecordsByMother = async (req, res) => {
  try {
    const { motherId } = req.params;
    if (!mongoose.isValidObjectId(motherId)) {
      return res.status(400).json({ success: false, message: "Invalid patient ID" });
    }

    const records = await MaternalRecord.find({ mother: motherId })
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName" },
      })
      .sort({ createdAt: -1, date: -1 });

    return res.status(200).json({
      success: true,
      count: records.length,
      records,
    });
  } catch (error) {
    console.error("[getRecordsByMother] ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve records" });
  }
};

// ==========================================
// 5. GET SINGLE RECORD
// GET /api/v1/maternal-records/:id
// ==========================================
export const getRecordById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid record ID" });
    }

    const record = await MaternalRecord.findById(id)
      .populate("mother", "fullName email phone")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName" },
      });

    if (!record) {
      return res.status(404).json({ success: false, message: "Record not found" });
    }

    return res.status(200).json({ success: true, record });
  } catch (error) {
    console.error("[getRecordById] ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve record" });
  }
};

// ==========================================
// 6. UPDATE RECORD (Doctor)
// PATCH /api/v1/maternal-records/:id
// ==========================================
export const updateRecord = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid record ID" });
    }

    const record = await MaternalRecord.findById(id);
    if (!record) {
      return res.status(404).json({ success: false, message: "Record not found" });
    }

    const {
      bloodPressure,
      weight,
      temperature,
      fetalHeartRate,
      gestationalAge,
      clinicalNotes,
      notes,
      nextVisitDate,
    } = req.body || {};

    if (bloodPressure !== undefined) record.bloodPressure = bloodPressure;
    if (weight !== undefined) record.weight = weight === "" ? undefined : Number(weight);
    if (temperature !== undefined) record.temperature = temperature === "" ? undefined : Number(temperature);
    if (fetalHeartRate !== undefined) {
      record.fetalHeartRate = fetalHeartRate === "" ? undefined : Number(fetalHeartRate);
    }
    if (gestationalAge !== undefined) record.gestationalAge = gestationalAge;
    if (clinicalNotes !== undefined || notes !== undefined) {
      record.clinicalNotes = clinicalNotes ?? notes;
    }
    if (nextVisitDate !== undefined) {
      record.nextVisitDate = nextVisitDate ? new Date(nextVisitDate) : undefined;
    }

    await record.save();

    const populated = await MaternalRecord.findById(record._id)
      .populate("mother", "fullName email phone")
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } });

    return res.status(200).json({
      success: true,
      message: "Record updated",
      record: populated,
    });
  } catch (error) {
    console.error("[updateRecord] ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to update record",
    });
  }
};