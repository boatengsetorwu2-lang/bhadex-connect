const $ = (selector) => document.querySelector(selector);
const modal = $("#modal");
let socket = null;
let pairingRole = null;
let currentCode = "";

function closeModal() { modal.hidden = true; }
function setPairStatus(message, kind = "") {
  const status = $("#pairStatus");
  status.textContent = message;
  status.className = "pair-status" + (kind ? " " + kind : "");
}
function setPairActions(mode) {
  $("#createPairBtn").hidden = mode !== "start";
  $("#joinPairForm").hidden = mode !== "start";
  $("#approveBtn").hidden = mode !== "request";
  $("#rejectBtn").hidden = mode !== "request";
  $("#pairCodeDisplay").hidden = mode !== "created";
}
function connectSocket() {
  if (socket && socket.readyState === WebSocket.OPEN) return Promise.resolve(socket);
  if (socket && socket.readyState === WebSocket.CONNECTING) {
    return new Promise((resolve, reject) => {
      socket.addEventListener("open", () => resolve(socket), { once: true });
      socket.addEventListener("error", () => reject(new Error("Could not connect to the pairing server.")), { once: true });
    });
  }
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}/signal`);
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("error", () => reject(new Error("Could not connect to the pairing server. Please try again.")), { once: true });
    socket.addEventListener("message", (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      handlePairMessage(data);
    });
    socket.addEventListener("close", () => {
      if (!modal.hidden) setPairStatus("Connection to the pairing server closed. Reopen pairing to try again.", "error");
    });
  });
}
function sendPairMessage(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}
function handlePairMessage(data) {
  if (data.type === "created") {
    currentCode = data.code;
    $("#pairCode").textContent = data.code;
    setPairActions("created");
    setPairStatus("On your other device, open this website and enter the code. It expires in 5 minutes.", "success");
  } else if (data.type === "join-request") {
    setPairActions("request");
    setPairStatus("A device entered your code. Approve only if it is your device.", "warning");
  } else if (data.type === "waiting-approval") {
    setPairStatus(data.message, "warning");
  } else if (data.type === "paired") {
    setPairStatus(data.message + " Pairing is established; file transfer and mirroring are separate features still being developed.", "success");
    $("#approveBtn").hidden = true;
    $("#rejectBtn").hidden = true;
  } else if (data.type === "rejected" || data.type === "expired" || data.type === "peer-left" || data.type === "error") {
    setPairStatus(data.message, "error");
    if (data.type === "expired" || data.type === "rejected") {
      $("#approveBtn").hidden = true;
      $("#rejectBtn").hidden = true;
    }
  }
}

$("#pairBtn").addEventListener("click", () => {
  modal.hidden = false;
  setPairActions("start");
  setPairStatus("Create a code on one device, then enter it on the other device.");
});
$("#closeModal").addEventListener("click", closeModal);
$("#gotIt").addEventListener("click", closeModal);
modal.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });

$("#createPairBtn").addEventListener("click", async () => {
  try {
    pairingRole = "host";
    setPairStatus("Connecting securely…");
    const ws = await connectSocket();
    if (ws.readyState === WebSocket.OPEN) sendPairMessage({ type: "create" });
  } catch (error) { setPairStatus(error.message, "error"); }
});
$("#joinPairForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = $("#joinCode").value.replace(/\D/g, "").slice(0, 6);
  if (code.length !== 6) return setPairStatus("Enter the 6-digit code.", "error");
  try {
    pairingRole = "guest";
    setPairStatus("Connecting and sending request…");
    const ws = await connectSocket();
    if (ws.readyState === WebSocket.OPEN) sendPairMessage({ type: "join", code });
  } catch (error) { setPairStatus(error.message, "error"); }
});
$("#approveBtn").addEventListener("click", () => sendPairMessage({ type: "approve" }));
$("#rejectBtn").addEventListener("click", () => sendPairMessage({ type: "reject" }));
$("#copyCodeBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(currentCode);
    setPairStatus("Pairing code copied.", "success");
  } catch { setPairStatus("Your code is " + currentCode + ". Copy it manually.", "success"); }
});

$("#menuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach(item => item.classList.remove("active"));
    link.classList.add("active");
    $("#sidebar").classList.remove("open");
  });
});

function updateNetworkStatus() {
  const online = navigator.onLine;
  $("#networkStatus").textContent = online ? "Online" : "Offline";
  $(".network-pill").classList.toggle("offline", !online);
}
window.addEventListener("online", updateNetworkStatus);
window.addEventListener("offline", updateNetworkStatus);
updateNetworkStatus();
$("#year").textContent = new Date().getFullYear();
$("#helpBtn").addEventListener("click", () => {
  alert("Pairing now works through a short-lived code. Both devices must be online to reach the pairing server. Local offline pairing and sharing tools are separate development stages.");
});
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/service-worker.js").catch(error => console.warn("Offline support could not be registered:", error)));
}
