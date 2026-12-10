import http from "http";
import { Server as SocketServer } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import cron from "node-cron";
import app from "./app.js";
import User from "./modules/auth/user.model.js";
import { sendDailyReminders } from "./modules/appointments/appointment.controller.js";

const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  process.env.FRONTEND_URL,
  "https://mamacare-plus-frontend.vercel.app",
].filter(Boolean);

const startServer = async () => {
  try {
    // 1. Connect to MongoDB
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB Connected successfully");

    // 2. Setup Express and Socket.IO
    const httpServer = http.createServer(app);
    const io = new SocketServer(httpServer, {
      cors: {
        origin: allowedOrigins,
        credentials: true,
      },
    });

    // --- Socket auth ---
    io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        if (!token) return next(new Error("Missing auth token"));

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId);
        if (!user || !user.isActive) return next(new Error("Invalid or inactive user"));

        socket.userId = user._id.toString();
        socket.role = user.role;
        next();
      } catch {
        next(new Error("Authentication failed"));
      }
    });

    // Track online users
    const onlineUsers = new Map();
    const typingState = new Map();

    const broadcastPresence = (userId, isOnline) => {
      io.emit("presence:update", { userId, isOnline });
    };

    const stopTyping = (conversationId, userId) => {
      const convTyping = typingState.get(conversationId);
      if (convTyping) {
        const handle = convTyping.get(userId);
        if (handle) clearTimeout(handle);
        convTyping.delete(userId);
        if (convTyping.size === 0) typingState.delete(conversationId);
      }
      io.to(`conv:${conversationId}`).emit("typing:update", { conversationId, userId, isTyping: false });
    };

    io.on("connection", (socket) => {
      const set = onlineUsers.get(socket.userId) || new Set();
      set.add(socket.id);
      onlineUsers.set(socket.userId, set);
      if (set.size === 1) broadcastPresence(socket.userId, true);

      socket.emit("presence:list", Array.from(onlineUsers.keys()));

      socket.on("conversation:join", ({ conversationId }) => {
        if (conversationId) socket.join(`conv:${conversationId}`);
      });

      socket.on("conversation:leave", ({ conversationId }) => {
        if (conversationId) {
          stopTyping(conversationId, socket.userId);
          socket.leave(`conv:${conversationId}`);
        }
      });

      socket.on("typing:start", ({ conversationId }) => {
        if (!conversationId) return;
        const convTyping = typingState.get(conversationId) || new Map();
        const existing = convTyping.get(socket.userId);
        if (existing) clearTimeout(existing);

        const timeout = setTimeout(() => stopTyping(conversationId, socket.userId), 4000);
        convTyping.set(socket.userId, timeout);
        typingState.set(conversationId, convTyping);

        socket.to(`conv:${conversationId}`).emit("typing:update", {
          conversationId,
          userId: socket.userId,
          isTyping: true,
        });
      });

      socket.on("typing:stop", ({ conversationId }) => {
        if (conversationId) stopTyping(conversationId, socket.userId);
      });

      socket.on("disconnect", () => {
        const userSockets = onlineUsers.get(socket.userId);
        if (userSockets) {
          userSockets.delete(socket.id);
          if (userSockets.size === 0) {
            onlineUsers.delete(socket.userId);
            broadcastPresence(socket.userId, false);
          }
        }
        for (const [convId, convTyping] of typingState.entries()) {
          if (convTyping.has(socket.userId)) stopTyping(convId, socket.userId);
        }
      });
    });

    app.set("io", io);

    // 3. Start listening
    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT} (with WebSocket)`);

      // 4. Schedule the Cron Job for daily reminders
      cron.schedule("0 8 * * *", () => {
        console.log("Running daily appointment reminder cron job...");
        sendDailyReminders();
      });
      
      // FOR TESTING: Uncomment the line below to run 10 seconds after startup
      // setTimeout(() => sendDailyReminders(), 10000);
    });
    
  } catch (error) {
    console.error("FAILED TO START SERVER:", error);
    process.exit(1);
  }
};

startServer();