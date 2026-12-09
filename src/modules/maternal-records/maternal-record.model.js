import mongoose from "mongoose";

const maternalRecordSchema = new mongoose.Schema({
  mother: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  healthcareWorker: { type: mongoose.Schema.Types.ObjectId, ref: "HealthcareWorker", required: true },
  appointment: { type: mongoose.Schema.Types.ObjectId, ref: "Appointment" },
  bloodPressure: { type: String },
  weight: { type: Number },
  temperature: { type: Number },
  fetalHeartRate: { type: Number },
  gestationalAge: { type: String },
  clinicalNotes: { type: String },
  nextVisitDate: { type: Date }
}, { timestamps: true });

export default mongoose.model("MaternalRecord", maternalRecordSchema);