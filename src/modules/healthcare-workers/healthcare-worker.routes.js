import express from "express";
import {
  createHealthcareWorker,
  getHealthcareWorkers,
  getHealthcareWorkerById,
  getMyProfile,
  updateMyProfile,
  updateHealthcareWorker,
  updateWorkerAvailability,
  updateMyAvailability,
  updateWorkingHours,
  verifyHealthcareWorker,
  getMyMothers,
  deleteHealthcareWorker,
} from "./healthcare-worker.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

// ==========================================
// 1. LIST + CREATE
// ==========================================
router.get("/", authenticateUser, getHealthcareWorkers);
router.post("/", authenticateUser, authorizeRoles("ADMIN"), createHealthcareWorker);

// ==========================================
// 2. DOCTOR — own profile + operations (must come BEFORE /:id)
// ==========================================
router.get("/me", authenticateUser, authorizeRoles("HEALTH_WORKER"), getMyProfile);
router.patch("/me", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateMyProfile);
router.patch("/me/availability", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateMyAvailability);
router.patch("/me/working-hours", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateWorkingHours);
router.get("/my-mothers", authenticateUser, authorizeRoles("HEALTH_WORKER"), getMyMothers);

// ==========================================
// 3. SINGLE WORKER BY ID + ADMIN MUTATIONS
// ==========================================
router.get("/:id", authenticateUser, getHealthcareWorkerById);

router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateHealthcareWorker);
router.patch("/:id/availability", authenticateUser, authorizeRoles("ADMIN"), updateWorkerAvailability);
router.patch("/:id/verify", authenticateUser, authorizeRoles("ADMIN"), verifyHealthcareWorker);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteHealthcareWorker);

export default router;