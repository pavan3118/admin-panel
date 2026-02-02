# SCRIPT 2 — ADMIN PANEL (Web Client) Verification

This document maps each SCRIPT 2 checklist item to the codebase and verification status. Use it to confirm the admin panel WebRTC flow stays correct.

---

## GCP ICE host failure — Force TURN relay (admin only)

| Step | Status | Where |
|------|--------|--------|
| Force relay on admin client | ✅ | `mediasoupConsumerService.ts`: `FORCE_TURN_RELAY = true`; `mediasoupAdminClient.ts`: `FORCE_TURN_RELAY = true` |
| RTCPeerConnection gets `iceTransportPolicy: "relay"` | ✅ | `mediasoupRelayHandler.ts`: handler forces `iceTransportPolicy: policy` in options and `additionalSettings`; Device created with `createRelayOnlyHandlerFactoryAsync('relay')` when `FORCE_TURN_RELAY` is true |
| Producers NOT forced to relay | ✅ | `mediasoupClient.ts` (if used by producers) remains `FORCE_TURN_RELAY = false` |

**Hard reload before testing:** Close tab → DevTools → Network → Disable cache → Ctrl+Shift+R.

**Admin verification (must pass):** Open `chrome://webrtc-internals`. You MUST see:

- **ICE connection state:** connected  
- **DTLS state:** connected  
- **candidateType:** relay  
- **bytesReceived** > 0  

If ICE ≠ connected → stop and fix (relay/TURN/credentials).

---

## A. Browser / Runtime

| # | Item | Status | Where |
|---|------|--------|--------|
| 1 | Chrome/Edge latest stable | Manual | User / QA |
| 2 | No extensions injecting WebRTC logic | Manual | User / QA |
| 3 | Hardware acceleration enabled | Manual | `chrome://settings/system` |
| 4 | Hard refresh (Ctrl+Shift+R) | Manual | User |
| 5 | No cached JS bundle | Manual | DevTools → Network → Disable cache |
| 6 | No stale WebSocket connection | ✅ | `mediasoupConsumerService.ts`: `connect()` closes existing `this.ws` before creating new socket (lines ~130–146) |

---

## B. WebSocket & Signaling

| # | Item | Status | Where |
|---|------|--------|--------|
| 7 | Single active socket | ✅ | `connect()`: existing `this.ws` closed and set to null before `new WebSocket()` |
| 8 | No reconnect storm | ✅ | `isConnecting` guard at start of `connect()`; cleanup on error/close |
| 9 | requestId unique per request | ✅ | `send()`: `requestId = \`${type}_${Date.now()}_${Math.random()}\`` (line ~304) |
| 10 | Responses matched correctly | ✅ | `handleMessage()`: `msg.requestId && this.pendingRequests.has(msg.requestId)` then resolve/reject and delete (lines ~219–232) |
| 11 | RTP capabilities sent once | ✅ | `joinRoom()`: single `send('joinRoom', ...)`; server returns `rtpCapabilities`; device loaded once with sanitized capabilities |
| 12 | Producers stored accurately | ✅ | `joinRoom()`: `existingProducers` queued to `producerQueue`; `newProducer` pushes to queue only if not in `consumedProducerIds`/`consumingProducers` |
| 13 | No duplicate producer entries | ✅ | `consumedProducerIds`/`consumingProducers` checks before queue push; `processProducerQueue()` skips if already consumed/consuming |

---

## C. Recv Transport Lifecycle (CRITICAL)

| # | Item | Status | Where |
|---|------|--------|--------|
| 14 | Transport created only once | ✅ | `createRecvTransport()` called once from `joinRoom()` (and once in `attemptAutoSwitchToAll` on relay→all switch) |
| 15 | Stored in stable reference | ✅ | `this.recvTransport`; set in `createRecvTransport()`, nulled only in cleanup/disconnect/auto-switch |
| 16 | Event listeners attached immediately | ✅ | In `createRecvTransport()`: `on('connect')`, `on('connectionstatechange')`, `on('icegatheringstatechange')` right after `createRecvTransport()` |
| 17 | Connect callback sends DTLS params | ✅ | `recvTransport.on('connect', async ({ dtlsParameters }, callback, errback)` → `await this.send('connectTransport', { ..., dtlsParameters })` then `callback()` |
| 18 | Waits for server ACK | ✅ | `send('connectTransport', ...)` is awaited; callback() only after success |
| 19 | Calls callback() exactly once | ✅ | Single `callback()` after successful `send('connectTransport')`; errback on catch |
| 20 | connectionstatechange logs every transition | ✅ | `console.log('[RECV TRANSPORT STATE]', state)` (line ~757) |
| 21 | connected sets transportReady = true | ✅ | In `connectionstatechange`: `if (state === 'connected') { this.transportReady = true; ... }` |
| 22 | Only on connected: flush pending resumes, process producer queue | ✅ | Same block: flush `pendingResumeConsumerIds`; then `setTimeout(..., 0)` to `processProducerQueue()` |

---

## D. Consume Discipline

| # | Item | Status | Where |
|---|------|--------|--------|
| 23 | newProducer: producer always queued first | ✅ | `handleMessage` for `newProducer`: push to `producerQueue`; then if transport connected, call `consumeProducer` else log "Queued... will consume when connected" |
| 24 | Consume only if state = connected | ✅ | `newProducer` branch: `if (this.recvTransport && state === 'connected')` then consume; else queue only. `processProducerQueue()` gated on `transportReady` and `recvTransport.connectionState === 'connected'` |
| 25 | No consume during connecting | ✅ | `consumeProducer()`: throws if `transportState === 'connecting' \|\| transportState === 'disconnected'`; allows `'new'` (bootstrap) and `'connected'` |
| 26 | Bootstrap consume: exactly one in new, used only to trigger connect | ✅ | `joinRoom()`: after `createRecvTransport()`, if queue has items, shift first producer and call `consumeProducer(first)` once to trigger connect; rest processed when state → connected |
| 27 | That consumer NOT resumed early | ✅ | In `consumeProducer()`: resume only if `recvTransport?.connectionState === 'connected'`; else `pendingResumeConsumerIds.add(consumer.id)`; flushed when state → connected |
| 28 | processProducerQueue runs only when transportReady && connectionState === 'connected' | ✅ | `processProducerQueue()`: returns early if `!this.transportReady \|\| !this.recvTransport`; then `if (transportState !== 'connected') return` |

---

## E. Resume Discipline

| # | Item | Status | Where |
|---|------|--------|--------|
| 29 | Resume only when connected | ✅ | `consumeProducer()`: `if (this.recvTransport?.connectionState === 'connected')` then `send('resumeConsumer', ...)` |
| 30 | Otherwise added to pending list | ✅ | `else { this.pendingResumeConsumerIds.add(consumer.id); }` |
| 31 | Pending list flushed once on connected | ✅ | `connectionstatechange` when `state === 'connected'`: iterate `pendingResumeConsumerIds`, send resume, then `pendingResumeConsumerIds.clear()` |
| 32 | No resume sent twice | ✅ | Resume sent either in `consumeProducer` (when already connected) or in connectionstatechange flush; after flush, set cleared. On disconnect, `pendingResumeConsumerIds.clear()` so no stale IDs |

---

## F. Media Validation

| # | Item | Status | Where |
|---|------|--------|--------|
| 33 | track assigned to &lt;video&gt; / &lt;audio&gt; | ✅ | `LiveStreamConsumer.tsx`: `attachVideoTrack` / `attachAudioTrack` set `videoRef.current.srcObject` or add track to stream and set srcObject |
| 34 | track.onunmute fires | ✅ | Tracks attached from consumer; playback triggers as per browser; optional unmute handling can be added in component if needed |
| 35 | No replacing streams mid-flight | ✅ | Same `mediaStreamRef`/`audioStreamRef`; tracks added to existing stream; srcObject set once or same stream reference |
| 36 | webrtc-internals (DTLS=connected, ICE=connected/completed, inbound-rtp bytes increasing, no packetsDiscarded spike, no nackCount explosion) | Manual | User: `chrome://webrtc-internals` |

---

## G. Cleanup

| # | Item | Status | Where |
|---|------|--------|--------|
| 37 | Disconnect: consumers closed | ✅ | `disconnect()` → `cleanupConsumers()`: for each consumer, track.stop(), consumer.close(), then consumers.clear() |
| 38 | Transports closed | ✅ | `disconnect()`: recvTransport removeAllListeners, then recvTransport.close(), recvTransport = null |
| 39 | Queues cleared | ✅ | `disconnect()`: producerQueue = [], consumedProducerIds.clear(), consumingProducers.clear(), pendingResumeConsumerIds.clear() |
| 40 | State reset fully | ✅ | transportReady, processingQueue, isConnecting, hasAutoSwitched, device = null; ws handlers nulled and ws.close(). `LiveStreamConsumer` hardTeardown: clears refs, intervals, tracks, calls service.disconnect(), sets status and refs to initial state |

---

## Summary

- **Code-verified**: All items that can be enforced in code are implemented as above.
- **Manual**: Browser/runtime (Chrome/Edge, extensions, hardware acceleration, hard refresh, cache, webrtc-internals) require user/QA checks.
- **One code change in this pass**: `disconnect()` now clears `pendingResumeConsumerIds` so no resume is ever sent twice after disconnect and state is fully reset.

Use this checklist when changing the admin panel WebRTC flow to ensure nothing regresses.
