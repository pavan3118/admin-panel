# WebRTC Live Stream — Full Checklist (Basic → Critical)

Use this checklist to verify, debug, or onboard the admin panel’s WebRTC/MediaSoup live stream. Items are ordered from basic to critical within each section.

---

## 1. Prerequisites & Environment

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 1.1 | Browser supports WebRTC (getUserMedia, RTCPeerConnection) | Basic | Chrome, Firefox, Safari, Edge. Test: `navigator.mediaDevices?.getUserMedia`. |
| 1.2 | HTTPS or localhost (required for getUserMedia in production) | Basic | Some APIs need secure context. |
| 1.3 | Admin is authenticated; token/session valid | Basic | Join/consume may fail with 401/403 if token missing or expired. |
| 1.4 | Signaling server URL correct and reachable | Basic | e.g. `ws://host:port` or `wss://`. Check CORS/WS from admin origin. |
| 1.5 | MediaSoup/ SFU server is running and healthy | Basic | Server must be up; router created for room. |
| 1.6 | Room ID matches server (e.g. roomId === sosId) | Moderate | Mismatch causes “room not found” or no producers. |
| 1.7 | TURN/STUN URLs and credentials correct if used | Moderate | Wrong URLs or creds → ICE may fail in restricted networks. |

---

## 2. Signaling & WebSocket

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 2.1 | WebSocket connects (readyState === OPEN) before join/send | Critical | All joinRoom, createTransport, consume must run after WS open. |
| 2.2 | No duplicate WebSocket connections for same session | Moderate | Single connection per consumer session; avoid multiple connect() calls. |
| 2.3 | Request/response matching (requestId) and timeout handling | Moderate | Send timeout ~60s so slow ICE doesn’t kill requests; handle timeouts without phantom leave. |
| 2.4 | joinRoom sent with correct payload (roomId, peerId, userType, token) | Critical | Server validates; wrong payload → join failure. |
| 2.5 | joinRoom response contains rtpCapabilities (and codecs array) | Critical | Required for device.load(); empty or malformed → “invalid RTP capabilities”. |
| 2.6 | existingProducers from joinRoom (or newProducer events) received | Moderate | Needed to know what to consume; empty list is valid (wait for newProducer). |
| 2.7 | Leave sent only on explicit user action (e.g. Exit), not on unmount/reconnect | Critical | Phantom leave: ensure disconnect({ sendLeave: false }) for cleanup; sendLeave: true only for explicit leave. |
| 2.8 | WebSocket close/error triggers cleanup only (no leave) for lifecycle events | Critical | Reconnect, SOS switch, unmount: cleanup only; do not send leave. |

---

## 3. RTP Capabilities & Device

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 3.1 | rtpCapabilities.codecs is an array (not object with numeric keys) | Critical | Serialization can turn arrays into objects; normalize before device.load(). |
| 3.2 | rtpCapabilities.headerExtensions have valid kind ('audio' or 'video') | Critical | Invalid kind → “invalid ext.kind”; filter or fix before load. |
| 3.3 | RTX codecs (video/rtx, audio/rtx) filtered out before device.load() | Critical | “media codec not supported [mimeType:video/rtx]” → strip RTX from router caps before load. |
| 3.4 | Codecs have required fields (mimeType, clockRate; audio: channels) | Moderate | Validate/sanitize before load. |
| 3.5 | Device loaded with routerRtpCapabilities before createRecvTransport | Critical | device.load({ routerRtpCapabilities }) must complete before createRecvTransport. |
| 3.6 | Single Device instance per consumer session; no duplicate load | Moderate | Avoid creating multiple Device for same connection flow. |
| 3.7 | Handler factory uses desired iceTransportPolicy ('all' or 'relay') | Moderate | 'all' = host+srflx+relay (faster, works when TURN is slow); 'relay' = TURN only. |

---

## 4. Transport Creation & ICE

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 4.1 | createWebRtcTransport called only when WS open and device loaded | Critical | Otherwise request fails or transport creation errors. |
| 4.2 | Transport options: id, iceParameters, iceCandidates, dtlsParameters from server | Critical | All required; wrong/missing → transport creation or ICE failure. |
| 4.3 | iceServers passed to createRecvTransport (STUN/TURN as needed) | Critical | Include TURN if NAT/firewall; e.g. stun + turn UDP + turns TCP 443. |
| 4.4 | ICE candidate gathering timeout / patience (e.g. 60s) before failing request | Moderate | Short timeout (e.g. 15s) can kill connection; use longer for slow networks. |
| 4.5 | iceTransportPolicy consistent with handler (e.g. 'all' for faster connect) | Moderate | Relay-only can be slower; 'all' avoids relay-first delay. |
| 4.6 | ICE config: iceCandidatePoolSize, bundlePolicy, rtcpMuxPolicy where supported | Basic | e.g. iceCandidatePoolSize: 10, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require'. |
| 4.7 | No failure/reconnection triggered before ICE truly fails (browser connectionState) | Critical | Don’t declare failure on a timer; use connectionstatechange 'failed' (and optionally 'disconnected' with long enough wait). |
| 4.8 | TURN credentials (username/credential) present when using TURN | Moderate | Missing creds → TURN allocation failure. |

---

## 5. Connect (DTLS) & Consume Order

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 5.1 | recvTransport 'connect' handler sends DTLS parameters to server | Critical | Server must receive connectTransport with dtlsParameters; then ICE/DTLS can complete. |
| 5.2 | Connect callback invoked (callback()) after server connectTransport success | Critical | Not calling callback() blocks mediasoup-client; transport never progresses. |
| 5.3 | Consume requested only after transport connect has completed (or first consume triggers connect) | Critical | Don’t send consume before DTLS params sent; either wait for connect completion or use “first consume triggers connect” pattern. |
| 5.4 | createRecvTransport called once per transport; createWebRtcTransport response used for that transport only | Moderate | Reuse same transport for multiple consume calls; don’t mix responses. |
| 5.5 | Server createWebRtcTransport returns unique transport id and full ICE/DTLS | Critical | Duplicate or incomplete data → client or server errors. |

---

## 6. Consume Flow

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 6.1 | consume request includes transportId, producerId, rtpCapabilities (device.rtpCapabilities) | Critical | Server needs these to create consumer and return rtpParameters. |
| 6.2 | consume response validated (id, rtpParameters, producerId, kind) before transport.consume() | Critical | Invalid response → avoid calling transport.consume() with bad params. |
| 6.3 | transport.consume() called with server response (id, producerId, kind, rtpParameters) | Critical | Mismatch or missing fields → consumer creation fails. |
| 6.4 | Consumer track attached to MediaStream and stream to video/audio elements | Critical | consumer.track → MediaStream → video.srcObject / audio.srcObject. |
| 6.5 | resumeConsumer sent to server after consumer created (and when transport connected) | Critical | Consumers start paused; resume required for media to flow. |
| 6.6 | Pending resumeConsumer executed when transport later becomes connected | Critical | If consumer created while connecting, queue resume and run when connectionstatechange === 'connected'. |
| 6.7 | requestKeyFrame sent for video consumers (server must call producer.requestKeyFrame()) | Critical | Without keyframe, video can stay black; send soon after video consumer creation. |
| 6.8 | Producer queue processed only when transport is 'connected' (no renegotiation storm) | Critical | Consuming while connecting can cause multiple DTLS/ICE runs; wait for connected. |
| 6.9 | No duplicate consume for same producerId | Moderate | Track consumed producers; skip or dedupe. |

---

## 7. Playback & Video Element

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 7.1 | video element: muted, playsInline, autoplay where needed for policy | Moderate | Autoplay often requires muted; playsInline for mobile. |
| 7.2 | video.srcObject set to stream that contains the consumer track | Critical | Wrong stream or cleared srcObject → no video. |
| 7.3 | Same MediaStream (or consistent stream) used for video (and audio if single element) | Moderate | Avoid replacing stream unnecessarily; attach/detach tracks on same stream if needed. |
| 7.4 | video.play() called after stream/track attached; retry with backoff on play() failure | Moderate | readyState >= 2 or dimensions before play; short retry intervals for fast start. |
| 7.5 | No artificial long delays before play (e.g. &lt; 100ms settle, minimal keyframe wait) | Moderate | Long delays (e.g. 500ms+ before play) increase time-to-first-frame. |
| 7.6 | Track 'live' state: attach or play when track.readyState === 'live' | Moderate | If attaching before live, poll or listen for live then attach/play. |
| 7.7 | Cleanup on unmount: clear srcObject, stop tracks, remove listeners | Basic | Avoid leaks and left-over streams. |

---

## 8. Lifecycle & Cleanup

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 8.1 | Unmount/teardown: close transport, close consumers, clear refs; no leave sent unless explicit | Critical | Phantom leave: use disconnect({ sendLeave: false }) for cleanup. |
| 8.2 | SOS switch: teardown previous connection (cleanup only), then init new room | Critical | Don’t send leave for previous room on switch; cleanup only. |
| 8.3 | Reconnection: cleanup failed transport/consumers, then retry with same or new transport | Moderate | Don’t send leave on reconnect; use cleanup path. |
| 8.4 | React StrictMode: avoid double init/teardown (e.g. guard with ref or singleton) | Moderate | Prevent two inits or two teardowns in dev. |
| 8.5 | Pending requests cleared on disconnect; no reject after close | Basic | Clear request map and timeouts on WS close. |
| 8.6 | Intervals/timeouts cleared (stats, play retry, track checks) on unmount or track end | Basic | Prevents leaks and callbacks after unmount. |
| 8.7 | Single “streaming” lock or guard so teardown doesn’t run while stream is live (if desired) | Moderate | Optional: block teardown until user stops or SOS switch. |

---

## 9. Error Handling & Observability

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 9.1 | WebSocket errors and close lead to cleanup and user-visible error state | Moderate | Don’t leave UI in “connecting” forever; set error and allow retry. |
| 9.2 | Transport connectionstatechange 'failed' triggers reconnection or error UI (not leave) | Critical | On failed: retry or show error; do not send leave. |
| 9.3 | joinRoom/createTransport/consume errors surfaced (log + callback or state) | Moderate | Easier debugging; user can retry. |
| 9.4 | ICE/connection state logged or exposed (e.g. connectionState, iceConnectionState) | Basic | Helps diagnose “connecting” vs “failed”. |
| 9.5 | Keyframe request failure logged (non-fatal if server doesn’t support it) | Basic | Avoid treating missing keyframe API as hard failure. |
| 9.6 | No silent catch that hides real errors in critical path | Moderate | At least log; prefer callback or state for critical failures. |

---

## 10. Performance & Time to Live

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 10.1 | No unnecessary delay between WebSocket open and joinRoom | Moderate | 0ms; proceed immediately. |
| 10.2 | No unnecessary delay between connect() and joinRoom() in UI | Moderate | 0ms. |
| 10.3 | Producer queue processed as soon as transport is connected (0ms or minimal delay) | Moderate | Don’t add 100ms+ delay before processProducerQueue. |
| 10.4 | Keyframe requested immediately (no 500ms delay) for video consumer | Moderate | Fire requestKeyFrame as soon as consumer is created. |
| 10.5 | Play retries use short intervals (e.g. 50–100ms) until readyState/dimensions ok | Moderate | Faster time-to-first-frame. |
| 10.6 | Stats/monitoring start deferred (e.g. setTimeout 0) so they don’t block connection path | Basic | Non-blocking. |
| 10.7 | Verbose logging reduced in hot path for production if needed | Basic | Optional; helps latency in tight loops. |

---

## 11. Security & Auth

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 11.1 | Token (or auth) sent with joinRoom and accepted by server | Critical | Unauthorized join rejected. |
| 11.2 | Token refresh before expiry if long-lived sessions | Moderate | Avoid mid-stream 401. |
| 11.3 | No tokens or credentials in client logs in production | Basic | Mask or disable in prod. |
| 11.4 | Signaling over WSS in production | Moderate | Avoid WS on HTTPS page where possible. |

---

## 12. Server-Side (Reference)

| # | Check | Basic / Moderate / Critical | Notes |
|---|--------|-----------------------------|--------|
| 12.1 | joinRoom returns rtpCapabilities (router), existingProducers, room id | Critical | Client needs these to load device and consume. |
| 12.2 | createWebRtcTransport returns id, iceParameters, iceCandidates, dtlsParameters, iceServers | Critical | Client creates transport with these. |
| 12.3 | connectTransport applies client DTLS parameters to transport | Critical | Required for DTLS and media. |
| 12.4 | consume returns id, rtpParameters, producerId, kind | Critical | Client calls transport.consume() with these. |
| 12.5 | resumeConsumer implemented and called when client sends resume | Critical | Otherwise media stays paused. |
| 12.6 | requestKeyFrame handled (e.g. call producer.requestKeyFrame()) | Critical | For video to start without long delay. |
| 12.7 | RTP capabilities don’t rely on client supporting RTX as media codec | Moderate | Or strip RTX from router caps for client if needed. |
| 12.8 | Room/router exist and are not closed prematurely | Moderate | Client disconnect without leave should not kill room. |

---

## Quick Reference: Critical Only

- **Signaling:** WS open before join/send; joinRoom payload and response rtpCapabilities; leave only on explicit action.
- **RTP/Device:** codecs array, valid headerExtensions, no RTX in caps for device.load(); device loaded before transport.
- **Transport:** Correct options and iceServers; connect handler sends DTLS and calls callback(); no early failure timeout.
- **Consume:** Validate response; attach track to stream and video; resumeConsumer; requestKeyFrame for video; consume only when transport connected.
- **Lifecycle:** Cleanup without leave on unmount/SOS switch/reconnect; send leave only on explicit Exit.

---

*Last updated: Admin panel WebRTC/MediaSoup consumer flow. Adjust room/auth/TURN details to match your stack.*
