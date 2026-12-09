import http from "http";
import { Server as SocketServer } from "socket.io";
import jwt from "jsonwebtoken";
import app from "./app.js";
import connectDB from "./config/db.js";
import User from "./modules/auth/user.model.js";

const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  process.env.FRONTEND_URL,
  "https://mamacare-plus-frontend.vercel.app",
].filter(Boolean);

const startServer = async () => {
  await connectDB();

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

  // Track online users: Map<userId, Set<socketId>> (multi-tab support)
  const onlineUsers = new Map();
  // Track typing: Map<conversationId, Map<userId, timeoutHandle>>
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
    // Presence: add socket
    const set = onlineUsers.get(socket.userId) || new Set();
    set.add(socket.id);
    onlineUsers.set(socket.userId, set);
    if (set.size === 1) broadcastPresence(socket.userId, true);

    // Send current online list to the freshly-connected client
    socket.emit("presence:list", Array.from(onlineUsers.keys()));

    // Join a conversation room
    socket.on("conversation:join", ({ conversationId }) => {
      if (conversationId) socket.join(`conv:${conversationId}`);
    });

    socket.on("conversation:leave", ({ conversationId }) => {
      if (conversationId) {
        stopTyping(conversationId, socket.userId);
        socket.leave(`conv:${conversationId}`);
      }
    });

    // Typing start
    socket.on("typing:start", ({ conversationId }) => {
      if (!conversationId) return;
      // Auto-stop after 4s of inactivity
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

    // Typing stop
    socket.on("typing:stop", ({ conversationId }) => {
      if (conversationId) stopTyping(conversationId, socket.userId);
    });

    // Disconnect
    socket.on("disconnect", () => {
      const userSockets = onlineUsers.get(socket.userId);
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          onlineUsers.delete(socket.userId);
          broadcastPresence(socket.userId, false);
        }
      }
      // Clear any typing timers this user had
      for (const [convId, convTyping] of typingState.entries()) {
        if (convTyping.has(socket.userId)) stopTyping(convId, socket.userId);
      }
    });
  });

  // Expose io so REST controllers can emit if needed (optional)
  app.set("io", io);

  httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT} (with WebSocket)`);
  });
};

startServer();