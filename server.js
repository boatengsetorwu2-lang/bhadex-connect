const express = require("express");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: "/signal", maxPayload: 1024 * 1024 });
const PORT = process.env.PORT || 3000;
const rooms = new Map();
const CODE_TTL_MS = 5 * 60 * 1000;

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self)");
  next();
});
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public"), { etag: true, maxAge: "1h", setHeaders(res, filePath) { if (filePath.endsWith(".html") || filePath.endsWith("service-worker.js")) res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate"); } }));

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    ok: true,
    name: "BHADEX NEXUS",
    product: "BHADEX CONNECT",
    pairing: "available",
    messaging: "available",
    websocket: "available",
    uptimeSeconds: Math.floor(process.uptime())
  });
});

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function removeRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  clearTimeout(room.timer);
  rooms.delete(code);
}
function newCode() {
  let code;
  do { code = String(crypto.randomInt(0, 1000000)).padStart(6, "0"); } while (rooms.has(code));
  return code;
}

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return send(ws, { type: "error", message: "Invalid message." }); }

    if (!msg || typeof msg !== "object" || Array.isArray(msg) || typeof msg.type !== "string") {
      return send(ws, { type: "error", message: "Invalid message format." });
    }

    if (msg.type === "create") {
      if (ws.roomCode) return send(ws, { type: "error", message: "This browser is already in a pairing session." });
      if (rooms.size >= 500) return send(ws, { type: "error", message: "The pairing service is busy. Please try again shortly." });
      const code = newCode();
      const room = { host: ws, guest: null, approved: false, timer: setTimeout(() => {
        send(room.host, { type: "expired", message: "This pairing code expired. Create a new one." });
        if (room.guest) send(room.guest, { type: "expired", message: "This pairing code expired." });
        removeRoom(code);
      }, CODE_TTL_MS) };
      ws.roomCode = code;
      ws.role = "host";
      rooms.set(code, room);
      return send(ws, { type: "created", code, expiresIn: CODE_TTL_MS });
    }

    if (msg.type === "join") {
      const code = String(msg.code || "").replace(/\D/g, "").slice(0, 6);
      const room = rooms.get(code);
      if (!room || room.guest || room.host.readyState !== WebSocket.OPEN) return send(ws, { type: "error", message: "That code is invalid, expired, or already in use." });
      if (room.host === ws) return send(ws, { type: "error", message: "You cannot join your own code." });
      room.guest = ws;
      ws.roomCode = code;
      ws.role = "guest";
      send(ws, { type: "waiting-approval", message: "Request sent. Approve it on the device that created the code." });
      send(room.host, { type: "join-request", message: "A device wants to connect. Approve only if you recognize it." });
      return;
    }

    const code = ws.roomCode;
    const room = code && rooms.get(code);
    if (!room) return send(ws, { type: "error", message: "Pairing session is no longer available." });

    if (msg.type === "approve" && ws.role === "host") {
      if (!room.guest || room.guest.readyState !== WebSocket.OPEN) return send(ws, { type: "error", message: "No device is waiting." });
      room.approved = true;
      clearTimeout(room.timer);
      send(room.host, { type: "paired", role: "host", message: "Device paired. You can now start a supported sharing session." });
      send(room.guest, { type: "paired", role: "guest", message: "The other device approved your request." });
      return;
    }

    if (msg.type === "reject" && ws.role === "host") {
      if (room.guest) send(room.guest, { type: "rejected", message: "The pairing request was declined." });
      send(room.host, { type: "rejected", message: "You declined the pairing request." });
      if (room.guest) { room.guest.roomCode = null; room.guest.role = null; }
      room.guest = null;
      return;
    }

    if (msg.type === "chat" && room.approved) {
      const peer = ws.role === "host" ? room.guest : room.host;
      const text = typeof msg.text === "string" ? msg.text.trim().slice(0, 1000) : "";
      if (!text) return send(ws, { type: "error", message: "Type a message before sending." });
      if (!peer || peer.readyState !== WebSocket.OPEN) return send(ws, { type: "error", message: "The other device is not connected." });
      const now = Date.now();
      if (!ws.chatWindow || now - ws.chatWindow.startedAt >= 10000) ws.chatWindow = { startedAt: now, count: 0 };
      ws.chatWindow.count += 1;
      if (ws.chatWindow.count > 20) return send(ws, { type: "error", message: "Please slow down before sending more messages." });
      send(peer, { type: "chat", text, sentAt: now, sender: ws.role });
      send(ws, { type: "chat-sent", sentAt: now, clientId: String(msg.clientId || "").slice(0, 80) });
      return;
    }

    if (msg.type === "signal" && room.approved) {
      const peer = ws.role === "host" ? room.guest : room.host;
      if (!peer || peer.readyState !== WebSocket.OPEN) return;
      if (!msg.data || typeof msg.data !== "object" || Array.isArray(msg.data)) {
        return send(ws, { type: "error", message: "Invalid connection signal." });
      }
      const now = Date.now();
      if (!ws.signalWindow || now - ws.signalWindow.startedAt >= 10000) {
        ws.signalWindow = { startedAt: now, count: 0 };
      }
      ws.signalWindow.count += 1;
      if (ws.signalWindow.count > 120) {
        return send(ws, { type: "error", message: "Connection setup is sending too many updates. Please retry pairing." });
      }
      const hasDescription = msg.data.description && typeof msg.data.description === "object"
        && ["offer", "answer"].includes(msg.data.description.type)
        && typeof msg.data.description.sdp === "string"
        && msg.data.description.sdp.length <= 100000;
      const hasCandidate = msg.data.candidate && typeof msg.data.candidate === "object"
        && typeof msg.data.candidate.candidate === "string"
        && msg.data.candidate.candidate.length <= 4096;
      if (!hasDescription && !hasCandidate) {
        return send(ws, { type: "error", message: "Unsupported connection signal." });
      }
      send(peer, { type: "signal", data: msg.data });
    }
  });

  ws.on("close", () => {
    const code = ws.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    const peer = ws.role === "host" ? room.guest : room.host;
    if (peer) {
      send(peer, { type: "peer-left", message: "The other device disconnected." });
      peer.roomCode = null;
      peer.role = null;
    }
    removeRoom(code);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
heartbeat.unref();
wss.on("close", () => clearInterval(heartbeat));

function shutdown(signal) {
  console.log(`${signal} received; closing BHADEX NEXUS connections.`);
  clearInterval(heartbeat);
  for (const ws of wss.clients) {
    send(ws, { type: "server-shutdown", message: "The server is restarting. Please reconnect." });
    ws.close(1012, "Service restart");
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
server.listen(PORT, "0.0.0.0", () => console.log(`BHADEX CONNECT running on port ${PORT}`));
