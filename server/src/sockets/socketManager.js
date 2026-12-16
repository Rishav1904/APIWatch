import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { queryOne } from "../config/database.js";
import { logger } from "../config/logger.js";

let ioInstance = null;

export function attachSocketServer(io) {
  ioInstance = io;

  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers.authorization?.startsWith("Bearer ")
          ? socket.handshake.headers.authorization.slice(7).trim()
          : null);

      if (!token) {
        return next(new Error("Authentication required"));
      }
      const payload = jwt.verify(token, env.auth.jwtAccessSecret);
      const user = await queryOne(
        "SELECT id, name, email, is_active FROM users WHERE id = ?",
        [payload.sub],
      );
      if (!user || !user.is_active) {
        return next(new Error("Unauthorized"));
      }
      socket.user = user;
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.user.id}`);

    socket.on("workspace:join", async (workspaceId, ack) => {
      try {
        const wsId = Number(workspaceId);
        if (!Number.isInteger(wsId) || wsId <= 0) {
          if (typeof ack === "function") ack({ ok: false, error: "Invalid workspaceId" });
          return;
        }
        const member = await queryOne(
          "SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?",
          [wsId, socket.user.id],
        );
        if (!member) {
          if (typeof ack === "function") ack({ ok: false, error: "Access denied" });
          return;
        }
        for (const room of socket.rooms) {
          if (room.startsWith("workspace:")) socket.leave(room);
        }
        socket.join(`workspace:${wsId}`);
        if (typeof ack === "function") ack({ ok: true, workspaceId: wsId });
      } catch (err) {
        logger.warn({ err }, "Socket workspace join failed");
        if (typeof ack === "function") ack({ ok: false, error: "Join failed" });
      }
    });

    socket.on("workspace:leave", (workspaceId) => {
      socket.leave(`workspace:${Number(workspaceId)}`);
    });
  });

  return io;
}

export async function evictUserFromWorkspaceRoom(userId, workspaceId) {
  if (!ioInstance || !userId || !workspaceId) return;
  try {
    const sockets = await ioInstance.in(`user:${userId}`).fetchSockets();
    const room = `workspace:${Number(workspaceId)}`;
    for (const s of sockets) {
      s.leave(room);
      s.emit("workspace:access_revoked", { workspaceId: Number(workspaceId) });
    }
  } catch (err) {
    logger.warn({ err, userId, workspaceId }, "Failed to evict socket from workspace room");
  }
}

export function emitWorkspaceEvent(workspaceId, event, payload) {
  if (!ioInstance || !workspaceId) return;
  ioInstance.to(`workspace:${workspaceId}`).emit(event, {
    ...payload,
    workspaceId: Number(workspaceId),
    emittedAt: new Date().toISOString(),
  });
}

export function emitUserEvent(userId, event, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit(event, {
    ...payload,
    emittedAt: new Date().toISOString(),
  });
}
