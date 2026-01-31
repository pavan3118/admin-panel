/**
 * ICE servers for WebRTC — ALL clients must include this (admin, user, responder).
 * Double-check: every client uses this config.
 *
 * Required entry: TURNS on 443 (works when UDP/other ports blocked).
 * Recommended full set: STUN + TURN UDP 3478 + TURNS TCP 443.
 */
export const TURN_TLS_443: RTCIceServer = {
  urls: 'turns:turn.advancesos.in:443?transport=tcp',
  username: 'mediasoup',
  credential: '0ccf96d90ee54a6bf5ccbf2ab9d902bf',
};

/** Best-practice full set: STUN + TURN UDP + TURNS TCP 443. */
export const REQUIRED_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls: 'turn:turn.advancesos.in:3478?transport=udp',
    username: 'mediasoup',
    credential: '0ccf96d90ee54a6bf5ccbf2ab9d902bf',
  },
  {
    urls: 'turns:turn.advancesos.in:443?transport=tcp',
    username: 'mediasoup',
    credential: '0ccf96d90ee54a6bf5ccbf2ab9d902bf',
  },
];
