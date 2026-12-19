import mongoose from "mongoose";
import Conversation from "./conversation.model.js";
import Message from "./message.model.js";
import User from "../auth/user.model.js";
import HealthcareWorker from "../healthcare-workers/healthcare-worker.model.js";
import Appointment from "../appointments/appointment.model.js";

// Find a conversation only if the logged-in user is a participant
const getUserConversationFilter = async (userId, role) => {
  if (role === "MOTHER") {
    return { mother: new mongoose.Types.ObjectId(userId) };
  }
  if (role === "HEALTH_WORKER") {
    const worker = await HealthcareWorker.findOne({ user: userId });
    if (!worker) return null;
    return { healthcareWorker: worker._id };
  }
  return null;
};

// 1. Create or retrieve a conversation
export const createConversation = async (req, res) => {
  try {
    const { motherId, healthcareWorkerId } = req.body;

    let mother;
    let worker;

    if (req.user.role === "MOTHER") {
      mother = req.user.userId;
      if (!mongoose.isValidObjectId(healthcareWorkerId)) {
        return res.status(400).json({ success: false, message: "A valid healthcareWorkerId is required" });
      }
      worker = await HealthcareWorker.findById(healthcareWorkerId);
    } else if (req.user.role === "HEALTH_WORKER") {
      if (!mongoose.isValidObjectId(motherId)) {
        return res.status(400).json({ success: false, message: "A valid motherId is required" });
      }
      const motherProfile = await User.findOne({ _id: motherId, role: "MOTHER", isActive: true });
      const workerProfile = await HealthcareWorker.findOne({ user: req.user.userId });
      if (!workerProfile) {
        return res.status(404).json({ success: false, message: "Healthcare worker profile not found" });
      }
      worker = workerProfile;
      mother = motherProfile?._id;
    } else {
      return res.status(403).json({
        success: false,
        message: "Only mothers and healthcare workers can create conversations",
      });
    }

    if (!worker || !mother) {
      return res.status(404).json({ success: false, message: "Mother or healthcare worker not found" });
    }

    const relationshipExists = await Appointment.exists({
      mother,
      healthcareWorker: worker._id,
    });
    if (!relationshipExists) {
      return res.status(403).json({
        success: false,
        message: "You can only message a healthcare worker connected to your patient record",
      });
    }

    let conversation = await Conversation.findOne({ mother, healthcareWorker: worker._id });
    if (!conversation) {
      try {
        conversation = await Conversation.create({ mother, healthcareWorker: worker._id });
      } catch (error) {
        if (error.code !== 11000) throw error;
        conversation = await Conversation.findOne({ mother, healthcareWorker: worker._id });
      }
    }

    return res.status(200).json({ success: true, message: "Conversation retrieved successfully", conversation });
  } catch (error) {
    console.error("Create conversation error:", error);
    return res.status(500).json({ success: false, message: "Unable to create conversation" });
  }
};

// 2. Get conversations belonging to the logged-in user
export const getMyConversations = async (req, res) => {
  try {
    const filter = await getUserConversationFilter(req.user.userId, req.user.role);
    if (!filter) {
      return res.status(403).json({ success: false, message: "You are not authorised to view conversations" });
    }

    const conversations = await Conversation.find(filter)
      .populate("mother", "fullName email phone")
      .populate({
        path: "healthcareWorker",
        populate: { path: "user", select: "fullName email phone" },
      })
      .sort({ lastMessageAt: -1, updatedAt: -1 });

    return res.status(200).json({ success: true, count: conversations.length, conversations });
  } catch (error) {
    console.error("Get conversations error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve conversations" });
  }
};

// 3. Get messages in a conversation
export const getConversationMessages = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }
    const filter = await getUserConversationFilter(req.user.userId, req.user.role);
    if (!filter) {
      return res.status(403).json({ success: false, message: "You are not authorised to view this conversation" });
    }
    const conversation = await Conversation.findOne({ _id: req.params.id, ...filter });
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const messages = await Message.find({ conversation: conversation._id })
      .populate("sender", "fullName role")
      .populate({
        path: "replyTo",
        select: "body sender createdAt",
        populate: { path: "sender", select: "fullName" },
      })
      .sort({ createdAt: 1 });

    return res.status(200).json({ success: true, count: messages.length, conversation, messages });
  } catch (error) {
    console.error("Get messages error:", error);
    return res.status(500).json({ success: false, message: "Unable to retrieve messages" });
  }
};

// 4. Send a message
export const sendMessage = async (req, res) => {
  try {
    const { body, replyTo } = req.body;
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }
    if (typeof body !== "string" || !body.trim()) {
      return res.status(400).json({ success: false, message: "Message body is required" });
    }
    if (body.trim().length > 5000) {
      return res.status(400).json({ success: false, message: "Message cannot exceed 5000 characters" });
    }

    const filter = await getUserConversationFilter(req.user.userId, req.user.role);
    if (!filter) {
      return res.status(403).json({ success: false, message: "You are not authorised to send messages" });
    }

    const conversation = await Conversation.findOne({ _id: req.params.id, ...filter });
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    let validReplyTo = null;
    if (replyTo) {
      if (!mongoose.isValidObjectId(replyTo)) {
        return res.status(400).json({ success: false, message: "Invalid replyTo message ID" });
      }
      const replied = await Message.findOne({ _id: replyTo, conversation: conversation._id });
      if (!replied) {
        return res.status(404).json({ success: false, message: "Replied message not found" });
      }
      validReplyTo = replied._id;
    }

    const message = await Message.create({
      conversation: conversation._id,
      sender: req.user.userId,
      body: body.trim(),
      replyTo: validReplyTo,
    });

    // Update conversation metadata + flip status to UNREAD
    conversation.lastMessage = body.trim();
    conversation.lastMessageAt = message.createdAt;
    conversation.status = "UNREAD";
    await conversation.save();

    const populated = await Message.findById(message._id)
      .populate("sender", "fullName role")
      .populate({
        path: "replyTo",
        select: "body sender createdAt",
        populate: { path: "sender", select: "fullName" },
      });

    return res.status(201).json({ success: true, message: "Message sent successfully", data: populated });
  } catch (error) {
    console.error("Send message error:", error);
    return res.status(500).json({ success: false, message: "Unable to send message" });
  }
};

// 5. Mark messages as read — also flips conversation to RESOLVED if nothing unread remains
export const markMessagesAsRead = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }
    const filter = await getUserConversationFilter(req.user.userId, req.user.role);
    if (!filter) {
      return res.status(403).json({ success: false, message: "You are not authorised to update this conversation" });
    }
    const conversation = await Conversation.findOne({ _id: req.params.id, ...filter });
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const result = await Message.updateMany(
      { conversation: conversation._id, sender: { $ne: req.user.userId }, readAt: null },
      { $set: { readAt: new Date() } }
    );

    // If no unread messages from the other party remain, mark RESOLVED (unless DONE)
    const remainingUnread = await Message.countDocuments({
      conversation: conversation._id,
      sender: { $ne: req.user.userId },
      readAt: null,
    });
    if (remainingUnread === 0 && conversation.status !== "DONE") {
      conversation.status = "RESOLVED";
      await conversation.save();
    }

    return res.status(200).json({ success: true, message: "Messages marked as read", modifiedCount: result.modifiedCount });
  } catch (error) {
    console.error("Mark messages as read error:", error);
    return res.status(500).json({ success: false, message: "Unable to mark messages as read" });
  }
};