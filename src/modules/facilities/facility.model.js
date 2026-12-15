import mongoose from "mongoose";

const facilitySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    facilityType: {
      type: String,
      enum: ["HOSPITAL", "CLINIC", "MATERNITY_HOME"],
      required: true,
    },
    address: {
      city: { type: String, trim: true, required: true },
      lga: { type: String, trim: true },
      state: { type: String, trim: true, required: true },
      // Canonicalized keys for reliable location matching
      _stateKey: { type: String, index: true },
      _cityKey: { type: String, index: true },
    },
    phone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Facility", facilitySchema);