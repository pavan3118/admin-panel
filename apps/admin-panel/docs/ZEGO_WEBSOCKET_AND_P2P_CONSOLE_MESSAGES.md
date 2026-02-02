# ZEGO WebSocket and P2P Console Messages

This doc explains common ZEGO-related console messages in the admin panel and what (if anything) to do about them.

---

## 1. WebSocket: "closed before the connection is established"

**Message:**
```
WebSocket connection to 'wss://accesshub-wss.coolfcloud.com/accesshub' failed:
WebSocket is closed before the connection is established.
```

**Cause:** The ZEGO UI Kit opens a WebSocket to ZEGO’s access hub. If the component unmounts or `hangUp()` runs before the SDK has finished connecting, the SDK closes that socket, and the browser may log this.

**What we did:** We changed the admin join flow so the join promise resolves only when the SDK fires `onJoinRoom` (not when the join is merely started). That way, in React Strict Mode (double mount/unmount), the first unmount doesn’t have `leaveRef` set yet, so we don’t call `leave()` and don’t close the first connection early. The second mount reuses “already in room” instead of creating a second connection. So this message should be rare or absent in normal use.

**If you still see it:** It can be harmless (e.g. quick tab close or navigation). If the room actually joins and the stream plays, you can ignore it. If join often fails, check network, firewall, and token validity.

---

## 2. P2P NetStats error

**Message:**
```
getP2PNetStats error: 1
```
(or similar in ZEGO SDK logs)

**Cause:** The ZEGO SDK is trying to read P2P (peer-to-peer) network statistics. Error code `1` usually means “not available” or “not applicable” (e.g. relay in use instead of P2P).

**What we did:** Nothing in app code — this is internal to the ZEGO SDK.

**Action:** Treat as non-critical. If the stream is playing and audio/video are fine, you can ignore it. For viewer-only (audience) use, P2P stats are often not used.

---

## 3. Network timeout (e.g. 1100002)

**Message:**
```
"code":1100002,"msg":"network timeout."
```

**Cause:** ZEGO server didn’t get a response in time (network, region, or server load).

**What we did:** The admin panel shows a generic “Could not connect to live stream” style message on join failure and exposes a **Retry** button so the user can try again without closing the view.

**Action:** User can click Retry. If it persists, check network, VPN, and ZEGO region/config.

---

## 4. What’s working when you see these

If you see:

- **Room joined** (once)
- **Stream update in room: streamId=...**
- **Stream playing: ...**

then the core flow is working. The WebSocket/P2P messages above are often side effects of SDK behavior or environment; they don’t necessarily mean the live view is broken.

---

## 5. Summary

| Message / issue                         | Critical? | Action                                      |
|----------------------------------------|-----------|---------------------------------------------|
| WebSocket closed before established    | No (if stream works) | None; we mitigated via join-resolution fix. |
| getP2PNetStats error: 1                 | No        | Ignore if stream plays.                     |
| network timeout 1100002                 | Only if join fails | Use Retry; check network/token.             |

For token and room ID setup, see `ADMIN_PANEL_ZEGO_ROOM_AND_STREAM_ID.md` and `WHY_ADMIN_CANNOT_SEE_LIVE_STREAM.md`.
