const $ = (selector) => document.querySelector(selector);
const modal = $("#modal");
let socket = null;
let pairingRole = null;
let pendingPairRequestId = null;
let pendingPairRequests = [];
let currentCode = "";
let peerConnection = null;
let dataChannel = null;
let pendingCandidates = [];
let incomingFile = null;
let screenTransceiver = null;
let screenStream = null;
let mediaStream = null;
let liveCameraFacing = "environment";
let liveMicMuted = false;
let cameraRecorder = null;
let cameraRecordingChunks = [];
let cameraCaptureUrl = null;
let pcCameraRecorder = null;
let pcCameraRecordingChunks = [];
let pcCameraCaptureUrl = null;
let mediaTransceivers = [];
let remoteMediaStream = new MediaStream();
let isPaired = false;
let chatPending = new Map();
let remoteControlAllowed = false;
let applyIncomingTaskSnapshot = null;
let sendCurrentTaskSnapshot = null;
let applyIncomingSharedNote = null;
let sendCurrentSharedNote = null;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const CHUNK_SIZE = 16 * 1024;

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
      if (isPaired) {
        isPaired = false;
        setChatEnabled(false);
        setChatStatus("Connection lost. Pair the devices again.", "error");
        resetPeerConnection();
      }
    });
  });
}
function sendPairMessage(payload) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}
function handlePairMessage(data) {
  window.dispatchEvent(new CustomEvent("bhadex:pair-message", { detail: data }));
  if (data.type === "created") {
    currentCode = data.code;
    $("#pairCode").textContent = data.code;
    setPairActions("created");
    setPairStatus("On your other device, open this website and enter the code. It expires in 5 minutes.", "success");
  } else if (data.type === "join-request") {
    modal.hidden = false;
    if (data.peerId && !pendingPairRequests.includes(data.peerId)) pendingPairRequests.push(data.peerId);
    pendingPairRequestId = pendingPairRequests[0] || null;
    setPairActions("request");
    setPairStatus("A device is requesting access. Approve only if you recognize it. Waiting requests: " + pendingPairRequests.length + ".", "warning");
  } else if (data.type === "waiting-approval") {
    setPairStatus(data.message, "warning");
  } else if (data.type === "paired" && data.peerId) {
    isPaired = true;
    pairingRole = data.role;
    setPairStatus(data.message + " Multi-device link is being prepared…", "success");
  } else if (data.type === "peer-left" && data.peerId) {
    setPairStatus(data.message, "warning");
  } else if (data.type === "paired") {
    isPaired = true;
    setChatEnabled(true);
    setChatStatus("Connected. Messages can be sent now.", "success");
    recordActivity("Online device paired");
    notifyUser("BHADEX CONNECT", "A device has paired with this browser.");
    setPairStatus(data.message + " Setting up a direct browser connection…", "success");
    $("#approveBtn").hidden = true;
    $("#rejectBtn").hidden = true;
    startPeerConnection(data.role).catch(error => setTransferStatus(error.message, "error"));
  } else if (data.type === "chat") {
    appendChatMessage(data.text, false, data.sentAt, data.sender);
  } else if (data.type === "chat-sent") {
    const pending = chatPending.get(data.clientId);
    if (pending) {
      pending.querySelector(".chat-meta").textContent = "Sent · " + formatChatTime(data.sentAt);
      chatPending.delete(data.clientId);
    }
  } else if (data.type === "signal") {
    handleRtcSignal(data.data).catch(error => setTransferStatus(error.message, "error"));
  } else if (data.type === "rejected" || data.type === "expired" || data.type === "peer-left" || data.type === "error") {
    setPairStatus(data.message, "error");
    if (data.type === "peer-left") { isPaired = false; setChatEnabled(false); setChatStatus("Other device disconnected.", "error"); resetPeerConnection(); }
    if (data.type === "expired" || data.type === "rejected") {
      $("#approveBtn").hidden = true;
      $("#rejectBtn").hidden = true;
    }
  }
}


function setChatStatus(message, kind = "") {
  const el = $("#chatStatus");
  if (!el) return;
  el.textContent = message;
  el.className = "transfer-status" + (kind ? " " + kind : "");
}
function setChatEnabled(enabled) {
  $("#chatInput").disabled = !enabled;
  $("#sendChatBtn").disabled = !enabled;
  $("#chatConnection").textContent = enabled ? "CONNECTED" : "PAIR FIRST";
}
function formatChatTime(timestamp) {
  return new Date(timestamp || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function appendChatMessage(message, mine, sentAt, sender, save = true) {
  const list = $("#chatMessages");
  const bubble = document.createElement("article");
  bubble.className = "chat-bubble " + (mine ? "mine" : "theirs");
  const who = document.createElement("strong");
  who.textContent = mine ? "You" : "Other device";
  const body = document.createElement("p");
  body.textContent = String(message || "").slice(0, 1000);
  const meta = document.createElement("small");
  meta.className = "chat-meta";
  meta.textContent = formatChatTime(sentAt);
  bubble.append(who, body, meta);
  list.appendChild(bubble);
  list.scrollTop = list.scrollHeight;
  if (save) {
    try {
      const history = JSON.parse(localStorage.getItem("bhadex-connect-chat-history") || "[]");
      const safeHistory = Array.isArray(history) ? history : [];
      safeHistory.push({ text: String(message || "").slice(0, 1000), mine: !!mine, sentAt: Number(sentAt) || Date.now(), sender: String(sender || "").slice(0, 20) });
      localStorage.setItem("bhadex-connect-chat-history", JSON.stringify(safeHistory.slice(-100)));
    } catch {}
  }
  return bubble;
}
function sendChatMessage(event) {
  event.preventDefault();
  const input = $("#chatInput");
  const message = input.value.trim();
  if (!message) return;
  if (!isPaired || !socket || socket.readyState !== WebSocket.OPEN) {
    setChatStatus("Pair and approve both devices before sending.", "error");
    return;
  }
  const clientId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).slice(0, 80);
  const bubble = appendChatMessage(message, true, Date.now(), pairingRole);
  bubble.querySelector(".chat-meta").textContent = "Sending…";
  chatPending.set(clientId, bubble);
  sendPairMessage({ type: "chat", text: message, clientId });
  input.value = "";
  setChatStatus("Sending message…");
}
try {
  const savedChat = JSON.parse(localStorage.getItem("bhadex-connect-chat-history") || "[]");
  if (Array.isArray(savedChat)) savedChat.slice(-100).forEach(item => {
    if (item && typeof item.text === "string") appendChatMessage(item.text.slice(0, 1000), !!item.mine, Number(item.sentAt) || Date.now(), item.sender, false);
  });
} catch {}
$("#chatForm").addEventListener("submit", sendChatMessage);
$("#clearChatBtn").addEventListener("click", () => {
  $("#chatMessages").replaceChildren();
  try { localStorage.removeItem("bhadex-connect-chat-history"); } catch {}
  chatPending.clear();
  setChatStatus("Messages cleared from this browser.");
});

function setTransferStatus(message, kind = "") {
  const el = $("#transferStatus");
  if (!el) return;
  el.textContent = message;
  el.className = "transfer-status" + (kind ? " " + kind : "");
}
function resetPeerConnection() {
  if (dataChannel) { try { dataChannel.close(); } catch {} }
  if (peerConnection) { try { peerConnection.close(); } catch {} }
  if (screenStream) screenStream.getTracks().forEach(track => track.stop());
  if (cameraRecorder && cameraRecorder.state !== "inactive") { try { cameraRecorder.stop(); } catch {} }
  if (mediaStream) mediaStream.getTracks().forEach(track => track.stop());
  if (bhadexCallStream) { bhadexCallStream.getTracks().forEach(track => track.stop()); bhadexCallStream = null; }
  screenStream = null; screenTransceiver = null; mediaStream = null; mediaTransceivers = [];
  liveCameraFacing = "environment"; liveMicMuted = false;
  const localPreview = $("#localCameraPreview");
  if (localPreview) localPreview.srcObject = null;
  const switchCameraButton = $("#switchCameraBtn");
  if (switchCameraButton) switchCameraButton.disabled = true;
  const muteCameraButton = $("#muteCameraMicBtn");
  if (muteCameraButton) { muteCameraButton.disabled = true; muteCameraButton.textContent = "Mute microphone"; }
  const snapshotButton = $("#cameraSnapshotBtn");
  if (snapshotButton) snapshotButton.disabled = true;
  const recordButton = $("#recordCameraBtn");
  if (recordButton) { recordButton.disabled = true; recordButton.textContent = "Start recording"; }
  remoteControlAllowed = false;
  const remoteMedia = $("#remoteMedia");
  if (remoteMedia) remoteMedia.srcObject = null;
  remoteMediaStream = new MediaStream();
  const pcRecordButton = $("#recordPcCameraBtn");
  if (pcRecordButton) { pcRecordButton.disabled = true; pcRecordButton.textContent = "Record on this PC"; }
  const pcRecordStatus = $("#pcRecordingStatus");
  if (pcRecordStatus) pcRecordStatus.textContent = "When the phone camera is live, you can record its incoming feed and save the video on this PC.";
  const pcRecordLink = $("#pcRecordingDownload");
  if (pcRecordLink) { pcRecordLink.hidden = true; pcRecordLink.removeAttribute("href"); }
  if (pcCameraRecorder && pcCameraRecorder.state !== "inactive") { try { pcCameraRecorder.stop(); } catch {} }
  if (pcCameraCaptureUrl) { URL.revokeObjectURL(pcCameraCaptureUrl); pcCameraCaptureUrl = null; }
  pcCameraRecordingChunks = [];
  const mediaButton = $("#startMediaBtn");
  if (mediaButton) { mediaButton.disabled = true; mediaButton.textContent = "Start camera & mic"; }
  const mediaStatus = $("#mediaStatus");
  if (mediaStatus) mediaStatus.textContent = "Create the pairing code on your phone, then join from your PC.";
  const remoteScreen = $("#remoteScreen");
  if (remoteScreen) remoteScreen.srcObject = null;
  const shareButton = $("#shareScreenBtn");
  if (shareButton) { shareButton.disabled = true; shareButton.textContent = "Share screen"; }
  dataChannel = null; peerConnection = null; pendingCandidates = [];
  setTransferStatus("Not connected. Pair your devices first.");
  $("#sendFileBtn").disabled = true;
  if ($("#allowRemoteControl")) { $("#allowRemoteControl").checked = false; $("#allowRemoteControl").disabled = true; }
  if ($("#remoteGuestControls")) $("#remoteGuestControls").hidden = true;
  if ($("#remoteConnection")) $("#remoteConnection").textContent = "PAIR FIRST";
  if ($("#remotePointer")) $("#remotePointer").hidden = true;
}
async function startPeerConnection(role) {
  resetPeerConnection();
  peerConnection = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun.cloudflare.com:3478" }]
  });
  screenTransceiver = peerConnection.addTransceiver("video", { direction: "recvonly" });
  const cameraTransceiver = peerConnection.addTransceiver("video", { direction: "recvonly" });
  const audioTransceiver = peerConnection.addTransceiver("audio", { direction: "recvonly" });
  mediaTransceivers = [cameraTransceiver, audioTransceiver];
  peerConnection.ontrack = event => {
    const track = event.track;
    const target = track.kind === "audio" || event.transceiver === cameraTransceiver ? $("#remoteMedia") : $("#remoteScreen");
    if (!target) return;
    if (target.id === "remoteMedia") {
      if (!remoteMediaStream.getTracks().some(item => item.id === track.id)) remoteMediaStream.addTrack(track);
      target.srcObject = remoteMediaStream;
      const pcRecordButton = $("#recordPcCameraBtn");
      if (pcRecordButton && typeof MediaRecorder !== "undefined" && remoteMediaStream.getVideoTracks().length) pcRecordButton.disabled = false;
    } else {
      const incoming = event.streams[0] || new MediaStream([track]);
      if (target.srcObject !== incoming) target.srcObject = incoming;
    }
    target.play().catch(() => {});
    if (target.id === "remoteScreen") $("#screenStatus").textContent = "Screen is being shared by the other device.";
    else $("#mediaStatus").textContent = "Live camera and microphone are being shared.";
  };
  peerConnection.onicecandidate = event => {
    if (event.candidate) sendPairMessage({ type: "signal", data: { candidate: event.candidate } });
  };
  peerConnection.onconnectionstatechange = () => {
    if (!peerConnection) return;
    if (peerConnection.connectionState === "connected") setTransferStatus("Direct device connection ready. Choose a file to send.", "success");
    if (["failed", "disconnected"].includes(peerConnection.connectionState)) setTransferStatus("Direct connection interrupted. Try pairing again.", "error");
  };
  if (role === "host") {
    $("#mediaStatus").textContent = "Phone connected. Tap Start Phone Camera to begin live coverage on your PC.";
    $("#shareScreenBtn").disabled = false;
    $("#startMediaBtn").disabled = false;
    dataChannel = peerConnection.createDataChannel("bhadex-files", { ordered: true });
    configureDataChannel(dataChannel);
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    sendPairMessage({ type: "signal", data: { description: peerConnection.localDescription } });
  } else {
    $("#mediaStatus").textContent = "PC viewer connected. Start Phone Camera on the phone to see its live feed here.";
    $("#shareScreenBtn").disabled = true;
    updateRemoteControlUI();
    peerConnection.ondatachannel = event => {
      dataChannel = event.channel;
      configureDataChannel(dataChannel);
    };
  }
  setTransferStatus("Pairing approved. Establishing a direct connection…");
}
function setRemoteControlStatus(message, kind = "") {
  const el = $("#remotePermissionStatus");
  if (!el) return;
  el.textContent = message;
  el.className = "transfer-status" + (kind ? " " + kind : "");
}
function updateRemoteControlUI() {
  const connected = !!(dataChannel && dataChannel.readyState === "open");
  $("#remoteConnection").textContent = connected ? "CONNECTED" : "PAIR FIRST";
  $("#allowRemoteControl").disabled = !connected || pairingRole !== "host";
  $("#remoteGuestControls").hidden = !(connected && pairingRole === "guest");
  if (!connected) {
    $("#allowRemoteControl").checked = false;
    remoteControlAllowed = false;
    setRemoteControlStatus("Pair devices first. Only the host can grant permission.");
  } else if (pairingRole === "host") {
    setRemoteControlStatus(remoteControlAllowed ? "Permission is ON. The other device can use this workspace." : "Permission is OFF. Turn it on to allow workspace input.");
  } else {
    setRemoteControlStatus("The host must enable workspace control before you can send input.");
  }
}
function handleRemoteControlPacket(packet) {
  if (!packet || typeof packet !== "object") return;
  if (packet.type === "remote-text" && pairingRole === "host" && remoteControlAllowed) {
    const field = $("#sharedWorkspace");
    const addition = String(packet.text || "").slice(0, 300);
    if (!addition) return;
    field.value = (field.value + (field.value ? "\n" : "") + addition).slice(0, 3000);
    if (typeof sendCurrentSharedNote === "function") sendCurrentSharedNote();
    setRemoteControlStatus("The paired device added text to the shared note.", "success");
  }
  if (packet.type === "remote-pointer" && pairingRole === "host" && remoteControlAllowed) {
    const point = $("#remotePointer");
    const x = Math.max(0, Math.min(1, Number(packet.x) || 0));
    const y = Math.max(0, Math.min(1, Number(packet.y) || 0));
    point.style.left = (x * 100) + "%";
    point.style.top = (y * 100) + "%";
    point.hidden = false;
  }
}
$("#allowRemoteControl").addEventListener("change", event => {
  if (pairingRole !== "host" || !dataChannel || dataChannel.readyState !== "open") return;
  remoteControlAllowed = event.target.checked;
  setRemoteControlStatus(remoteControlAllowed ? "Permission is ON. You can switch it off at any time." : "Permission is OFF. Remote workspace input is blocked.", remoteControlAllowed ? "success" : "");
  if (!remoteControlAllowed) $("#remotePointer").hidden = true;
});
$("#sendRemoteText").addEventListener("click", () => {
  const field = $("#remoteTextInput");
  const text = field.value.trim();
  if (!text || !dataChannel || dataChannel.readyState !== "open") return;
  dataChannel.send(JSON.stringify({ type: "remote-text", text: text.slice(0, 300) }));
  field.value = "";
  setRemoteControlStatus("Text sent to the host. It will appear only if permission is enabled.");
});
$("#remoteWorkspace").addEventListener("click", event => {
  if (pairingRole !== "guest" || !dataChannel || dataChannel.readyState !== "open") return;
  const rect = event.currentTarget.getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
  dataChannel.send(JSON.stringify({ type: "remote-pointer", x, y }));
  setRemoteControlStatus("Pointer position sent. The host must have enabled permission.");
});

function configureDataChannel(channel) {
  channel.binaryType = "arraybuffer";
  channel.addEventListener("open", () => {
    setTransferStatus("Direct device connection ready. Choose a file to send.", "success");
    $("#sendFileBtn").disabled = false;
    window.dispatchEvent(new Event("bhadex:channel-open"));
    if (incomingFile) channel.send(JSON.stringify({ type: "file-resume-request", transferId: incomingFile.transferId, received: incomingFile.received }));
    if (outgoingTransferState) channel.send(JSON.stringify({ type: "file-resume-available", transferId: outgoingTransferState.transferId, name: outgoingTransferState.file.name, size: outgoingTransferState.file.size, mime: outgoingTransferState.file.type || "application/octet-stream" }));
    updateRemoteControlUI();
    // The host owns the initial checklist snapshot; avoid two peers overwriting
    // each other with simultaneous startup snapshots.
    if (pairingRole === "host" && typeof sendCurrentTaskSnapshot === "function") sendCurrentTaskSnapshot();
    if (pairingRole === "host" && typeof sendCurrentSharedNote === "function") sendCurrentSharedNote();
  });
  channel.addEventListener("close", () => {
    $("#sendFileBtn").disabled = true;
    const hadIncompleteFile = !!incomingFile;
    if (hadIncompleteFile) setTransferStatus("Connection interrupted. Partial file data is being kept in this tab for a possible resume.", "warning");
    remoteControlAllowed = false;
    updateRemoteControlUI();
    if (!hadIncompleteFile) setTransferStatus("File connection closed.");
  });
  channel.addEventListener("error", () => setTransferStatus("The file connection encountered an error.", "error"));
  channel.addEventListener("message", event => {
    if (typeof event.data === "string") {
      let packet;
      try { packet = JSON.parse(event.data); } catch {}
      if (packet && (packet.type === "remote-text" || packet.type === "remote-pointer")) {
        handleRemoteControlPacket(packet);
        return;
      }
      if (packet && packet.type === "shared-note") {
        if (typeof applyIncomingSharedNote === "function") applyIncomingSharedNote(packet.text);
        return;
      }
      if (packet && packet.type === "studio-sync") { window.dispatchEvent(new CustomEvent("bhadex:studio-sync", { detail: packet.payload || {} })); return; }
      if (packet && packet.type === "voice-call-invite") { window.dispatchEvent(new Event("bhadex:voice-call-invite")); return; }
      if (packet && packet.type === "voice-call-end") { endBhadexVoiceCall(true); window.dispatchEvent(new Event("bhadex:voice-call-end")); return; }
      if (packet && packet.type === "shared-tasks") {
        if (typeof applyIncomingTaskSnapshot === "function") applyIncomingTaskSnapshot(packet.tasks);
        return;
      }
    }
    handleFilePacket(event.data);
  });
}

async function startMediaShare() {
  if (pairingRole !== "host" || !peerConnection || peerConnection.connectionState !== "connected") {
    $("#mediaStatus").textContent = "Create the pairing session on your phone and wait until the PC is connected.";
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $("#mediaStatus").textContent = "This browser does not support camera access. Try a current browser over HTTPS.";
    return;
  }
  try {
    liveCameraFacing = "environment";
    liveMicMuted = false;
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: liveCameraFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    let audioTrack = null;
    try {
      const microphoneStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      audioTrack = microphoneStream.getAudioTracks()[0] || null;
      if (audioTrack) mediaStream.addTrack(audioTrack);
    } catch (micError) {
      console.info("Microphone unavailable; continuing with video only:", micError);
    }
    const videoTrack = mediaStream.getVideoTracks()[0];
    const videoTransceiver = mediaTransceivers.find(item => item.receiver.track.kind === "video");
    const audioTransceiver = mediaTransceivers.find(item => item.receiver.track.kind === "audio");
    if (!videoTrack || !videoTransceiver) throw new Error("The phone camera did not provide a video track.");
    await videoTransceiver.sender.replaceTrack(videoTrack);
    videoTransceiver.direction = "sendonly";
    if (audioTransceiver && audioTrack) {
      await audioTransceiver.sender.replaceTrack(audioTrack);
      audioTransceiver.direction = "sendonly";
    }
    const localPreview = $("#localCameraPreview");
    if (localPreview) localPreview.srcObject = mediaStream;
    if (audioTrack) audioTrack.enabled = true;
    for (const track of mediaStream.getTracks()) track.addEventListener("ended", stopMediaShare, { once: true });
    await renegotiateScreen();
    $("#startMediaBtn").textContent = "Stop Phone Camera";
    $("#switchCameraBtn").disabled = false;
    $("#muteCameraMicBtn").disabled = !audioTrack;
    $("#muteCameraMicBtn").textContent = "Mute microphone";
    $("#cameraSnapshotBtn").disabled = false;
    $("#recordCameraBtn").disabled = typeof MediaRecorder === "undefined";
    $("#mediaStatus").textContent = audioTrack ? "LIVE: your phone camera and microphone are streaming to the paired PC." : "LIVE: your phone camera is streaming to the paired PC. Microphone is unavailable or permission was declined.";
    recordActivity("BHADEX LIVE CAM started");
  } catch (error) {
    if (mediaStream) mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
    const localPreview = $("#localCameraPreview");
    if (localPreview) localPreview.srcObject = null;
    $("#mediaStatus").textContent = error.name === "NotAllowedError"
      ? "Camera or microphone permission was not granted. Allow access in the phone browser and try again."
      : error.message;
  }
}
async function switchLiveCamera() {
  if (!mediaStream || pairingRole !== "host" || !peerConnection) return;
  const nextFacing = liveCameraFacing === "environment" ? "user" : "environment";
  const button = $("#switchCameraBtn");
  button.disabled = true;
  try {
    const replacementStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { exact: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    const newTrack = replacementStream.getVideoTracks()[0];
    const oldTrack = mediaStream.getVideoTracks()[0];
    const videoTransceiver = mediaTransceivers.find(item => item.receiver.track.kind === "video");
    if (!newTrack || !videoTransceiver) throw new Error("The selected camera is unavailable.");
    await videoTransceiver.sender.replaceTrack(newTrack);
    if (oldTrack) {
      mediaStream.removeTrack(oldTrack);
      oldTrack.stop();
    }
    mediaStream.addTrack(newTrack);
    newTrack.addEventListener("ended", stopMediaShare, { once: true });
    liveCameraFacing = nextFacing;
    $("#localCameraPreview").srcObject = mediaStream;
    $("#mediaStatus").textContent = nextFacing === "user" ? "Front camera is live on the PC." : "Back camera is live on the PC.";
  } catch (error) {
    $("#mediaStatus").textContent = "Camera switch is not supported by this device/browser: " + error.message;
  } finally {
    button.disabled = !mediaStream;
  }
}
function toggleLiveMic() {
  if (!mediaStream) return;
  const audioTrack = mediaStream.getAudioTracks()[0];
  if (!audioTrack) return;
  liveMicMuted = !liveMicMuted;
  audioTrack.enabled = !liveMicMuted;
  $("#muteCameraMicBtn").textContent = liveMicMuted ? "Unmute microphone" : "Mute microphone";
  $("#mediaStatus").textContent = liveMicMuted ? "Video is live on the PC. Phone microphone is muted." : "Video and microphone are live on the PC.";
}
async function stopMediaShare() {
  if (!mediaStream) return;
  const old = mediaStream;
  mediaStream = null;
  old.getTracks().forEach(track => track.stop());
  const localPreview = $("#localCameraPreview");
  if (localPreview) localPreview.srcObject = null;
  if (peerConnection && pairingRole === "host") {
    for (const transceiver of mediaTransceivers) {
      try {
        await transceiver.sender.replaceTrack(null);
        transceiver.direction = "recvonly";
      } catch (error) { console.warn("Could not stop media track:", error); }
    }
    try { await renegotiateScreen(); } catch (error) { console.warn("Could not update media session:", error); }
  }
  $("#startMediaBtn").textContent = "Start Phone Camera";
  $("#switchCameraBtn").disabled = true;
  $("#muteCameraMicBtn").disabled = true;
  $("#muteCameraMicBtn").textContent = "Mute microphone";
  $("#cameraSnapshotBtn").disabled = true;
  $("#recordCameraBtn").disabled = true;
  $("#mediaStatus").textContent = "Phone camera sharing stopped.";
  recordActivity("BHADEX LIVE CAM stopped");
}

function saveCameraCapture(blob, filename, label) {
  if (cameraCaptureUrl) URL.revokeObjectURL(cameraCaptureUrl);
  cameraCaptureUrl = URL.createObjectURL(blob);
  const link = $("#cameraCaptureDownload");
  link.href = cameraCaptureUrl;
  link.download = filename;
  link.textContent = "Download " + label;
  link.hidden = false;
  $("#cameraCaptureStatus").textContent = label + " is ready. Choose Download to save it on this device.";
}
function takeCameraSnapshot() {
  const video = $("#localCameraPreview");
  if (!mediaStream || !video || video.readyState < 2 || !video.videoWidth) {
    $("#cameraCaptureStatus").textContent = "Start the phone camera and wait for the preview before taking a snapshot.";
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  canvas.toBlob(blob => {
    if (!blob) {
      $("#cameraCaptureStatus").textContent = "Could not create the snapshot in this browser.";
      return;
    }
    saveCameraCapture(blob, "bhadex-live-cam-" + Date.now() + ".jpg", "camera snapshot");
    recordActivity("Captured BHADEX LIVE CAM snapshot");
  }, "image/jpeg", 0.92);
}
function toggleCameraRecording() {
  const button = $("#recordCameraBtn");
  if (cameraRecorder && cameraRecorder.state === "recording") {
    cameraRecorder.stop();
    button.textContent = "Start recording";
    return;
  }
  if (!mediaStream || typeof MediaRecorder === "undefined") {
    $("#cameraCaptureStatus").textContent = "Recording is unavailable. Start the camera and use a browser that supports MediaRecorder.";
    return;
  }
  try {
    const preferred = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9"
      : MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
    cameraRecorder = new MediaRecorder(mediaStream, preferred ? { mimeType: preferred } : undefined);
    cameraRecordingChunks = [];
    cameraRecorder.ondataavailable = event => { if (event.data && event.data.size) cameraRecordingChunks.push(event.data); };
    cameraRecorder.onerror = () => { $("#cameraCaptureStatus").textContent = "The browser could not record this camera stream."; button.textContent = "Start recording"; };
    cameraRecorder.onstop = () => {
      const type = cameraRecorder.mimeType || "video/webm";
      const blob = new Blob(cameraRecordingChunks, { type });
      cameraRecordingChunks = [];
      if (blob.size) {
        saveCameraCapture(blob, "bhadex-live-cam-" + Date.now() + ".webm", "camera recording");
        recordActivity("Recorded BHADEX LIVE CAM video");
      } else $("#cameraCaptureStatus").textContent = "No recording data was produced.";
      button.textContent = mediaStream ? "Start recording" : "Recording stopped";
    };
    cameraRecorder.start(1000);
    button.textContent = "Stop recording";
    $("#cameraCaptureStatus").textContent = "Recording this phone's camera locally. Tap Stop recording when finished.";
  } catch (error) {
    $("#cameraCaptureStatus").textContent = "Recording could not start: " + error.message;
  }
}

function togglePcCameraRecording() {
  const button = $("#recordPcCameraBtn");
  const status = $("#pcRecordingStatus");
  if (pcCameraRecorder && pcCameraRecorder.state === "recording") {
    pcCameraRecorder.stop();
    button.textContent = "Record on this PC";
    return;
  }
  if (!remoteMediaStream.getVideoTracks().length || typeof MediaRecorder === "undefined") {
    status.textContent = "The incoming phone camera feed is not ready, or this browser does not support recording.";
    return;
  }
  try {
    const preferred = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9"
      : MediaRecorder.isTypeSupported("video/webm;codecs=vp8") ? "video/webm;codecs=vp8"
      : MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
    pcCameraRecorder = new MediaRecorder(remoteMediaStream, preferred ? { mimeType: preferred } : undefined);
    pcCameraRecordingChunks = [];
    pcCameraRecorder.ondataavailable = event => { if (event.data && event.data.size) pcCameraRecordingChunks.push(event.data); };
    pcCameraRecorder.onerror = () => {
      status.textContent = "This PC browser could not record the incoming camera feed.";
      button.textContent = "Record on this PC";
    };
    pcCameraRecorder.onstop = () => {
      const type = pcCameraRecorder.mimeType || "video/webm";
      const blob = new Blob(pcCameraRecordingChunks, { type });
      pcCameraRecordingChunks = [];
      if (pcCameraCaptureUrl) URL.revokeObjectURL(pcCameraCaptureUrl);
      if (blob.size) {
        pcCameraCaptureUrl = URL.createObjectURL(blob);
        const link = $("#pcRecordingDownload");
        link.href = pcCameraCaptureUrl;
        link.download = "bhadex-live-cam-pc-" + Date.now() + ".webm";
        link.textContent = "Download recording to this PC";
        link.hidden = false;
        status.textContent = "Recording is ready. Select Download recording to save the video on this PC.";
        recordActivity("Recorded incoming BHADEX LIVE CAM feed on PC");
      } else {
        status.textContent = "No recording data was produced.";
      }
      button.textContent = "Record on this PC";
    };
    pcCameraRecorder.start(1000);
    button.textContent = "Stop PC recording";
    status.textContent = "Recording the incoming phone camera feed on this PC. Stop when finished, then download the video.";
  } catch (error) {
    status.textContent = "PC recording could not start: " + error.message;
  }
}

async function startScreenShare() {
  if (pairingRole !== "host" || !peerConnection || peerConnection.connectionState !== "connected") {
    $("#screenStatus").textContent = "Create the pairing session on this device and wait until both devices are connected.";
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    $("#screenStatus").textContent = "This browser does not support screen sharing. Try a supported desktop browser.";
    return;
  }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const track = screenStream.getVideoTracks()[0];
    if (!track) throw new Error("No screen video track was provided by the browser.");
    await screenTransceiver.sender.replaceTrack(track);
    screenTransceiver.direction = "sendonly";
    track.addEventListener("ended", stopScreenShare, { once: true });
    await renegotiateScreen();
    $("#shareScreenBtn").textContent = "Stop sharing";
    $("#screenStatus").textContent = "Your screen is being shared. Use the browser's sharing control or Stop sharing to end it.";
  } catch (error) {
    if (screenStream) screenStream.getTracks().forEach(item => item.stop());
    screenStream = null;
    $("#screenStatus").textContent = error.name === "NotAllowedError" ? "Screen sharing was cancelled or permission was not granted." : error.message;
  }
}
async function stopScreenShare() {
  if (!screenStream) return;
  const oldStream = screenStream;
  screenStream = null;
  oldStream.getTracks().forEach(track => track.stop());
  if (screenTransceiver && peerConnection && pairingRole === "host") {
    await screenTransceiver.sender.replaceTrack(null);
    screenTransceiver.direction = "recvonly";
    try { await renegotiateScreen(); } catch (error) { console.warn("Could not update screen-sharing session:", error); }
  }
  $("#shareScreenBtn").textContent = "Share screen";
  $("#screenStatus").textContent = "Screen sharing stopped.";
}

let bhadexCallStream = null;
async function renegotiateScreen() {
  if (!peerConnection || !isPaired) throw new Error("Pair the devices first.");
  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  sendPairMessage({ type: "signal", data: { description: peerConnection.localDescription } });
}
async function acceptBhadexVoiceCall() {
  const status=document.getElementById("voiceCallStatus"),button=document.getElementById("voiceCallToggle"),accept=document.getElementById("voiceCallAccept");
  if(!peerConnection||peerConnection.connectionState!=="connected")return;
  try{
    bhadexCallStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    const audio=mediaTransceivers.find(item=>item.receiver.track.kind==="audio"),track=bhadexCallStream.getAudioTracks()[0];
    if(!audio||!track)throw new Error("Microphone or audio channel unavailable.");
    await audio.sender.replaceTrack(track);audio.direction="sendrecv";await renegotiateScreen();
    if(accept)accept.hidden=true;if(button)button.textContent="End website voice call";
    if(status)status.textContent="You joined the website voice call. Both devices can now speak.";
  }catch(error){if(bhadexCallStream)bhadexCallStream.getTracks().forEach(track=>track.stop());bhadexCallStream=null;if(status)status.textContent=error.name==="NotAllowedError"?"Microphone permission was denied.":error.message;}
}
function endBhadexVoiceCall(remote=false) {
  if(bhadexCallStream){bhadexCallStream.getTracks().forEach(track=>track.stop());bhadexCallStream=null;}
  const audio=mediaTransceivers.find(item=>item.receiver.track.kind==="audio");
  if(audio){audio.sender.replaceTrack(null).catch(()=>{});audio.direction="recvonly";}
  const button=document.getElementById("voiceCallToggle"),accept=document.getElementById("voiceCallAccept"),status=document.getElementById("voiceCallStatus");
  if(button)button.textContent="Start website voice call";if(accept)accept.hidden=true;
  if(status)status.textContent=remote?"The other device ended the website voice call.":"Website voice call ended.";
}
async function toggleBhadexVoiceCall() {
  const status = document.getElementById("voiceCallStatus");
  const button = document.getElementById("voiceCallToggle");
  if (!peerConnection || peerConnection.connectionState !== "connected") { if(status)status.textContent="Pair the two devices first."; return; }
  const audio = mediaTransceivers.find(item => item.receiver.track.kind === "audio");
  if (!audio) { if(status)status.textContent="Audio channel is unavailable in this browser."; return; }
  if (bhadexCallStream) { endBhadexVoiceCall(); if(dataChannel&&dataChannel.readyState==="open")dataChannel.send(JSON.stringify({type:"voice-call-end"})); return; }
  try {
    bhadexCallStream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    const track=bhadexCallStream.getAudioTracks()[0]; if(!track)throw new Error("No microphone track was provided.");
    await audio.sender.replaceTrack(track); audio.direction = "sendrecv"; if(dataChannel&&dataChannel.readyState==="open")dataChannel.send(JSON.stringify({type:"voice-call-invite"})); await renegotiateScreen();
    if(button)button.textContent="End website voice call";
    if(status)status.textContent="Website voice call active. Your microphone is live; use End call to stop it.";
    track.addEventListener("ended",()=>{bhadexCallStream=null;if(button)button.textContent="Start website voice call";if(status)status.textContent="Microphone ended.";},{once:true});
  } catch(error) {
    if(bhadexCallStream)bhadexCallStream.getTracks().forEach(track=>track.stop()); bhadexCallStream=null;
    if(status)status.textContent=error.name==="NotAllowedError"?"Microphone permission was denied. Allow it in your browser and retry.":error.message;
  }
}
async function handleRtcSignal(data) {
  if (!peerConnection) return;
  if (data.description) {
    await peerConnection.setRemoteDescription(data.description);
    for (const candidate of pendingCandidates) await peerConnection.addIceCandidate(candidate);
    pendingCandidates = [];
    if (data.description.type === "offer") {
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      sendPairMessage({ type: "signal", data: { description: peerConnection.localDescription } });
    }
  } else if (data.candidate) {
    if (peerConnection.remoteDescription) await peerConnection.addIceCandidate(data.candidate);
    else pendingCandidates.push(data.candidate);
  }
}
let outgoingTransferCancelled = false;
let outgoingTransferActive = false;
let outgoingTransferState = null;
function handleFilePacket(packet) {
  if (typeof packet === "string") {
    let meta;
    try { meta = JSON.parse(packet); } catch { return; }
    if (meta.type === "file-resume-available") {
      if (!incomingFile && Number.isSafeInteger(meta.size) && meta.size >= 0 && meta.size <= MAX_FILE_SIZE) {
        incomingFile = { transferId: String(meta.transferId || ""), name: String(meta.name || "shared-file").slice(0, 180), size: meta.size, mime: String(meta.mime || "application/octet-stream").slice(0, 100), chunks: [], received: 0 };
      }
      if (incomingFile && meta.transferId === incomingFile.transferId && dataChannel && dataChannel.readyState === "open") dataChannel.send(JSON.stringify({ type: "file-resume-request", transferId: incomingFile.transferId, received: incomingFile.received }));
      return;
    }
    if (meta.type === "file-resume-request") {
      if (outgoingTransferState && meta.transferId === outgoingTransferState.transferId && dataChannel?.readyState === "open") resumeOutgoingTransfer(Math.max(0, Math.min(outgoingTransferState.file.size, Number(meta.received) || 0))).catch(error => setTransferStatus(error.message, "error"));
      return;
    }
    if (meta.type === "file-cancel") {
      if (incomingFile) {
        const name = incomingFile.name;
        incomingFile = null;
        setTransferStatus("The sender cancelled " + name + ". No partial file was saved.", "warning");
      }
      return;
    }
    if (meta.type === "file-start") {
      if (!Number.isSafeInteger(meta.size) || meta.size < 0 || meta.size > MAX_FILE_SIZE) {
        setTransferStatus("This file is larger than the 20 MB limit for this version.", "error");
        incomingFile = null; return;
      }
      if (incomingFile) {
        setTransferStatus("A previous transfer was replaced by a new transfer.", "warning");
        incomingFile = null;
      }
      if (incomingFile && incomingFile.transferId === meta.transferId) { setTransferStatus("Resuming " + incomingFile.name + " from " + incomingFile.received + " bytes."); return; }
      incomingFile = { transferId: String(meta.transferId || crypto.randomUUID()), name: String(meta.name || "shared-file").slice(0, 180), size: meta.size, mime: String(meta.mime || "application/octet-stream").slice(0, 100), chunks: [], received: 0 };
      setTransferStatus("Receiving " + incomingFile.name + "… 0%");
    } else if (meta.type === "file-end" && incomingFile) {
      const transfer = incomingFile;
      incomingFile = null;
      if (transfer.received !== transfer.size) {
        setTransferStatus("Transfer incomplete (" + transfer.received + " of " + transfer.size + " bytes). The file was discarded.", "error");
        return;
      }
      const file = new Blob(transfer.chunks, { type: transfer.mime });
      if (file.size !== transfer.size) {
        setTransferStatus("File verification failed. The incomplete file was discarded.", "error");
        return;
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url; link.download = transfer.name; link.textContent = "Download received file: " + transfer.name;
      link.className = "received-file-link";
      link.addEventListener("click", () => setTimeout(() => URL.revokeObjectURL(url), 60000), { once: true });
      $("#receivedFiles").prepend(link);
      setTransferStatus("File received and size-checked. Use the download link below to save it.", "success");
      recordActivity("Received file: " + transfer.name);
      notifyUser("BHADEX CONNECT", "A file has arrived: " + transfer.name);
    }
  } else if (incomingFile) {
    const bytes = packet && (packet.byteLength || packet.size) || 0;
    if (!bytes || incomingFile.received + bytes > incomingFile.size) {
      incomingFile = null;
      setTransferStatus("Unexpected file data received. Transfer discarded.", "error");
      return;
    }
    incomingFile.chunks.push(packet);
    incomingFile.received += bytes;
    const pct = incomingFile.size ? Math.min(100, Math.round(incomingFile.received / incomingFile.size * 100)) : 100;
    setTransferStatus("Receiving " + incomingFile.name + "… " + pct + "%");
  }
}
async function transferFileFromOffset(state, offset) {
  if (outgoingTransferActive) return;
  if (!dataChannel || dataChannel.readyState !== "open") throw new Error("Connection interrupted. Keep both tabs open and reconnect to resume.");
  outgoingTransferActive = true; outgoingTransferCancelled = false;
  const cancelButton = $("#cancelFileBtn"); if (cancelButton) cancelButton.hidden = false;
  try {
    const file = state.file;
    dataChannel.send(JSON.stringify({ type: "file-start", transferId: state.transferId, name: file.name, size: file.size, mime: file.type || "application/octet-stream", resume: offset > 0 }));
    let position = offset;
    while (position < file.size) {
      if (outgoingTransferCancelled) throw new Error("cancelled");
      if (!dataChannel || dataChannel.readyState !== "open") throw new Error("interrupted");
      if (dataChannel.bufferedAmount > 1024 * 1024) { await new Promise(resolve => setTimeout(resolve, 60)); continue; }
      const chunk = await file.slice(position, position + CHUNK_SIZE).arrayBuffer();
      if (!dataChannel || dataChannel.readyState !== "open") throw new Error("interrupted");
      dataChannel.send(chunk); position += chunk.byteLength; state.offset = position;
      setTransferStatus("Sending " + file.name + "… " + Math.round(position / Math.max(file.size, 1) * 100) + "%");
    }
    if (!dataChannel || dataChannel.readyState !== "open") throw new Error("interrupted");
    dataChannel.send(JSON.stringify({ type: "file-end", transferId: state.transferId }));
    recordActivity("Sent file: " + file.name);
    outgoingTransferState = null;
    setTransferStatus("File sent successfully.", "success");
  } catch (error) {
    if (error.message === "cancelled") {
      if (dataChannel?.readyState === "open") dataChannel.send(JSON.stringify({ type: "file-cancel", transferId: state.transferId }));
      outgoingTransferState = null;
      setTransferStatus("File transfer cancelled.", "warning");
    } else {
      outgoingTransferState = state;
      setTransferStatus("Connection interrupted. Keep this tab open and reconnect both devices; the transfer can resume from the last received position.", "warning");
    }
  } finally {
    outgoingTransferActive = false; outgoingTransferCancelled = false;
    if (cancelButton) cancelButton.hidden = true;
  }
}
async function resumeOutgoingTransfer(offset) {
  if (!outgoingTransferState || outgoingTransferActive) return;
  await transferFileFromOffset(outgoingTransferState, offset);
}
async function sendSelectedFile() {
  const files = Array.from($("#fileInput").files || []);
  if (!files.length) return setTransferStatus("Choose one or more files first.", "error");
  if (!dataChannel || dataChannel.readyState !== "open") return setTransferStatus("Pair the devices and wait for the direct connection first.", "error");
  if (outgoingTransferActive) return;
  const tooLarge = files.find(file => file.size > MAX_FILE_SIZE);
  if (tooLarge) return setTransferStatus(tooLarge.name + " exceeds the 20 MB per-file limit.", "error");
  for (const file of files) {
    if (outgoingTransferCancelled) break;
    const state = { file, transferId: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random(), offset: 0 };
    outgoingTransferState = state;
    await transferFileFromOffset(state, 0);
    if (outgoingTransferState) break;
  }
  if (!outgoingTransferState) $("#fileInput").value = "";
}
function cancelOutgoingFileTransfer() {
  if (!outgoingTransferActive) return;
  outgoingTransferCancelled = true;
  setTransferStatus("Cancelling file transfer…");
}
const cancelFileButton = document.createElement("button");
cancelFileButton.type = "button";
cancelFileButton.id = "cancelFileBtn";
cancelFileButton.className = "secondary-btn";
cancelFileButton.textContent = "Cancel transfer";
cancelFileButton.hidden = true;
cancelFileButton.addEventListener("click", cancelOutgoingFileTransfer);
$("#sendFileBtn").insertAdjacentElement("afterend", cancelFileButton);

$("#sendFileBtn").addEventListener("click", sendSelectedFile);
$("#shareScreenBtn").addEventListener("click", () => screenStream ? stopScreenShare() : startScreenShare());
$("#startMediaBtn").addEventListener("click", () => mediaStream ? stopMediaShare() : startMediaShare());
$("#switchCameraBtn")?.addEventListener("click", switchLiveCamera);
$("#muteCameraMicBtn")?.addEventListener("click", toggleLiveMic);
$("#cameraSnapshotBtn")?.addEventListener("click", takeCameraSnapshot);
$("#recordCameraBtn")?.addEventListener("click", toggleCameraRecording);
$("#recordPcCameraBtn")?.addEventListener("click", togglePcCameraRecording);
$("#fullscreenLiveCam")?.addEventListener("click", async () => {
  const viewer = $("#remoteMedia");
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (viewer.requestFullscreen) await viewer.requestFullscreen();
    else if (viewer.webkitEnterFullscreen) viewer.webkitEnterFullscreen();
    else $("#mediaStatus").textContent = "Full-screen viewing is not supported in this browser.";
  } catch (error) { $("#mediaStatus").textContent = "Could not enter full screen: " + error.message; }
});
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
$("#approveBtn").addEventListener("click", () => { const id = pendingPairRequests.shift() || pendingPairRequestId; if (!id) return; sendPairMessage({ type: "approve", peerId: id }); pendingPairRequestId = pendingPairRequests[0] || null; setPairActions(pendingPairRequestId ? "request" : "created"); setPairStatus(pendingPairRequestId ? "Approval sent. Next device is waiting. Requests left: " + pendingPairRequests.length : "Approval sent. You can approve another device when its request appears.", "success"); });
$("#rejectBtn").addEventListener("click", () => { const id = pendingPairRequests.shift() || pendingPairRequestId; if (!id) return; sendPairMessage({ type: "reject", peerId: id }); pendingPairRequestId = pendingPairRequests[0] || null; setPairActions(pendingPairRequestId ? "request" : "created"); setPairStatus(pendingPairRequestId ? "Request declined. Another device is waiting." : "Request declined.", "warning"); });
$("#copyCodeBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(currentCode);
    setPairStatus("Pairing code copied.", "success");
  } catch { setPairStatus("Your code is " + currentCode + ". Copy it manually.", "success"); }
});

// BHADEX NEXUS navigation: real document routes, accessible mobile drawer, no competing hash router.
const menuButton = $("#menuBtn");
const sidebar = $("#sidebar");
function closeSidebar() {
  sidebar.classList.remove("open");
  menuButton.setAttribute("aria-expanded", "false");
  menuButton.setAttribute("aria-label", "Open navigation");
}
menuButton.addEventListener("click", () => {
  const open = sidebar.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});
document.querySelectorAll(".sidebar .nav-link").forEach(link => link.addEventListener("click", closeSidebar));
document.addEventListener("click", event => {
  if (window.matchMedia("(max-width: 900px)").matches && sidebar.classList.contains("open") &&
      !sidebar.contains(event.target) && !menuButton.contains(event.target)) closeSidebar();
});
document.addEventListener("keydown", event => { if (event.key === "Escape") closeSidebar(); });
const shortcutRoutes = {
  "#connect": "/connect.html", "#files": "/tools.html", "#mirror": "/tools.html",
  "#calls": "/tools.html", "#messages": "/tools.html", "#media": "/tools.html",
  "#remote": "/tools.html", "#how-it-works": "/help.html"
};
document.querySelectorAll('a[href^="#"]').forEach(link => {
  const destination = shortcutRoutes[link.getAttribute("href")];
  if (destination) link.setAttribute("href", destination);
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


// Offline local pairing: manual WebRTC offer/answer exchange, no signaling server.
let offlineRole = null;
let offlinePeer = null;
let offlineStage = "idle";
function setOfflineStatus(message, kind = "") {
  const el = $("#offlineStatus");
  if (!el) return;
  el.textContent = message;
  el.className = "transfer-status" + (kind ? " " + kind : "");
}
function recordActivity(label) {
  try {
    const entries = JSON.parse(localStorage.getItem("bhadex-connect-history") || "[]");
    entries.unshift({ label: String(label).slice(0, 120), at: Date.now() });
    localStorage.setItem("bhadex-connect-history", JSON.stringify(entries.slice(0, 30)));
    renderActivityHistory();
  } catch {}
}
function renderActivityHistory() {
  const host = $("#activityHistory");
  if (!host) return;
  let entries = [];
  try { entries = JSON.parse(localStorage.getItem("bhadex-connect-history") || "[]"); } catch {}
  host.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "transfer-note";
    empty.textContent = "No recent activity on this device.";
    host.append(empty);
    return;
  }
  entries.forEach(entry => {
    const item = document.createElement("div");
    item.className = "activity-item";
    const label = document.createElement("span");
    label.textContent = entry.label;
    const time = document.createElement("time");
    time.textContent = new Date(entry.at).toLocaleString();
    item.append(label, time);
    host.append(item);
  });
}
function notifyUser(title, body) {
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification(title, { body }); } catch {}
  }
}
function waitForIceGathering(pc) {
  return new Promise(resolve => {
    if (pc.iceGatheringState === "complete") return resolve();
    const timer = setTimeout(resolve, 18000);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") { clearTimeout(timer); resolve(); }
    });
  });
}
function makeOfflinePeer(role) {
  if (offlinePeer) offlinePeer.close();
  if (peerConnection) resetPeerConnection();
  offlineRole = role;
  pairingRole = role;
  offlinePeer = new RTCPeerConnection({ iceServers: [] });
  peerConnection = offlinePeer;
  dataChannel = null;
  offlinePeer.onicecandidate = () => {};
  offlinePeer.onconnectionstatechange = () => {
    if (!offlinePeer) return;
    const state = offlinePeer.connectionState;
    setOfflineStatus("Local connection: " + state + ".", state === "connected" ? "success" : "");
    if (state === "connected") {
      recordActivity("Offline local device connected");
      notifyUser("BHADEX CONNECT", "Offline device connection is ready.");
    }
  };
  if (role === "host") {
    dataChannel = offlinePeer.createDataChannel("bhadex-files", { ordered: true });
    configureDataChannel(dataChannel);
  } else {
    offlinePeer.ondatachannel = event => {
      dataChannel = event.channel;
      configureDataChannel(dataChannel);
    };
  }
  return offlinePeer;
}
let offlineScanStream = null;
let offlineScanTimer = null;
function renderOfflineQr(payload) {
  const target = $("#offlineQr");
  target.replaceChildren();
  try {
    const node = QRCode({ msg: payload, dim: 280, pad: 4, ecl: "L", ecb: 0 });
    target.appendChild(node);
    setOfflineStatus("QR ready. Let the other device scan this code. Keep this screen open until pairing completes.", "success");
  } catch (error) {
    target.textContent = "This connection description is too large for one QR code. Use the manual copy/paste option below.";
    setOfflineStatus("QR could not be generated: " + error.message + ". Use manual copy/paste.", "error");
  }
}
async function stopOfflineScanner() {
  if (offlineScanTimer) clearTimeout(offlineScanTimer);
  offlineScanTimer = null;
  if (offlineScanStream) offlineScanStream.getTracks().forEach(track => track.stop());
  offlineScanStream = null;
  const video = $("#offlineScanner");
  video.pause();
  video.srcObject = null;
  video.hidden = true;
  $("#offlineScanStop").hidden = true;
  $("#offlineScanStart").hidden = false;
}
async function scanOfflineQr() {
  if (!("BarcodeDetector" in window)) {
    $("#offlineScanStatus").textContent = "QR scanning is not supported in this browser. Use another browser with QR detection or paste the connection data manually.";
    return;
  }
  try {
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    offlineScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    const video = $("#offlineScanner");
    video.srcObject = offlineScanStream;
    video.hidden = false;
    await video.play();
    $("#offlineScanStart").hidden = true;
    $("#offlineScanStop").hidden = false;
    $("#offlineScanStatus").textContent = "Point the camera at the other device's BHADEX QR code.";
    const scan = async () => {
      if (!offlineScanStream) return;
      try {
        const codes = await detector.detect(video);
        if (codes.length && codes[0].rawValue) {
          $("#offlinePayload").value = codes[0].rawValue;
          $("#offlineScanStatus").textContent = "QR captured. Tap Apply connection data to continue.";
          await stopOfflineScanner();
          return;
        }
      } catch {}
      offlineScanTimer = setTimeout(scan, 220);
    };
    scan();
  } catch (error) {
    $("#offlineScanStatus").textContent = "Could not open the camera: " + error.message + ". Check camera permission or use manual paste.";
    await stopOfflineScanner();
  }
}
$("#offlineScanStart").addEventListener("click", scanOfflineQr);
$("#offlineScanStop").addEventListener("click", stopOfflineScanner);

$("#offlineCreate").addEventListener("click", async () => {
  try {
    const pc = makeOfflinePeer("host");
    offlineStage = "host-wait-answer";
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    setOfflineStatus("Preparing local offer…");
    await waitForIceGathering(pc);
    $("#offlinePayload").value = JSON.stringify(pc.localDescription);
    renderOfflineQr($("#offlinePayload").value);
    setOfflineStatus("Offer ready. Show this QR to the other device and scan it there.", "success");
  } catch (error) { setOfflineStatus("Could not create local offer: " + error.message, "error"); }
});
$("#offlineAnswerMode").addEventListener("click", () => {
  $("#offlineQr").textContent = "Scan the offer QR from the first device. Your answer QR will appear here.";
  makeOfflinePeer("guest");
  offlineStage = "guest-needs-offer";
  setOfflineStatus("Scan the offer QR from the first device, then tap Apply connection data. Manual paste is also available.");
});
$("#offlineApply").addEventListener("click", async () => {
  let description;
  try { description = JSON.parse($("#offlinePayload").value.trim()); }
  catch { return setOfflineStatus("That text is not a valid connection code. Copy the complete offer or answer.", "error"); }
  try {
    if (offlineRole === "guest" && offlineStage === "guest-needs-offer" && description.type === "offer") {
      await offlinePeer.setRemoteDescription(description);
      const answer = await offlinePeer.createAnswer();
      await offlinePeer.setLocalDescription(answer);
      setOfflineStatus("Preparing answer…");
      await waitForIceGathering(offlinePeer);
      $("#offlinePayload").value = JSON.stringify(offlinePeer.localDescription);
      renderOfflineQr($("#offlinePayload").value);
      offlineStage = "guest-answer-ready";
      setOfflineStatus("Answer ready. Show this QR to the first device and scan it there.", "success");
      recordActivity("Offline pairing answer created");
    } else if (offlineRole === "host" && offlineStage === "host-wait-answer" && description.type === "answer") {
      await offlinePeer.setRemoteDescription(description);
      offlineStage = "connected";
      setOfflineStatus("Answer applied. Waiting for the local peer connection…", "success");
      recordActivity("Offline pairing answer applied");
    } else {
      setOfflineStatus("This is not the expected offer or answer for the current step. Start again if needed.", "error");
    }
  } catch (error) { setOfflineStatus("Could not apply connection code: " + error.message, "error"); }
});
$("#offlineShare").addEventListener("click", async () => {
  const value = $("#offlinePayload").value.trim();
  if (!value) return setOfflineStatus("Create or receive a connection offer/answer first.", "error");
  const shareText = value;
  if (navigator.share) {
    try {
      await navigator.share({ title: "BHADEX CONNECT pairing", text: shareText });
      setOfflineStatus("Share sheet opened. If available, choose Quick Share or Bluetooth to send this code directly to the other device. On the receiving device, paste the received text into Connection data.", "success");
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
      setOfflineStatus("Device sharing is unavailable here. Use Copy connection data or download the text file.", "error");
    }
  }
  const blob = new Blob([value], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "bhadex-connect-pairing.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setOfflineStatus("Saved a pairing text file. Use your device's Bluetooth or nearby-sharing feature to send it to the other device.", "success");
});
$("#offlineCopy").addEventListener("click", async () => {
  const value = $("#offlinePayload").value;
  if (!value) return setOfflineStatus("There is no connection code to copy yet.", "error");
  try { await navigator.clipboard.writeText(value); setOfflineStatus("Connection code copied. Send it to the other device using a method available on your local network.", "success"); }
  catch { setOfflineStatus("Select and copy the connection text manually."); }
});
$("#enableNotifications").addEventListener("click", async () => {
  if (!("Notification" in window)) {
    $("#notificationStatus").textContent = "This browser does not support notifications.";
    return;
  }
  const permission = await Notification.requestPermission();
  $("#notificationStatus").textContent = permission === "granted" ? "Notifications enabled on this browser." : "Notification permission was not granted.";
});
$("#clearHistory").addEventListener("click", () => {
  localStorage.removeItem("bhadex-connect-history");
  renderActivityHistory();
});
renderActivityHistory();

/* BHADEX device capability check — feature availability is browser-dependent. */
function runBhadexCapabilityCheck() {
  const checks = [
    ["WebRTC peer connections", typeof RTCPeerConnection !== "undefined"],
    ["Direct data channels", typeof RTCPeerConnection !== "undefined" && "createDataChannel" in RTCPeerConnection.prototype],
    ["Camera and microphone", !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)],
    ["Screen capture", !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)],
    ["Native device sharing", typeof navigator.share === "function"],
    ["QR scanning API", typeof BarcodeDetector !== "undefined"],
    ["Clipboard read/write", !!(navigator.clipboard && navigator.clipboard.writeText)],
    ["Browser notifications", "Notification" in window],
    ["Offline app storage", "serviceWorker" in navigator && "caches" in window],
    ["Local storage", (() => { try { localStorage.setItem("__bhadex_test","1"); localStorage.removeItem("__bhadex_test"); return true; } catch { return false; } })()]
  ];
  const supported = checks.filter(item => item[1]).length;
  const summary = $("#capabilitySummary");
  if (!summary) return;
  summary.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = supported + " of " + checks.length + " browser capabilities detected";
  const list = document.createElement("div");
  list.className = "capability-list";
  checks.forEach(([name, available]) => {
    const item = document.createElement("div");
    item.className = "capability-item";
    const label = document.createElement("span");
    label.textContent = name;
    const status = document.createElement("b");
    status.className = available ? "capability-yes" : "capability-no";
    status.textContent = available ? "Available" : "Not detected";
    item.append(label, status);
    list.append(item);
  });
  summary.append(heading, list);
  const report = [
    "BHADEX CONNECT — DEVICE COMPATIBILITY REPORT",
    "Checked: " + new Date().toLocaleString(),
    "Browser: " + navigator.userAgent,
    "Network: " + (navigator.onLine ? "Online" : "Offline"),
    "Detected: " + supported + " of " + checks.length,
    "",
    ...checks.map(([name, available]) => (available ? "[AVAILABLE] " : "[NOT DETECTED] ") + name)
  ].join("\\n");
  const actions = document.createElement("div");
  actions.className = "capability-report-actions";
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "secondary-btn";
  copyButton.textContent = "Copy report";
  copyButton.addEventListener("click", async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(report);
      copyButton.textContent = "Copied";
    } catch {
      copyButton.textContent = "Copy unavailable";
    }
  });
  const downloadButton = document.createElement("button");
  downloadButton.type = "button";
  downloadButton.className = "secondary-btn";
  downloadButton.textContent = "Download report";
  downloadButton.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([report], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "bhadex-device-report.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  actions.append(copyButton, downloadButton);
  summary.append(actions);
  recordActivity("Checked browser compatibility: " + supported + "/" + checks.length + " capabilities");
}
const capabilityButton = $("#runCapabilityCheck");
if (capabilityButton) capabilityButton.addEventListener("click", runBhadexCapabilityCheck);


/* BHADEX ideas 16–35: local browser tools and honest connection diagnostics. */
(function initInnovationTools() {
  const byId = id => document.getElementById(id);
  const profileKey = "bhadex-connect-device-profile";
  const tasksKey = "bhadex-connect-tasks";
  const noteKey = "bhadex-connect-shared-note";
  const sharedNoteField = byId("sharedWorkspace");
  const noteStatus = byId("sharedNoteSyncStatus");
  let sharedNoteText = "";
  try {
    sharedNoteText = localStorage.getItem(noteKey) || "";
    if (sharedNoteField) sharedNoteField.value = sharedNoteText.slice(0, 3000);
  } catch {}
  function persistAndBroadcastSharedNote() {
    if (!sharedNoteField) return;
    sharedNoteText = sharedNoteField.value.slice(0, 3000);
    try { localStorage.setItem(noteKey, sharedNoteText); } catch {}
    if (dataChannel && dataChannel.readyState === "open") {
      try { dataChannel.send(JSON.stringify({ type: "shared-note", text: sharedNoteText })); } catch {}
      if (noteStatus) noteStatus.textContent = "Note saved and shared with the paired device.";
    } else if (noteStatus) {
      noteStatus.textContent = "Note saved on this device. Pair another device to share it.";
    }
  }
  applyIncomingSharedNote = incoming => {
    if (typeof incoming !== "string") return;
    sharedNoteText = incoming.slice(0, 3000);
    if (sharedNoteField) sharedNoteField.value = sharedNoteText;
    try { localStorage.setItem(noteKey, sharedNoteText); } catch {}
    if (noteStatus) noteStatus.textContent = "Received the latest shared note from the paired device.";
  };
  sendCurrentSharedNote = () => {
    if (!dataChannel || dataChannel.readyState !== "open") return;
    try { dataChannel.send(JSON.stringify({ type: "shared-note", text: sharedNoteText.slice(0, 3000) })); } catch {}
  };
  sharedNoteField?.addEventListener("input", persistAndBroadcastSharedNote);

  function showRouteStatus() {
    const output = byId("routeStatus");
    if (!output) return;
    const online = navigator.onLine;
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const hints = [];
    if (connection && connection.effectiveType) hints.push("Connection hint: " + connection.effectiveType);
    if (connection && Number.isFinite(connection.downlink)) hints.push("Estimated downlink: " + connection.downlink + " Mbps");
    output.textContent = (online ? "Browser reports online." : "Browser reports offline.") + (hints.length ? " " + hints.join(" · ") : " No detailed network estimate is exposed by this browser.");
    output.className = "transfer-status " + (online ? "success" : "error");
  }
  byId("refreshRoute")?.addEventListener("click", showRouteStatus);
  window.addEventListener("online", showRouteStatus);
  window.addEventListener("offline", showRouteStatus);
  showRouteStatus();

  try {
    const saved = JSON.parse(localStorage.getItem(profileKey) || "null");
    if (saved) {
      if (byId("deviceGroup")) byId("deviceGroup").value = saved.group || "Personal";
      if (byId("deviceLabel")) byId("deviceLabel").value = saved.label || "";
      if (byId("deviceProfileStatus")) byId("deviceProfileStatus").textContent = "Saved locally: " + (saved.label || "This device") + " · " + (saved.group || "Personal");
    }
  } catch {}
  byId("saveDeviceProfile")?.addEventListener("click", () => {
    const profile = { group: byId("deviceGroup").value, label: byId("deviceLabel").value.trim() };
    try {
      localStorage.setItem(profileKey, JSON.stringify(profile));
      byId("deviceProfileStatus").textContent = "Saved on this browser: " + (profile.label || "This device") + " · " + profile.group;
      if (typeof recordActivity === "function") recordActivity("Saved local device profile");
    } catch {
      byId("deviceProfileStatus").textContent = "Could not save. Check browser storage settings.";
    }
  });

  let tasks = [];
  try { tasks = JSON.parse(localStorage.getItem(tasksKey) || "[]"); if (!Array.isArray(tasks)) tasks = []; } catch {}
  function broadcastTasks() {
    if (!dataChannel || dataChannel.readyState !== "open") return;
    try {
      dataChannel.send(JSON.stringify({ type: "shared-tasks", tasks: tasks.slice(0, 50).map(task => ({
        id: String(task.id || "").slice(0, 80),
        text: String(task.text || "").slice(0, 120),
        done: !!task.done
      })) }));
    } catch {}
  }
  applyIncomingTaskSnapshot = incoming => {
    if (!Array.isArray(incoming)) return;
    tasks = incoming.slice(0, 50).filter(task => task && typeof task.text === "string")
      .map(task => ({ id: String(task.id || "").slice(0, 80) || String(Date.now()) + Math.random(), text: task.text.slice(0, 120), done: !!task.done }));
    try { localStorage.setItem(tasksKey, JSON.stringify(tasks)); } catch {}
    renderTasks();
    const status = byId("taskSyncStatus");
    if (status) status.textContent = "Received the latest shared task list from the paired device.";
  };
  sendCurrentTaskSnapshot = broadcastTasks;
  function renderTasks() {
    const list = byId("taskList");
    if (!list) return;
    list.replaceChildren();
    tasks.forEach((task, index) => {
      const item = document.createElement("li");
      if (task.done) item.classList.add("done");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = !!task.done;
      checkbox.setAttribute("aria-label", "Mark task complete");
      checkbox.addEventListener("change", () => {
        tasks[index].done = checkbox.checked;
        persistTasks();
      });
      const label = document.createElement("span");
      label.textContent = task.text;
      item.append(checkbox, label);
      list.append(item);
    });
  }
  function persistTasks() {
    try { localStorage.setItem(tasksKey, JSON.stringify(tasks.slice(0, 50))); } catch {}
    renderTasks();
    broadcastTasks();
    const status = byId("taskSyncStatus");
    if (status) status.textContent = dataChannel && dataChannel.readyState === "open" ? "Task changes shared with the paired device." : "Saved on this device. Pair another device to share tasks.";
  }
  byId("taskForm")?.addEventListener("submit", event => {
    event.preventDefault();
    const input = byId("taskInput");
    const value = input.value.trim();
    if (!value) return;
    tasks.unshift({ id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).slice(0, 80), text: value.slice(0, 120), done: false });
    tasks = tasks.slice(0, 50);
    input.value = "";
    persistTasks();
  });
  byId("clearTasks")?.addEventListener("click", () => { tasks = []; persistTasks(); });
  renderTasks();

  let scannerUrl = null;
  byId("scannerInput")?.addEventListener("change", event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      byId("scannerStatus").textContent = "Choose an image file.";
      return;
    }
    if (scannerUrl) URL.revokeObjectURL(scannerUrl);
    scannerUrl = URL.createObjectURL(file);
    byId("scannerPreview").src = scannerUrl;
    byId("scannerPreview").hidden = false;
    byId("scannerStatus").textContent = "Photo selected: " + file.name + ". Use the file transfer panel to send it.";
  });

  byId("convertImage")?.addEventListener("click", () => {
    const file = byId("convertInput").files && byId("convertInput").files[0];
    const status = byId("convertStatus");
    const link = byId("convertedDownload");
    link.hidden = true;
    if (!file || !file.type.startsWith("image/")) {
      status.textContent = "Choose a supported image first.";
      return;
    }
    const sourceUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable.");
        const format = byId("convertFormat").value;
        if (format === "image/jpeg") {
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, canvas.width, canvas.height);
        }
        context.drawImage(img, 0, 0);
        canvas.toBlob(blob => {
          URL.revokeObjectURL(sourceUrl);
          if (!blob) {
            status.textContent = "This image could not be converted in the browser.";
            return;
          }
          const outputUrl = URL.createObjectURL(blob);
          link.href = outputUrl;
          link.download = file.name.replace(/\\.[^.]+$/, "") + (format === "image/jpeg" ? ".jpg" : ".png");
          link.textContent = "Download " + link.download;
          link.hidden = false;
          status.textContent = "Image converted locally. No file was uploaded.";
        }, format, 0.92);
      } catch (error) {
        URL.revokeObjectURL(sourceUrl);
        status.textContent = "Conversion failed: " + error.message;
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(sourceUrl);
      status.textContent = "The selected image could not be opened.";
    };
    img.src = sourceUrl;
  });

  byId("endSession")?.addEventListener("click", () => {
    try { resetPeerConnection(); } catch {}
    isPaired = false;
    currentCode = "";
    if (socket) {
      try { socket.close(); } catch {}
      socket = null;
    }
    try { stopOfflineScanner(); } catch {}
    if (byId("sessionGuardStatus")) byId("sessionGuardStatus").textContent = "This browser's active connection has been ended. Start a new pairing when ready.";
    if (typeof setChatEnabled === "function") setChatEnabled(false);
    if (typeof setChatStatus === "function") setChatStatus("Session ended on this device.");
    if (typeof recordActivity === "function") recordActivity("Session ended using Session Guard");
  });

/* BHADEX CONNECT page navigation — view transitions without reloading the active device session */
(function initPageNavigation() {
  // Dedicated HTML routes handle navigation; keep this legacy hash router only for the old shell.
  if (document.body.dataset.page) return;
  const pages = {
    overview: { title: "Overview", description: "Your connected-device workspace.", targets: [".welcome", "#connect", "#how-it-works"] },
    connect: { title: "Connect devices", description: "Pair your phone and computer with approval.", targets: ["#connect"] },
    files: { title: "File transfer", description: "Send selected files between approved devices.", targets: ["#fileTransferPanel"] },
    mirror: { title: "Screen mirroring", description: "View a shared screen with the owner's permission.", targets: ["#screenMirrorPanel"] },
    calls: { title: "Phone calls", description: "Explore supported call-related options and platform limits.", targets: ["#calls"] },
    messages: { title: "Messages", description: "Chat between your paired browser sessions.", targets: ["#chatPanel"] },
    media: { title: "BHADEX LIVE CAM", description: "View the phone camera on the PC and save recordings on the host computer.", targets: ["#mediaPanel"] },
    remote: { title: "Remote workspace", description: "Use host-approved controls inside the shared workspace.", targets: ["#remoteControlPanel"] },
    offline: { title: "Offline connection", description: "Pair locally using QR or manual offer and answer exchange.", targets: ["#offlinePanel"] },
    history: { title: "Activity history", description: "Review activity saved locally in this browser.", targets: ["#historyPanel"] },
    ideas: { title: "Ideas & tools", description: "Explore innovations, practical tools and the 36–65 catalogue.", targets: ["#innovation", "#innovation20"] },
    future: { title: "Future Lab", description: "Five original product concepts under development.", targets: ["#futureLab"] },
    next: { title: "Next Dimension", description: "Five more ambitious multi-device concepts.", targets: ["#nextDimension"] }
  };
  const featureRoot = document.querySelector("#features");
  const main = document.querySelector("main.main");
  if (!featureRoot || !main) return;
  const featureChildren = Array.from(featureRoot.children);
  const topLevel = [document.querySelector(".welcome"), document.querySelector("#connect")].filter(Boolean);
  const howItWorks = document.querySelector("#how-it-works");
  const pageTitle = document.querySelector("#pageTitle");
  const pageDescription = document.querySelector("#pageDescription");
  const pageCounter = document.querySelector("#pageCounter");
  const crumb = document.querySelector(".crumb");

  function revealTarget(target) {
    if (!target) return;
    let node = target;
    while (node && node !== featureRoot) {
      node.hidden = false;
      node = node.parentElement;
    }
    if (target.id === "calls") {
      const grid = target.parentElement;
      if (grid) {
        Array.from(grid.children).forEach(child => { child.hidden = child !== target; });
        grid.hidden = false;
      }
    }
  }
  function showPage(route, updateHash = false) {
    const page = pages[route] || pages.overview;
    topLevel.forEach(node => { node.hidden = true; });
    featureChildren.forEach(node => { node.hidden = true; });
    if (howItWorks) howItWorks.hidden = true;
    if (route === "overview") {
      topLevel.forEach(node => { node.hidden = false; });
      if (howItWorks) revealTarget(howItWorks);
    }
    page.targets.forEach(selector => revealTarget(document.querySelector(selector)));
    if (route === "ideas") {
      const grid = document.querySelector("#innovationGrid");
      if (grid) grid.hidden = false;
    }
    if (route === "calls") {
      const featureGrid = document.querySelector(".feature-grid");
      if (featureGrid) featureGrid.hidden = false;
    }
    if (pageTitle) pageTitle.textContent = page.title;
    if (pageDescription) pageDescription.textContent = page.description;
    if (crumb) crumb.innerHTML = "Workspace <span>/</span> " + page.title;
    const routes = Object.keys(pages);
    const index = routes.indexOf(route) + 1;
    if (pageCounter) pageCounter.textContent = String(index).padStart(2, "0") + " / " + routes.length;
    document.querySelectorAll(".nav-link[data-page]").forEach(link => {
      const active = link.dataset.page === route;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    main.classList.remove("page-enter");
    void main.offsetWidth;
    main.classList.add("page-enter");
    document.querySelector("#sidebar")?.classList.remove("open");
    if (updateHash && location.hash !== "#page/" + route) history.pushState({ page: route }, "", "#page/" + route);
  }
  function routeFromHash() {
    const hash = location.hash || "#page/overview";
    if (hash.startsWith("#page/")) return hash.slice(6);
    const legacy = {
      "#overview": "overview", "#connect": "connect", "#files": "files",
      "#mirror": "mirror", "#calls": "calls", "#messages": "messages",
      "#media": "media", "#remote": "remote", "#innovation": "ideas",
      "#innovation20": "ideas", "#innovation30Grid": "ideas",
      "#futureLab": "future", "#nextDimension": "next",
      "#how-it-works": "overview"
    };
    return legacy[hash] || "overview";
  }
  document.querySelectorAll(".nav-link[data-page]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      showPage(link.dataset.page, true);
    });
  });
  document.querySelectorAll('a[href^="#"]').forEach(link => {
    if (link.matches(".nav-link[data-page]")) return;
    link.addEventListener("click", event => {
      const route = routeFromHash.call(null);
      const targetHash = link.getAttribute("href");
      const mapping = {
        "#connect": "connect", "#files": "files", "#mirror": "mirror",
        "#calls": "calls", "#messages": "messages", "#media": "media",
        "#remote": "remote", "#how-it-works": "overview"
      };
      const next = mapping[targetHash];
      if (!next) return;
      event.preventDefault();
      showPage(next, true);
    });
  });
  window.addEventListener("hashchange", () => showPage(routeFromHash()));
  window.addEventListener("popstate", () => showPage(routeFromHash()));
  showPage(routeFromHash());
})();

})();
window.bhadexNexusConfigureDataChannel = configureDataChannel;
window.bhadexNexusSetDataChannel = channel => { dataChannel = channel || null; if (dataChannel?.readyState === "open") { $("#sendFileBtn").disabled = false; setTransferStatus("Connected to selected mesh device. Ready to transfer files.", "success"); updateRemoteControlUI(); } else $("#sendFileBtn").disabled = true; };
window.bhadexNexusSendPairMessage = sendPairMessage;
window.bhadexNexusGetPairingRole = () => pairingRole;
