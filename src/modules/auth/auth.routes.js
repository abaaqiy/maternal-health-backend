import express from "express";
import { 
  registerUser, 
  loginUser, 
  getCurrentUser, 
  getAllMothers, 
  assignMotherToFacility, 
  deleteMother 
} from "./auth.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";
import { updateUserProfile } from "./auth.controller.js";

// Add this below your other routes:
router.patch("/profile", authenticateUser, updateUserProfile);
const router = express.Router();

// ==========================================
// PUBLIC ROUTES
// ==========================================
router.post("/register", registerUser);
router.post("/login", loginUser);

// ==========================================
// PROTECTED ROUTES (Requires Login)
// ==========================================
router.get("/me", authenticateUser, getCurrentUser);

// ==========================================
// ADMIN ONLY ROUTES (For Mothers/Patients)
// ==========================================
// Get all mothers (Used by the Admin Dashboard)
router.get(
  "/mothers", 
  authenticateUser, 
  authorizeRoles("ADMIN"), 
  getAllMothers
);

// Assign a mother to a facility
router.patch(
  "/mothers/:id/facility", 
  authenticateUser, 
  authorizeRoles("ADMIN"), 
  assignMotherToFacility
);

// Delete a mother
router.delete(
  "/mothers/:id", 
  authenticateUser, 
  authorizeRoles("ADMIN"), 
  deleteMother
);

export default router;