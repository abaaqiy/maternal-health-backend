import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";

// Import Routes
import authRoutes from "./modules/auth/auth.routes.js";
import facilityRoutes from "./modules/facilities/facility.routes.js";
import healthcareWorkerRoutes from "./modules/healthcare-workers/healthcare-worker.routes.js";
import appointmentRoutes from "./modules/appointments/appointment.routes.js";
import maternalRecordRoutes from "./modules/maternal-records/maternal-record.routes.js";
import followUpRoutes from "./modules/follow-ups/follow-up.routes.js";
import messagingRoutes from "./modules/messaging/messaging.routes.js";

dotenv.config();

const app = express();

// 1. Security Headers
app.use(helmet());

// 2. CORS Configuration
const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  "https://mamacare-plus-frontend.vercel.app", // Production
  process.env.FRONTEND_URL, // Render env var
].filter(Boolean);

app.use(
  cors({
    origin: function (origin, callback) {
      // Allow requests with no origin (like mobile apps or curl requests)
      if (!origin) return callback(null, true);
      
      // Allow localhost
      if (origin.includes("localhost")) return callback(null, true);
      
      // Allow your specific Vercel production and preview URLs
      if (
        origin === "https://mamacare-plus-frontend.vercel.app" ||
        (origin.includes("mamacare-plus-frontend") && origin.includes("vercel.app")) ||
        (process.env.FRONTEND_URL && origin === process.env.FRONTEND_URL)
      ) {
        return callback(null, true);
      }

      console.warn(`CORS blocked origin: ${origin}`);
      return callback(new Error("CORS: origin not allowed"));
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
app.get("/api/v1/health", (req, res) => {
  res.status(200).json({ status: "success", message: "API is running" });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/facilities", facilityRoutes);
app.use("/api/v1/healthcare-workers", healthcareWorkerRoutes);
app.use("/api/v1/appointments", appointmentRoutes);
app.use("/api/v1/maternal-records", maternalRecordRoutes);
app.use("/api/v1/follow-ups", followUpRoutes);
app.use("/api/v1/messaging", messagingRoutes);

// --- ERROR HANDLING ---
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.originalUrl}` });
});

app.use((err, req, res, _next) => {
  console.error("Global Error:", err);
  const status = err.message?.startsWith("CORS:") ? 403 : err.status || 500;
  res.status(status).json({
    success: false,
    message: err.message || "Internal Server Error",
  });
});

export default app;