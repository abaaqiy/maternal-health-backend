import mongoose from "mongoose";
import Conversation from "./conversation.model.js";
import Message from "./message.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import User from "../auth/user.model.js";

async function resolveActor(req) {
  const userId = req.user?.userId || req.user?.id || req.user?._id;
  const role = req.user?.role;

  if (role === "HEALTH_WORKER") {
    const worker = await HealthcareWorker.findOne({ user: userId }).select("_id");
    return { userId, role, workerId: worker?._id || null, motherId: null };
  }
  return { userId, role, workerId: null, motherId: userId };
}

// Extract patient User ID from any of the common field shapes
function extractPatientUserId(conv) {
  const candidates = [
    conv.mother,
    conv.patient,
    conv.motherId,
    conv.patientId,
    conv.user,
    conv.participant,
  ];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === "string" && mongoose.isValidObjectId(c)) return c;
    if (typeof c === "object") {
      const id = c._id || c.id;
      if (id && mongoose.isValidObjectId(id)) return String(id);
    }
  }
  return null;
}

function extractWorkerId(conv) {
  const c = conv.healthcareWorker || conv.worker || conv.doctor;
  if (!c) return null;
  if (typeof c === "string" && mongoose.isValidObjectId(c)) return c;
  if (typeof c === "object") {
    const id = c._id || c.id;
    if (id && mongoose.isValidObjectId(id)) return String(id);
  }
  return null;
}

// Manually hydrate each conversation with real patient + doctor data
async function hydrateConversations(rawConversations) {
  const patientIds = new Set();
  const workerIds = new Set();

  rawConversations.forEach((c) => {
    const pid = extractPatientUserId(c);
    if (pid) patientIds.add(pid);
    const wid = extractWorkerId(c);
    if (wid) workerIds.add(wid);
  });

  const [patients, workers] = await Promise.all([
    patientIds.size
      ? User.find({ _id: { $in: [...patientIds] } }).select("fullName email phone").lean()
      : Promise.resolve([]),
    workerIds.size
      ? HealthcareWorker.find({ _id: { $in: [...workerIds] } })
          .populate("user", "fullName email phone")
          .lean()
      : Promise.resolve([]),
  ]);

  const patientMap = Object.fromEntries(patients.map((u) => [String(u._id), u]));
  const workerMap = Object.fromEntries(workers.map((w) => [String(w._id), w]));

  return rawConversations.map((c) => {
    const pid = extractPatientUserId(c);
    const wid = extractWorkerId(c);

    const patient = pid ? patientMap[pid] : null;
    const worker = wid ? workerMap[wid] : null;

    // Attach a normalized `mother` object (and mirror to `patient` for safety)
    const patientObj = patient
      ? {
          _id: patient._id,
          fullName: patient.fullName || "Patient",
          email: patient.email,
          phone: patient.phone || null,
        }
      : c.mother && typeof c.mother === "object"
      ? c.mother
      : null;

    const workerObj = worker
      ? {
          _id: worker._id,
          user: worker.user || null,
          fullName: worker.user?.fullName || "Doctor",
          phone: worker.user?.phone || null,
        }
      : c.healthcareWorker && typeof c.healthcareWorker === "object"
      ? c.healthcareWorker
      : null;

    return {
      ...c,
      mother: patientObj,
      patient: patientObj,
      healthcareWorker: workerObj,
    };
  });
}

// ==========================================
// 1. GET MY CONVERSATIONS
// ==========================================
export const getMyConversations = async (req, res) => {
  try {
    const actor = await resolveActor(req);
    if (!actor.userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    let query = {};
    if (actor.role === "HEALTH_WORKER") {
      if (!actor.workerId) {
        return res.status(200).json({ success: true, count: 0, conversations: [] });
      }
      query = {
        $or: [
          { healthcareWorker: actor.workerId },
          { healthcareWorker: String(actor.workerId) },
          { worker: actor.workerId },
          { doctor: actor.workerId },
        ],
      };
    } else {
      query = {
        $or: [
          { mother: actor.userId },
          { patient: actor.userId },
          { motherId: actor.userId },
          { patientId: actor.userId },
        ],
      };
    }

    const raw = await Conversation.find(query)
      .sort({ updatedAt: -1, createdAt: -1 })
      .lean();

    const hydrated = await hydrateConversations(raw);

    return res.status(200).json({
      success: true,
      count: hydrated.length,
      conversations: hydrated,
    });
  } catch (error) {
    console.error("[getMyConversations] ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to retrieve conversations",
    });
  }
};

// ==========================================
// 2. GET CONVERSATION MESSAGES
// ==========================================
export const getConversationMessages = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }

    const raw = await Conversation.findById(id).lean();
    if (!raw) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const [conversation] = await hydrateConversations([raw]);

    const messages = await Message.find({ conversation: id })
      .populate("sender", "fullName role")
      .populate({
        path: "replyTo",
        populate: { path: "sender", select: "fullName role" },
      })
      .sort({ createdAt: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      conversation,
      count: messages.length,
      messages,
    });
  } catch (error) {
    console.error("[getConversationMessages] ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to retrieve messages",
    });
  }
};

// ==========================================
// 3. SEND MESSAGE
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

    const conversationRaw = await Conversation.findById(id).lean();
    if (!conversationRaw) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    let replyTo = undefined;
    if (replyToId && mongoose.isValidObjectId(replyToId)) {
      const parent = await Message.findOne({ _id: replyToId, conversation: id }).select("_id").lean();
      if (parent) replyTo = parent._id;
    }

    const created = await Message.create({
      conversation: id,
      sender: actor.userId,
      senderRole: actor.role,
      body: messageText,
      replyTo,
    });

    await Conversation.findByIdAndUpdate(id, {
      $set: {
        lastMessage: messageText,
        lastMessageAt: new Date(),
      },
    });

    const populated = await Message.findById(created._id)
      .populate("sender", "fullName role")
      .populate({
        path: "replyTo",
        populate: { path: "sender", select: "fullName role" },
      })
      .lean();

    return res.status(201).json({
      success: true,
      message: "Message sent",
      data: populated,
    });
  } catch (error) {
    console.error("[sendMessage] ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to send message",
    });
  }
};

// ==========================================
// 4. GET OR CREATE CONVERSATION
// ==========================================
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

    const existing = await Conversation.findOne({
      $or: [
        { mother: resolvedMotherId, healthcareWorker: resolvedWorkerId },
        { patient: resolvedMotherId, healthcareWorker: resolvedWorkerId },
      ],
    });

    if (existing) {
      const [conversation] = await hydrateConversations([existing.toObject()]);
      return res.status(200).json({ success: true, conversation });
    }

    const created = await Conversation.create({
      mother: resolvedMotherId,
      patient: resolvedMotherId,
      healthcareWorker: resolvedWorkerId,
    });

    const [conversation] = await hydrateConversations([created.toObject()]);
    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("[getOrCreateConversation] ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to open conversation",
    });
  }
};

// ==========================================
// 5. CLOSE CONVERSATION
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
    ).lean();

    if (!conversation) return res.status(404).json({ success: false, message: "Conversation not found" });
    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("[closeConversation] ERROR:", error);
    return res.status(500).json({ success: false, message: "Unable to close conversation" });
  }
};