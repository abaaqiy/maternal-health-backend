import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "./user.model.js";
import Facility from "../facilities/facility.model.js";

// ==========================================
// 1. USER REGISTRATION (Patients Only)
// ==========================================
export const registerUser = async (req, res) => {
  try {
    const { fullName, email, phone, password, role, facilityId, state, city } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ success: false, message: "Please provide all required fields" });
    }

    // Block independent worker registration
    if (role === "HEALTH_WORKER") {
      return res.status(403).json({ 
        success: false, 
        message: "Healthcare workers must be onboarded by their facility. Please contact your clinic administrator." 
      });
    }

    if (role === "MOTHER" && !facilityId) {
      return res.status(400).json({ success: false, message: "Mothers must be registered under a specific healthcare facility" });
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
      role: "MOTHER", // Only mothers can self-register
      facility: facilityId,
      state: state || "",
      city: city || "",
      isActive: true,
      isValidated: true, // Patients do not need clinical validation
    });

    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      user: { id: user._id, fullName: user.fullName, email: user.email, role: user.role, facility: user.facility },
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

    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

    // --- VALIDATION CHECKS ---
    if (!user.isActive) {
      return res.status(403).json({ success: false, message: "Your account has been deactivated." });
    }

    if (user.role === "HEALTH_WORKER" && !user.isValidated) {
      return res.status(403).json({ success: false, message: "Your account is pending validation by your facility. Please contact your clinic admin." });
    }
    // -------------------------

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return res.status(401).json({ success: false, message: "Invalid email or password" });
    }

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
        id: user._id, fullName: user.fullName, email: user.email, phone: user.phone,
        role: user.role, facility: user.facility, state: user.state, city: user.city
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error retrieving user" });
  }
};

// ... [Keep the rest of your auth.controller.js: getAllMothers, assignMotherToFacility, deleteMother, updateUserProfile] ...