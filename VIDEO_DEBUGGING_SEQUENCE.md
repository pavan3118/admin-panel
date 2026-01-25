# Complete Video Debugging Sequence

This guide walks you through the **4-step focused sequence** to debug video rendering issues.

## Changes Implemented

✅ **Step 1: WebRTC Stats Monitoring** - Added in `mediasoupAdminClient.ts`
- Monitors `bytesReceived`, `framesReceived`, `framesDecoded` every 2 seconds
- Detects if bytes are NOT being received (network/ICE/SSRC issue)
- Detects if frames are received but NOT decoded (codec/keyframe/decode issue)
- All logged with 📊 prefix for easy filtering

✅ **Step 2: Paused Consumer Pattern** - Updated `mediasoupAdminClient.ts`
- Consumer now created with `paused: true`
- Ensures client is ready before server sends media
- Prevents decoder underruns and timing issues

✅ **Step 3: Video Element Readiness Logging** - Updated `LiveStreamConsumer.tsx`
- Added event listeners: `onloadedmetadata`, `oncanplay`, `onplay`, `onerror`
- Logs video dimensions, readyState, buffered content
- Logs with 🎬 prefix for easy filtering
- Shows DOM attachment status in real-time

✅ **Step 4: Codec Validation** - Added `logCodecInformation()` in `mediasoupAdminClient.ts`
- Validates router supports VP8 or H.264 baseline
- Checks device supports the codec
- Logs with 🎨 prefix
- Warns about exotic H.264 profiles and B-frames

---

## How to Debug

### 1. Open Browser & Enable Debugging

```bash
# Start the admin-panel app
cd apps/admin-panel
npm run dev
```

Then open admin panel in Chrome and open DevTools (**F12**)

### 2. Trigger a Live Stream

In the admin panel, trigger an SOS alert to start a live stream from a responder.

### 3. Check Browser Console (F12 → Console Tab)

Filter logs by the emoji prefixes:

#### 📊 WebRTC Stats - Detect where video breaks
```
📊 [consumer-id] RTP Stats: ↓2048 bytes, 📦 42 frames RX (Δ2), 🎬 0 frames decoded (Δ0), FPS: 0, Jitter: 0.05ms

🚨 CRITICAL: Frames received (2) but NOT decoded! This indicates a codec/keyframe/decode problem.
🚨 WARNING: No bytes received! This indicates network/transport/ICE/SSRC issue.
```

**What it means:**
- `↓XXXX bytes` = Bytes received from network (should be > 0)
- `📦 XX frames RX` = Frames arrived at receiver (should be > 0)
- `🎬 XX frames decoded` = Frames successfully decoded (should match or follow RX frames)
- If RX > 0 but decoded = 0 → **Codec/Keyframe/Decode Issue**
- If bytes = 0 → **Network/ICE/SSRC Issue**

#### 🎬 Video Element Readiness - DOM attachment status
```
🎬 [VIDEO READINESS] loadedmetadata: { videoWidth: 1920, videoHeight: 1080, readyState: 3, ... }
🎬 [VIDEO READINESS] canplay - Video element is ready to play
🎬 [VIDEO READINESS] onplay - Video started playing
🎬 [VIDEO ERROR] Video element error: {...}
```

**What it means:**
- `loadedmetadata` → Metadata loaded (width/height available)
- `canplay` → Ready to play (enough data buffered)
- `onplay` → Video actively playing ✅
- `onerror` → Video element encountered an error ❌

#### 🎨 Codec Validation - Codec compatibility check
```
🎨 CODEC VALIDATION:
📹 Router Video Codecs:
  [0] video/vp8 (90000Hz)
    ✅ VP8 - Browser safe codec
  [1] video/h264 (90000Hz) parameters: {profile-level-id: "42e01e"}
    ✅ H.264 Baseline Profile - Browser safe
🖥️ Device Supported Video Codecs:
  [0] video/vp8
  [1] video/h264 (profile-level-id: 42e01e)
✅ Codec validation complete.
```

**What it means:**
- ✅ VP8 → Safe, highly compatible
- ✅ H.264 Baseline (42e01e) → Safe for all browsers
- ❌ H.264 Main/High Profile → May cause decode issues
- ⚠️ VP9/AV1 → Limited browser support

---

## 4. Cross-Reference with chrome://webrtc-internals

1. Open new tab: `chrome://webrtc-internals`
2. Reproduce the video issue
3. Find the peer connection in the left panel
4. In the stats graph, look for the **inbound-rtp** entry for video
5. Check the following metrics and compare with console logs:

| Metric | Console Log | What It Means |
|--------|------|---|
| `bytesReceived` | `↓XXXX bytes` | Should increase every 2 seconds |
| `framesReceived` | `📦 XX frames RX` | Should increase if video is being transmitted |
| `framesDecoded` | `🎬 XX frames decoded` | Should increase after frames are received |
| `frameRate` | `FPS: XX` | Should be > 0 if video is playing |
| `jitter` | `Jitter: X.XXms` | Network jitter, should be < 50ms typically |

---

## Common Issues & Solutions

### Issue: Bytes = 0, No frames
**Diagnosis:** Network/Transport/ICE problem
**Console log:** `🚨 WARNING: No bytes received!`
**Check:**
- Is responder actually sending video?
- Are ICE candidates being exchanged?
- Check SSRC mismatch
- Check firewall/NAT issues

### Issue: Bytes > 0, Frames RX > 0, but Decoded = 0
**Diagnosis:** Codec/Keyframe/Decode problem
**Console log:** `🚨 CRITICAL: Frames received but NOT decoded!`
**Check:**
- Check codec in 🎨 logs - is it VP8 or H.264 Baseline?
- Is server sending keyframes?
- Check browser supports this codec
- Try forcing VP8 codec in server config

### Issue: Video element never fires `onplay`
**Diagnosis:** DOM attachment issue
**Console log:** 🎬 `onplay` never appears
**Check:**
- Is `loadedmetadata` firing? If yes, it's a DOM issue, not codec
- Is video element actually in DOM?
- Check for CSS display:none or visibility:hidden
- Check z-index conflicts

### Issue: Video element never fires `loadedmetadata`
**Diagnosis:** Media/Codec issue
**Console log:** 🎬 `loadedmetadata` never appears but 🚨 stats show frames decoded
**Check:**
- This is a browser/codec mismatch
- Try different codec (H.264 Baseline if VP8, or vice versa)
- Check for codec profile issues in 🎨 logs

---

## Step-by-Step Debugging Workflow

### Step 1: Check if video is being TRANSMITTED
```
✅ Is console showing 📊 stats? (every 2 seconds)
❌ No stats? → Consumer might be paused or not created
✅ Is bytesReceived > 0?
❌ No? → Network issue, check ICE/SSRC
```

### Step 2: Check if video is being DECODED
```
✅ Is framesReceived > 0?
❌ No? → Not being transmitted or wrong SSRC
✅ Is framesDecoded > 0?
❌ No? → Codec issue, check 🎨 logs
```

### Step 3: Check if VIDEO ELEMENT is ready
```
✅ Is loadedmetadata firing?
❌ No? → Codec mismatch, check 🎨 logs
✅ Is canplay firing?
❌ No? → Not enough buffered data
✅ Is onplay firing?
❌ No? → DOM attachment issue
```

### Step 4: Cross-validate with chrome://webrtc-internals
```
Compare your console logs with:
- inbound-rtp bytesReceived
- inbound-rtp framesReceived
- inbound-rtp framesDecoded
- Look for errors in the stats graph
```

---

## Logs You'll See (Normal Flow)

```
✅ MediaSoup device initialized and RTP capabilities loaded
🎨 CODEC VALIDATION:
📹 Router Video Codecs:
  [0] video/vp8 (90000Hz)
    ✅ VP8 - Browser safe codec

🎬 Attaching VIDEO track
🎬 Track readyState: live
🎬 Creating fresh MediaStream for video track: { trackId: '...', ... }
🎬 Video element configured: { muted: true, autoplay: true, ... }

🎬 [VIDEO READINESS] loadedmetadata: { videoWidth: 1920, videoHeight: 1080, readyState: 3, ... }
🎬 [VIDEO READINESS] canplay - Video element is ready to play
🎬 [VIDEO READINESS] onplay - Video started playing

📊 [consumer-id] RTP Stats: ↓2048 bytes, 📦 42 frames RX (Δ2), 🎬 42 frames decoded (Δ2), FPS: 30, Jitter: 0.05ms
📊 [consumer-id] RTP Stats: ↓2048 bytes, 📦 44 frames RX (Δ2), 🎬 44 frames decoded (Δ2), FPS: 30, Jitter: 0.05ms
```

---

## Emergency Debugging Commands (Browser Console)

If you need to manually inspect stats:

```javascript
// In browser console (F12):

// Get the peer connection
const pc = document.querySelector('video').__pc; // May vary by implementation

// Get stats
const stats = await pc.getStats();
stats.forEach(r => {
  if (r.type === 'inbound-rtp' && r.mediaType === 'video') {
    console.log('Video RTP Stats:', {
      bytesReceived: r.bytesReceived,
      framesReceived: r.framesReceived,
      framesDecoded: r.framesDecoded,
      frameRate: r.framesPerSecond,
      jitter: r.jitter
    });
  }
});
```

---

## Troubleshooting Checklist

- [ ] Responder is actually sending video (check admin panel shows "sending")
- [ ] Console shows 📊 stats (bytes > 0, frames received)
- [ ] Console shows 🎬 video element events (loadedmetadata, canplay, onplay)
- [ ] chrome://webrtc-internals shows frames being decoded
- [ ] Codec in 🎨 logs is VP8 or H.264 Baseline
- [ ] Video element has dimensions (videoWidth > 0, videoHeight > 0)
- [ ] Video element is not hidden (display: block, visibility: visible)
- [ ] Browser supports the codec (check 🎨 Device Supported Codecs)

---

## Helpful Resources

- chrome://webrtc-internals - Real-time WebRTC stats
- Browser DevTools Console - F12
- Network tab - Check WebSocket messages
- Media element debugging - videoElement.paused, videoElement.readyState

---

## Next Steps After Identifying Issue

**If Bytes = 0:** Check server-side producer creation and ICE configuration
**If Decoded = 0:** Update server to use VP8 codec only or verify H.264 baseline
**If loadedmetadata never fires:** Check codec compatibility in server
**If onplay never fires:** Check video element CSS and DOM attachment