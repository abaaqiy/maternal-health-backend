import express from "express";
import {
  registerUser,
  verifySignup,
  loginUser,
  forgotPassword,
  resetPassword,
  getCurrentUser,
  getAllMothers,
  assignMotherToFacility,
  deleteMother,
  updateUserProfile,
} from "./auth.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

// Public
router.post("/register", registerUser);
router.post("/verify-signup", verifySignup);
router.post("/login", loginUser);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

// Protected
router.get("/me", authenticateUser, getCurrentUser);
router.patch("/profile", authenticateUser, updateUserProfile);

// Admin
router.get("/mothers", authenticateUser, authorizeRoles("ADMIN"), getAllMothers);
router.patch("/mothers/:id/facility", authenticateUser, authorizeRoles("ADMIN"), assignMotherToFacility);
router.delete("/mothers/:id", authenticateUser, authorizeRoles("ADMIN"), deleteMother);

export default router;