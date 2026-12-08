# BHADEX CONNECT — Stage 2 pairing

Browser-first phone-to-PC connection platform.

## Included
- Responsive dashboard and PWA app-shell caching
- Express server and health endpoint at `/api/health`
- WebSocket pairing endpoint at `/signal`
- Six-digit pairing codes that expire after five minutes
- One guest device per pairing room
- Host approval or rejection before a session is marked paired
- WebSocket signaling relay reserved for later WebRTC data/media negotiation

## Run locally
Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open `http://localhost:3000`.

## Deployment
Use a Node.js hosting service that supports persistent WebSocket connections. Install dependencies with `npm install` and start with `npm start`. HTTPS is required for secure browser APIs; WebSocket automatically uses WSS when the site is served over HTTPS.

## Pairing test
1. Open the deployed website in two separate devices or browser sessions.
2. On the first device, choose **Start pairing** and create a code.
3. On the second device, enter the six-digit code and request to pair.
4. Approve the request on the first device.
5. Both screens should report that pairing is established.

Pairing rooms are held in server memory and expire after five minutes. This initial implementation is intended for a single running server instance; multiple replicas would need shared room storage/pub-sub.

## Current limitations
- Pairing requires both devices to have internet access to reach the signaling server.
- The current pairing handshake does not yet transfer files, mirror screens, or establish a WebRTC media/data connection.
- Same-Wi-Fi and phone-hotspot offline pairing are not implemented yet.
- Screen capture requires explicit user action and browser permission; mobile support varies.
- A website cannot generally read cellular call state, intercept carrier calls, or control the full phone operating system.
- Remote control is limited to explicitly authorized browser sessions.

Do not describe a feature as operational until it has been implemented and tested on the target browsers and devices.
