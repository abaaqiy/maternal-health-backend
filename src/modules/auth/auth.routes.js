import express from "express";
import {
  registerUser,
  verifyEmail,
  loginUser,
  verifyLogin,
  getCurrentUser,
  getAllMothers,
  assignMotherToFacility,
  deleteMother,
  updateUserProfile,
} from "./auth.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

// ==========================================
// PUBLIC ROUTES
// ==========================================
router.post("/register", registerUser);
router.post("/verify-email", verifyEmail);
router.post("/login", loginUser);
router.post("/verify-login", verifyLogin);

// ==========================================
// PROTECTED ROUTES
// ==========================================
router.get("/me", authenticateUser, getCurrentUser);
router.patch("/profile", authenticateUser, updateUserProfile);

// ==========================================
// ADMIN ONLY ROUTES
// ==========================================
router.get("/mothers", authenticateUser, authorizeRoles("ADMIN"), getAllMothers);
router.patch(
  "/mothers/:id/facility",
  authenticateUser,
  authorizeRoles("ADMIN"),
  assignMotherToFacility
);
router.delete("/mothers/:id", authenticateUser, authorizeRoles("ADMIN"), deleteMother);

export default router;