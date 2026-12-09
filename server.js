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

app.get("/api/rtc-config", (_req, res) => {
  const iceServers = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" }
  ];
  if (process.env.TURN_URL && process.env.TURN_SHARED_SECRET) {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const username = expiry + ":" + (process.env.TURN_USERNAME_PREFIX || "bhadex");
    const credential = crypto.createHmac("sha1", process.env.TURN_SHARED_SECRET).update(username).digest("base64");
    iceServers.push({ urls: process.env.TURN_URL.split(",").map(value => value.trim()), username, credential });
  } else if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    iceServers.push({ urls: process.env.TURN_URL.split(",").map(value => value.trim()), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  res.setHeader("Cache-Control", "no-store");
  res.json({ iceServers, turnConfigured: iceServers.length > 2 });
});

const translateWindows = new Map();
app.post("/api/translate", async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const source = typeof req.body?.source === "string" ? req.body.source.slice(0, 12) : "auto";
  const target = typeof req.body?.target === "string" ? req.body.target.slice(0, 12) : "en";
  if (!text || text.length > 3000) return res.status(400).json({ error: "Enter text up to 3,000 characters." });
  if (!/^[a-z-]+$/i.test(source) || !/^[a-z-]+$/i.test(target)) return res.status(400).json({ error: "Invalid language selection." });
  const now = Date.now(), ip = req.ip || "unknown";
  let window = translateWindows.get(ip);
  if (!window || now - window.startedAt > 60000) window = { startedAt: now, count: 0 };
  window.count += 1; translateWindows.set(ip, window);
  if (window.count > 10) return res.status(429).json({ error: "Translation limit reached. Wait one minute and try again." });
  const endpoint = process.env.TRANSLATION_API_URL;
  if (!endpoint) return res.status(503).json({ error: "Translation service is not configured. Set TRANSLATION_API_URL in the hosting environment." });
  try {
    const url = endpoint.replace(/\/$/, "") + "/translate";
    const payload = { q: text, source, target, format: "text" };
    if (process.env.TRANSLATION_API_KEY) payload.api_key = process.env.TRANSLATION_API_KEY;
    const upstream = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
    if (!upstream.ok) return res.status(502).json({ error: "Translation provider returned an error (" + upstream.status + ")." });
    const result = await upstream.json();
    if (typeof result.translatedText !== "string") return res.status(502).json({ error: "Translation provider returned an unsupported response." });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ translatedText: result.translatedText.slice(0, 12000), detectedLanguage: result.detectedLanguage || null });
  } catch (error) {
    return res.status(502).json({ error: "Translation provider could not be reached. Check its URL and availability." });
  }
});

app.get("/api/health", (_req, res) => {
  res.status(200).json({
    ok: true,
    name: "BHADEX NEXUS",
    product: "BHADEX CONNECT",
    pairing: "available",
    messaging: "available",
    websocket: "available",
    maxGuestDevices: 8,
    turnConfigured: !!(process.env.TURN_URL && (process.env.TURN_SHARED_SECRET || (process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL))),
    translationConfigured: !!process.env.TRANSLATION_API_URL,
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
      const room = { host: ws, guest: null, guests: new Map(), approved: false, timer: setTimeout(() => {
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
      if (!room || room.guests.size >= 8 || room.host.readyState !== WebSocket.OPEN) return send(ws, { type: "error", message: "That code is invalid, expired, or already in use." });
      if (room.host === ws) return send(ws, { type: "error", message: "You cannot join your own code." });
      const peerId = crypto.randomBytes(8).toString("hex");
      const peer = { ws, approved: false, peerId, joinedAt: Date.now() };
      room.guests.set(peerId, peer);
      if (!room.guest) room.guest = ws;
      ws.roomCode = code;
      ws.role = "guest";
      ws.peerId = peerId;
      send(ws, { type: "waiting-approval", peerId, message: "Request sent. Approve this device on the device that created the code." });
      send(room.host, { type: "join-request", peerId, message: "A device wants to connect. Approve only if you recognize it." });
      return;
    }

    const code = ws.roomCode;
    const room = code && rooms.get(code);
    if (!room) return send(ws, { type: "error", message: "Pairing session is no longer available." });

    if (msg.type === "approve" && ws.role === "host") {
      const peerId = String(msg.peerId || "");
      const pending = peerId ? room.guests.get(peerId) : Array.from(room.guests.values()).find(item => !item.approved);
      if (!pending || pending.approved || pending.ws.readyState !== WebSocket.OPEN) return send(ws, { type: "error", message: "That device is no longer waiting for approval." });
      pending.approved = true;
      room.approved = true;
      clearTimeout(room.timer);
      send(room.host, { type: "paired", role: "host", peerId: pending.peerId, message: "Device approved. Establishing its direct connection." });
      send(pending.ws, { type: "paired", role: "guest", peerId: pending.peerId, message: "The other device approved your request." });
      const existing = Array.from(room.guests.values()).filter(item => item.approved && item.peerId !== pending.peerId).map(item => ({ peerId: item.peerId, role: "guest" }));
      send(pending.ws, { type: "mesh-peer-list", peers: [{ peerId: "host", role: "host" }, ...existing] });
      send(room.host, { type: "mesh-peer-joined", peerId: pending.peerId, role: "guest" });
      for (const item of room.guests.values()) if (item.approved && item.peerId !== pending.peerId) send(item.ws, { type: "mesh-peer-joined", peerId: pending.peerId, role: "guest" });
      return;
    }

    if (msg.type === "reject" && ws.role === "host") {
      const peerId = String(msg.peerId || "");
      const pending = peerId ? room.guests.get(peerId) : Array.from(room.guests.values()).find(item => !item.approved);
      if (!pending) return send(ws, { type: "error", message: "No matching device is waiting." });
      send(pending.ws, { type: "rejected", peerId: pending.peerId, message: "The pairing request was declined." });
      pending.ws.roomCode = null; pending.ws.role = null; pending.ws.peerId = null;
      room.guests.delete(pending.peerId);
      if (room.guest === pending.ws) room.guest = room.guests.values().next().value?.ws || null;
      send(room.host, { type: "request-removed", peerId: pending.peerId });
      return;
    }

    if (msg.type === "mesh-signal") {
      if (ws.role !== "host" && ws.role !== "guest") return;
      const targetId = String(msg.to || "");
      const target = targetId === "host" ? { ws: room.host, approved: true, peerId: "host" } : room.guests.get(targetId);
      const source = ws.role === "host" ? { approved: true, peerId: "host" } : room.guests.get(ws.peerId);
      if (!target || !target.approved || !source?.approved || target.ws === ws) return;
      if (!msg.data || typeof msg.data !== "object" || Array.isArray(msg.data)) return;
      const hasDescription = msg.data.description && ["offer", "answer"].includes(msg.data.description.type) && typeof msg.data.description.sdp === "string" && msg.data.description.sdp.length <= 100000;
      const hasCandidate = msg.data.candidate && typeof msg.data.candidate.candidate === "string" && msg.data.candidate.candidate.length <= 4096;
      if (!hasDescription && !hasCandidate) return;
      send(target.ws, { type: "mesh-signal", from: ws.role === "host" ? "host" : ws.peerId, data: msg.data });
      return;
    }

    if (msg.type === "chat" && (ws.role === "host" ? room.approved : room.guests.get(ws.peerId)?.approved)) {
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

    if (msg.type === "signal" && (ws.role === "host" ? room.approved : room.guests.get(ws.peerId)?.approved)) {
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
    if (ws.role === "host") {
      for (const item of room.guests.values()) {
        send(item.ws, { type: "peer-left", message: "The host device disconnected." });
        item.ws.roomCode = null; item.ws.role = null; item.ws.peerId = null;
      }
      removeRoom(code);
      return;
    }
    const peerId = ws.peerId;
    if (peerId) {
      room.guests.delete(peerId);
      if (room.guest === ws) room.guest = room.guests.values().next().value?.ws || null;
      send(room.host, { type: "peer-left", peerId, message: "A connected device disconnected." });
      for (const item of room.guests.values()) if (item.approved) send(item.ws, { type: "peer-left", peerId, message: "A connected device disconnected." });
    }
    if (!room.guests.size) room.approved = false;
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
