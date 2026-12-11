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

// THIS LINE IS CRUCIAL AND WAS MISSING
const router = express.Router(); 

// ==========================================
// PUBLIC ROUTES
// ==========================================
router.get("/", getFacilities); 

// ==========================================
// FACILITY ADMIN ROUTES
// ==========================================
router.get("/my-workers", authenticateUser, authorizeRoles("FACILITY_ADMIN"), getMyFacilityWorkers);
router.post("/workers", authenticateUser, authorizeRoles("FACILITY_ADMIN"), createFacilityWorker);
router.patch("/workers/:id/deactivate", authenticateUser, authorizeRoles("FACILITY_ADMIN"), deactivateFacilityWorker);
router.get("/my-appointments", authenticateUser, authorizeRoles("FACILITY_ADMIN"), getMyFacilityAppointments);

// ==========================================
// PLATFORM ADMIN ROUTES
// ==========================================
router.post("/", authenticateUser, authorizeRoles("ADMIN"), createFacility);
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateFacility);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteFacility);

// ==========================================
// SHARED PROTECTED ROUTES
// ==========================================
router.get("/:id", authenticateUser, getFacilityById);

// THIS IS THE EXPORT THAT WAS CRASHING
export default router;