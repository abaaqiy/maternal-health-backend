import express from "express";
import { 
  createFacility, 
  getFacilities, 
  getFacilityById, 
  updateFacility, 
  deleteFacility 
} from "./facility.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

router.post("/", authenticateUser, authorizeRoles("ADMIN"), createFacility);
router.get("/", authenticateUser, getFacilities);
router.get("/:id", authenticateUser, getFacilityById);
router.patch("/:id", authenticateUser, authorizeRoles("ADMIN"), updateFacility);
router.delete("/:id", authenticateUser, authorizeRoles("ADMIN"), deleteFacility);

export default router;