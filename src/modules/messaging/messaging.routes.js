import express from "express";
import {
  getMyConversations,
  getConversationMessages,
  sendMessage,
  getOrCreateConversation,
  closeConversation,
} from "./messaging.controller.js";
import { authenticateUser } from "../../middleware/auth.middleware.js";

const router = express.Router();

// All messaging routes require an authenticated user
router.use(authenticateUser);

// GET  /api/v1/messaging/conversations
router.get("/conversations", getMyConversations);

// POST /api/v1/messaging/conversations  (create or find an existing conversation)
router.post("/conversations", getOrCreateConversation);

// GET  /api/v1/messaging/conversations/:id/messages
router.get("/conversations/:id/messages", getConversationMessages);

// POST /api/v1/messaging/conversations/:id/messages
router.post("/conversations/:id/messages", sendMessage);

// PATCH /api/v1/messaging/conversations/:id/close
router.patch("/conversations/:id/close", closeConversation);

export default router;