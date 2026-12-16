import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { getAccessToken } from "../api/client.js";
import { useAuth } from "./AuthContext.jsx";

const SocketContext = createContext({ socket: null, connected: false });

export function SocketProvider({ children }) {
  const { user, activeWorkspaceId, refreshWorkspaces } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const prevWorkspaceRef = useRef(null);

  useEffect(() => {
    const token = getAccessToken();
    if (!user || !token) {
      setSocket(null);
      setConnected(false);
      return;
    }

    const s = io("/", {
      path: "/socket.io",
      auth: { token },
      reconnection: true,
      reconnectionDelay: 1500,
    });

    s.io.on("reconnect_attempt", () => {
      s.auth = { token: getAccessToken() };
    });

    s.on("connect", () => {
      setConnected(true);
      if (activeWorkspaceId) {
        s.emit("workspace:join", activeWorkspaceId);
        prevWorkspaceRef.current = activeWorkspaceId;
      }
    });

    s.on("disconnect", () => {
      setConnected(false);
    });

    s.on("workspace:access_revoked", () => {
      refreshWorkspaces().catch(() => {});
    });

    setSocket(s);

    return () => {
      s.disconnect();
      setSocket(null);
      setConnected(false);
      prevWorkspaceRef.current = null;
    };
  }, [user?.id, refreshWorkspaces]);

  useEffect(() => {
    if (!socket || !connected) return;
    if (prevWorkspaceRef.current && prevWorkspaceRef.current !== activeWorkspaceId) {
      socket.emit("workspace:leave", prevWorkspaceRef.current);
    }
    if (activeWorkspaceId) {
      socket.emit("workspace:join", activeWorkspaceId);
      prevWorkspaceRef.current = activeWorkspaceId;
    }
  }, [socket, connected, activeWorkspaceId]);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}

export function useSocketEvent(eventName, handler) {
  const { socket } = useSocket();
  useEffect(() => {
    if (!socket || !eventName) return;
    socket.on(eventName, handler);
    return () => {
      socket.off(eventName, handler);
    };
  }, [socket, eventName, handler]);
}
