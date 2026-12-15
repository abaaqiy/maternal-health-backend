import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "./user.model.js";
import Facility from "../facilities/facility.model.js";


// At the top of auth.controller.js, add:
const canonicalLocation = (value) => {
  if (!value) return '';
  const v = String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases = { fctabuja: 'fct', abuja: 'fct', federalcapitalterritory: 'fct' };
  return aliases[v] || v;
};

// ==========================================
// 1. USER REGISTRATION (Patients only)
// ==========================================
export const registerUser = async (req, res) => {
  try {
    const { fullName, email, phone, password, role, state, city } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ success: false, message: "Please provide all required fields" });
    }

    // Workers are onboarded by their facility — block self-registration
    if (role === "HEALTH_WORKER") {
      return res.status(403).json({
        success: false,
        message: "Healthcare workers must be onboarded by their facility. Please contact your clinic administrator.",
      });
    }

    // Patients: state and city are required now (facility is optional)
    if (!state || !city) {
      return res.status(400).json({
        success: false,
        message: "Please provide your state and city of residence.",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 12);

   const user = await User.create({
  fullName,
  email: normalizedEmail,
  phone,
  passwordHash,
  role: "MOTHER",
  state: state.trim(),
  city: city.trim(),
  _stateKey: canonicalLocation(state),   // <-- canonical, for matching
  _cityKey: canonicalLocation(city),
  isActive: true,
  isValidated: true,
});

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        state: user.state,
        city: user.city,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);
    return res.status(500).json({ success: false, message: "Server error during registration" });
  }
};

// ==========================================
// 2. USER LOGIN
// ==========================================
export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");
    if (!user) return res.status(401).json({ success: false, message: "Invalid email or password" });
    if (!user.isActive) return res.status(403).json({ success: false, message: "Your account has been deactivated." });
    if (user.role === "HEALTH_WORKER" && !user.isValidated) {
      return res.status(403).json({ success: false, message: "Your account is pending validation by your facility." });
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) return res.status(401).json({ success: false, message: "Invalid email or password" });

    const token = jwt.sign(
      { userId: user._id.toString(), role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
    );

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        facility: user.facility,
        state: user.state,
        city: user.city,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ success: false, message: "Server error during login" });
  }
};

// ==========================================
// 3. GET CURRENT USER
// ==========================================
export const getCurrentUser = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (!user.isActive) return res.status(403).json({ success: false, message: "Your account is inactive" });

    return res.status(200).json({
      success: true,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        facility: user.facility,
        state: user.state,
        city: user.city,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error retrieving user" });
  }
};

// ==========================================
// 4. GET ALL MOTHERS (Platform Admin)
// ==========================================
export const getAllMothers = async (req, res) => {
  try {
    const mothers = await User.find({ role: "MOTHER" }).select("-passwordHash").sort({ createdAt: -1 });

    const formattedMothers = await Promise.all(
      mothers.map(async (mother) => {
        let facilityInfo = null;
        if (mother.facility) {
          facilityInfo = await Facility.findById(mother.facility).select("name");
        }
        return { ...mother._doc, facility: facilityInfo };
      })
    );

    return res.status(200).json({ success: true, count: formattedMothers.length, mothers: formattedMothers });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to fetch mothers" });
  }
};

// ==========================================
// 5. ASSIGN MOTHER TO FACILITY (Platform Admin)
// ==========================================
export const assignMotherToFacility = async (req, res) => {
  try {
    const { facilityId } = req.body;
    if (!mongoose.isValidObjectId(facilityId)) {
      return res.status(400).json({ success: false, message: "Invalid facility ID" });
    }

    const mother = await User.findOneAndUpdate(
      { _id: req.params.id, role: "MOTHER" },
      { facility: facilityId },
      { returnDocument: 'after' }
    );
    if (!mother) return res.status(404).json({ success: false, message: "Mother not found" });

    const facility = await Facility.findById(facilityId).select("name");
    return res.status(200).json({ success: true, message: "Mother assigned successfully", mother: { ...mother._doc, facility } });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to assign mother" });
  }
};

// ==========================================
// 6. DELETE MOTHER (Platform Admin)
// ==========================================
export const deleteMother = async (req, res) => {
  try {
    const mother = await User.findOneAndDelete({ _id: req.params.id, role: "MOTHER" });
    if (!mother) return res.status(404).json({ success: false, message: "Mother not found" });
    return res.status(200).json({ success: true, message: "Mother deleted successfully" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to delete mother" });
  }
};

// ==========================================
// 7. UPDATE USER PROFILE
// ==========================================
export const updateUserProfile = async (req, res) => {
  try {
    const { fullName, phone, state, city } = req.body;
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    if (fullName) user.fullName = fullName;
    if (phone) user.phone = phone;
    if (state !== undefined) user.state = state;
    if (city !== undefined) user.city = city;

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        facility: user.facility,
        state: user.state,
        city: user.city,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update profile" });
  }

if (state !== undefined) {
  user.state = state;
  user._stateKey = canonicalLocation(state);
}
if (city !== undefined) {
  user.city = city;
  user._cityKey = canonicalLocation(city);
}
};