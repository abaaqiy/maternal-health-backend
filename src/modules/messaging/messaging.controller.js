import mongoose from "mongoose";
import Conversation from "./conversation.model.js";
import Message from "./message.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import User from "../auth/user.model.js";

// ==========================================
// Helper: resolve the current user's role + worker record
// ==========================================
async function resolveActor(req) {
  const userId = req.user?.userId || req.user?.id;
  const role = req.user?.role;

  if (role === "HEALTH_WORKER") {
    const worker = await HealthcareWorker.findOne({ user: userId });
    return {
      userId,
      role,
      workerId: worker?._id || null,
      motherId: null,
    };
  }

  return {
    userId,
    role,
    workerId: null,
    motherId: userId,
  };
}

// ==========================================
// 1. GET MY CONVERSATIONS
//    Patient: conversations where mother = me
//    Doctor:  conversations where healthcareWorker = my worker profile
// ==========================================
export const getMyConversations = async (req, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor.userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const filter =
      actor.role === "HEALTH_WORKER"
        ? actor.workerId
          ? { healthcareWorker: actor.workerId }
          : { _id: null } // no worker profile => empty list
        : { mother: actor.motherId };

    const conversations = await Conversation.find(filter)
      .populate("mother", "fullName email phone")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName email phone" },
      })
      .sort({ updatedAt: -1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: conversations.length,
      conversations,
    });
  } catch (error) {
    console.error("getMyConversations error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve conversations",
    });
  }
};

// ==========================================
// 2. GET MESSAGES FOR A CONVERSATION
// ==========================================
export const getConversationMessages = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }

    const actor = await resolveActor(req);

    const conversation = await Conversation.findById(id)
      .populate("mother", "fullName email phone")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName email phone" },
      });

    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    // Authorization: participant only
    const isMotherParticipant =
      actor.role === "MOTHER" &&
      String(conversation.mother?._id || conversation.mother) === String(actor.userId);

    const isWorkerParticipant =
      actor.role === "HEALTH_WORKER" &&
      actor.workerId &&
      String(conversation.healthcareWorker?._id || conversation.healthcareWorker) ===
        String(actor.workerId);

    if (!isMotherParticipant && !isWorkerParticipant) {
      return res.status(403).json({ success: false, message: "Not authorized to view this conversation" });
    }

    const messages = await Message.find({ conversation: id })
      .populate("sender", "fullName role")
      .populate({
        path: "replyTo",
        populate: { path: "sender", select: "fullName role" },
      })
      .sort({ createdAt: 1 });

    return res.status(200).json({
      success: true,
      conversation,
      count: messages.length,
      messages,
    });
  } catch (error) {
    console.error("getConversationMessages error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve messages",
    });
  }
};

// ==========================================
// 3. SEND A MESSAGE IN A CONVERSATION
// ==========================================
export const sendMessage = async (req, res) => {
  try {
    const { id } = req.params;
    const { body, content, text, replyToId } = req.body || {};
    const messageText = String(body ?? content ?? text ?? "").trim();

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }
    if (!messageText) {
      return res.status(400).json({ success: false, message: "Message cannot be empty" });
    }

    const actor = await resolveActor(req);

    const conversation = await Conversation.findById(id)
      .populate("mother", "fullName email phone")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName email phone" },
      });

    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const isMotherParticipant =
      actor.role === "MOTHER" &&
      String(conversation.mother?._id || conversation.mother) === String(actor.userId);

    const isWorkerParticipant =
      actor.role === "HEALTH_WORKER" &&
      actor.workerId &&
      String(conversation.healthcareWorker?._id || conversation.healthcareWorker) ===
        String(actor.workerId);

    if (!isMotherParticipant && !isWorkerParticipant) {
      return res.status(403).json({ success: false, message: "Not authorized to message this conversation" });
    }

    // Optional reply reference
    let replyTo = undefined;
    if (replyToId && mongoose.isValidObjectId(replyToId)) {
      const parent = await Message.findOne({ _id: replyToId, conversation: id }).select("_id");
      if (parent) replyTo = parent._id;
    }

    const created = await Message.create({
      conversation: conversation._id,
      sender: actor.userId,
      senderRole: actor.role,
      body: messageText,
      replyTo,
    });

    // Update conversation lastMessage metadata
    conversation.lastMessage = messageText;
    conversation.lastMessageAt = new Date();
    await conversation.save();

    const populated = await Message.findById(created._id)
      .populate("sender", "fullName role")
      .populate({
        path: "replyTo",
        populate: { path: "sender", select: "fullName role" },
      });

    return res.status(201).json({
      success: true,
      message: "Message sent",
      data: populated,
    });
  } catch (error) {
    console.error("sendMessage error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to send message",
    });
  }
};

// ==========================================
// 4. CREATE OR GET CONVERSATION (optional helper)
// ==========================================
export const getOrCreateConversation = async (req, res) => {
  try {
    const { healthcareWorkerId, motherId } = req.body || {};
    const actor = await resolveActor(req);

    const resolvedWorkerId =
      actor.role === "HEALTH_WORKER" ? actor.workerId : healthcareWorkerId;
    const resolvedMotherId = actor.role === "MOTHER" ? actor.motherId : motherId;

    if (!resolvedWorkerId || !resolvedMotherId) {
      return res.status(400).json({
        success: false,
        message: "A doctor and a patient are required to start a conversation",
      });
    }

    if (!mongoose.isValidObjectId(resolvedWorkerId) || !mongoose.isValidObjectId(resolvedMotherId)) {
      return res.status(400).json({ success: false, message: "Invalid participant ID" });
    }

    const workerExists = await HealthcareWorker.findById(resolvedWorkerId).select("_id");
    if (!workerExists) {
      return res.status(404).json({ success: false, message: "Doctor not found" });
    }

    const motherExists = await User.findOne({ _id: resolvedMotherId, role: "MOTHER" }).select("_id");
    if (!motherExists) {
      return res.status(404).json({ success: false, message: "Patient not found" });
    }

    const conversation = await Conversation.findOneAndUpdate(
      { mother: resolvedMotherId, healthcareWorker: resolvedWorkerId },
      {
        $setOnInsert: {
          mother: resolvedMotherId,
          healthcareWorker: resolvedWorkerId,
        },
      },
      { upsert: true, new: true }
    )
      .populate("mother", "fullName email phone")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName email phone" },
      });

    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("getOrCreateConversation error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to open conversation",
    });
  }
};

// ==========================================
// 5. MARK CONVERSATION AS DONE (optional)
// ==========================================
export const closeConversation = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }

    const conversation = await Conversation.findByIdAndUpdate(
      id,
      { $set: { status: "DONE" } },
      { new: true }
    );

    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("closeConversation error:", error);
    return res.status(500).json({ success: false, message: "Unable to close conversation" });
  }
};