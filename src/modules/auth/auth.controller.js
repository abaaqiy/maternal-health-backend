import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import mongoose from "mongoose";
import User from "./user.model.js";
import Otp from "./otp.model.js";
import Facility from "../facilities/facility.model.js";
import nodemailer from "nodemailer";
import { BrevoClient } from "@getbrevo/brevo";

// --- EMAIL ---
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  connectionTimeout: 10000,
});
const brevo = new BrevoClient({
  apiKey: process.env.BREVO_API_KEY || "dummy_key_to_prevent_crash_if_missing",
});

// Single email helper for both flows
const sendOtpEmail = async (toEmail, toName, otp, purpose) => {
  const isSignup = purpose === "SIGNUP";
  const title = isSignup ? "Verify Your Email" : "Confirm Your Login";
  const intro = isSignup
    ? "Your MamaCare+ email verification code is:"
    : "Your MamaCare+ login verification code is:";
  const expiry = isSignup ? "10 minutes" : "5 minutes";
  const footer = isSignup
    ? "If you didn't sign up, ignore this email."
    : "If you didn't try to log in, change your password immediately.";

  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2 style="color: #00765d;">${title}</h2>
      <p>Hi ${toName},</p>
      <p>${intro}</p>
      <h1 style="letter-spacing: 8px; color: #00765d;">${otp}</h1>
      <p>This code expires in <strong>${expiry}</strong>.</p>
      <p>${footer}</p>
    </div>
  `;
  if (process.env.BREVO_API_KEY) {
    await brevo.transactionalEmails.sendTransacEmail({
      subject: `MamaCare+ — ${title}`,
      htmlContent: html,
      sender: { name: "MamaCare+", email: process.env.EMAIL_USER },
      to: [{ email: toEmail, name: toName }],
    });
  } else {
    await transporter.sendMail({
      from: `"MamaCare+" <${process.env.EMAIL_USER}>`,
      to: toEmail,
      subject: `MamaCare+ — ${title}`,
      html,
    });
  }
};

// Shared OTP generator + hasher
const generateOtp = () => String(crypto.randomInt(100000, 999999));
const hashOtp = (otp) => crypto.createHash("sha256").update(String(otp)).digest("hex");

// ==========================================
// SHARED HELPER: validate OTP & return record
// ==========================================
const validateOtpRecord = async (email, otp, purpose) => {
  const record = await Otp.findOne({ email, purpose });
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

// ==========================================
// 1. SIGNUP — send OTP
// ==========================================
export const registerUser = async (req, res) => {
  try {
    const { fullName, email, phone, password, role, state, city } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ success: false, message: "Please provide all required fields" });
    }
    if (role === "HEALTH_WORKER") {
      return res.status(403).json({
        success: false,
        message: "Healthcare workers must be onboarded by their facility.",
      });
    }
    if (!state || !city) {
      return res.status(400).json({ success: false, message: "Please provide your state and city." });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    // Clear any previous pending signup OTP for this email
    await Otp.deleteMany({ email: normalizedEmail, purpose: "SIGNUP" });

    const otp = generateOtp();
    const passwordHash = await bcrypt.hash(password, 12);

    await Otp.create({
      email: normalizedEmail,
      purpose: "SIGNUP",
      otpHash: hashOtp(otp),
      payload: {
        fullName: fullName.trim(),
        phone: phone || "",
        passwordHash,
        role: "MOTHER",
        state: state.trim(),
        city: city.trim(),
      },
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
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
// 2. VERIFY SIGNUP — create the account
// ==========================================
export const verifyEmail = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({ success: false, message: "Email and code are required" });
    }
    const normalizedEmail = email.trim().toLowerCase();

    const { record, error, status } = await validateOtpRecord(normalizedEmail, otp, "SIGNUP");
    if (error) return res.status(status).json({ success: false, message: error });

    // Re-check email availability
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      await Otp.deleteOne({ _id: record._id });
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    const { fullName, phone, passwordHash, role, state, city } = record.payload;

    const user = await User.create({
      fullName,
      email: normalizedEmail,
      phone,
      passwordHash,
      role: role || "MOTHER",
      state,
      city,
      isActive: true,
      isValidated: true,
    });

    await Otp.deleteOne({ _id: record._id });

    return res.status(201).json({
      success: true,
      message: "Email verified and account created",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        state: user.state,
        city: user.city,
      },
    });
  } catch (error) {
    console.error("Verify email error:", error);
    return res.status(500).json({ success: false, message: "Unable to verify email" });
  }
};

// ==========================================
// 3. LOGIN — send OTP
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

    // Clear any previous pending login OTP
    await Otp.deleteMany({ email: normalizedEmail, purpose: "LOGIN" });

    const otp = generateOtp();

    await Otp.create({
      email: normalizedEmail,
      purpose: "LOGIN",
      otpHash: hashOtp(otp),
      userId: user._id,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5 minutes
    });

    await sendOtpEmail(normalizedEmail, user.fullName, otp, "LOGIN");

    return res.status(200).json({
      success: true,
      requiresVerification: true,
      purpose: "LOGIN",
      email: normalizedEmail,
      message: "Login code sent to your email.",
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ success: false, message: "Server error during login" });
  }
};

// ==========================================
// 4. VERIFY LOGIN — issue the session
// ==========================================
export const verifyLogin = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({ success: false, message: "Email and code are required" });
    }
    const normalizedEmail = email.trim().toLowerCase();

    const { record, error, status } = await validateOtpRecord(normalizedEmail, otp, "LOGIN");
    if (error) return res.status(status).json({ success: false, message: error });

    const user = await User.findById(record.userId);
    if (!user || !user.isActive) {
      await Otp.deleteOne({ _id: record._id });
      return res.status(403).json({ success: false, message: "Account is no longer active" });
    }

    const token = jwt.sign(
      { userId: user._id.toString(), role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
    );

    await Otp.deleteOne({ _id: record._id });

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
    console.error("Verify login error:", error);
    return res.status(500).json({ success: false, message: "Unable to verify login" });
  }
};

// ==========================================
// 5. GET CURRENT USER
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
// 6. GET ALL MOTHERS (Platform Admin)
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
// 7. ASSIGN MOTHER TO FACILITY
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
// 8. DELETE MOTHER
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
// 9. UPDATE USER PROFILE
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
};