import express from "express";
import {
  createHealthcareWorker,
  getHealthcareWorkers,
  getHealthcareWorkerById,
  updateHealthcareWorker,
  updateWorkerAvailability,
  updateMyAvailability,
  verifyHealthcareWorker,
  getMyMothers,
  deleteHealthcareWorker
} from "./healthcare-worker.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

// Initialize router FIRST
const router = express.Router();

// --- ROUTES ---

// 1. Get all workers & Create worker (Admin)
router.post("/", authenticateUser, authorizeRoles("ADMIN"), createHealthcareWorker);
router.get("/", authenticateUser, getHealthcareWorkers);

// 2. Get mothers for the doctor dropdown
router.get("/my-mothers", authenticateUser, authorizeRoles("HEALTH_WORKER"), getMyMothers);

// 3. Update my own availability (Worker)
router.patch("/me/availability", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateMyAvailability);

// 4. Get a single worker by ID
router.get("/:id", authenticateUser, getHealthcareWorkerById);

// 5. Update worker profile (Admin)
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateHealthcareWorker);

// 6. Update worker availability (Admin)
router.patch("/:id/availability", authenticateUser, authorizeRoles("ADMIN"), updateWorkerAvailability);

// 7. Verify worker (Admin)
router.patch("/:id/verify", authenticateUser, authorizeRoles("ADMIN"), verifyHealthcareWorker);

// 8. Delete worker (Admin)
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteHealthcareWorker);

export default router;