// Live updates over WebSockets.
// The server only sends small "something changed" messages, like { type: "orders" }.
// Pages then reload that data through the normal API, so they always show
// exactly what is in the database.
import type { IncomingMessage, Server } from "node:http";
import jwt from "jsonwebtoken";
import { WebSocket, WebSocketServer } from "ws";
import { COOKIE_NAME } from "./auth.js";
import { config } from "./config.js";
import { prisma } from "./db.js";

export type LiveTopic = "orders" | "menu";

const wss = new WebSocketServer({ noServer: true });

// Read our login cookie from the raw request (Express middleware doesn't run here).
function sessionToken(req: IncomingMessage) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE_NAME) return decodeURIComponent(rest.join("="));
  }
  return null;
}

// Same rules as requireAuth: valid token and an active staff member.
async function isLoggedIn(req: IncomingMessage) {
  const token = sessionToken(req);
  if (!token) return false;
  try {
    const { staffId } = jwt.verify(token, config.jwtSecret) as { staffId: number };
    const staff = await prisma.staff.findUnique({ where: { id: staffId } });
    return Boolean(staff?.active);
  } catch {
    return false;
  }
}

// A browser asks to "upgrade" a normal HTTP request into a WebSocket.
// We only accept it on /ws and only for logged-in staff.
export function attachLiveUpdates(server: Server) {
  server.on("upgrade", async (req, socket, head) => {
    if (req.url !== "/ws" || !(await isLoggedIn(req))) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
}

// Tell every connected page that some data changed.
export function broadcast(type: LiveTopic) {
  const message = JSON.stringify({ type });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}
