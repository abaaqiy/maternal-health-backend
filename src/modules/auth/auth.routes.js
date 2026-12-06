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

const router = express.Router();

router.post("/register", registerUser);
router.post("/login", loginUser);
router.get("/me", authenticateUser, getCurrentUser);

// Admin Routes for Mothers
router.get("/mothers", authenticateUser, authorizeRoles("ADMIN"), getAllMothers);
router.patch("/mothers/:id/facility", authenticateUser, authorizeRoles("ADMIN"), assignMotherToFacility);
router.delete("/mothers/:id", authenticateUser, authorizeRoles("ADMIN"), deleteMother);

export default router;