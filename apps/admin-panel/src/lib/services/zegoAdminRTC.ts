/**
 * ZEGOCLOUD Admin RTC — Single RTC module for Admin Panel (Control Room)
 *
 * VIEWER-ONLY: Admin joins SOS rooms via ZEGO Express SDK for Web (SDK only, no UIKit).
 * - No camera, no microphone, no publishing.
 * - Direct control: loginRoom with token, roomStreamUpdate → startPlayingStream(streamID) returns MediaStream → assign to video.srcObject.
 *
 * ORCHESTRATOR is the ONLY RTC coordinator and token provider:
 * - Room ID and raw token come from Orchestrator (POST rtc/zego/token). Express SDK uses raw token in loginRoom (no Kit Token).
 *
 * LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD Express SDK)
 *
 * TODO: Inject ZEGOCLOUD credentials here (AppID, Server URL). Do NOT hardcode. Tokens from backend/orchestrator.
 */

const LOG_PREFIX = '[ZEGO Admin RTC]';

/** Fixed fallback when no auth session (e.g. dev); do NOT use Date.now() */
const FALLBACK_ADMIN_VIEWER_ID = 'admin-panel-viewer';

/** Default ZEGO WebRTC server (override via VITE_ZEGO_SERVER from ZEGO Console). */
const DEFAULT_ZEGO_SERVER = 'wss://webrtc-default.zego.im/ws';

export interface ZegoAdminRTCConfig {
  useOrchestratorForToken?: boolean;
  /** ZEGOCLOUD App ID — required for createEngine (from env or API). */
  appID?: number;
  /** Server URL for Express SDK (from ZEGO Console). */
  server?: string;
  /** Pre-generated raw token — optional override. */
  token?: string;
  /** Backend token API URL — optional fallback (GET with query params). */
  tokenApiUrl?: string;
}

const defaultConfig: ZegoAdminRTCConfig = {
  useOrchestratorForToken: true,
  appID: undefined,
  server: undefined,
  token: undefined,
  tokenApiUrl: undefined,
};

let config: ZegoAdminRTCConfig = { ...defaultConfig };

/** Avoid duplicate join — only one active join; skip if already in same room. */
let lastJoinedRoomId: string | null = null;
let lastLeave: (() => void) | null = null;
let joiningRoomId: string | null = null;
let currentJoinPromise: Promise<{ leave: () => void }> | null = null;

export function setZegoAdminRTCConfig(next: Partial<ZegoAdminRTCConfig>): void {
  config = { ...config, ...next };
}

export function getZegoAdminRTCConfig(): Readonly<ZegoAdminRTCConfig> {
  return { ...config };
}

/**
 * Load config from environment. Call from app init.
 * Production: use orchestrator for token; set VITE_ZEGO_APP_ID and optionally VITE_ZEGO_SERVER.
 */
export function initZegoAdminRTCFromEnv(): void {
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
  const useOrchestrator = (env as any).VITE_ZEGO_USE_ORCHESTRATOR_TOKEN;
  const appIdStr = (env as any).VITE_ZEGO_APP_ID;
  const server = (env as any).VITE_ZEGO_SERVER;
  const tokenApiUrl = (env as any).VITE_ZEGO_TOKEN_API_URL;
  const useOrchestratorForToken = useOrchestrator !== 'false' && useOrchestrator !== '0';
  setZegoAdminRTCConfig({ useOrchestratorForToken });
  if (useOrchestratorForToken) {
    console.log(`${LOG_PREFIX} Token provider: Orchestrator (POST rtc/zego/token)`);
  }
  const appID = appIdStr != null && appIdStr !== '' ? Number(appIdStr) : undefined;
  if (appID != null) {
    setZegoAdminRTCConfig({ appID });
    console.log(`${LOG_PREFIX} AppID set from env`);
  }
  if (server != null && String(server).trim()) {
    setZegoAdminRTCConfig({ server: String(server).trim() });
    console.log(`${LOG_PREFIX} Server set from env`);
  }
  if (tokenApiUrl) {
    setZegoAdminRTCConfig({ tokenApiUrl });
    console.log(`${LOG_PREFIX} Token API URL set from env`);
  }
}

/**
 * Normalize to raw SOS uuid (full 36-char UUID). Use before any ZEGO API (token, join room, play stream).
 */
export function getRawSosId(sosId: string): string {
  const id = String(sosId).trim();
  if (id.startsWith('sos_stream_')) return id.slice(11);
  if (id.startsWith('sos_')) return id.slice(4);
  if (id.startsWith('sos-')) return id.slice(4);
  return id;
}

/**
 * Room ID for ZEGOCLOUD: sos_<SOS_ID> (underscore). Same as user/responder app.
 */
export function getZegoRoomId(sosId: string): string {
  const uuid = getRawSosId(sosId);
  return `sos_${uuid}`;
}

/**
 * Stream ID for play: sos_stream_<SOS_ID>. User/Flutter app publishes with this; admin plays with same ID.
 */
export function getZegoStreamId(sosId: string): string {
  const uuid = getRawSosId(sosId);
  return `sos_stream_${uuid}`;
}

/**
 * Fetch raw token from backend. GET {tokenApiUrl}?roomID=...&userID=...&userName=...
 * Returns { token, roomId? }.
 */
async function fetchTokenFromBackend(params: {
  roomID: string;
  userID: string;
  userName: string;
}): Promise<{ token: string; roomId?: string }> {
  const url = config.tokenApiUrl;
  if (!url || typeof url !== 'string') {
    throw new Error('ZEGOCLOUD token API URL not configured (VITE_ZEGO_TOKEN_API_URL)');
  }
  const search = new URLSearchParams({
    roomID: params.roomID,
    userID: params.userID,
    userName: params.userName,
  });
  const fullUrl = url.includes('?') ? `${url}&${search}` : `${url}?${search}`;
  const res = await fetch(fullUrl, { method: 'GET', credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Token request failed: ${res.status} ${res.statusText}`);
  const json = await res.json();
  const token = json?.token ?? json?.data?.token;
  if (!token || typeof token !== 'string') throw new Error('Invalid token response: missing token');
  const roomId = json?.room_id ?? json?.roomId ?? json?.data?.room_id ?? json?.data?.roomId;
  return { token, roomId: typeof roomId === 'string' ? roomId.trim() : undefined };
}

/**
 * Result for Express SDK: raw token (used in loginRoom) and optional roomId from token response.
 */
export interface ZegoTokenResult {
  token: string;
  roomId?: string;
}

/**
 * Get raw token for ZEGO Express SDK (loginRoom accepts raw token; no Kit Token needed).
 * Primary: Orchestrator (POST rtc/zego/token). Fallback: config.token, tokenApiUrl.
 */
export async function getZegoTokenForExpressSDK(params: {
  roomID: string;
  userID: string;
  userName: string;
  sosId?: string;
}): Promise<ZegoTokenResult> {
  const { roomID, userID, userName, sosId } = params;

  if (config.token) {
    console.log(`${LOG_PREFIX} Using pre-set token (sosId=${sosId ?? 'n/a'}, roomID=${roomID})`);
    return { token: config.token };
  }

  if (config.useOrchestratorForToken && sosId) {
    console.log(`${LOG_PREFIX} Fetching token from Orchestrator (POST rtc/zego/token, role=admin, sosId=${sosId})`);
    const { orchestratorAPI } = await import('./orchestratorAPI');
    const res = await orchestratorAPI.getZegoToken(sosId, userID);
    let roomIdNormalized = res.roomId?.trim() || roomID;
    if (roomIdNormalized.startsWith('sos-')) {
      roomIdNormalized = `sos_${roomIdNormalized.slice(4)}`;
    }
    console.log(`${LOG_PREFIX} Token received (sosId=${sosId}, roomId=${res.roomId ?? 'n/a'})`);
    return { token: res.token, roomId: roomIdNormalized };
  }

  if (config.tokenApiUrl) {
    console.log(`${LOG_PREFIX} Fetching token from backend (sosId=${sosId ?? 'n/a'}, roomID=${roomID})`);
    const res = await fetchTokenFromBackend({ roomID, userID, userName });
    return { token: res.token, roomId: res.roomId };
  }

  throw new Error(
    'ZEGOCLOUD credentials not configured. Set orchestrator (rtc/zego/token) or tokenApiUrl or provide token.'
  );
}

export interface JoinRoomAsViewerOptions {
  /** Container is unused by Express SDK; kept for API compatibility. Video element is provided by caller in onStreamUpdate. */
  container: HTMLElement;
  roomId?: string;
  userID?: string;
  userName?: string;
  onJoin?: () => void;
  onLeave?: () => void;
  onError?: (err: Error) => void;
  /**
   * Called when a remote stream is added. Receives streamId and the ZegoExpressEngine.
   * Caller should: const mediaStream = await engine.startPlayingStream(streamId); videoEl.srcObject = mediaStream; videoEl.play();
   */
  onStreamUpdate?: (streamId: string, engine: import('zego-express-engine-webrtc').ZegoExpressEngine) => void;
}

/**
 * Join ZEGOCLOUD room as VIEWER ONLY using ZEGO Express SDK (no UIKit).
 * - loginRoom(roomID, token, { userID, userName })
 * - on roomStreamUpdate ADD → onStreamUpdate(streamId, engine); caller uses engine.startPlayingStream(streamID) → MediaStream → video.srcObject
 * - logoutRoom(roomID) on leave.
 */
export async function joinRoomAsViewer(
  sosId: string,
  options: JoinRoomAsViewerOptions
): Promise<{ leave: () => void }> {
  const rawSosId = getRawSosId(sosId);
  const effectiveRoomId = getZegoRoomId(rawSosId);

  if (lastJoinedRoomId === effectiveRoomId && lastLeave) {
    console.log(`${LOG_PREFIX} Already in room ${effectiveRoomId}, reusing existing connection`);
    return { leave: lastLeave };
  }

  if (joiningRoomId === effectiveRoomId && currentJoinPromise) {
    console.log(`${LOG_PREFIX} Join already in progress for ${effectiveRoomId}, waiting`);
    return currentJoinPromise;
  }

  if (lastLeave) {
    console.log(`${LOG_PREFIX} Leaving previous room ${lastJoinedRoomId ?? 'unknown'} before joining ${effectiveRoomId}`);
    lastLeave();
    lastLeave = null;
    lastJoinedRoomId = null;
  }

  let resolveJoin!: (v: { leave: () => void }) => void;
  let rejectJoin!: (e: Error) => void;
  currentJoinPromise = new Promise((res, rej) => {
    resolveJoin = res;
    rejectJoin = rej;
  });
  joiningRoomId = effectiveRoomId;

  try {
    await doJoinRoomAsViewer(rawSosId, effectiveRoomId, options,
      (leave, roomID) => {
        lastLeave = leave;
        lastJoinedRoomId = roomID;
      },
      (leave) => {
        currentJoinPromise = null;
        joiningRoomId = null;
        resolveJoin({ leave });
      }
    );
    return currentJoinPromise!;
  } catch (err) {
    currentJoinPromise = null;
    joiningRoomId = null;
    rejectJoin(err instanceof Error ? err : new Error(String(err)));
    throw err;
  }
}

async function doJoinRoomAsViewer(
  sosId: string,
  _effectiveRoomId: string,
  options: JoinRoomAsViewerOptions,
  onLeaveReady: (leave: () => void, roomID: string) => void,
  onJoined: (leave: () => void) => void
): Promise<void> {
  let userID = options.userID?.trim() || undefined;
  if (!userID) {
    try {
      const { checkAuth } = await import('@/lib/utils/authUtils');
      const auth = await checkAuth();
      userID = auth?.userId ?? FALLBACK_ADMIN_VIEWER_ID;
    } catch {
      userID = FALLBACK_ADMIN_VIEWER_ID;
    }
  }
  const userName = options.userName ?? 'Control Room';
  const fallbackRoomID = getZegoRoomId(sosId);
  const tokenResult = await getZegoTokenForExpressSDK({
    roomID: options.roomId?.trim() || fallbackRoomID,
    userID,
    userName,
    sosId,
  });

  let roomID = tokenResult.roomId?.trim() || options.roomId?.trim() || fallbackRoomID;
  if (roomID.startsWith('sos-')) {
    roomID = `sos_${roomID.slice(4)}`;
  }

  const expectedStreamId = getZegoStreamId(sosId);
  console.log(`${LOG_PREFIX} Joining room (sosId=${sosId}, roomID=${roomID}, userID=${userID})`);
  console.log(`${LOG_PREFIX} Expected remote stream ID: ${expectedStreamId}`);

  const appID = config.appID;
  const server = config.server?.trim() || DEFAULT_ZEGO_SERVER;
  if (appID == null || appID === 0) {
    throw new Error('VITE_ZEGO_APP_ID is required. TODO: Inject ZEGOCLOUD AppID (do not hardcode).');
  }

  const { ZegoExpressEngine } = await import('zego-express-engine-webrtc');
  const engine = new ZegoExpressEngine(appID, server);

  const handleRoomStateUpdate = (rID: string, state: string, errorCode: number) => {
    if (rID !== roomID) return;
    if (state === 'CONNECTED') {
      console.log(`${LOG_PREFIX} Room connected (sosId=${sosId}, roomID=${roomID})`);
      options.onJoin?.();
      onJoined(leave);
    } else if (state === 'DISCONNECTED') {
      console.log(`${LOG_PREFIX} Room disconnected (sosId=${sosId}, roomID=${roomID}, errorCode=${errorCode})`);
      options.onLeave?.();
    }
  };

  const handleRoomStreamUpdate = (
    rID: string,
    updateType: 'ADD' | 'DELETE',
    streamList: Array<{ streamID: string }>
  ) => {
    if (rID !== roomID) return;
    if (updateType === 'ADD') {
      for (const s of streamList) {
        const streamId = s.streamID;
        console.log(`${LOG_PREFIX} Stream added: ${streamId} — caller will startPlayingStream and set video.srcObject`);
        options.onStreamUpdate?.(streamId, engine);
      }
    } else if (updateType === 'DELETE') {
      for (const s of streamList) {
        console.log(`${LOG_PREFIX} Stream removed: ${s.streamID}`);
      }
    }
  };

  engine.on('roomStateUpdate', handleRoomStateUpdate);
  engine.on('roomStreamUpdate', handleRoomStreamUpdate);

  const ok = await engine.loginRoom(roomID, tokenResult.token, { userID, userName }, { userUpdate: false });
  if (!ok) {
    engine.off('roomStateUpdate', handleRoomStateUpdate);
    engine.off('roomStreamUpdate', handleRoomStreamUpdate);
    const err = new Error('ZEGO loginRoom returned false');
    options.onError?.(err);
    throw err;
  }

  const leave = () => {
    if ((leave as any)._called) return;
    (leave as any)._called = true;
    console.log(`${LOG_PREFIX} Leaving room (sosId=${sosId}, roomID=${roomID})`);
    engine.off('roomStateUpdate', handleRoomStateUpdate);
    engine.off('roomStreamUpdate', handleRoomStreamUpdate);
    engine.logoutRoom(roomID);
    if (lastLeave === leave) {
      lastLeave = null;
      lastJoinedRoomId = null;
    }
    options.onLeave?.();
  };
  onLeaveReady(leave, roomID);
}
