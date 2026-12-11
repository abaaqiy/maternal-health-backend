import express from "express";
import { 
  createFacility, 
  getFacilities, 
  getFacilityById, 
  updateFacility, 
  deleteFacility,
  // Facility Admin specific controllers
  getMyFacilityWorkers,
  getMyFacilityAppointments,
  createFacilityWorker,
  deactivateFacilityWorker
} from "./facility.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

// ==========================================
// PUBLIC ROUTES (Accessible without logging in)
// ==========================================
// Used for the patient signup dropdown and the new 3-step booking wizard
router.get("/", getFacilities); 

// ==========================================
// FACILITY ADMIN ROUTES (Requires Facility Admin Role)
// ==========================================
// Staff Management
router.get("/my-workers", authenticateUser, authorizeRoles("FACILITY_ADMIN"), getMyFacilityWorkers);
router.post("/workers", authenticateUser, authorizeRoles("FACILITY_ADMIN"), createFacilityWorker);
router.patch("/workers/:id/deactivate", authenticateUser, authorizeRoles("FACILITY_ADMIN"), deactivateFacilityWorker);

// Appointment Monitoring
router.get("/my-appointments", authenticateUser, authorizeRoles("FACILITY_ADMIN"), getMyFacilityAppointments);


// ==========================================
// PLATFORM ADMIN ROUTES (Requires Super Admin Role)
// ==========================================
router.post("/", authenticateUser, authorizeRoles("ADMIN"), createFacility);
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateFacility);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteFacility);


// ==========================================
// SHARED PROTECTED ROUTES
// ==========================================
// Get specific facility details (Requires login)
router.get("/:id", authenticateUser, getFacilityById);

export default router;