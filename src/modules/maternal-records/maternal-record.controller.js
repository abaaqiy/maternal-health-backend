import MaternalRecord from "./maternal-record.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Appointment from "../appointments/appointment.model.js";

// 1. Doctor creates a record — FIXED: ownership check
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
      nextVisitDate,
    } = req.body;

    if (!motherId) {
      return res.status(400).json({ success: false, message: "motherId is required" });
    }

    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Doctor profile not found" });
    }

    // 🔴 Ownership check: this doctor must have a prior appointment with this mother
    const relationship = await Appointment.exists({
      mother: motherId,
      healthcareWorker: worker._id,
    });
    if (!relationship) {
      return res.status(403).json({
        success: false,
        message: "You can only create records for your own patients",
      });
    }

    // If appointmentId supplied, it must belong to this doctor + mother pair
    if (appointmentId) {
      const apt = await Appointment.findOne({
        _id: appointmentId,
        mother: motherId,
        healthcareWorker: worker._id,
      });
      if (!apt) {
        return res.status(404).json({
          success: false,
          message: "Appointment not found for this patient",
        });
      }
    }

    const record = await MaternalRecord.create({
      mother: motherId,
      healthcareWorker: worker._id,
      appointment: appointmentId,
      bloodPressure,
      weight,
      temperature,
      fetalHeartRate,
      gestationalAge,
      clinicalNotes,
      nextVisitDate,
    });

    return res.status(201).json({ success: true, message: "Record created", record });
  } catch (error) {
    console.error("Create record error:", error);
    return res.status(500).json({ success: false, message: "Failed to create record" });
  }
};

// 2. Patient views their own records
export const getMyRecords = async (req, res) => {
  try {
    const records = await MaternalRecord.find({ mother: req.user.userId })
      .populate({ path: "healthcareWorker", populate: { path: "user", select: "fullName" } })
      .sort({ createdAt: -1 });

    return res.status(200).json({ success: true, count: records.length, records });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch records" });
  }
};

// 3. Doctor views records they created
export const getWorkerRecords = async (req, res) => {
  try {
    const worker = await HealthcareWorker.findOne({ user: req.user.userId });
    if (!worker) {
      return res.status(404).json({ success: false, message: "Doctor profile not found" });
    }

    const records = await MaternalRecord.find({ healthcareWorker: worker._id })
      .populate("mother", "fullName email phone")
      .sort({ createdAt: -1 });

    return res.status(200).json({ success: true, count: records.length, records });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Failed to fetch records" });
  }
};