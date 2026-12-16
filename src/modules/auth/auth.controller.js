import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import mongoose from "mongoose";
import User from "./user.model.js";
import Otp from "./otp.model.js";
import Facility from "../facilities/facility.model.js";
import nodemailer from "nodemailer";
import { BrevoClient } from "@getbrevo/brevo";
import { sendSms } from "../../utils/sms.js";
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

const normalizePhone = (phone) => {
  if (!phone) return "";
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  return hasPlus ? `+${digits}` : digits;
};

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

// Determine which field the OTP was sent to for a given identifier
const resolveIdentifierChannel = (identifier) => {
  const trimmed = identifier.trim();
  const isEmail = trimmed.includes("@");
  return {
    channel: isEmail ? "EMAIL" : "PHONE",
    email: isEmail ? trimmed.toLowerCase() : undefined,
    phone: isEmail ? undefined : normalizePhone(trimmed),
  };
};

// ==========================================
// 1. SIGNUP — both email & phone required, user picks channel
// ==========================================
export const registerUser = async (req, res) => {
  try {
    const { fullName, email, phone, password, role, state, city, channel } = req.body;

    if (!fullName || !email || !phone || !password) {
      return res.status(400).json({ success: false, message: "Name, email, phone, and password are required" });
    }
    if (!["EMAIL", "PHONE"].includes(channel)) {
      return res.status(400).json({ success: false, message: "Please choose a verification channel: EMAIL or PHONE" });
    }
    if (role === "HEALTH_WORKER") {
      return res.status(403).json({ success: false, message: "Healthcare workers must be onboarded by their facility." });
    }
    if (role && role !== "MOTHER") {
      return res.status(403).json({ success: false, message: "Only patients can sign up directly." });
    }
    if (!state || !city) {
      return res.status(400).json({ success: false, message: "Please provide your state and city." });
    }

    const policyError = validatePassword(password, { email, fullName });
    if (policyError) return res.status(400).json({ success: false, message: policyError });

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = normalizePhone(phone);

    const byEmail = await User.findOne({ email: normalizedEmail });
    if (byEmail) return res.status(409).json({ success: false, message: "Email is already registered" });
    const byPhone = await User.findOne({ phone: normalizedPhone });
    if (byPhone) return res.status(409).json({ success: false, message: "Phone number is already registered" });

    await Otp.deleteMany({ email: normalizedEmail, purpose: "SIGNUP" });
    await Otp.deleteMany({ phone: normalizedPhone, purpose: "SIGNUP" });

    const passwordHash = await bcrypt.hash(password, 12);
    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const payload = {
      fullName: fullName.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      passwordHash,
      role: "MOTHER",
      state: state.trim(),
      city: city.trim(),
    };

    await Otp.create({
      email: normalizedEmail,
      phone: normalizedPhone,
      purpose: "SIGNUP",
      channel,
      otpHash: hashOtp(otp),
      payload,
      expiresAt,
    });

    if (channel === "EMAIL") {
      await sendOtpEmail(normalizedEmail, fullName.trim(), otp, "SIGNUP");
    } else {
      await sendSms(normalizedPhone, otp, "SIGNUP");
    }

    return res.status(200).json({
      success: true,
      requiresVerification: true,
      purpose: "SIGNUP",
      channel,
      email: normalizedEmail,
      phone: normalizedPhone,
      message: channel === "EMAIL"
        ? "Verification code sent to your email."
        : "Verification code sent to your phone.",
    });
  } catch (error) {
    console.error("Register error:", error);
    return res.status(500).json({ success: false, message: "Unable to send verification code" });
  }
};

// ==========================================
// 2. VERIFY SIGNUP
// ==========================================
export const verifySignup = async (req, res) => {
  try {
    const { email, phone, otp } = req.body;
    if (!otp || (!email && !phone)) {
      return res.status(400).json({ success: false, message: "Identifier and code are required" });
    }

    let record = null;
    if (email) {
      record = await Otp.findOne({ email: email.trim().toLowerCase(), purpose: "SIGNUP" });
    }
    if (!record && phone) {
      record = await Otp.findOne({ phone: normalizePhone(phone), purpose: "SIGNUP" });
    }
    if (!record) {
      return res.status(404).json({ success: false, message: "No pending verification found. Please try again." });
    }

    const { record: validatedRecord, error, status } = await validateOtpRecord(record, otp);
    if (error) return res.status(status).json({ success: false, message: error });

    const { fullName, email: recEmail, phone: recPhone, passwordHash, role, state, city } = validatedRecord.payload;

    const existingEmail = await User.findOne({ email: recEmail });
    if (existingEmail) {
      await Otp.deleteOne({ _id: validatedRecord._id });
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }
    const existingPhone = await User.findOne({ phone: recPhone });
    if (existingPhone) {
      await Otp.deleteOne({ _id: validatedRecord._id });
      return res.status(409).json({ success: false, message: "Phone number is already registered" });
    }

    const user = await User.create({
      fullName, email: recEmail, phone: recPhone, passwordHash,
      role: role || "MOTHER", state, city,
      isActive: true, isValidated: true,
    });

    await Otp.deleteOne({ _id: validatedRecord._id });

    return res.status(201).json({
      success: true,
      message: "Account created",
      user: {
        id: user._id, fullName: user.fullName, email: user.email, phone: user.phone,
        role: user.role, state: user.state, city: user.city,
      },
    });
  } catch (error) {
    console.error("Verify signup error:", error);
    return res.status(500).json({ success: false, message: "Unable to verify" });
  }
};

// ==========================================
// 3. LOGIN
// ==========================================
export const loginUser = async (req, res) => {
  try {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ success: false, message: "Identifier and password are required" });
    }

    const trimmed = identifier.trim();
    const isEmail = trimmed.includes("@");
    const query = isEmail
      ? { email: trimmed.toLowerCase() }
      : { phone: normalizePhone(trimmed) };

    const user = await User.findOne(query).select("+passwordHash");
    if (!user) return res.status(401).json({ success: false, message: "Invalid credentials" });
    if (!user.isActive) return res.status(403).json({ success: false, message: "Your account has been deactivated." });
    if (user.role === "HEALTH_WORKER" && !user.isValidated) {
      return res.status(403).json({ success: false, message: "Your account is pending validation by your facility." });
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) return res.status(401).json({ success: false, message: "Invalid credentials" });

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
        id: user._id, fullName: user.fullName, email: user.email, phone: user.phone,
        role: user.role, facility: user.facility, state: user.state, city: user.city,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ success: false, message: "Server error during login" });
  }
};

// ==========================================
// 4. FORGOT PASSWORD — email OR phone
// ==========================================
export const forgotPassword = async (req, res) => {
  try {
    const { identifier } = req.body;
    if (!identifier || !identifier.trim()) {
      return res.status(400).json({ success: false, message: "Email or phone is required" });
    }

    const trimmed = identifier.trim();
    const isEmail = trimmed.includes("@");

    const query = isEmail
      ? { email: trimmed.toLowerCase() }
      : { phone: normalizePhone(trimmed) };

    const user = await User.findOne(query);

    // Always return 200 to prevent enumeration
    if (!user || !user.isActive) {
      return res.status(200).json({
        success: true,
        message: "If an account exists, a reset code has been sent.",
      });
    }

    // Clear prior reset OTPs for both identifiers
    await Otp.deleteMany({ email: user.email, purpose: "RESET_PASSWORD" });
    await Otp.deleteMany({ phone: user.phone, purpose: "RESET_PASSWORD" });

    const otp = generateOtp();
    const channel = isEmail ? "EMAIL" : "PHONE";

    await Otp.create({
      email: user.email,
      phone: user.phone,
      purpose: "RESET_PASSWORD",
      channel,
      otpHash: hashOtp(otp),
      userId: user._id,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });

    if (isEmail) {
      await sendOtpEmail(user.email, user.fullName, otp, "RESET_PASSWORD");
    } else {
      await sendSms(user.phone, otp, "RESET_PASSWORD");
    }

    return res.status(200).json({
      success: true,
      message: isEmail
        ? "If an account exists, a reset code has been sent to that email."
        : "If an account exists, a reset code has been sent to that phone.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ success: false, message: "Unable to send reset code" });
  }
};

// ==========================================
// 5. RESET PASSWORD — email OR phone, verify OTP + set new password
// ==========================================
export const resetPassword = async (req, res) => {
  try {
    const { identifier, otp, newPassword } = req.body;
    if (!identifier || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: "Identifier, code, and new password are required" });
    }

    const trimmed = identifier.trim();
    const isEmail = trimmed.includes("@");

    const query = isEmail
      ? { email: trimmed.toLowerCase() }
      : { phone: normalizePhone(trimmed) };

    const user = await User.findOne(query);
    if (!user) return res.status(404).json({ success: false, message: "Invalid reset request" });

    // Password policy
    const policyError = validatePassword(newPassword, { email: user.email, fullName: user.fullName });
    if (policyError) return res.status(400).json({ success: false, message: policyError });

    // Find OTP record by the identifier used
    const otpQuery = isEmail
      ? { email: trimmed.toLowerCase(), purpose: "RESET_PASSWORD" }
      : { phone: normalizePhone(trimmed), purpose: "RESET_PASSWORD" };

    const record = await Otp.findOne(otpQuery);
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
// 6-10. GET CURRENT USER, MOTHERS, ETC. (unchanged from previous batch)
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
        role: user.role, facility: user.facility, state: user.state, city: user.city,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Server error retrieving user" });
  }
};

export const getAllMothers = async (req, res) => {
  try {
    const mothers = await User.find({ role: "MOTHER" }).select("-passwordHash").sort({ createdAt: -1 });
    const formattedMothers = await Promise.all(
      mothers.map(async (mother) => {
        let facilityInfo = null;
        if (mother.facility) facilityInfo = await Facility.findById(mother.facility).select("name");
        return { ...mother._doc, facility: facilityInfo };
      })
    );
    return res.status(200).json({ success: true, count: formattedMothers.length, mothers: formattedMothers });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to fetch mothers" });
  }
};

export const assignMotherToFacility = async (req, res) => {
  try {
    const { facilityId } = req.body;
    if (!mongoose.isValidObjectId(facilityId)) return res.status(400).json({ success: false, message: "Invalid facility ID" });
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

export const deleteMother = async (req, res) => {
  try {
    const mother = await User.findOneAndDelete({ _id: req.params.id, role: "MOTHER" });
    if (!mother) return res.status(404).json({ success: false, message: "Mother not found" });
    return res.status(200).json({ success: true, message: "Mother deleted successfully" });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to delete mother" });
  }
};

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
        id: user._id, fullName: user.fullName, email: user.email, phone: user.phone,
        role: user.role, facility: user.facility, state: user.state, city: user.city,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Unable to update profile" });
  }
};