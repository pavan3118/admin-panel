# 🔧 ADMIN PANEL MEDIASOUP — TROUBLESHOOTING FLOWCHART

**Quick Decision Tree for Debugging Video/Audio Issues**

---

## 🎯 START HERE

**Video/Audio not playing in admin panel?**

Follow this decision tree step-by-step:

---

## ✅ STEP 1: Check Browser Console

**Open browser console (F12) and search for:**

```
✅ Transport fully connected
```

**Found it?**
- ✅ **YES** → Go to **STEP 2**
- ❌ **NO** → Go to **FIX A: Transport Not Connecting**

---

## ✅ STEP 2: Check Consumer Resume

**Search console for:**

```
▶️ Consumer resumed: <id>
```

**Found it?**
- ✅ **YES** → Go to **STEP 3**
- ❌ **NO** → Go to **FIX B: Consumer Not Resumed**

---

## ✅ STEP 3: Check Keyframe Request

**Search console for:**

```
🎬 Keyframe requested for video consumer: <id>
```

**Found it?**
- ✅ **YES** → Go to **STEP 4**
- ❌ **NO** → Go to **FIX C: Keyframe Not Requested**

---

## ✅ STEP 4: Check WebRTC Stats

**Open:** `chrome://webrtc-internals`

**Find your peer connection** (search for peer ID from logs)

**Check:** `bytesReceived` stat (in inbound-rtp section)

**Is it > 0 and increasing?**
- ✅ **YES** → Go to **STEP 5**
- ❌ **NO** → Go to **FIX D: No Bytes Received**

---

## ✅ STEP 5: Check Frame Decoding (Video Only)

**In WebRTC internals, check:**
- `framesReceived` > 0?
- `framesDecoded` > 0?

**Both increasing?**
- ✅ **YES** → Go to **STEP 6**
- ❌ **NO (framesReceived > 0 but framesDecoded = 0)** → Go to **FIX E: Frames Not Decoded**

---

## ✅ STEP 6: Check Video Element

**Run in browser console:**

```javascript
const video = document.querySelector('video');
console.log('Video:', {
  srcObject: video?.srcObject,
  paused: video?.paused,
  readyState: video?.readyState
});
```

**Is `srcObject` set and `paused` is false?**
- ✅ **YES** → Go to **FIX F: Video Element Issue**
- ❌ **NO** → Go to **FIX G: Track Not Attached**

---

---

## 🛠️ FIXES

---

### FIX A: Transport Not Connecting

**Symptom:** Console shows:
```
🔄 Transport connecting...
```
But never shows:
```
✅ Transport fully connected
```

**Diagnosis:**

1. **Check ICE Connection:**
   ```javascript
   // In browser console
   console.log('Transport state:', recvTransport?.connectionState);
   ```

2. **Check TURN Server:**
   ```
   🔥🔥🔥 Has TURN server (turn:34.100.155.72): true
   ```
   **If FALSE:** TURN server not in iceServers

3. **Check WebRTC Internals:**
   - Open `chrome://webrtc-internals`
   - Look for ICE candidates
   - Check if any relay candidates exist

**Solutions:**

#### A1: TURN Server Missing
**If logs show:**
```
❌❌❌ CRITICAL: TURN server (turn:34.100.155.72) NOT found in iceServers!
```

**Fix:**
- Check SFU server sends TURN servers in `createWebRtcTransport` response
- Verify server-side TURN configuration
- Check network request in browser DevTools (Network tab)

#### A2: UDP Blocked
**If ICE stays in 'checking' state:**

**Test UDP connectivity:**
```bash
nc -u -v -w 2 34.100.155.72 <port>
```
(Get port from ICE candidates in logs)

**If UDP blocked:**
- Try from different network (mobile hotspot)
- Check corporate/college firewall settings
- Verify TURN server is reachable

#### A3: ICE Restart
**If ICE failed, force restart:**
```javascript
// In browser console (if you have access to transport)
await recvTransport.restartIce({ iceParameters: <stored-ice-params> });
```

---

### FIX B: Consumer Not Resumed

**Symptom:** Console shows:
```
[CONSUME] Consumer created
⏳ Consumer created; will resume when transport is connected
```
But never shows:
```
▶️ Consumer resumed: <id>
```

**Diagnosis:**

1. **Check if pending resume is stuck:**
   ```javascript
   // If you have access to client instance
   console.log('Pending resume:', Array.from(pendingResumeConsumerIds));
   ```

2. **Check transport state when consumer created:**
   ```javascript
   console.log('Transport state:', recvTransport?.connectionState);
   ```

**Solutions:**

#### B1: Race Condition (Should be fixed by Fix #1)
**If transport was not 'connected' when consumer was created:**

**Expected Flow:**
1. Consumer created → added to pending queue
2. Transport becomes 'connected' → triggers connectionstatechange
3. connectionstatechange handler → processes pending queue → resumes consumer

**Verify Fix:**
Check that `connectionstatechange` handler has this code:
```typescript
if (this.pendingResumeConsumerIds.size > 0) {
  const ids = Array.from(this.pendingResumeConsumerIds);
  this.pendingResumeConsumerIds.clear();
  for (const consumerId of ids) {
    await this.sendRequest('resumeConsumer', { consumerId });
    this.log('▶️ Consumer resumed after connected:', consumerId);
  }
}
```

#### B2: Server-Side Resume Failed
**If resume request was sent but no confirmation:**

**Check:**
1. Network tab in DevTools: Look for `resumeConsumer` request
2. SFU server logs: Check if server received resume request
3. SFU server logs: Check if `consumer.resume()` was called

**Manual Resume:**
```javascript
// In browser console, manually send resume request
await fetch('/api/resumeConsumer', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ 
    roomId: '<room-id>',
    peerId: '<peer-id>',
    consumerId: '<consumer-id>'
  })
});
```

---

### FIX C: Keyframe Not Requested

**Symptom:** Console doesn't show:
```
🎬 Keyframe requested for video consumer: <id>
```

**Impact:** Video may show black screen until next keyframe (could take seconds)

**Solutions:**

#### C1: Verify Fix is Applied
**Check code has keyframe request after consumer creation:**
```typescript
if (consumer.kind === 'video') {
  setTimeout(async () => {
    await this.sendRequest('requestKeyFrame', {
      roomId: this.options.roomId,
      peerId: this.peerId,
      consumerId: consumer.id
    });
    this.log('🎬 Keyframe requested for video consumer:', consumer.id);
  }, 500);
}
```

#### C2: Manual Keyframe Request
**Force keyframe request:**
```javascript
// In browser console
await fetch('/api/requestKeyFrame', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ 
    consumerId: '<consumer-id-from-logs>'
  })
});
```

---

### FIX D: No Bytes Received

**Symptom:** WebRTC internals shows:
```
bytesReceived: 0
```
(Not increasing over time)

**Diagnosis:**

1. **Check Consumer State:**
   ```javascript
   console.log('Consumer paused?', consumer.paused);
   // MUST be false
   ```

2. **Check Producer State:**
   - Check Flutter app logs: Is producer actually sending?
   - Check Flutter app: Is camera/mic permission granted?

3. **Check Network:**
   - Open browser DevTools → Network tab
   - Look for WebSocket messages
   - Verify no network errors

**Solutions:**

#### D1: Consumer Still Paused
**If `consumer.paused === true`:**

**This means consumer was never resumed on server**

**Fix:** Go back to **FIX B: Consumer Not Resumed**

#### D2: Producer Not Sending
**If Flutter app shows producer is paused:**

**Check Flutter logs for:**
```
[Producer] Paused: true
```

**Fix in Flutter:**
```dart
// Ensure producer is resumed
await producer.resume();
```

#### D3: Network Blocking Packets
**If UDP is blocked:**

**Test connectivity:**
```bash
nc -u -v -w 2 34.100.155.72 <port>
```

**Solutions:**
- Switch to mobile hotspot (bypass network restrictions)
- Use TCP fallback (if TURN supports TCP)
- Check firewall rules

---

### FIX E: Frames Not Decoded

**Symptom:** WebRTC internals shows:
```
framesReceived: 100 (increasing)
framesDecoded: 0 (NOT increasing)
```

**Diagnosis:**

1. **Check Codec:**
   ```javascript
   // In WebRTC internals, look for codec stats
   const stats = await pc.getStats();
   stats.forEach(report => {
     if (report.type === 'inbound-rtp' && report.kind === 'video') {
       console.log('Codec:', report.codecId);
     }
   });
   ```

2. **Check for Keyframe:**
   - Look for `framesReceived` (should have at least 1 keyframe)
   - Check if first frame is keyframe

**Solutions:**

#### E1: Missing Keyframe
**If no keyframe received yet:**

**Fix:** Request keyframe (see **FIX C2**)

#### E2: Codec Mismatch
**If codec is not browser-safe:**

**Check producer codec:**
- H.264 high profile? → ❌ Not supported in all browsers
- VP9/AV1? → ❌ Limited support
- H.264 baseline or VP8? → ✅ Should work

**Fix:**
- Configure Flutter app to use H.264 baseline profile
- Or use VP8 codec (universally supported)

#### E3: Decoder Error
**If browser can't decode:**

**Check browser console for decoder errors:**
```
[mediasoup] Decoder error: ...
```

**Solutions:**
- Try different browser (Chrome vs Firefox)
- Check if hardware acceleration is enabled
- Update browser to latest version

---

### FIX F: Video Element Issue

**Symptom:** 
- ✅ Transport connected
- ✅ Consumer resumed
- ✅ Bytes received
- ✅ Frames decoded
- ❌ Video element still black/not playing

**Diagnosis:**

1. **Check Video Element Properties:**
   ```javascript
   const video = document.querySelector('video');
   console.log({
     srcObject: video?.srcObject,
     paused: video?.paused,
     readyState: video?.readyState, // Should be 4 (HAVE_ENOUGH_DATA)
     videoWidth: video?.videoWidth,
     videoHeight: video?.videoHeight
   });
   ```

2. **Check Video Tracks:**
   ```javascript
   const tracks = video?.srcObject?.getTracks();
   tracks?.forEach(track => {
     console.log({
       kind: track.kind,
       readyState: track.readyState, // Should be "live"
       enabled: track.enabled // Should be true
     });
   });
   ```

**Solutions:**

#### F1: Video Paused
**If `video.paused === true`:**

**Fix:**
```javascript
video.play().catch(err => {
  console.error('Play failed:', err);
  // If autoplay blocked, mute and try again
  video.muted = true;
  video.play();
});
```

#### F2: Video Track Ended
**If `track.readyState === "ended"`:**

**This means track was stopped (producer closed or network issue)**

**Fix:**
- Check producer is still active
- Reconnect to room
- Request new consumer

#### F3: CSS/Display Issue
**If video is rendered but not visible:**

**Check CSS:**
```javascript
const style = window.getComputedStyle(video);
console.log({
  display: style.display, // Should NOT be "none"
  visibility: style.visibility, // Should be "visible"
  opacity: style.opacity, // Should be > 0
  width: style.width,
  height: style.height
});
```

---

### FIX G: Track Not Attached

**Symptom:** `video.srcObject` is null or empty

**Diagnosis:**

1. **Check if onTrack callback was called:**
   ```
   📹 Received video track for SOS <id>
   ```
   (Search in console logs)

2. **Check track attachment code:**
   ```typescript
   const stream = new MediaStream([consumer.track]);
   videoElement.srcObject = stream;
   ```

**Solutions:**

#### G1: onTrack Not Called
**If no "Received track" log:**

**This means consume flow didn't complete**

**Fix:** Go back to **STEP 1** and follow decision tree

#### G2: Video Element Not Found
**If track was received but video element doesn't exist:**

**Check:**
```javascript
const video = document.getElementById('video-<sos-id>');
console.log('Video element:', video);
// Should NOT be null
```

**Fix:**
- Verify AdminLiveVideoPanel is mounted
- Check video element ID matches
- Verify React component didn't unmount

#### G3: srcObject Not Set
**If video element exists but srcObject not set:**

**Manual attach:**
```javascript
const video = document.getElementById('video-<sos-id>');
const stream = new MediaStream([consumer.track]);
video.srcObject = stream;
video.play();
```

---

---

## 🎯 SUMMARY FLOWCHART

```
START
  ↓
[Console: Transport Connected?]
  ├─ NO → FIX A: Transport Not Connecting
  └─ YES ↓
[Console: Consumer Resumed?]
  ├─ NO → FIX B: Consumer Not Resumed
  └─ YES ↓
[Console: Keyframe Requested?]
  ├─ NO → FIX C: Keyframe Not Requested
  └─ YES ↓
[WebRTC: bytesReceived > 0?]
  ├─ NO → FIX D: No Bytes Received
  └─ YES ↓
[WebRTC: framesDecoded > 0?]
  ├─ NO → FIX E: Frames Not Decoded
  └─ YES ↓
[Browser: Video Element OK?]
  ├─ NO → FIX F: Video Element Issue
  └─ YES ↓
[Browser: srcObject Set?]
  ├─ NO → FIX G: Track Not Attached
  └─ YES ↓
SUCCESS! (If still not working, check CSS/UI issues)
```

---

## 📋 QUICK REFERENCE: MUST-HAVE LOGS

**If everything is working correctly, you MUST see these logs in order:**

1. ✅ Transport created
2. 🔥 Has TURN server: true
3. 🔗 [CONNECT] recv transport connecting
4. ✅ [CONNECT] recv transport — DTLS connected
5. 🔗 [ICE] connectionstatechange: connected
6. ✅ Transport fully connected
7. 📥 Consuming video/audio
8. [CONSUME] Consumer created
9. ▶️ Consumer resumed: <id> ← **CRITICAL**
10. 🎬 Keyframe requested: <id> ← **NEW FIX**
11. 📊 inbound-rtp count: 2, bytesReceived: <increasing>
12. 📡 Selected ICE candidate type: relay

**Missing any of these? → Go to the corresponding FIX**

---

**Last Updated:** 2026-01-30  
**Version:** 1.0  
**Fixes Applied:** Consumer resume race condition, keyframe request, TURN verification
