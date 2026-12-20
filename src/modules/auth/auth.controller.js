import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import mongoose from "mongoose";
import User from "./user.model.js";
import Otp from "./otp.model.js";
import Facility from "../facilities/facility.model.js";
import nodemailer from "nodemailer";
import { BrevoClient } from "@getbrevo/brevo";
import { validatePassword } from "../../utils/passwordPolicy.js";

// --- EMAIL ---
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  connectionTimeout: 10000,
});
const brevo = new BrevoClient({
  apiKey: process.env.BREVO_API_KEY || "dummy_key_to_prevent_crash_if_missing",
});

const sendOtpEmail = async (toEmail, toName, otp, purpose) => {
  const config = {
    SIGNUP: {
      title: "Verify Your Email",
      intro: "Your MamaCare+ verification code is:",
      expiry: "10 minutes",
      footer: "If you didn't sign up, ignore this email.",
    },
    RESET_PASSWORD: {
      title: "Reset Your Password",
      intro: "Your MamaCare+ password reset code is:",
      expiry: "15 minutes",
      footer: "If you didn't request a password reset, ignore this email.",
    },
  }[purpose];

  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2 style="color: #00765d;">${config.title}</h2>
      <p>Hi ${toName},</p>
      <p>${config.intro}</p>
      <h1 style="letter-spacing: 8px; color: #00765d;">${otp}</h1>
      <p>This code expires in <strong>${config.expiry}</strong>.</p>
      <p>${config.footer}</p>
    </div>
  `;

  if (process.env.BREVO_API_KEY) {
    await brevo.transactionalEmails.sendTransacEmail({
      subject: `MamaCare+ — ${config.title}`,
      htmlContent: html,
      sender: { name: "MamaCare+", email: process.env.EMAIL_USER },
      to: [{ email: toEmail, name: toName }],
    });
  } else {
    await transporter.sendMail({
      from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
      to: toEmail,
      subject: `MamaCare+ — ${config.title}`,
      html,
    });
  }
};

const generateOtp = () => String(crypto.randomInt(100000, 999999));
const hashOtp = (otp) => crypto.createHash("sha256").update(String(otp)).digest("hex");

const validateOtpRecord = async (record, otp) => {
  if (!record) return { error: "No pending verification found. Please try again.", status: 404 };
  if (record.expiresAt < new Date()) {
    await Otp.deleteOne({ _id: record._id });
    return { error: "Verification code has expired. Please try again.", status: 400 };
  }
  if (record.attempts >= 5) {
    await Otp.deleteOne({ _id: record._id });
    return { error: "Too many attempts. Please try again.", status: 429 };
  }
  const submittedHash = hashOtp(otp);
  if (submittedHash !== record.otpHash) {
    record.attempts += 1;
    await record.save();
    return { error: "Invalid verification code", status: 400 };
  }
  return { record };
};

// Helper to sanitize optional strings so Mongoose doesn't throw 500s
const cleanStr = (val) => {
  if (typeof val !== "string") return undefined;
  const t = val.trim();
  return t === "" ? undefined : t;
};

const userResponse = (user) => ({
  id: user._id,
  fullName: user.fullName,
  email: user.email,
  phone: user.phone,
  role: user.role,
  facility: user.facility,
  state: user.state,
  city: user.city,
  status: user.status,
  dateOfBirth: user.dateOfBirth,
  age: user.age,
  maternalStatus: user.maternalStatus,
  weeksPregnant: user.weeksPregnant,
  hasPriorBirth: user.hasPriorBirth,
  lastBirthDate: user.lastBirthDate,
  firstVisit: user.firstVisit,
  preferredChannel: user.preferredChannel,
  healthTopics: user.healthTopics,
  onboardingComplete: user.onboardingComplete,
});

// ==========================================
// 1. SIGNUP — send OTP (patients only)
// ==========================================
export const registerUser = async (req, res) => {
  try {
    const { fullName, email, phone, password, role, state, city, facilityId, status } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ success: false, message: "Name, email, and password are required" });
    }
    if (role === "HEALTH_WORKER") {
      return res.status(403).json({ success: false, message: "Healthcare workers must be onboarded by their facility." });
    }
    if (role && role !== "MOTHER") {
      return res.status(403).json({ success: false, message: "Only patients can sign up directly." });
    }
    if (!state || !city) {
      return res.status(400).json({ success: false, message: "Please provide your state and LGA/city." });
    }

    let validatedFacility = null;
    const cleanFacilityId = cleanStr(facilityId);
    if (cleanFacilityId) {
      if (!mongoose.isValidObjectId(cleanFacilityId)) {
        return res.status(400).json({ success: false, message: "Invalid facility ID" });
      }
      const facility = await Facility.findOne({ _id: cleanFacilityId, isActive: true });
      if (!facility) {
        return res.status(404).json({ success: false, message: "Selected facility not found or inactive" });
      }
      validatedFacility = facility;
    }

    const policyError = validatePassword(password, { email, fullName });
    if (policyError) return res.status(400).json({ success: false, message: policyError });

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) return res.status(409).json({ success: false, message: "Email is already registered" });

    await Otp.deleteMany({ email: normalizedEmail, purpose: "SIGNUP" });

    const passwordHash = await bcrypt.hash(password, 12);
    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const cleanedStatus = cleanStr(status) || null;

    const payload = {
      fullName: fullName.trim(),
      phone: cleanStr(phone),
      passwordHash,
      role: "MOTHER",
      state: state.trim(),
      city: city.trim(),
      facilityId: validatedFacility ? String(validatedFacility._id) : undefined,
      status: cleanedStatus,
    };

    await Otp.create({
      email: normalizedEmail,
      purpose: "SIGNUP",
      otpHash: hashOtp(otp),
      payload,
      expiresAt,
    });

    await sendOtpEmail(normalizedEmail, fullName.trim(), otp, "SIGNUP");

    return res.status(200).json({
      success: true,
      requiresVerification: true,
      purpose: "SIGNUP",
      email: normalizedEmail,
      message: "Verification code sent to your email.",
    });
  } catch (error) {
    console.error("Register error:", error);
    return res.status(500).json({ success: false, message: "Unable to send verification code" });
  }
};

// ==========================================
// 2. VERIFY SIGNUP — creates account + returns JWT + populated facility
// ==========================================
export const verifySignup = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({ success: false, message: "Email and code are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const record = await Otp.findOne({ email: normalizedEmail, purpose: "SIGNUP" });

    const { record: validatedRecord, error, status } = await validateOtpRecord(record, otp);
    if (error) return res.status(status).json({ success: false, message: error });

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      await Otp.deleteOne({ _id: validatedRecord._id });
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    const payload = validatedRecord.payload || {};
    const {
      fullName,
      phone,
      passwordHash,
      role,
      state,
      city,
      facilityId,
      status: signupStatus,
    } = payload;

    if (!fullName || !passwordHash) {
      return res.status(400).json({ success: false, message: "Signup session expired. Please sign up again." });
    }

    let finalFacility = undefined;
    const cleanFacilityId = cleanStr(facilityId);
    if (cleanFacilityId && mongoose.isValidObjectId(cleanFacilityId)) {
      const facility = await Facility.findOne({ _id: cleanFacilityId, isActive: true });
      if (facility) finalFacility = facility._id;
    }

    const created = await User.create({
      fullName: fullName.trim(),
      email: normalizedEmail,
      phone: cleanStr(phone),
      passwordHash,
      role: role || "MOTHER",
      state: cleanStr(state),
      city: cleanStr(city),
      facility: finalFacility,
      status: cleanStr(signupStatus) || null,
      isActive: true,
      isValidated: true,
    });

    await Otp.deleteOne({ _id: validatedRecord._id });

    const user = await User.findById(created._id).populate("facility", "name address city state");

    const token = jwt.sign(
      { userId: user._id.toString(), role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
    );

    return res.status(201).json({
      success: true,
      message: "Email verified and account created",
      token,
      user: userResponse(user),
    });
  } catch (error) {
    console.error("Verify signup error:", error);
    if (error.name === "ValidationError") {
      const firstMsg = Object.values(error.errors || {})[0]?.message || error.message;
      return res.status(400).json({ success: false, message: firstMsg });
    }
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0] || "field";
      return res.status(409).json({ success: false, message: `This ${field} is already registered.` });
    }
    return res.status(500).json({ success: false, message: "Unable to verify" });
  }
};

// ==========================================
// 3. LOGIN — email + password, no OTP (facility populated)
// ==========================================
export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail })
      .select("+passwordHash")
      .populate("facility", "name address city state");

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
      user: userResponse(user),
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ success: false, message: "Server error during login" });
  }
};

// ==========================================
// 4. FORGOT PASSWORD — email only
// ==========================================
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user || !user.isActive) {
      return res.status(200).json({
        success: true,
        message: "If an account exists with that email, a reset code has been sent.",
      });
    }

    await Otp.deleteMany({ email: normalizedEmail, purpose: "RESET_PASSWORD" });

    const otp = generateOtp();
    await Otp.create({
      email: normalizedEmail,
      purpose: "RESET_PASSWORD",
      otpHash: hashOtp(otp),
      userId: user._id,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });

    await sendOtpEmail(normalizedEmail, user.fullName, otp, "RESET_PASSWORD");

    return res.status(200).json({
      success: true,
      message: "If an account exists with that email, a reset code has been sent.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ success: false, message: "Unable to send reset code" });
  }
};

// ==========================================
// 5. RESET PASSWORD
// ==========================================
export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: "Email, code, and new password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(404).json({ success: false, message: "Invalid reset request" });

    const policyError = validatePassword(newPassword, { email: user.email, fullName: user.fullName });
    if (policyError) return res.status(400).json({ success: false, message: policyError });

    const record = await Otp.findOne({ email: normalizedEmail, purpose: "RESET_PASSWORD" });
    const { record: validatedRecord, error, status } = await validateOtpRecord(record, otp);
    if (error) return res.status(status).json({ success: false, message: error });

    const passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordHash = passwordHash;
    await user.save();

    await Otp.deleteOne({ _id: validatedRecord._id });

    return res.status(200).json({ success: true, message: "Password has been reset. You can now log in." });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ success: false, message: "Unable to reset password" });
  }
};

// ==========================================
// 6. GET CURRENT USER
// ==========================================
export const getCurrentUser = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).populate("facility", "name address city state");
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    if (!user.isActive) return res.status(403).json({ success: false, message: "Your account is inactive" });
    return res.status(200).json({ success: true, user: userResponse(user) });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error retrieving user" });
  }
};

// ==========================================
// 7. GET ALL MOTHERS (Platform Admin) — populated facility
// ==========================================
export const getAllMothers = async (req, res) => {
  try {
    const mothers = await User.find({ role: "MOTHER" })
      .select("-passwordHash")
      .populate("facility", "name address city state")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: mothers.length,
      mothers,
    });
  } catch (error) {
    console.error("Get all mothers error:", error);
    return res.status(500).json({ success: false, message: "Unable to fetch mothers" });
  }
};

// ==========================================
// 8. ASSIGN MOTHER TO FACILITY (Platform Admin)
// ==========================================
export const assignMotherToFacility = async (req, res) => {
  try {
    const { facilityId } = req.body;
    if (!mongoose.isValidObjectId(facilityId)) {
      return res.status(400).json({ success: false, message: "Invalid facility ID" });
    }

    const facility = await Facility.findOne({ _id: facilityId, isActive: true });
    if (!facility) {
      return res.status(404).json({ success: false, message: "Facility not found or inactive" });
    }

    const mother = await User.findOneAndUpdate(
      { _id: req.params.id, role: "MOTHER" },
      { facility: facility._id },
      { new: true }
    ).populate("facility", "name address city state");

    if (!mother) return res.status(404).json({ success: false, message: "Mother not found" });

    return res.status(200).json({
      success: true,
      message: "Mother assigned successfully",
      mother: { ...mother._doc, facility: mother.facility },
    });
  } catch (error) {
    console.error("Assign mother error:", error);
    return res.status(500).json({ success: false, message: "Unable to assign mother" });
  }
};

// ==========================================
// 9. DELETE MOTHER (Platform Admin)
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
// 10. UPDATE USER PROFILE — onboarding fields + facility (editable by patient)
// ==========================================
export const updateUserProfile = async (req, res) => {
  try {
    const { fullName, phone, state, city, facilityId } = req.body;
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    if (fullName) user.fullName = fullName.trim();
    if (phone) user.phone = cleanStr(phone);
    if (state !== undefined) user.state = cleanStr(state);
    if (city !== undefined) user.city = cleanStr(city);

    // Onboarding fields (whitelisted)
    const allowedScalars = [
      "status",
      "dateOfBirth",
      "age",
      "maternalStatus",
      "weeksPregnant",
      "hasPriorBirth",
      "lastBirthDate",
      "firstVisit",
      "preferredChannel",
      "onboardingComplete",
    ];
    for (const key of allowedScalars) {
      if (req.body[key] !== undefined) {
        user[key] = req.body[key] === "" ? null : req.body[key];
      }
    }
    if (Array.isArray(req.body.healthTopics)) {
      user.healthTopics = req.body.healthTopics;
    }

    // Facility reassignment — patients only
    if (facilityId !== undefined) {
      if (user.role !== "MOTHER") {
        return res.status(403).json({
          success: false,
          message: "Only patients can change their assigned facility.",
        });
      }

      if (facilityId === "" || facilityId === null) {
        user.facility = undefined;
      } else {
        if (!mongoose.isValidObjectId(facilityId)) {
          return res.status(400).json({ success: false, message: "Invalid facility ID" });
        }
        const facility = await Facility.findOne({ _id: facilityId, isActive: true });
        if (!facility) {
          return res.status(404).json({
            success: false,
            message: "Selected facility not found or inactive",
          });
        }
        user.facility = facility._id;
      }
    }

    await user.save();

    const refreshed = await User.findById(user._id).populate("facility", "name address city state");

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: userResponse(refreshed),
    });
  } catch (error) {
    console.error("Update profile error:", error);
    if (error.name === "ValidationError") {
      const firstMsg = Object.values(error.errors || {})[0]?.message || error.message;
      return res.status(400).json({ success: false, message: firstMsg });
    }
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0] || "field";
      return res.status(409).json({ success: false, message: `This ${field} is already registered.` });
    }
    return res.status(500).json({ success: false, message: "Unable to update profile" });
  }
};