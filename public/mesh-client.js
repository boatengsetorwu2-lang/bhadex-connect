(() => {
"use strict";
const peers=new Map();let localStream=null,voiceStream=null,localId=null,role=null;
const $=id=>document.getElementById(id);
const send=(payload)=>window.bhadexNexusSendPairMessage?.(payload);
function status(message){const el=$("meshStatus");if(el)el.textContent=message;}
function updatePeerTarget(){const select=$("meshTargetPeer");if(!select)return;const current=select.value;select.replaceChildren();for(const [id,p] of peers){if(p.channel?.readyState==="open"){const o=document.createElement("option");o.value=id;o.textContent=(p.role==="host"?"Main computer":"Device "+id.slice(0,5));select.append(o);}}if(Array.from(select.options).some(o=>o.value===current))select.value=current;if(!select.value&&select.options.length)select.selectedIndex=0;const chosen=peers.get(select.value);window.bhadexNexusSetDataChannel?.(chosen?.channel||null);}
function renderPeers(){const list=$("meshPeers");if(!list)return;list.replaceChildren();const entries=Array.from(peers.entries());if(!entries.length){const li=document.createElement("li");li.textContent="No approved peers connected yet.";list.append(li);return;}entries.forEach(([id,p])=>{const li=document.createElement("li");li.textContent=(p.role==="host"?"Main computer": "Device "+id.slice(0,5))+" · "+(p.pc.connectionState||"connecting");list.append(li);});updatePeerTarget();}
function addRemoteAudio(id,stream){let audio=document.getElementById("mesh-audio-"+id);if(!audio){audio=document.createElement("audio");audio.id="mesh-audio-"+id;audio.autoplay=true;audio.playsInline=true;audio.hidden=true;document.body.append(audio);}if(audio.srcObject!==stream)audio.srcObject=stream;audio.play().catch(()=>{});}
function addVideo(id,stream,label){const wall=$("cameraWall");if(!wall)return;let tile=document.getElementById("mesh-video-"+id);if(!tile){tile=document.createElement("article");tile.className="mesh-video-tile";tile.id="mesh-video-"+id;const title=document.createElement("b");title.textContent=label;const video=document.createElement("video");video.autoplay=true;video.playsInline=true;video.muted=false;tile.append(title,video);wall.append(tile);}const video=tile.querySelector("video");if(video.srcObject!==stream)video.srcObject=stream;video.play().catch(()=>{});}
function removePeer(id){const p=peers.get(id);if(!p)return;try{p.pc.close();}catch{}peers.delete(id);document.getElementById("mesh-video-"+id)?.remove();document.getElementById("mesh-audio-"+id)?.remove();renderPeers();updatePeerTarget();}
function sendSignal(id,data){send({type:"mesh-signal",to:id,data});}
async function makePeer(id,remoteRole){
 if(!id||id===localId||peers.has(id))return;
 const pc=new RTCPeerConnection(await fetch("/api/rtc-config",{cache:"no-store"}).then(r=>r.ok?r.json():{iceServers:[{urls:"stun:stun.l.google.com:19302"}]}).then(x=>({iceServers:x.iceServers||[]})));
 const audioTransceiver=pc.addTransceiver("audio",{direction:"recvonly"});
 const entry={pc,role:remoteRole,stream:new MediaStream(),audioTransceiver, makingOffer:false,ignoreOffer:false,polite:String(localId)>String(id)};
 peers.set(id,entry);
 pc.onicecandidate=e=>{if(e.candidate)sendSignal(id,{candidate:e.candidate});};
 pc.onconnectionstatechange=()=>{renderPeers();if(["failed","closed"].includes(pc.connectionState))removePeer(id);};
 pc.ontrack=e=>{const stream=e.streams[0]||entry.stream;if(!e.streams[0]&&!entry.stream.getTracks().some(t=>t.id===e.track.id))entry.stream.addTrack(e.track);if(e.track.kind==="audio")addRemoteAudio(id,stream);else addVideo(id,stream,remoteRole==="host"?"Main computer camera":"Device "+id.slice(0,5));};
 pc.ondatachannel=e=>configureMeshChannel(id,e.channel);
 pc.onnegotiationneeded=async()=>{try{entry.makingOffer=true;await pc.setLocalDescription();sendSignal(id,{description:pc.localDescription});}catch(err){status("Peer negotiation issue: "+err.message);}finally{entry.makingOffer=false;}};
 if(String(localId)<String(id)){const dc=pc.createDataChannel("nexus-mesh-chat",{ordered:true});configureMeshChannel(id,dc);}
 if(localStream)for(const track of localStream.getTracks())pc.addTrack(track,localStream);
 renderPeers();
 if(String(localId)<String(id)){try{await pc.setLocalDescription();sendSignal(id,{description:pc.localDescription});}catch(err){status("Could not start peer link: "+err.message);}}
}
function configureMeshChannel(id,channel){const p=peers.get(id);if(p)p.channel=channel;window.bhadexNexusConfigureDataChannel?.(channel);channel.onopen=()=>{status("Mesh link ready with "+id.slice(0,5)+".");renderPeers();updatePeerTarget();};channel.onmessage=e=>{let p;try{p=JSON.parse(e.data);}catch{return;}if(p.type==="mesh-chat"){const l=$("meshChatLog");if(l){const li=document.createElement("li");li.textContent=id.slice(0,5)+": "+String(p.text||"").slice(0,1000);l.append(li);}}};}
async function receiveSignal(from,data){let p=peers.get(from);if(!p){await makePeer(from,from==="host"?"host":"guest");p=peers.get(from);}const pc=p.pc;if(data.description){const offer=data.description.type==="offer";const collision=offer&&(p.makingOffer||pc.signalingState!=="stable");p.ignoreOffer=!p.polite&&collision;if(p.ignoreOffer)return;if(collision&&p.polite)await pc.setLocalDescription({type:"rollback"});await pc.setRemoteDescription(data.description);if(offer){await pc.setLocalDescription();sendSignal(from,{description:pc.localDescription});}}else if(data.candidate){try{await pc.addIceCandidate(data.candidate);}catch(e){if(!p.ignoreOffer)throw e;}}}
function setCallStatus(message){const el=$("voiceCallStatus");if(el)el.textContent=message;}
async function startMeshVoiceCall(sendInvite){
 if(!navigator.mediaDevices?.getUserMedia)throw Error("Microphone access is not supported in this browser.");
 if(!peers.size)throw Error("Connect at least one approved device first.");
 if(!voiceStream)voiceStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 const track=voiceStream.getAudioTracks()[0];if(!track)throw Error("No microphone track is available.");
 for(const [id,p] of peers){await p.audioTransceiver.sender.replaceTrack(track);p.audioTransceiver.direction="sendrecv";if(sendInvite&&p.channel?.readyState==="open")p.channel.send(JSON.stringify({type:"voice-call-invite"}));}
 const button=$("voiceCallToggle");if(button)button.textContent="End website voice call";
 setCallStatus("Website voice call is active with approved devices. Use End call to stop your microphone.");
}
async function stopMeshVoiceCall(notify=true){
 if(voiceStream){voiceStream.getTracks().forEach(t=>t.stop());voiceStream=null;}
 for(const [id,p] of peers){try{await p.audioTransceiver.sender.replaceTrack(null);p.audioTransceiver.direction="recvonly";}catch{}if(notify&&p.channel?.readyState==="open")p.channel.send(JSON.stringify({type:"voice-call-end"}));}
 const button=$("voiceCallToggle");if(button)button.textContent="Start website voice call";
 setCallStatus("Your website microphone is off.");
}
window.bhadexNexusToggleMeshCall=()=>{if(voiceStream)stopMeshVoiceCall(true).catch(e=>status(e.message));else startMeshVoiceCall(true).catch(e=>setCallStatus(e.message));};
window.bhadexNexusAcceptMeshCall=()=>startMeshVoiceCall(false).catch(e=>setCallStatus(e.message));
window.addEventListener("bhadex:voice-call-end",()=>setCallStatus("A connected device ended its microphone stream."));
function handlePair(e){const d=e.detail||{};if(d.type==="paired"&&d.peerId){role=d.role;if(role==="host"){localId="host";makePeer(d.peerId,"guest").catch(err=>status("Mesh setup failed: "+err.message));}else{localId=d.peerId;makePeer("host","host").catch(err=>status("Mesh setup failed: "+err.message));}}if(d.type==="mesh-peer-list"&&Array.isArray(d.peers)){role=window.bhadexNexusGetPairingRole?.()||role;d.peers.forEach(p=>makePeer(p.peerId,p.role).catch(err=>status(err.message)));}if(d.type==="mesh-peer-joined"&&d.peerId){makePeer(d.peerId,d.role).catch(err=>status(err.message));}if(d.type==="mesh-signal"&&d.from){receiveSignal(d.from,d.data).catch(err=>status("Mesh signal error: "+err.message));}if(d.type==="peer-left"&&d.peerId)removePeer(d.peerId);if(d.type==="peer-left"&&!d.peerId){Array.from(peers.keys()).forEach(removePeer);}}
window.addEventListener("bhadex:pair-message",handlePair);
$("meshStartCamera")?.addEventListener("click",async()=>{try{if(!navigator.mediaDevices?.getUserMedia)throw Error("Camera sharing is not supported here.");if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;$("meshStartCamera").textContent="Start camera";document.getElementById("mesh-video-self")?.remove();for(const p of peers.values())p.pc.getSenders().forEach(s=>{if(s.track&&s.track.kind==="video")try{p.pc.removeTrack(s);}catch{}});status("Your camera is off.");return;}localStream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});const self=document.createElement("article");self.className="mesh-video-tile";self.id="mesh-video-self";const title=document.createElement("b");title.textContent="This device";const video=document.createElement("video");video.autoplay=true;video.muted=true;video.playsInline=true;video.srcObject=localStream;self.append(title,video);$("cameraWall")?.prepend(self);for(const p of peers.values())for(const track of localStream.getTracks())p.pc.addTrack(track,localStream);$("meshStartCamera").textContent="Stop camera";status("Camera is sharing with approved devices. You can stop it any time.");}catch(e){status("Camera not started: "+e.message);}});
$("meshSendChat")?.addEventListener("click",()=>{const input=$("meshChatInput"),text=input.value.trim();if(!text)return;let sent=0;for(const [id,p]of peers){const dc=p.pc.getDataChannels?.();if(p.channel?.readyState==="open"){p.channel.send(JSON.stringify({type:"mesh-chat",text}));sent++;}else if(p.pc.sctp){/* data channel is tracked below */}}if(!sent){status("No mesh chat channel is ready yet.");return;}const li=document.createElement("li");li.textContent="You: "+text;$("meshChatLog")?.append(li);input.value="";});
$("meshTargetPeer")?.addEventListener("change",updatePeerTarget);
$("translateRun")?.addEventListener("click",async()=>{const input=$("translateInput"),out=$("translateOutput"),text=input.value.trim();if(!text)return;out.textContent="Translating…";try{const response=await fetch("/api/translate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text,source:$("translateSource").value,target:$("translateTarget").value})});const data=await response.json();if(!response.ok)throw Error(data.error||"Translation unavailable.");out.textContent=data.translatedText;}catch(e){out.textContent=e.message.includes("not configured")?"Translation service is not configured yet. Add TRANSLATION_API_URL (and optional TRANSLATION_API_KEY) in Render environment settings.":e.message;}});
})();