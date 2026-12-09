import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "./user.model.js";
import Facility from "../facilities/facility.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";

// ==========================================
// 1. USER REGISTRATION
// ==========================================
export const registerUser = async (req, res) => {
  // We may need to roll back on partial failure, so track whether User was created
  let createdUser = null;

  try {
    const { fullName, email, phone, password, role, facilityId, professionalRole } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required fields",
      });
    }

    const effectiveRole = role || "MOTHER";

    if (effectiveRole !== "MOTHER" && effectiveRole !== "HEALTH_WORKER") {
      return res.status(403).json({
        success: false,
        message: "Invalid or unauthorized registration role",
      });
    }

    // Mothers must always have a facility. Workers may have one (auto-onboard) or not (admin onboards later).
    if (effectiveRole === "MOTHER" && !facilityId) {
      return res.status(400).json({
        success: false,
        message: "Mothers must be registered under a specific healthcare facility",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters",
      });
    }

    // Validate facility if provided
    let validatedFacility = null;
    if (facilityId) {
      if (!mongoose.isValidObjectId(facilityId)) {
        return res.status(400).json({ success: false, message: "Invalid facility ID" });
      }
      validatedFacility = await Facility.findOne({ _id: facilityId, isActive: true });
      if (!validatedFacility) {
        return res.status(404).json({
          success: false,
          message: "Selected facility not found or inactive",
        });
      }
    }

    // For health workers auto-onboarding, require a valid professionalRole
    if (effectiveRole === "HEALTH_WORKER" && facilityId) {
      const validRoles = ["DOCTOR", "NURSE", "MIDWIFE", "OTHER"];
      if (!professionalRole || !validRoles.includes(professionalRole)) {
        return res.status(400).json({
          success: false,
          message: `professionalRole is required when a facility is selected. Must be one of: ${validRoles.join(", ")}`,
        });
      }
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    // 1. Create the User
    createdUser = await User.create({
      fullName,
      email: normalizedEmail,
      phone,
      passwordHash,
      role: effectiveRole,
      facility: validatedFacility ? validatedFacility._id : undefined,
    });

    // 2. If worker supplied a facility, auto-create their HealthcareWorker profile
    let workerProfile = null;
    if (effectiveRole === "HEALTH_WORKER" && validatedFacility) {
      try {
        workerProfile = await HealthcareWorker.create({
          user: createdUser._id,
          facility: validatedFacility._id,
          professionalRole: professionalRole,
          isVerified: true,
          availabilityStatus: "AVAILABLE",
        });
      } catch (workerErr) {
        // Rollback: don't leave a HEALTH_WORKER user without a profile
        console.error("Worker profile creation failed, rolling back user:", workerErr);
        await User.findByIdAndDelete(createdUser._id).catch(() => {});
        createdUser = null;
        return res.status(500).json({
          success: false,
          message: "Failed to create healthcare worker profile. Please try again or contact support.",
        });
      }
    }

    return res.status(201).json({
      success: true,
      message:
        effectiveRole === "HEALTH_WORKER" && workerProfile
          ? "Healthcare worker registered and onboarded successfully"
          : "User registered successfully",
      user: {
        id: createdUser._id,
        fullName: createdUser.fullName,
        email: createdUser.email,
        phone: createdUser.phone,
        role: createdUser.role,
        facility: validatedFacility
          ? { _id: validatedFacility._id, name: validatedFacility.name }
          : createdUser.facility,
      },
      worker: workerProfile,
    });
  } catch (error) {
    console.error("Registration error:", error);
    // Best-effort rollback if we got far enough
    if (createdUser) {
      await User.findByIdAndDelete(createdUser._id).catch(() => {});
    }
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
    if (!user.isActive) return res.status(403).json({ success: false, message: "Your account is inactive" });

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
      message: "User profile retrieved successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        facility: user.facility,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
      },
    });
  } catch (error) {
    console.error("Get current user error:", error);
    return res.status(500).json({ success: false, message: "Server error retrieving user profile" });
  }
};

// ==========================================
// 4. GET ALL MOTHERS (Admin Only)
// ==========================================
export const getAllMothers = async (req, res) => {
  try {
    const mothers = await User.find({ role: "MOTHER" })
      .select("-passwordHash")
      .sort({ createdAt: -1 });

    const formattedMothers = await Promise.all(
      mothers.map(async (mother) => {
        let facilityInfo = null;
        if (mother.facility) {
          facilityInfo = await Facility.findById(mother.facility).select("name");
        }
        return { ...mother._doc, facility: facilityInfo };
      })
    );

    return res.status(200).json({
      success: true,
      count: formattedMothers.length,
      mothers: formattedMothers,
    });
  } catch (error) {
    console.error("Get all mothers error:", error);
    return res.status(500).json({ success: false, message: "Unable to fetch mothers" });
  }
};

// ==========================================
// 5. ASSIGN MOTHER TO FACILITY (Admin Only)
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
      { new: true }
    );
    if (!mother) return res.status(404).json({ success: false, message: "Mother not found" });

    const facility = await Facility.findById(facilityId).select("name");
    return res.status(200).json({
      success: true,
      message: "Mother assigned successfully",
      mother: { ...mother._doc, facility },
    });
  } catch (error) {
    console.error("Assign mother error:", error);
    return res.status(500).json({ success: false, message: "Unable to assign mother" });
  }
};

// ==========================================
// 6. DELETE MOTHER (Admin Only)
// ==========================================
export const deleteMother = async (req, res) => {
  try {
    const mother = await User.findOneAndDelete({ _id: req.params.id, role: "MOTHER" });
    if (!mother) return res.status(404).json({ success: false, message: "Mother not found" });
    return res.status(200).json({ success: true, message: "Mother deleted successfully" });
  } catch (error) {
    console.error("Delete mother error:", error);
    return res.status(500).json({ success: false, message: "Unable to delete mother" });
  }
};

// ==========================================
// 7. UPDATE USER PROFILE
// ==========================================
export const updateUserProfile = async (req, res) => {
  try {
    const { fullName, phone } = req.body;
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    if (fullName) user.fullName = fullName;
    if (phone) user.phone = phone;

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
      },
    });
  } catch (error) {
    console.error("Update profile error:", error);
    return res.status(500).json({ success: false, message: "Unable to update profile" });
  }
};