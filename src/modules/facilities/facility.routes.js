import express from "express";
import { 
  createFacility, getFacilities, getFacilityById, updateFacility, deleteFacility,
  getMyFacilityWorkers, getMyFacilityAppointments, createFacilityWorker, 
  deactivateFacilityWorker, validateFacilityWorker, assignDoctorToAppointment
} from "./facility.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

router.get("/", getFacilities); 

// FACILITY ADMIN ROUTES
router.get("/my-workers", authenticateUser, authorizeRoles("FACILITY_ADMIN"), getMyFacilityWorkers);
router.post("/workers", authenticateUser, authorizeRoles("FACILITY_ADMIN"), createFacilityWorker);
router.patch("/workers/:id/deactivate", authenticateUser, authorizeRoles("FACILITY_ADMIN"), deactivateFacilityWorker);
router.patch("/workers/:id/validate", authenticateUser, authorizeRoles("FACILITY_ADMIN"), validateFacilityWorker);
router.get("/my-appointments", authenticateUser, authorizeRoles("FACILITY_ADMIN"), getMyFacilityAppointments);
router.patch("/appointments/assign", authenticateUser, authorizeRoles("FACILITY_ADMIN"), assignDoctorToAppointment);

// PLATFORM ADMIN ROUTES
router.post("/", authenticateUser, authorizeRoles("ADMIN"), createFacility);
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateFacility);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteFacility);
router.get("/:id", authenticateUser, authorizeRoles("ADMIN"), getFacilityById);

export default router;