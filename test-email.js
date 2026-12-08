import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

// Load environment variables from .env
dotenv.config();

console.log("Loading credentials...");
console.log("EMAIL_USER:", process.env.EMAIL_USER ? "Found" : "MISSING");
console.log("EMAIL_PASS:", process.env.EMAIL_PASS ? "Found (Length: " + process.env.EMAIL_PASS.length + ")" : "MISSING");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const mailOptions = {
  from: process.env.EMAIL_USER,
  to: "codebreakerfx@gmail.com", // <--- CHANGE THIS to an email you can check right now
  subject: "MamaCare+ Email Test",
  text: "If you are reading this, your Nodemailer setup is working perfectly!",
};

console.log("Attempting to send email...");

transporter.sendMail(mailOptions, (error, info) => {
  if (error) {
    console.log("❌ EMAIL FAILED:");
    console.log(error);
  } else {
    console.log("✅ EMAIL SENT SUCCESSFULLY!");
    console.log("Server Response:", info.response);
  }
});