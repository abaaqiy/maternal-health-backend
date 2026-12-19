import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
  {
    mother: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    healthcareWorker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HealthcareWorker",
      required: true,
      index: true,
    },

    lastMessage: {
      type: String,
      trim: true,
      default: "",
    },
    lastMessageAt: {
      type: Date,
      default: null,
    },

    // Communication status — matches the "Communication Management" inbox
    //   UNREAD          → new message from the other party not yet read
    //   ASSIGNED_DOCTOR → a doctor is assigned to the patient's appointment
    //   RESOLVED        → conversation read and addressed
    //   DONE            → appointment completed / closed
    status: {
      type: String,
      enum: ["UNREAD", "ASSIGNED_DOCTOR", "RESOLVED", "DONE"],
      default: "UNREAD",
      index: true,
    },
  },
  { timestamps: true }
);

// Prevent duplicate conversation per mother-worker pair
conversationSchema.index({ mother: 1, healthcareWorker: 1 }, { unique: true });

const Conversation = mongoose.model("Conversation", conversationSchema);
export default Conversation;