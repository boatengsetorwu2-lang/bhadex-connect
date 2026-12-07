# BHADEX CONNECT — Stage 1 foundation

This is the first browser-first website foundation. It is not yet a functioning phone-to-PC connection service.

## Included
- Responsive dark dashboard
- Navigation for planned features
- Online/offline status indicator
- PWA manifest and service worker app-shell caching
- Basic Express server and health endpoint

## Requirements
- Node.js 18 or newer
- npm

## Run locally
```bash
npm install
npm start
```
Open `http://localhost:3000`.

## Deployment
Deploy this folder as a Node web service. Build command: `npm install`. Start command: `npm start`.

For service workers and browser device APIs, deploy behind HTTPS. The service worker caches the website shell after its first successful online visit. It does not make network-dependent features work offline.

## Important platform limits
- WebRTC peer connections need a signaling path to exchange connection details. For internet-free first-time pairing, we must implement a local signaling path or a user-mediated pairing exchange.
- Browser local-network access and device discovery vary by browser and operating system. A website cannot reliably scan arbitrary LAN devices.
- Screen capture requires an explicit user action and browser permission; mobile browser support varies.
- Browsers cannot generally read cellular call state, intercept carrier calls, or route ordinary phone calls to a PC without operating-system support or a companion app.
- Browser-based remote control is limited to pages/sessions that the user has explicitly authorized. A website cannot silently take over a phone or computer.
- iOS and Android impose different restrictions on file access, background work, messaging, Bluetooth and screen capture.

## Next stage
Implement secure device pairing and connection signaling. Do not present the UI's planned features as operational until the corresponding services have been implemented and tested.
