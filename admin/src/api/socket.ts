import { io, Socket } from "socket.io-client";
import type { AdminLiveEvent } from "../types";
import { getApiOrigin } from "./client";

export function connectAdminMonitorSocket(
  token: string,
  handlers: {
    onConnectChange: (connected: boolean) => void;
    onEvent: (event: AdminLiveEvent) => void;
  },
): () => void {
  const origin = getApiOrigin();
  const socket: Socket = io(origin, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnectionAttempts: 10,
    reconnectionDelay: 2000,
  });

  socket.on("connect", () => handlers.onConnectChange(true));
  socket.on("disconnect", () => handlers.onConnectChange(false));
  socket.on("connect_error", () => handlers.onConnectChange(false));
  socket.on("admin_event", (event: AdminLiveEvent) => {
    handlers.onEvent(event);
  });

  return () => {
    socket.removeAllListeners();
    socket.disconnect();
  };
}
