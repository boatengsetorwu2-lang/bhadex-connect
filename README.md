# BHADEX CONNECT — Stage 3 direct file transfer

Browser-first phone-to-PC connection platform.

## Included
- Responsive dashboard and PWA app-shell caching
- Express server and health endpoint at `/api/health`
- WebSocket pairing endpoint at `/signal`
- Six-digit pairing codes that expire after five minutes
- One guest device per pairing room
- Host approval or rejection before a session is marked paired
- WebRTC peer connection with STUN-assisted ICE negotiation
- Direct browser-to-browser data channel for file transfer
- File transfer progress and receiver-controlled download link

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

## Important limitations
- Pairing still requires both devices to reach the signaling server over the internet.
- File bytes travel peer-to-peer through WebRTC when the network path permits; the app server relays connection setup messages, not the file contents.
- STUN-only connectivity is not guaranteed on every mobile carrier, Wi-Fi, firewall, or NAT. A production TURN relay may be needed for difficult networks and has hosting/bandwidth costs.
- The current file transfer limit is 20 MB. Both browser tabs should remain open until transfer completes.
- Pairing rooms are held in server memory and are designed for a single running server instance; multiple replicas would need shared room storage/pub-sub.
- Same-Wi-Fi and phone-hotspot offline pairing are not implemented yet.
- The data channel currently transfers files only; screen mirroring and audio/video are not implemented.
- Screen capture requires explicit user action and browser permission; mobile support varies.
- A website cannot generally read cellular call state, intercept carrier calls, or control the full phone operating system.
- Remote control is limited to explicitly authorized browser sessions.

Do not describe a feature as operational until it has been tested on the target browsers and devices.
