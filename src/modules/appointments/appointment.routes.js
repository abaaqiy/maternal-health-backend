import express from "express";
import {
  createAppointment,
  createWorkerAppointment,
  getMyAppointments,
  getWorkerAppointments,
  updateAppointmentStatus,
  markAppointmentAsMissed,
  respondToWorkerAppointment,
  cancelAppointment,
  getAllAppointments,
} from "./appointment.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

// ==========================================
// MOTHER ROUTES
// ==========================================
router.post("/", authenticateUser, authorizeRoles("MOTHER"), createAppointment);
router.get("/my-appointments", authenticateUser, authorizeRoles("MOTHER"), getMyAppointments);
router.patch("/:id/respond", authenticateUser, authorizeRoles("MOTHER"), respondToWorkerAppointment);
router.patch("/:id/cancel", authenticateUser, authorizeRoles("MOTHER"), cancelAppointment);

// ==========================================
// HEALTHCARE WORKER ROUTES
// ==========================================
router.get("/worker-appointments", authenticateUser, authorizeRoles("HEALTH_WORKER"), getWorkerAppointments);
router.post("/worker-schedule", authenticateUser, authorizeRoles("HEALTH_WORKER"), createWorkerAppointment);
router.patch("/:id/status", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateAppointmentStatus);
router.patch("/:id/missed", authenticateUser, authorizeRoles("HEALTH_WORKER"), markAppointmentAsMissed);

// ==========================================
// ADMIN ROUTE
// ==========================================
router.get("/all", authenticateUser, authorizeRoles("ADMIN"), getAllAppointments);

export default router;