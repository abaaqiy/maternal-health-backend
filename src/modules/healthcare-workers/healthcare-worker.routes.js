import express from "express";
import {
  createHealthcareWorker,
  getHealthcareWorkers,
  getHealthcareWorkerById,
  getMyProfile, // <-- NEW
  updateHealthcareWorker,
  updateWorkerAvailability,
  updateMyAvailability,
  updateWorkingHours, // <-- NEW
  verifyHealthcareWorker,
  getMyMothers,
  deleteHealthcareWorker
} from "./healthcare-worker.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

// 1. Get all workers & Create worker (Admin)
router.post("/", authenticateUser, authorizeRoles("ADMIN"), createHealthcareWorker);
router.get("/", authenticateUser, getHealthcareWorkers);

// 2. Get mothers for the doctor dropdown
router.get("/my-mothers", authenticateUser, authorizeRoles("HEALTH_WORKER"), getMyMothers);

// 3. Doctor Profile & Availability
router.get("/me", authenticateUser, authorizeRoles("HEALTH_WORKER"), getMyProfile); // <-- NEW
router.patch("/me/availability", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateMyAvailability);
router.patch("/me/working-hours", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateWorkingHours); // <-- NEW

// 4. Get a single worker by ID
router.get("/:id", authenticateUser, getHealthcareWorkerById);
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateHealthcareWorker);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteHealthcareWorker);

// 5. Admin routes
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateHealthcareWorker);
router.patch("/:id/availability", authenticateUser, authorizeRoles("ADMIN"), updateWorkerAvailability);
router.patch("/:id/verify", authenticateUser, authorizeRoles("ADMIN"), verifyHealthcareWorker);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteHealthcareWorker);

export default router;