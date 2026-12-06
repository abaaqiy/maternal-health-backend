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

// 2. CORS Configuration (Allows your Vercel frontend to talk to this backend)
app.use(cors({
  origin: [
    "http://localhost:5173", 
    "https://mamacare-plus-frontend.vercel.app", // <-- Make sure this is your EXACT Vercel URL (no trailing slash)
    // If you have a custom domain, add it here as well
  ],
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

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

// 404 Handler (If no route matches)
app.use((req, res, next) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.originalUrl}` });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error("Global Error:", err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal Server Error",
  });
});

export default app;