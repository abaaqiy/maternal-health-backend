import express from "express";
import { createRecord, getMyRecords, getWorkerRecords } from "./maternal-record.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";
import { authorizeRoles } from "../../middleware/role.middleware.js";

const router = express.Router();

router.post("/", authenticateUser, authorizeRoles("HEALTH_WORKER"), createRecord);
router.get("/my-records", authenticateUser, authorizeRoles("MOTHER"), getMyRecords);
router.get("/worker-records", authenticateUser, authorizeRoles("HEALTH_WORKER"), getWorkerRecords);

export default router;