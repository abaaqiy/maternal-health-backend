import express from "express";
import {
  createRecord,
  getMyRecords,
  getWorkerRecords,
  getRecordsByMother,
  getRecordById,
  updateRecord,
} from "./maternal-record.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

router.post("/", authenticateUser, authorizeRoles("HEALTH_WORKER"), createRecord);

router.get("/my-records", authenticateUser, authorizeRoles("MOTHER"), getMyRecords);
router.get("/worker-records", authenticateUser, authorizeRoles("HEALTH_WORKER"), getWorkerRecords);
router.get("/mother/:motherId", authenticateUser, getRecordsByMother);
router.get("/:id", authenticateUser, getRecordById);

router.patch("/:id", authenticateUser, authorizeRoles("HEALTH_WORKER"), updateRecord);

export default router;