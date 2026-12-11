import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";

// Import Routes
import authRoutes from "./modules/auth/auth.routes.js";
import facilityRoutes from "./modules/facilities/facility.routes.js";
import healthcareWorkerRoutes from "./modules/healthcare-workers/healthcare-worker.routes.js";
import pregnancyRoutes from "./modules/pregnancies/pregnancy.routes.js";
import appointmentRoutes from "./modules/appointments/appointment.routes.js";
import maternalRecordRoutes from "./modules/maternal-records/maternal-record.routes.js";
import followUpRoutes from "./modules/follow-ups/follow-up.routes.js";
import messagingRoutes from "./modules/messaging/messaging.routes.js";

// Load environment variables
dotenv.config();

const app = express();

// --- MIDDLEWARE ---
// 1. Security Headers
app.use(helmet());

// 2. CORS Configuration
// Hardcoded fallbacks + env-driven origins so preview/staging URLs work without code changes.
// Set FRONTEND_URL (and optionally FRONTEND_URLS, comma-separated) on Render/Vercel.
const envOrigins = (process.env.FRONTEND_URLS || process.env.FRONTEND_URL || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  "https://mamacare-plus-frontend.vercel.app",
  "https://mamacare-plus-frontend-bivx9vtc6-abdulbaaqiy-shefius-projects.vercel.app", // <-- ADD THIS
  process.env.FRONTEND_URL
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no Origin (curl, server-to-server, same-origin)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      console.warn(`CORS blocked origin: ${origin}`);
      return callback(new Error(`CORS: origin not allowed — ${origin}`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// 3. Body Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// --- ROUTES ---

// Health Check
app.get("/api/v1/health", (req, res) => {
  res.status(200).json({ status: "success", message: "API is running" });
});

// Module Routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/facilities", facilityRoutes);
app.use("/api/v1/healthcare-workers", healthcareWorkerRoutes);
app.use("/api/v1/pregnancies", pregnancyRoutes);
app.use("/api/v1/appointments", appointmentRoutes);
app.use("/api/v1/maternal-records", maternalRecordRoutes);
app.use("/api/v1/follow-ups", followUpRoutes);
app.use("/api/v1/messaging", messagingRoutes);

// --- ERROR HANDLING ---

// 404 Handler
app.use((req, res) => {
  res
    .status(404)
    .json({ success: false, message: `Route not found: ${req.originalUrl}` });
});

// Global Error Handler — must have 4 args for Express to treat it as an error middleware
app.use((err, req, res, _next) => {
  console.error("Global Error:", err);
  // CORS rejection surfaces here; return 403 instead of 500
  const status = err.message?.startsWith("CORS:") ? 403 : err.status || 500;
  res.status(status).json({
    success: false,
    message: err.message || "Internal Server Error",
  });
});

export default app;