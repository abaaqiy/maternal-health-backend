import dns from 'node:dns';
dns.setServers(['1.1.1.1', '8.8.8.8']);
import express from "express";
import cors from "cors";
import helmet from "helmet";

import authRoutes from "./modules/auth/auth.routes.js";

import facilityRoutes from "./modules/facilities/facility.routes.js";

import healthcareWorkerRoutes from "./modules/healthcare-workers/healthcare-worker.routes.js";

import pregnancyRoutes from "./modules/pregnancies/pregnancy.routes.js";

import appointmentRoutes from "./modules/appointments/appointment.routes.js";

import maternalRecordRoutes from "./modules/maternal-records/maternal-record.routes.js";

import followUpRoutes from "./modules/follow-ups/follow-up.routes.js";

import messagingRoutes from "./modules/messaging/messaging.routes.js";

import swaggerUi from "swagger-ui-express";
import swaggerSpec from "./config/swagger.js";

const app = express();

app.use(helmet());
app.use(cors({
  origin: [
    "http://localhost:5173", 
    "https://mamacare-plus-frontend.vercel.app/" // <-- Put your actual Vercel link here
  ],
  credentials: true
}));
app.use(express.json());

// Swagger API Documentation
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

/**
 * @swagger
 * /api/v1/health:
 *   get:
 *     summary: Check API health
 *     description: Checks whether the MamaCare+ API is running.
 *     tags:
 *       - System
 *     responses:
 *       200:
 *         description: API is running successfully
 */

// Health check
app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Maternal Health API is running"
  });
});

// Authentication routes
app.use("/api/v1/auth", authRoutes);

// Facility routes
app.use("/api/v1/facilities", facilityRoutes);

// Healthcare worker routes
app.use("/api/v1/healthcare-workers", healthcareWorkerRoutes);

// Pregnancy routes
app.use("/api/v1/pregnancies", pregnancyRoutes);

// Appointment routes
app.use("/api/v1/appointments", appointmentRoutes);

// Maternal record routes
app.use("/api/v1/maternal-records", maternalRecordRoutes);

// Follow-up routes
app.use("/api/v1/follow-ups", followUpRoutes);

// Messaging routes
app.use("/api/v1/messaging", messagingRoutes);

export default app;
