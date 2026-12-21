import mongoose from "mongoose";
import Conversation from "./conversation.model.js";
import Message from "./message.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import User from "../auth/user.model.js";

async function resolveActor(req) {
  const userId = req.user?.userId || req.user?.id;
  const role = req.user?.role;

  if (role === "HEALTH_WORKER") {
    const worker = await HealthcareWorker.findOne({ user: userId });
    return { userId, role, workerId: worker?._id || null, motherId: null };
  }
  return { userId, role, workerId: null, motherId: userId };
}

// Populate whichever patient field the model uses
function populateConversation(query) {
  return query
    .populate("mother", "fullName email phone")
    .populate("patient", "fullName email phone")
    .populate({
      path: "healthcareWorker",
      populate: { path: "user", select: "fullName email phone" },
    });
}

export const getMyConversations = async (req, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor.userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    let filter;
    if (actor.role === "HEALTH_WORKER") {
      if (!actor.workerId) {
        return res.status(200).json({ success: true, count: 0, conversations: [] });
      }
      filter = { healthcareWorker: actor.workerId };
    } else {
      filter = { $or: [{ mother: actor.motherId }, { patient: actor.motherId }] };
    }

    const conversations = await populateConversation(
      Conversation.find(filter).sort({ updatedAt: -1, createdAt: -1 })
    );

    // Safety net: if any conversation is missing the patient's fullName in the populate,
    // fetch the mother records directly so the doctor always sees a real name.
    const patientIds = new Set();
    conversations.forEach((c) => {
      const hasName = c.mother?.fullName || c.patient?.fullName;
      if (!hasName) {
        const id = c.mother?._id || c.mother || c.patient?._id || c.patient;
        if (id) patientIds.add(String(id));
      }
    });

    let usersById = {};
    if (patientIds.size > 0) {
      const users = await User.find({ _id: { $in: [...patientIds] } }).select(
        "fullName email phone"
      );
      usersById = Object.fromEntries(users.map((u) => [String(u._id), u]));
    }

    const enriched = conversations.map((c) => {
      const obj = c.toObject();
      const id = String(obj.mother?._id || obj.mother || obj.patient?._id || obj.patient || "");
      const fallbackUser = usersById[id];
      if (fallbackUser && !obj.mother?.fullName && !obj.patient?.fullName) {
        obj.mother = {
          _id: fallbackUser._id,
          fullName: fallbackUser.fullName,
          email: fallbackUser.email,
          phone: fallbackUser.phone,
        };
      }
      return obj;
    });

    return res.status(200).json({
      success: true,
      count: enriched.length,
      conversations: enriched,
    });
  } catch (error) {
    console.error("getMyConversations error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve conversations" });
  }
};

export const getConversationMessages = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }

    const actor = await resolveActor(req);

    const conversation = await populateConversation(Conversation.findById(id));
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const motherId = String(conversation.mother?._id || conversation.mother || conversation.patient?._id || conversation.patient || "");
    const workerId = String(conversation.healthcareWorker?._id || conversation.healthcareWorker || "");

    const isMotherParticipant =
      actor.role === "MOTHER" && String(actor.userId) === motherId;
    const isWorkerParticipant =
      actor.role === "HEALTH_WORKER" && actor.workerId && String(actor.workerId) === workerId;

    if (!isMotherParticipant && !isWorkerParticipant) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }

    // Fallback patient name if populate missed
    const convObj = conversation.toObject();
    if (!convObj.mother?.fullName && !convObj.patient?.fullName && motherId) {
      const m = await User.findById(motherId).select("fullName email phone");
      if (m) {
        convObj.mother = {
          _id: m._id,
          fullName: m.fullName,
          email: m.email,
          phone: m.phone,
        };
      }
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
      conversation: convObj,
      count: messages.length,
      messages,
    });
  } catch (error) {
    console.error("getConversationMessages error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve messages" });
  }
};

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
    const conversation = await populateConversation(Conversation.findById(id));
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const motherId = String(conversation.mother?._id || conversation.mother || conversation.patient?._id || conversation.patient || "");
    const workerId = String(conversation.healthcareWorker?._id || conversation.healthcareWorker || "");

    const isMotherParticipant =
      actor.role === "MOTHER" && String(actor.userId) === motherId;
    const isWorkerParticipant =
      actor.role === "HEALTH_WORKER" && actor.workerId && String(actor.workerId) === workerId;

    if (!isMotherParticipant && !isWorkerParticipant) {
      return res.status(403).json({ success: false, message: "Not authorized" });
    }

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
    return res.status(500).json({ success: false, message: "Unable to send message" });
  }
};

export const getOrCreateConversation = async (req, res) => {
  try {
    const { healthcareWorkerId, motherId } = req.body || {};
    const actor = await resolveActor(req);

    const resolvedWorkerId = actor.role === "HEALTH_WORKER" ? actor.workerId : healthcareWorkerId;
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
    if (!workerExists) return res.status(404).json({ success: false, message: "Doctor not found" });

    const motherExists = await User.findOne({ _id: resolvedMotherId, role: "MOTHER" }).select("_id");
    if (!motherExists) return res.status(404).json({ success: false, message: "Patient not found" });

    const conversation = await populateConversation(
      Conversation.findOneAndUpdate(
        { $or: [{ mother: resolvedMotherId }, { patient: resolvedMotherId }], healthcareWorker: resolvedWorkerId },
        {
          $setOnInsert: {
            mother: resolvedMotherId,
            patient: resolvedMotherId,
            healthcareWorker: resolvedWorkerId,
          },
        },
        { upsert: true, new: true }
      )
    );

    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("getOrCreateConversation error:", error);
    return res.status(500).json({ success: false, message: "Unable to open conversation" });
  }
};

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

    if (!conversation) return res.status(404).json({ success: false, message: "Conversation not found" });
    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("closeConversation error:", error);
    return res.status(500).json({ success: false, message: "Unable to close conversation" });
  }
};