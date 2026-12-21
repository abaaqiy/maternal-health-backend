import mongoose from "mongoose";
import Conversation from "./conversation.model.js";
import Message from "./message.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import User from "../auth/user.model.js";

// Helper: safely resolve actor from JWT middleware
async function resolveActor(req) {
  const userId = req.user?.userId || req.user?.id || req.user?._id;
  const role = req.user?.role;

  if (!userId) {
    return { userId: null, role, workerId: null, motherId: null };
  }

  if (role === "HEALTH_WORKER") {
    const worker = await HealthcareWorker.findOne({ user: userId }).select("_id user");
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

// Helper: inspect which patient field exists on Conversation schema
function getPatientFieldName() {
  const paths = Conversation.schema.paths;
  if (paths.mother) return "mother";
  if (paths.patient) return "patient";
  return null;
}

// Helper: safely populate only fields that exist in schema
function populateConversationQuery(query) {
  const patientField = getPatientFieldName();
  if (patientField) {
    query = query.populate(patientField, "fullName email phone");
  }
  if (Conversation.schema.paths.healthcareWorker) {
    query = query.populate({
      path: "healthcareWorker",
      populate: { path: "user", select: "fullName email phone" },
    });
  }
  return query;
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

    const patientField = getPatientFieldName();
    let filter = {};

    if (actor.role === "HEALTH_WORKER") {
      if (!actor.workerId) {
        return res.status(200).json({ success: true, count: 0, conversations: [] });
      }
      filter = { healthcareWorker: actor.workerId };
    } else {
      if (!patientField) {
        return res.status(500).json({
          success: false,
          message: "Conversation model is missing the patient/mother field",
        });
      }
      filter = { [patientField]: actor.motherId };
    }

    const conversations = await populateConversationQuery(
      Conversation.find(filter).sort({ updatedAt: -1, createdAt: -1 })
    ).lean();

    // Safety net: resolve missing patient fullName directly from User collection
    const patientFieldUsed = patientField || "mother";
    const missingIds = new Set();

    conversations.forEach((c) => {
      const ref = c[patientFieldUsed] || c.mother || c.patient;
      const hasName = ref && typeof ref === "object" && ref.fullName;
      if (!hasName) {
        const id = ref && typeof ref === "object" ? ref._id || ref.id : ref;
        if (id) missingIds.add(String(id));
      }
    });

    let usersMap = {};
    if (missingIds.size > 0) {
      const users = await User.find({ _id: { $in: [...missingIds] } }).select(
        "fullName email phone"
      );
      usersMap = Object.fromEntries(users.map((u) => [String(u._id), u]));
    }

    const enriched = conversations.map((c) => {
      const ref = c[patientFieldUsed] || c.mother || c.patient;
      const id = ref && typeof ref === "object" ? String(ref._id || ref.id) : String(ref || "");
      const fallback = usersMap[id];

      // Ensure the doctor always gets a populated mother/patient object
      if (fallback && !(ref && typeof ref === "object" && ref.fullName)) {
        const populatedPatient = {
          _id: fallback._id,
          fullName: fallback.fullName,
          email: fallback.email,
          phone: fallback.phone,
        };
        c[patientFieldUsed] = populatedPatient;
        c.mother = populatedPatient;
        c.patient = populatedPatient;
      }

      // Normalize doctor name
      const workerUser = c.healthcareWorker?.user;
      if (workerUser && !c.healthcareWorker.fullName) {
        c.healthcareWorker.fullName = workerUser.fullName;
      }

      return c;
    });

    return res.status(200).json({
      success: true,
      count: enriched.length,
      conversations: enriched,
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

    const actor = await resolveActor(req);
    if (!actor.userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const conversation = await populateConversationQuery(Conversation.findById(id)).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    // Resolve participant IDs safely
    const patientRef = conversation.mother || conversation.patient || null;
    const patientId = patientRef
      ? String(typeof patientRef === "object" ? patientRef._id || patientRef.id : patientRef)
      : "";
    const workerId = String(
      conversation.healthcareWorker?._id || conversation.healthcareWorker || ""
    );

    // Verify access
    if (actor.role === "HEALTH_WORKER") {
      if (!actor.workerId || workerId !== String(actor.workerId)) {
        return res.status(403).json({ success: false, message: "Not authorized" });
      }
    } else {
      if (patientId !== String(actor.userId)) {
        return res.status(403).json({ success: false, message: "Not authorized" });
      }
    }

    // Fallback: ensure patient name is populated
    if (patientId && (!patientRef || !patientRef.fullName)) {
      const userDoc = await User.findById(patientId).select("fullName email phone").lean();
      if (userDoc) {
        conversation.mother = userDoc;
        conversation.patient = userDoc;
      }
    }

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
    if (!actor.userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const conversation = await populateConversationQuery(Conversation.findById(id)).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const patientRef = conversation.mother || conversation.patient || null;
    const patientId = patientRef
      ? String(typeof patientRef === "object" ? patientRef._id || patientRef.id : patientRef)
      : "";
    const workerId = String(
      conversation.healthcareWorker?._id || conversation.healthcareWorker || ""
    );

    if (actor.role === "HEALTH_WORKER") {
      if (!actor.workerId || workerId !== String(actor.workerId)) {
        return res.status(403).json({ success: false, message: "Not authorized" });
      }
    } else {
      if (patientId !== String(actor.userId)) {
        return res.status(403).json({ success: false, message: "Not authorized" });
      }
    }

    let replyTo = undefined;
    if (replyToId && mongoose.isValidObjectId(replyToId)) {
      const parent = await Message.findOne({ _id: replyToId, conversation: id }).select("_id").lean();
      if (parent) replyTo = parent._id;
    }

    const created = await Message.create({
      conversation: conversation._id,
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

    const patientField = getPatientFieldName();
    if (!patientField) {
      return res.status(500).json({
        success: false,
        message: "Conversation model is missing patient/mother field",
      });
    }

    const updateSet = {
      healthcareWorker: resolvedWorkerId,
      [patientField]: resolvedMotherId,
    };

    const conversation = await populateConversationQuery(
      Conversation.findOneAndUpdate(
        { [patientField]: resolvedMotherId, healthcareWorker: resolvedWorkerId },
        { $setOnInsert: updateSet },
        { upsert: true, new: true }
      )
    ).lean();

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

    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    return res.status(200).json({ success: true, conversation });
  } catch (error) {
    console.error("[closeConversation] ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to close conversation",
    });
  }
};