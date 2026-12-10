# BHADEX CONNECT — Stage 4 screen mirroring

Browser-first phone-to-PC connection platform.

## Included
- Responsive dashboard and PWA app-shell caching
- Express server and health endpoint at `/api/health`
- WebSocket pairing endpoint at `/signal`
- Six-digit pairing codes that expire after five minutes
- Up to eight individually approved guest devices per pairing room
- Host approval or rejection before a session is marked paired
- WebRTC peer connection with STUN-assisted ICE negotiation
- Direct browser-to-browser data channel for file transfer
- File transfer progress and receiver-controlled download link
- Permission-based host screen sharing over the existing WebRTC peer connection
- Remote screen video playback on the paired device

## Run locally
Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Deployment
Use a Node.js hosting service that supports persistent WebSocket connections. Install dependencies with `npm install` and start with `npm start`. HTTPS is required for secure browser APIs; WebSocket automatically uses WSS when the site is served over HTTPS.

## Pairing and file-transfer test
1. Open the deployed website on two separate devices or browser sessions.
2. On the first device, choose **Start pairing** and create a code.
3. On the second device, enter the six-digit code and request to pair.
4. Approve the request on the first device.
5. Wait until both devices show that the direct connection is ready.
6. Choose a file (up to 20 MB) on either device and tap **Send file**.
7. On the receiving device, use the received-file link to save it.
8. To test screen mirroring, create the pairing code on the device whose screen you want to share. After pairing, choose **Share screen** and approve the browser's screen-sharing prompt. The other device should display the shared screen. Stop sharing using the button or the browser's sharing control.

## Important limitations
- Pairing still requires both devices to reach the signaling server over the internet.
- File bytes travel peer-to-peer through WebRTC when the network path permits; the app server relays connection setup messages, not the file contents.
- STUN-only connectivity is not guaranteed on every mobile carrier, Wi-Fi, firewall, or NAT. Optional TURN relay settings are documented below; TURN has hosting/bandwidth costs.
- The current file transfer limit is 20 MB. Both browser tabs should remain open until transfer completes.
- Pairing rooms are held in server memory and are designed for a single running server instance; multiple replicas would need shared room storage/pub-sub.
- Manual same-Wi-Fi and phone-hotspot pairing is available through the offline offer/answer workflow; both devices still need to share a local network.
- Screen mirroring is view-only and, in this version, can be initiated only by the device that created the pairing code. It does not provide remote control.
- Screen capture requires an explicit browser permission and support varies by device/browser; mobile browsers may not offer the same options as desktop browsers.
- Screen capture requires explicit user action and browser permission; mobile support varies.
- A website cannot generally read cellular call state, intercept carrier calls, or control the full phone operating system.
- Remote control is limited to explicitly authorized browser sessions.

Do not describe a feature as operational until it has been tested on the target browsers and devices.


## Stage 5 — paired-device messaging

- Text messages can be sent in either direction after the other device approves pairing.
- The WebSocket server relays messages only to the approved peer in that temporary room.
- Message text is limited to 1,000 characters, with a basic per-connection rate limit.
- Messages show local timestamps and a sent acknowledgement.
- Clear chat removes the visible conversation from that browser.
- Chat history is not stored on the server or persisted across reloads.
- Both devices must remain connected to the pairing server; this version is not offline messaging.
- Do not send passwords or other sensitive information.


## Stage 6 — live camera and microphone sharing

- Each approved mesh device can explicitly share its camera and microphone with other approved peers.
- The receiving browser displays the incoming camera video and plays audio when permitted by its browser.
- Camera and microphone access requires explicit browser permission and a secure HTTPS context.
- The host can stop sharing from the dashboard; browser permission indicators remain available.
- This is browser media sharing, not cellular-call forwarding or system-wide audio capture.
- Mobile browser support and autoplay behavior vary; test on the intended devices.


## Combined update — offline pairing and local tools

- Manual WebRTC offer/answer pairing is available for devices on the same Wi-Fi or phone hotspot. One device creates an offer; the second applies it and returns an answer; the first applies that answer.
- The local mode uses no cloud signaling server and has no STUN/TURN servers configured. Network/browser restrictions may prevent a direct connection on some devices.
- Direct file transfer works over the local data channel after connection. The existing 20 MB limit applies.
- Connection and file-transfer activity is saved only in the current browser's local storage. Clearing browser site data removes it.
- Optional browser notifications require the user to grant notification permission.
- Offline local mode currently supports file transfer only. Online mode remains required for the existing cloud-paired messaging, screen sharing, camera and microphone sharing.
- A website cannot intercept cellular calls, read private phone messages automatically, or take over the operating system. Those features require operating-system or carrier-supported services and permissions.


### Offline QR pairing

The offline pairing panel now generates a QR code for the WebRTC offer and answer. On the first device, create an offer and display its QR. On the second device, scan that QR, apply the captured connection data, then show the answer QR. Scan the answer on the first device and apply it. A manual copy/paste fallback remains available. The QR generator is bundled locally and included in the service-worker app shell, so QR creation does not require a CDN or internet access after the app shell has been cached. QR scanning depends on browser support for `BarcodeDetector` and camera permission; unsupported browsers can use the manual fallback. Both devices must share the same Wi-Fi or phone hotspot. Browser and network restrictions can still prevent a direct local WebRTC connection.

The bundled QR generator is MIT-licensed; see `public/QR-LIBRARY-LICENSE.txt`.

### BHADEX PULSE SHARE — camera-free exchange

The offline pairing panel includes **Send with device sharing**. On browsers that support the Web Share API, it opens the device's native share sheet so the user can choose a locally available method such as Quick Share or Bluetooth. The recipient pastes the received offer/answer text into the connection-data field and applies it. If native text sharing is unavailable, the site downloads a small `.txt` file that can be sent using the device's own sharing tools. This does not itself discover nearby devices or guarantee that a particular sharing method is available; device and browser support vary. The original QR and manual-copy methods remain available. Both devices still need to share the same local network for the direct WebRTC connection.



## BHADEX innovation hub — 15 signature technologies

The dashboard includes a cross-platform feature hub for BHADEX RADAR, SOUND LINK, TAP CODE, MESH, INSTANT DROP, UNIVERSAL CLIPBOARD, NOTIFICATION BRIDGE, LIVE WHITEBOARD, WORKSPACE SYNC, MULTI-SCREEN, PRESENTATION REMOTE, DEVICE HEALTH, PRIVATE VAULT, OFFLINE MODE and COMMAND CENTRE.

The hub labels features by their real implementation state. Existing tools are linked directly; planned and experimental features are not presented as operational. The **Check this device** action reports browser API support for WebRTC, data channels, camera/microphone, screen capture, native sharing, QR detection, clipboard writing, notifications, service workers and local storage. Results are a browser capability check, not a guarantee that every operating-system feature is available.

Current limitations: the server still supports one guest per pairing room; offline mode currently provides local offer/answer exchange and direct file transfer only; the audio sound-modem, nearby-device radar, multi-device mesh, cross-device clipboard, collaborative whiteboard, multi-screen, presentation remote and encrypted vault still need implementation and cross-browser testing. System-wide phone notifications, carrier-call forwarding and unrestricted OS control are not available to an ordinary website.


## BHADEX CONNECT — ideas 16–35

The dashboard now includes the second set of 20 ideas with explicit availability labels.

### Working browser-local tools
- **Device Groups / Custom Dashboard basics:** save a device label and group (Personal, Home, Work or School) in this browser's local storage.
- **Shared Tasks starter:** create, complete and clear a checklist stored locally on this browser. It is not synchronized to the other device yet.
- **Phone Scanner starter:** select or capture an image using the browser's file picker. Mobile browsers may offer the camera capture option; the site does not have unrestricted camera-roll access.
- **Image Converter:** convert a selected image to PNG or JPEG locally in the browser and download the result. This is image-only, not a general document/audio/video converter.
- **Smart Route / Auto-Recovery basics:** show browser online/offline status and available network hints. The app detects connection changes, but it does not guarantee or silently perform a successful reconnect.
- **Session Guard:** end the active pairing connection from this browser.
- **Activity Audit / Trust Gate / Guest Access:** reuse the existing local activity history, host approval and five-minute temporary pairing code.

### Still planned or limited
Two-way voice chat, live translation, a full drawing annotation layer, shared task synchronization, a full file manager, synchronized media playback, resumable large-file transfers, advanced transfer optimization, automatic nearby discovery and multi-device routing still need further engineering and testing. The current transfer limit remains 20 MB; Large File Mode is not enabled. No feature can bypass browser permissions or operating-system restrictions.

The device label, task list and local settings stay in this browser only. They are not cloud-synced and may be removed when browser site data is cleared. The camera/photo picker only provides files the user explicitly selects. Network information is only a browser hint, not a guarantee of speed or connectivity.


## BHADEX LIVE CAM — phone camera to PC

The Live Media panel is now a dedicated **BHADEX LIVE CAM** experience. Recommended setup: create the temporary pairing code on the phone, join from the PC, approve the PC on the phone, then tap **Start Phone Camera** on the phone. The phone displays a local camera preview while the PC displays the incoming live video stream.

- Uses browser camera and microphone permissions over HTTPS and WebRTC.
- Includes a phone-side preview, front/back camera switch where supported, microphone mute, stop control and a PC full-screen viewing control.
- The phone must keep the browser page open and remain connected; mobile battery-saving or background-tab behavior may interrupt streaming.
- Both devices need a working connection for the current online pairing flow. The local offline offer/answer mode currently supports file transfer only, not live camera streaming.
- Camera selection, autoplay, microphone access and full-screen behavior vary by browser and device. Some phones may not expose both cameras to browser capture.
- The stream is one-way from the device that created the pairing session (the phone in the recommended setup) to the paired PC. It is not carrier-call forwarding or system camera access.


## Expanded ideas 36–65

The dashboard now includes all 30 additional concepts (36–65). The feature cards identify what is available, limited, or still planned; a card in the roadmap is not a claim that the feature is already operational.

### Newly working camera tools
- **Live Cam Pro:** phone camera preview, front/back switch where supported, microphone mute, PC full-screen view and stop controls.
- **Camera Snapshot:** capture a still image from the active phone camera and download it on that phone.
- **Live Recording:** record the active phone camera locally using MediaRecorder where supported, then download the WebM recording. Recording is not uploaded to the server or automatically sent to the PC.
- Existing browser compatibility and permission checks remain available in Device Monitor.

### Other ideas in the catalogue
Multi-device sessions, device radar, connection map, reconnect shortcuts, multi-camera viewing, two-way intercom, live presentation, voice commands, captions, file search, folder transfer, resumable transfers, file preview, storage dashboard, universal clipboard, drag-and-drop, live document editing, second screen, presentation controller, whiteboard, translation, notification centre, session scheduler, cloud bridge and custom workspace are included in the roadmap. Their availability is marked honestly in the interface.

Browser security boundaries still apply: nearby discovery, carrier-call access, unrestricted device storage, OS-wide remote control, and background camera use cannot be guaranteed by a website. Media recording and camera capture require explicit permission and a supported browser. Local recordings remain on the device unless the user downloads and deliberately transfers them.


## BHADEX FUTURE LAB — five original concepts

The dashboard includes a Future Lab section with five original product concepts: **BHADEX TIME MACHINE** (named workspace snapshots and restore), **BHADEX DEVICE FUSION** (assign connected devices coordinated roles), **BHADEX DIGITAL PORTAL** (temporary shared drop-zone), **BHADEX DEVICE BRAIN** (capability-aware task recommendations), and **BHADEX LIVING NETWORK** (live device-role/session-health map with recovery suggestions). These are roadmap concepts, not released functionality. Each is explicitly labelled Concept · Planned in the UI. Their design must respect browser permissions, user approval, and platform limitations; they do not imply unrestricted OS or storage access.


## BHADEX LIVE CAM — save recordings on the receiving PC

The PC viewer now has its own **Record on this PC** control. After the phone has started sharing its camera and the PC is receiving the live video, the PC user can start and stop a recording of the incoming WebRTC media stream. When recording stops, the PC browser creates a local WebM file and provides a download link so the user can save it on that computer. The recording is not uploaded to the app server. The PC browser tab must remain open while recording; available codecs and MediaRecorder support vary by browser. The phone-side local recording remains available as a separate option.

## BHADEX NEXT DIMENSION — ideas 71–75

The dashboard adds five roadmap concepts: **BHADEX HOLOSPACE** (multi-panel PC control room), **BHADEX TELEPORT** (move selected workspace context between devices), **BHADEX SHADOW DEVICE** (live capability and session status card), **BHADEX EYES EVERYWHERE** (approved multi-camera wall), and **BHADEX MISSION CONTROL** (visual multi-device workflow builder). All five are labelled Concept · Planned. The current signaling server still supports one guest per pairing room, so multi-camera and multi-device operation require a future architecture upgrade. Camera access must remain explicit and approved by each device owner.


## Multi-page workspace navigation

BHADEX CONNECT now has dedicated browser pages with persistent sidebar navigation and short page transitions:
- `/index.html` — Overview
- `/connect.html` — Connect devices
- `/tools.html` — Device tools (file transfer, screen mirroring, live camera, chat and approved workspace controls)
- `/offline.html` — Offline local pairing
- `/history.html` — Local activity history
- `/innovations.html` — Innovation catalogue
- `/future-lab.html` — Future Lab concepts
- `/next-dimension.html` — Concepts 71–75
- `/help.html` — How it works

Each route is a separate HTML page and browser URL, not just an anchor scroll on one long screen. The shared page shell keeps the pairing, transfer and media controls available to the same application code. The service worker app shell caches the pages for previously loaded offline navigation.


## Separate workspace pages and transitions

BHADEX CONNECT now presents each major tool as its own focused workspace screen: Overview, Connect Devices, File Transfer, Screen Mirroring, Messages, Live Camera, Remote Workspace, Offline Connection, Activity History, Innovations, Future Lab, Next Dimension and How It Works. The left navigation switches views with a short transition, updates the URL hash, supports browser Back/Forward, and closes the mobile sidebar after selection. The views remain inside one browser app so an active peer connection is not intentionally discarded just because the user changes screens.

## BHADEX NEXUS — multi-device and reliability upgrade

### Multi-device mesh
- A pairing room accepts up to eight additional guest devices.
- Each device request is individually approved or rejected by the host.
- Approved devices establish peer-to-peer WebRTC links in a full mesh for text and camera streams.
- The camera wall displays each approved device that explicitly starts camera sharing.
- Camera/microphone access remains user-initiated and can be stopped by the device owner.
- Full-mesh bandwidth grows with the number of devices; use a small group for reliable video.

### Resumable file transfers
- Transfers can resume from the receiver's last acknowledged byte position after a temporary peer-channel interruption.
- Both browser tabs must remain open, and the sender must keep the original selected File available.
- Partial data is held in the receiving tab's memory; reloading either tab loses the partial transfer state.
- The 20 MB per-file limit remains. This is session-resume, not durable background or cross-restart resume.

### TURN relay configuration
- The app exposes `/api/rtc-config` and uses the bundled STUN servers by default.
- For restrictive mobile/carrier networks, configure a TURN service in the Render service's Environment:
  - `TURN_URL` — TURN URI, or comma-separated TURN URIs.
  - Prefer `TURN_SHARED_SECRET` with optional `TURN_USERNAME_PREFIX`; the server generates one-hour TURN credentials for the browser.
  - Static `TURN_USERNAME` and `TURN_CREDENTIAL` are supported only as a fallback.
- Prefer time-limited/shared-secret credentials. Static TURN credentials are delivered to browsers by design and must be provider-restricted and rotated. TURN relays may incur bandwidth charges. Never commit credentials to the repository.

### Translation configuration
- The in-site Text Translator uses the MyMemory public translation service by default. Text entered is sent to that third party; avoid submitting passwords or confidential information.
- Language availability and translation quality depend on the provider; Akan/Twi may not be supported for every language pair.
- An optional server endpoint `/api/translate` is also available for a LibreTranslate-compatible provider. Configure `TRANSLATION_API_URL` (base URL, without `/translate`) and optionally `TRANSLATION_API_KEY` in Render to use that endpoint from a custom client.

### Hosting and operational notes
- Pairing rooms remain in server memory. This implementation expects one running Node server instance; horizontal replicas require shared room state and pub/sub.
- HTTPS and a host that supports persistent WebSockets are required.
- TURN is optional but recommended for broad network compatibility.
- Carrier-call interception, unrestricted operating-system control, and background camera access are not web-platform capabilities and are not included.


## BHADEX NEXUS ORBIT — Living digital workspace

ORBIT is a separate, browser-first workspace built around local-first sessions and explicitly approved device links.

### Included
- Device Fusion: save a device label and role locally (Workspace, Camera station, Display, Control surface, File station and more).
- Living Sessions: save, restore and delete named workspace context (notes, role, portal contents and layout) on the current browser.
- Digital Portal: keep notes and links locally, then explicitly send portal contents to approved mesh peers.
- Device Brain: inspect browser API availability without scanning private files or device settings.
- Holospace: drag local workspace cards and persist their layout.
- Teleport: export/import a JSON workspace package; selected sessions can also be sent to approved peers and arrive in a review inbox before import.
- Offline World: the local workspace remains usable offline after its page has been cached by the service worker.
- Mission Control: run selected local actions without silently activating camera or microphone permissions.
- Cross-tab bridge: ORBIT communicates with the main NEXUS workspace tab through BroadcastChannel; approved WebRTC peers carry explicit portal/session messages.

### Use
Open `/orbit.html`. For live peer transfer, keep the main NEXUS workspace open in another tab, pair and approve the devices there, then return to ORBIT and use its send controls. Incoming workspace packages require an explicit import action.

### Boundaries
- Device roles are labels and recommendations, not hardware access grants.
- Saved sessions and layouts are local to the browser until exported or deliberately sent.
- Offline mode preserves local work; it does not guarantee queued peer delivery.
- Browser camera, microphone and screen sharing still require fresh user action and permission.
- Cross-device operation requires an active approved connection and supported browser APIs. Test on the target phone and PC browsers.


## BHADEX NEXUS — Bluetooth, NFC and wired connection assists

- **Bluetooth assist:** the Connect and Offline pages can request browser Web Bluetooth device discovery on secure, compatible browsers. This is discovery only; it does not establish a general Bluetooth data channel. Continue with the normal approved NEXUS pairing flow.
- **NFC tap-to-pair:** on browsers exposing Web NFC (primarily compatible Android Chromium devices), users can write a temporary six-digit NEXUS pairing code to an NFC tag or read one from a tag. The received code is placed into the normal pairing form for user review. NFC is a code-exchange convenience, not the transport for files, video or chat.
- **Wired / Ethernet / USB tethering:** connect both devices to the same LAN using Ethernet or enable USB tethering on the phone and connect the computer to that network. Then use Offline Connection's QR or manual WebRTC offer/answer flow. The browser cannot reliably identify which physical network interface is in use. WebUSB/WebSerial are not treated as a generic phone-to-PC data tunnel.
- These options are feature-detected and clearly disabled or explained where unsupported. HTTPS and user-initiated permission prompts are required where applicable. QR, manual exchange, Wi-Fi, hotspot and online pairing remain available as fallbacks.


## NEXUS 3.0 Connection Engine — nine experimental experiences

Open `/nexus-engine.html` for the dedicated connection lab. It groups nine ideas into three signal-based pairing experiments and six advanced connection experiences:

1. **ECHOWEAVE** — audible tone output and an opt-in microphone level test.
2. **LIGHTWEAVE** — timed optical screen sequence.
3. **TWINSYNC** — opt-in local motion-sensor challenge.
4. **PULSEBRIDGE** — one-time phrase plus a short audible pulse.
5. **PHOTONLINK** — animated visual pattern.
6. **MOTIONKEY** — local motion sample and comparison code.
7. **NEARFIELD MAP** — opt-in Web Bluetooth device picker where supported.
8. **PORTALCAST** — named invitation link that still routes recipients through standard NEXUS pairing and host approval.
9. **SYNAPSE GRID** — browser capability scan and suggested device role.

These are browser-side prototypes, not nine completed independent network transports. Audio and optical prototypes do not yet decode a remote device's signal into WebRTC pairing; motion samples are local and are not remote authentication; Bluetooth discovery is not a generic Bluetooth data tunnel. PortalCast invitations do not bypass pairing approval, and Synapse roles do not grant operating-system control. The page explicitly distinguishes these limits and links to standard online, QR and local offer/answer pairing for real data transfer.

All sensor use is user-initiated. Microphone streams are stopped immediately after the local level check; motion samples remain in page memory; no audio/video/motion data is uploaded by these prototypes. Camera decoding, robust error correction, remote handshake verification and cross-device testing remain future engineering work. HTTPS, browser support and explicit permission are required where applicable. The service-worker cache includes the new page and assets.
