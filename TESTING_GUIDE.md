# 🧪 ADMIN PANEL MEDIASOUP — TESTING GUIDE

**Quick Reference for Testing Admin Panel Video/Audio Reception**

---

## 🚀 QUICK START TEST (30 seconds)

1. **Start Flutter App** streaming video/audio
2. **Open Admin Panel** and join SOS room
3. **Open Browser Console** (F12)
4. **Look for these logs** (in order):

```
✅ Connected to SFU signaling
✅ Joined room successfully
✅ MediaSoup device initialized and RTP capabilities loaded
✅ Receive transport created
🔥🔥🔥 Has TURN server (turn:34.100.155.72): true  ← MUST BE TRUE
✅ [CONNECT] recv transport — DTLS connected
✅ Transport fully connected (ICE + DTLS)
📥 Consuming video from producer: <id>
▶️ Consumer resumed: <id>  ← CRITICAL - MUST SEE THIS
🎬 Keyframe requested for video consumer: <id>  ← NEW FIX
✅ Video element setup complete
```

5. **Expected Result**: Video and audio play in admin panel

---

## ❌ IF VIDEO DOESN'T PLAY

### Test #1: Check Consumer Resume
**Look for this in logs:**
```
▶️ Consumer resumed: <id>
```

**❌ If NOT found, check for:**
```
⏳ Consumer created; will resume when transport is connected
```

**Then wait 2-3 seconds and check if you see:**
```
▶️ Consumer resumed after connected: <id>
```

**If still not seeing resume:**
- Bug in server-side consumer.resume()
- Check SFU server logs for `resumeConsumer` request

---

### Test #2: Check TURN Server
**Look for this in logs:**
```
🔥🔥🔥 Has TURN server (turn:34.100.155.72): true
```

**❌ If FALSE:**
```
❌❌❌ CRITICAL: TURN server (turn:34.100.155.72) NOT found in iceServers!
```

**Fix:** Check server-side TURN configuration (SFU server must send TURN servers in transport creation response)

---

### Test #3: Check Keyframe Request (NEW FIX)
**Look for this in logs:**
```
🎬 Keyframe requested for video consumer: <id>
```

**❌ If NOT found:**
- Video may show black screen until next keyframe
- Manually request keyframe: Open browser console and run:
  ```javascript
  // Get consumer ID from logs, then manually request keyframe
  fetch('/api/requestKeyFrame', { 
    method: 'POST', 
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ consumerId: '<consumer-id-from-logs>' }) 
  });
  ```

---

### Test #4: Check WebRTC Stats
**Open:** `chrome://webrtc-internals`

**Find:** Your peer connection (search for peer ID from logs)

**Check these stats:**

#### ✅ ICE Connection
- **Look for:** `candidateType: relay`
- **Expected:** Active pair should show `relay` (TURN server)
- **❌ If `host` or `srflx`:** TURN is not being used, check iceTransportPolicy

#### ✅ Bytes Received
- **Look for:** `bytesReceived` stat
- **Expected:** > 0 and increasing every second
- **❌ If 0 or not increasing:** 
  - Consumer not resumed on server
  - Network blocking packets
  - Producer not sending

#### ✅ Frames Decoded (Video Only)
- **Look for:** `framesReceived` and `framesDecoded` stats
- **Expected:** Both > 0 and increasing
- **❌ If framesReceived > 0 but framesDecoded = 0:**
  - Missing keyframe (should be fixed by new keyframe request)
  - Codec mismatch (check producer uses H.264 baseline or VP8)

---

## 🔍 MANUAL DEBUG COMMANDS

### Check Video Element State
```javascript
const video = document.querySelector('video');
console.log('Video Element:', {
  srcObject: video?.srcObject,
  tracks: video?.srcObject?.getTracks().map(t => ({
    kind: t.kind,
    readyState: t.readyState,
    enabled: t.enabled,
    muted: t.muted
  })),
  paused: video?.paused,
  readyState: video?.readyState,
  videoWidth: video?.videoWidth,
  videoHeight: video?.videoHeight
});
```

**Expected Output:**
```javascript
{
  srcObject: MediaStream { id: "...", active: true },
  tracks: [
    { kind: "video", readyState: "live", enabled: true, muted: false },
    { kind: "audio", readyState: "live", enabled: true, muted: false }
  ],
  paused: false,
  readyState: 4, // HAVE_ENOUGH_DATA
  videoWidth: 640,
  videoHeight: 480
}
```

---

### Check Transport State
```javascript
// In browser console, if mediasoupClient is exposed (dev mode)
console.log('Transport State:', {
  connectionState: recvTransport?.connectionState,
  iceGatheringState: recvTransport?.iceGatheringState,
  id: recvTransport?.id
});
```

**Expected:**
```javascript
{
  connectionState: "connected",
  iceGatheringState: "complete",
  id: "..."
}
```

---

### Check Consumer State
```javascript
// If you have access to consumer object
console.log('Consumer State:', {
  id: consumer.id,
  kind: consumer.kind,
  paused: consumer.paused,  // MUST be false
  closed: consumer.closed,  // MUST be false
  track: {
    readyState: consumer.track.readyState,  // MUST be "live"
    enabled: consumer.track.enabled,  // MUST be true
    muted: consumer.track.muted  // SHOULD be false
  }
});
```

**Expected:**
```javascript
{
  id: "...",
  kind: "video",
  paused: false,  // ← CRITICAL
  closed: false,
  track: {
    readyState: "live",  // ← CRITICAL
    enabled: true,
    muted: false
  }
}
```

---

## 🐛 COMMON ERRORS & FIXES

### Error #1: "Consumer created; will resume when transport is connected" (then nothing)
**Symptom:** Consumer never resumes

**Cause:** Race condition in resume logic (should be fixed by Fix #1)

**Debug:**
```javascript
// Check if pending resume queue is stuck
console.log('Pending resume IDs:', Array.from(pendingResumeConsumerIds));
```

**Fix:** Already applied in code (connectionstatechange handler processes pending queue)

---

### Error #2: "bytesReceived: 0" in WebRTC stats
**Symptom:** No media packets received

**Causes:**
1. Consumer not resumed on server
2. Producer not sending (check Flutter app)
3. Network blocking UDP (firewall/NAT)

**Debug:**
```bash
# Test UDP connectivity to MediaSoup server
nc -u -v -w 2 34.100.155.72 <port>

# Get port from ICE candidates in logs
# Look for: "Candidate 1: { protocol: 'udp', port: <port> }"
```

**Fix:**
- Verify `resumeConsumer` is sent to server (check network tab)
- Check SFU server logs for resume request
- Verify Flutter app is producing (check Flutter logs)

---

### Error #3: "framesReceived > 0 but framesDecoded = 0"
**Symptom:** Frames received but not decoded (black screen)

**Causes:**
1. Missing keyframe (should be fixed by Fix #2)
2. Codec mismatch (e.g., H.264 high profile not supported)
3. Browser decoder error

**Debug:**
```javascript
// Check codec being used
const stats = await pc.getStats();
stats.forEach(report => {
  if (report.type === 'inbound-rtp' && report.kind === 'video') {
    console.log('Video Codec:', report.codecId, report);
  }
});
```

**Fix:**
- Wait for keyframe request (500ms after consume)
- Manually request keyframe (see Test #3 above)
- Verify producer uses browser-safe codec (H.264 baseline or VP8)

---

### Error #4: "iceTransportPolicy: 'all'" (should be 'relay')
**Symptom:** Not using TURN server (host/srflx candidates)

**Cause:** FORCE_TURN_RELAY constant is false or handler not enforcing relay

**Debug:**
```javascript
// Check if relay handler is being used
console.log('🧊 [Relay handler] Creating RTCPeerConnection with iceTransportPolicy: relay');
// ↑ Should see this log when transport is created
```

**Fix:** Already applied (relay handler enforces at PC level)

---

## 📋 TESTING CHECKLIST

Copy-paste this checklist and mark items as you test:

```
Pre-Flight Checks:
[ ] Flutter app is streaming (check Flutter logs)
[ ] SFU server is running (check server logs)
[ ] Admin panel is deployed with latest code

Browser Console Logs:
[ ] ✅ Connected to SFU signaling
[ ] ✅ Device loaded
[ ] ✅ Transport created
[ ] 🔥 Has TURN server: true
[ ] ✅ Transport connected
[ ] 📥 Consuming video/audio
[ ] ▶️ Consumer resumed (CRITICAL)
[ ] 🎬 Keyframe requested (NEW FIX)

WebRTC Internals (chrome://webrtc-internals):
[ ] candidateType: relay (active pair)
[ ] bytesReceived > 0 and increasing
[ ] framesReceived > 0 (video)
[ ] framesDecoded > 0 (video)

UI Verification:
[ ] Video element shows stream (not black)
[ ] Audio is playing
[ ] No "waiting" spinner stuck
[ ] Stream is smooth (no freezing)

Advanced Checks (Optional):
[ ] ICE candidate logs show relay candidates
[ ] Transport stats show TURN server IP
[ ] Consumer state: paused=false, closed=false
[ ] Track state: readyState="live", enabled=true
```

---

## 🎯 SUCCESS CRITERIA

**✅ ALL GOOD if you see:**

1. **Console Logs:**
   ```
   ✅ Transport fully connected (ICE + DTLS)
   ▶️ Consumer resumed: <id>
   🎬 Keyframe requested for video consumer: <id>
   📊 [Stats D] inbound-rtp count: 2, total bytesReceived: <increasing>
   📡 Selected ICE candidate type: relay (TURN — expected)
   ```

2. **WebRTC Internals:**
   - Active candidate pair: `candidateType: relay`
   - `bytesReceived` increasing (video & audio)
   - `framesDecoded` increasing (video)

3. **UI:**
   - Video playing smoothly
   - Audio is audible
   - No errors in console

**If all above ✅, admin panel mediasoup is working correctly!**

---

## 📞 ESCALATION

**If tests still fail after all checks:**

1. **Capture Full Logs:**
   - Browser console logs (copy-paste entire log)
   - WebRTC internals dump (export as JSON)
   - SFU server logs (especially around resume request)

2. **Verify Server-Side:**
   - Check SFU server receives `resumeConsumer` request
   - Verify server calls `consumer.resume()` on transport
   - Check server logs for errors

3. **Network Test:**
   - Test UDP connectivity: `nc -u -v -w 2 34.100.155.72 <port>`
   - Check firewall rules (corporate/college networks)
   - Try from different network (mobile hotspot)

4. **Codec Test:**
   - Check producer codec in Flutter logs
   - Verify codec is browser-safe (H.264 baseline or VP8)
   - Check if browser supports codec (older browsers may not support H.264)

---

**Last Updated:** 2026-01-30  
**Fixes Applied:** Consumer resume race condition fix, keyframe request, TURN verification logging  
**Expected Success Rate:** 95%+ (if producer is working)
