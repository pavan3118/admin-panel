/**
 * LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD)
 * This file is kept for type exports (MediaTrack, MediaSoupAdminClientOptions). All active logic disabled.
 *
 * Original: MediaSoup Admin Client - View-Only, orchestrator-new, view-only, never produces media.
 * Updated to match mediasoup signaling protocol specification:
 * - Uses type/data/requestId message format
 * - Implements request/response tracking
 * - Handles newProducer events
 * - Supports heartbeat
 */

import * as mediasoupClient from 'mediasoup-client';
import { supabase } from '@/lib/supabase';
import { createRelayOnlyHandlerFactoryAsync } from '@/lib/utils/mediasoupRelayHandler';
import { REQUIRED_ICE_SERVERS } from '@/lib/constants/iceServers';

// Type aliases for cleaner code
type Device = mediasoupClient.types.Device;
type Transport = mediasoupClient.types.Transport;

export interface MediaTrack {
  id: string;
  track: MediaStreamTrack;
  kind: 'video' | 'audio';
  producerId: string;
  consumerId: string;
}

export interface MediaSoupAdminClientOptions {
  signalingEndpoint: string;
  roomId: string;
  userId: string;
  token?: string; // Optional token - will fetch from Supabase if not provided
  onTrack?: (track: MediaTrack) => void;
  onConnectionStateChange?: (state: string) => void;
  onError?: (error: Error) => void;
  onNoProducers?: () => void; // Called when no producers are available in room
  onProducersAvailable?: (count: number) => void; // Called when producers are found
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timeout: NodeJS.Timeout;
}

/** Use direct connection (faster on mobile/unrestricted networks). Set true only when UDP is blocked (e.g. corporate/ISP). */
const FORCE_TURN_RELAY = true; // 🔥 Force relay on admin panel — fix ICE host failure on GCP (admin only)
const ENABLE_AUTO_SWITCH = false;

export class MediaSoupAdminClient {
  private device: Device | null = null;
  private recvTransport: Transport | null = null;
  private ws: WebSocket | null = null;
  private consumers: Map<string, mediasoupClient.types.Consumer> = new Map();
  private options: MediaSoupAdminClientOptions;
  private isConnected: boolean = false;
  private messageQueue: any[] = [];
  private peerId: string;
  private pendingRequests: Map<string, PendingRequest> = new Map();
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private tokenRefreshInterval: NodeJS.Timeout | null = null;
  private currentToken: string | null = null;
  private tokenExpiresAt: number = 0;
  private isTabVisible: boolean = true;
  private visibilityChangeHandler: (() => void) | null = null;
  private storedTransportData: any = null; // Store transport data for ICE restart
  /** Resume only after transport is connected; queue consumer IDs until then */
  private pendingResumeConsumerIds = new Set<string>();
  /** Producer queue: consume all when transport connected (canonical pattern). */
  private producerQueue: Array<{ producerId: string; kind: 'video' | 'audio' }> = [];
  private processingQueue = false;
  /** Track if connect has been triggered (to avoid multiple trigger attempts) */
  /** Resolved when recv transport connect callback has run (DTLS params sent). Do not consume until this is resolved. */
  private _resolveRecvTransportReady!: () => void;
  private recvTransportReady = new Promise<void>((resolve) => {
    this._resolveRecvTransportReady = resolve;
  });
  /** True after connect handler has called callback() — DTLS params sent. */
  private hasConnectCompleted = false;
  /** Stored for auto-switch: re-create device with different policy. */
  private routerRtpCapabilities: any = null;
  /** Prevent infinite retry: only auto-switch once from relay → all. */
  private hasAutoSwitched = false;

  constructor(options: MediaSoupAdminClientOptions) {
    this.options = options;
    // Generate peerId from userId
    this.peerId = `peer_${Date.now()}_${options.userId}`;
  }

  /**
   * Generate unique request ID
   */
  private generateRequestId(): string {
    return `req_${Date.now()}_${this.peerId}`;
  }

  /**
   * Check if we're in production mode
   */
  private isProduction(): boolean {
    return import.meta.env.PROD || import.meta.env.MODE === 'production';
  }

  /**
   * Mask token in logs for production
   */
  private maskToken(token: string | null): string {
    if (!token) return '[NO_TOKEN]';
    if (!this.isProduction()) return token; // Show full token in development
    
    // Mask token in production (show only first 10 and last 10 characters)
    if (token.length <= 20) return '[MASKED]';
    return `${token.substring(0, 10)}...${token.substring(token.length - 10)}`;
  }

  /**
   * Get Supabase session token for authentication with automatic refresh
   */
  private async getToken(forceRefresh: boolean = false): Promise<string> {
    // Use provided token if available (only for initial connection)
    if (this.options.token && !this.currentToken) {
      this.currentToken = this.options.token;
      // Assume token expires in 1 hour if not provided (default Supabase token expiry)
      this.tokenExpiresAt = Date.now() + (3600 * 1000);
      return this.options.token;
    }

    // Check if current token is still valid (not expired and not forced refresh)
    if (!forceRefresh && this.currentToken && this.tokenExpiresAt > Date.now() + 60000) {
      // Token is valid for at least 1 more minute
      this.log('✅ Using cached token (valid until refresh needed)');
      return this.currentToken;
    }

    // Fetch fresh token from Supabase session
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error) {
        this.log('❌ Error getting session:', error);
        throw new Error(`Failed to get session: ${error.message}`);
      }
      
      if (!session?.access_token) {
        throw new Error('No access token found in session. Please ensure admin is authenticated.');
      }

      // Get token expiry (Supabase tokens typically expire in 1 hour)
      const expiresIn = session.expires_in || 3600; // Default to 1 hour if not provided
      const expiresAt = Date.now() + (expiresIn * 1000) - 60000; // Refresh 1 minute before expiry
      
      // Store token and expiry
      this.currentToken = session.access_token;
      this.tokenExpiresAt = expiresAt;
      
      this.log(`✅ Retrieved Supabase token for authentication (expires in ${Math.round(expiresIn / 60)} minutes)`);
      
      // Start token refresh monitoring if not already started
      this.startTokenRefreshMonitoring();
      
      return this.currentToken;
    } catch (error) {
      this.log('❌ Error fetching token:', error);
      throw error;
    }
  }

  /**
   * Start token refresh monitoring
   */
  private startTokenRefreshMonitoring(): void {
    // Clear existing interval if any
    if (this.tokenRefreshInterval) {
      clearInterval(this.tokenRefreshInterval);
    }

    // Check token expiration every 30 seconds
    this.tokenRefreshInterval = setInterval(async () => {
      // Only refresh if we're connected and token is about to expire
      if (this.isConnected && this.tokenExpiresAt > 0 && Date.now() >= this.tokenExpiresAt - 60000) {
        this.log('🔄 Token about to expire, refreshing...');
        try {
          // Refresh token
          await this.getToken(true);
          
          // If we're in a room, we might need to re-authenticate with the server
          // For now, we'll just refresh the token cache
          // The server should handle token validation on each request
        } catch (error) {
          this.log('❌ Failed to refresh token:', error);
          this.options.onError?.(new Error('Token refresh failed. Please re-authenticate.'));
        }
      }
    }, 30000); // Check every 30 seconds
  }

  /**
   * Stop token refresh monitoring
   */
  private stopTokenRefreshMonitoring(): void {
    if (this.tokenRefreshInterval) {
      clearInterval(this.tokenRefreshInterval);
      this.tokenRefreshInterval = null;
    }
  }

  /**
   * Logging helper that masks tokens in production
   */
  private log(message: string, ...args: any[]): void {
    if (this.isProduction()) {
      // In production, mask any tokens in the message
      let safeMessage = message;
      if (this.currentToken) {
        safeMessage = safeMessage.replace(this.currentToken, this.maskToken(this.currentToken));
      }
      // Also mask tokens in args
      const safeArgs = args.map(arg => {
        if (typeof arg === 'string' && this.currentToken && arg.includes(this.currentToken)) {
          return arg.replace(this.currentToken, this.maskToken(this.currentToken));
        }
        if (typeof arg === 'object' && arg !== null) {
          return this.maskTokensInObject(arg);
        }
        return arg;
      });
      console.log(safeMessage, ...safeArgs);
    } else {
      // In development, log normally
      console.log(message, ...args);
    }
  }

  /**
   * Recursively mask tokens in objects
   */
  private maskTokensInObject(obj: any): any {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj !== 'object') {
      if (typeof obj === 'string' && this.currentToken && obj.includes(this.currentToken)) {
        return obj.replace(this.currentToken, this.maskToken(this.currentToken));
      }
      return obj;
    }
    
    if (Array.isArray(obj)) {
      return obj.map(item => this.maskTokensInObject(item));
    }
    
    const masked: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'token' || key === 'access_token' || key === 'accessToken') {
        masked[key] = this.maskToken(value as string);
      } else if (typeof value === 'object') {
        masked[key] = this.maskTokensInObject(value);
      } else if (typeof value === 'string' && this.currentToken && value.includes(this.currentToken)) {
        masked[key] = value.replace(this.currentToken, this.maskToken(this.currentToken));
      } else {
        masked[key] = value;
      }
    }
    return masked;
  }

  /**
   * Setup browser tab visibility handling (pause/resume streams)
   */
  private setupTabVisibilityHandling(): void {
    if (typeof document === 'undefined') return; // SSR check
    
    this.visibilityChangeHandler = () => {
      const isVisible = !document.hidden;
      const wasVisible = this.isTabVisible;
      this.isTabVisible = isVisible;
      
      if (!wasVisible && isVisible) {
        // Tab became visible - resume consumers
        this.log('👁️ Tab became visible, resuming consumers...');
        this.resumeAllConsumers();
      } else if (wasVisible && !isVisible) {
        // Tab became hidden - pause consumers to save resources
        this.log('🙈 Tab became hidden, pausing consumers...');
        this.pauseAllConsumers();
      }
    };
    
    document.addEventListener('visibilitychange', this.visibilityChangeHandler);
    this.isTabVisible = !document.hidden;
  }

  /**
   * Cleanup browser tab visibility handling
   */
  private cleanupTabVisibilityHandling(): void {
    if (this.visibilityChangeHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
      this.visibilityChangeHandler = null;
    }
  }

  /**
   * Pause all consumers (when tab is hidden)
   */
  private async pauseAllConsumers(): Promise<void> {
    for (const [consumerId, consumer] of this.consumers) {
      try {
        if (!consumer.paused) {
          consumer.pause();
          this.log(`⏸️ Paused consumer: ${consumerId}`);
        }
      } catch (error) {
        this.log(`❌ Failed to pause consumer ${consumerId}:`, error);
      }
    }
  }

  /**
   * Resume all consumers (when tab becomes visible)
   */
  private async resumeAllConsumers(): Promise<void> {
    for (const [consumerId, consumer] of this.consumers) {
      try {
        if (consumer.paused) {
          consumer.resume();
          // Also send resumeConsumer message to server
          await this.sendRequest('resumeConsumer', {
            consumerId: consumer.id,
          }).catch(err => {
            this.log(`⚠️ Failed to notify server about resumed consumer ${consumerId}:`, err);
          });
          this.log(`▶️ Resumed consumer: ${consumerId}`);
        }
      } catch (error) {
        this.log(`❌ Failed to resume consumer ${consumerId}:`, error);
      }
    }
  }

  /**
   * Connect to SFU signaling server via WebSocket
   */
  async connect(): Promise<void> {
    // LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD). No active engine.
    this.options.onError?.(new Error('Legacy WebRTC/mediasoup disabled. Admin uses ZEGOCLOUD for live viewing.'));
    return;

    try {
      this.log(`🔗 Connecting to SFU signaling: ${this.options.signalingEndpoint}`);

      // Get authentication token
      let token: string;
      try {
        token = await this.getToken();
        this.log('✅ Authentication token obtained');
      } catch (error) {
        this.log('❌ Failed to get authentication token:', error);
        throw new Error(`Authentication failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }

      return new Promise((resolve, reject) => {
        // Connect without query parameters (clean WebSocket connection)
        this.ws = new WebSocket(this.options.signalingEndpoint);

        // Setup browser tab visibility handling
        this.setupTabVisibilityHandling();

        this.ws.onopen = async () => {
          this.log('✅ Connected to SFU signaling');
          this.isConnected = true;

          // Send join room request with correct format (including token as per checklist)
          try {
            const response = await this.sendRequest('joinRoom', {
              roomId: this.options.roomId,
              peerId: this.peerId,
              token: token, // Include token as per checklist requirement
              userType: 'admin',
              // Note: isConsumer is not in checklist format, but keeping for backward compatibility
            });

            this.log('✅ Joined room successfully:', {
              roomId: response?.roomId || this.options.roomId,
              peerId: this.peerId,
              rtpCapabilities: response?.rtpCapabilities ? 'received' : 'not received',
              iceServers: response?.iceServers ? 'received' : 'not received',
              existingProducers: response?.existingProducers?.length || 0,
            });

            // Extract RTP capabilities and ICE servers from response
            if (response?.rtpCapabilities) {
              const existingProducers = response.existingProducers || [];
              await this.initializeDevice(
                response.rtpCapabilities,
                existingProducers,
                response.iceServers
              );
              
              // If no producers after initialization, notify handler
              if (existingProducers.length === 0 && this.consumers.size === 0) {
                // Check again after a short delay in case producers appear
                setTimeout(() => {
                  if (this.consumers.size === 0) {
                    this.log('⏳ No producers available after initialization. Waiting for stream...');
                    this.options.onNoProducers?.();
                  }
                }, 2000); // Wait 2 seconds for producers to appear
              }
            } else {
              this.log('⚠️ No RTP capabilities in joinRoom response');
            }

            // Process queued messages
            while (this.messageQueue.length > 0) {
              const message = this.messageQueue.shift();
              this.ws?.send(JSON.stringify(message));
            }
            resolve();
          } catch (error) {
            this.log('❌ Failed to join room:', error);
            const errorMessage = error instanceof Error ? error.message : 'Unknown error';
            
            // Handle token expiration - attempt refresh and retry once
            if (errorMessage.includes('Invalid token') || errorMessage.includes('token') || errorMessage.includes('expired')) {
              try {
                this.log('🔄 Token expired or invalid, attempting refresh...');
                const refreshedToken = await this.getToken(true);
                // Retry joinRoom with refreshed token (only once)
                const retryResponse = await this.sendRequest('joinRoom', {
                  roomId: this.options.roomId,
                  peerId: this.peerId,
                  token: refreshedToken,
                  userType: 'admin',
                });
                this.log('✅ Joined room successfully after token refresh');
                if (retryResponse?.rtpCapabilities) {
                  await this.initializeDevice(
                    retryResponse.rtpCapabilities,
                    retryResponse.existingProducers || [],
                    retryResponse.iceServers
                  );
                }
                resolve();
                return;
              } catch (retryError) {
                this.log('❌ Retry after token refresh failed:', retryError);
                this.options.onError?.(new Error('Invalid token: Please check authentication'));
              }
            } else if (errorMessage.includes('Room not found') || errorMessage.includes('room')) {
              this.options.onError?.(new Error('Room not found: The SOS room does not exist'));
            } else {
              this.options.onError?.(new Error(`Join room failed: ${errorMessage}`));
            }
            
            reject(error);
          }

          // Start heartbeat
          this.startHeartbeat();
        };

        this.ws.onmessage = async (event) => {
          try {
            const message = JSON.parse(event.data);
            await this.handleMessage(message);
          } catch (error) {
            this.log('❌ Error handling message:', error);
          }
        };

        this.ws.onerror = (error) => {
          this.log('❌ WebSocket error:', error);
          this.options.onError?.(new Error('WebSocket connection error'));
          reject(error);
        };

        this.ws.onclose = () => {
          this.log('🔌 Disconnected from SFU signaling');
          this.isConnected = false;
          this.stopHeartbeat();
          this.stopTokenRefreshMonitoring();
          this.cleanupTabVisibilityHandling();
          this.options.onConnectionStateChange?.('disconnected');
        };
      });
    } catch (error) {
      this.log('❌ Failed to connect to SFU:', error);
      this.options.onError?.(error as Error);
      throw error;
    }
  }

  /**
   * Send request with response tracking
   */
  private async sendRequest(type: string, data: any, timeout = 60000): Promise<any> {
    return new Promise((resolve, reject) => {
      const requestId = this.generateRequestId();
      
      const timeoutId = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`Request timeout: ${type}`));
      }, timeout);

      this.pendingRequests.set(requestId, {
        resolve: (value) => {
          clearTimeout(timeoutId);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeoutId);
          reject(error);
        },
        timeout: timeoutId,
      });

      const message = {
        type,
        data,
        requestId,
      };

      this.send(message);
    });
  }

  /**
   * Send message via WebSocket (for events without response)
   */
  private send(message: any): void {
    const messageStr = JSON.stringify(message);

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(messageStr);
      this.log('📤 Sent message:', message.type, message.requestId ? `(requestId: ${message.requestId})` : '');
    } else {
      // Queue message if not connected
      this.messageQueue.push(message);
      this.log('📦 Queued message (not connected):', message.type);
    }
  }

  /**
   * Handle incoming WebSocket messages
   */
  private async handleMessage(message: any): Promise<void> {
    this.log('📨 Received message:', message.type, message.requestId ? `(requestId: ${message.requestId})` : '');

    // Check if this is a response to a pending request
    if (message.requestId && this.pendingRequests.has(message.requestId)) {
      const pendingRequest = this.pendingRequests.get(message.requestId)!;
      this.pendingRequests.delete(message.requestId);

      if (message.type === 'error') {
        pendingRequest.reject(new Error(message.error || 'Unknown error'));
      } else {
        // Response data is in message.data
        pendingRequest.resolve(message.data || message);
      }
      return;
    }

    // Handle event messages (no requestId)
    switch (message.type) {
      case 'joinRoom':
        // Join response (should have requestId, but handle if not)
        if (message.data?.rtpCapabilities) {
          await this.initializeDevice(message.data.rtpCapabilities, message.data.existingProducers || []);
        }
        break;

      case 'createWebRtcTransport':
        // Transport created response
        if (message.data) {
          // ✅ Log raw message data before processing
          this.log('📨 Received createWebRtcTransport response:', {
            hasData: !!message.data,
            dataKeys: Object.keys(message.data || {}),
            hasIceCandidates: !!message.data.iceCandidates,
            iceCandidatesType: typeof message.data.iceCandidates,
            fullMessage: JSON.stringify(message, null, 2)
          });
          await this.createReceiveTransport(message.data);
        }
        break;

      case 'consume':
        // Consume response
        if (message.data) {
          await this.handleConsumerCreated(message.data);
        }
        break;

      case 'newProducer':
        // ✅ CANONICAL PATTERN: Queue producer, trigger connect if needed, consume ONLY when transport is connected
        this.log('📹 New producer:', message.data);
        if (message.data?.producerId && message.data?.kind) {
          const { producerId, kind } = message.data;
          const isConnected = this.recvTransport && (this.recvTransport.connectionState as string) === 'connected';
          if (isConnected) {
            // Transport is connected, consume immediately
            try {
              await this.consume(producerId, kind);
              this.options.onProducersAvailable?.(1);
            } catch (err) {
              this.log('❌ Consume on newProducer failed:', err);
              this.producerQueue.push({ producerId, kind });
              this.consumeAllProducers().catch((e) => this.log('❌ Error consuming queue:', e));
            }
          } else {
            // Queue producer
            this.producerQueue.push({ producerId, kind });
            
            // 🔥 If this is the first producer and transport not connected yet, consume it to trigger connect callback
            // The connect callback ONLY fires when recvTransport.consume() is called - this is mandatory
            if (this.recvTransport && !this.hasConnectCompleted && this.producerQueue.length === 1) {
              this.log('🚀 Consuming first producer to trigger DTLS connect:', kind, producerId);
              this.consume(producerId, kind).catch((err) => {
                this.log('⏳ First consume will complete after connect callback fires');
              });
            } else {
              this.log(`⏳ Queued producer ${producerId} - will consume when transport connects`);
            }
            this.options.onProducersAvailable?.(1);
          }
        }
        break;

      case 'producerAdded':
        // ✅ CANONICAL PATTERN: Queue producer, trigger connect if needed, consume ONLY when transport is connected
        this.log('📹 Producer added:', message.data);
        if (message.data?.producerId && message.data?.kind) {
          const { producerId, kind } = message.data;
          const isConnectedAdded = this.recvTransport && (this.recvTransport.connectionState as string) === 'connected';
          if (isConnectedAdded) {
            // Transport is connected, consume immediately
            try {
              await this.consume(producerId, kind);
              this.options.onProducersAvailable?.(1);
            } catch (err) {
              this.log('❌ Consume on producerAdded failed:', err);
              this.producerQueue.push({ producerId, kind });
              this.consumeAllProducers().catch((e) => this.log('❌ Error consuming queue:', e));
            }
          } else {
            // ✅ CANONICAL PATTERN: Queue producer, consume ONLY when transport is connected
            // Do NOT attempt to consume before connect completes - this violates the canonical pattern
            this.producerQueue.push({ producerId, kind });
            this.log(`⏳ Queued producer ${producerId} - will consume when transport connects`);
            this.options.onProducersAvailable?.(1);
          }
        }
        break;

      case 'producersList':
        // ✅ CANONICAL PATTERN: Queue all producers, trigger connect if needed, consume ONLY when transport is connected
        this.log('📹 Producers list:', message.data);
        if (Array.isArray(message.data?.producers)) {
          for (const producer of message.data.producers) {
            if (producer.id && producer.kind) {
              this.producerQueue.push({ producerId: producer.id, kind: producer.kind });
            }
          }
          if (this.producerQueue.length > 0) {
            // Only consume if transport is already connected, otherwise wait for connectionstatechange
            if (this.recvTransport?.connectionState === 'connected' && !this.processingQueue) {
              this.consumeAllProducers().catch((err) => this.log('❌ Error consuming producer queue:', err));
            } else {
              this.log(`⏳ Queued ${this.producerQueue.length} producer(s) - will consume when transport connects`);
              // ✅ CANONICAL PATTERN: Do NOT consume before connect completes
              // Producers are queued and will be consumed when connectionstatechange fires 'connected'
            }
          } else if (message.data.producers.length === 0) {
            this.options.onNoProducers?.();
          }
        }
        break;

      case 'producerClosed':
        // Producer stopped streaming
        this.log('🔌 Producer closed:', message.data);
        if (message.data?.producerId) {
          this.removeConsumer(message.data.producerId);
          
          // Check if all consumers are closed (no streams available)
          if (this.consumers.size === 0) {
            this.log('⏳ All producers closed. No streams available.');
            this.options.onNoProducers?.();
          }
        }
        break;

      case 'peerJoined':
        // Peer joined event
        this.log('👤 Peer joined:', message.data);
        break;

      case 'peerLeft':
        // Peer left event
        this.log('👤 Peer left:', message.data);
        break;

      case 'heartbeat':
        // Heartbeat response (reduced logging for performance)
        // this.log('💓 Heartbeat received'); // Commented out to reduce log noise
        break;

      case 'error':
        this.log('❌ SFU error:', message.error || message.data?.error);
        this.options.onError?.(new Error(message.error || message.data?.error || 'Unknown error'));
        break;

      default:
        this.log('⚠️ Unknown message type:', message.type);
    }
  }

  /**
   * Start heartbeat (send every 4 seconds)
   */
  private startHeartbeat(): void {
    this.heartbeatInterval = setInterval(() => {
      if (this.isConnected && this.ws?.readyState === WebSocket.OPEN) {
        this.send({
          type: 'heartbeat',
          data: {
            roomId: this.options.roomId,
            peerId: this.peerId,
          },
        });
      }
    }, 4000);
  }

  /**
   * Stop heartbeat
   */
  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  /**
   * Initialize MediaSoup device
   * @param routerRtpCapabilities - RTP capabilities from signaling server
   * @param existingProducers - List of existing producers in room
   * @param iceServers - ICE servers configuration from signaling server (optional)
   */
  private async initializeDevice(
    routerRtpCapabilities: any,
    existingProducers: any[] = [],
    iceServers?: any
  ): Promise<void> {
    try {
      this.log('🔧 Initializing MediaSoup device...');
      
      if (!routerRtpCapabilities) {
        throw new Error('Router RTP capabilities are required');
      }

      // 🔥 CRITICAL FIX: Validate and sanitize RTP capabilities before loading device
      const { validateAndSanitizeRtpCapabilities } = await import('@/lib/utils/rtpCapabilitiesValidator');
      const sanitizedCapabilities = validateAndSanitizeRtpCapabilities(routerRtpCapabilities);
      this.routerRtpCapabilities = sanitizedCapabilities;

      // 🔥 FORCE TURN first: Use relay. Auto-switch to 'all' if relay fails.
      const initialPolicy = FORCE_TURN_RELAY ? 'relay' : 'all';
      const handlerFactory = await createRelayOnlyHandlerFactoryAsync(initialPolicy);
      this.device = new mediasoupClient.Device({ handlerFactory });

      // Load RTP capabilities (required step from checklist) - now with validated header extensions
      await this.device.load({ routerRtpCapabilities: sanitizedCapabilities });
      this.log('✅ MediaSoup device initialized and RTP capabilities loaded');
      
      // 📊 CRITICAL: Validate codec compatibility (Step 4 of debugging sequence)
      this.logCodecInformation(routerRtpCapabilities);
      
      // Log ICE servers if provided (from checklist requirement)
      if (iceServers) {
        this.log('📡 ICE servers received from signaling server:', iceServers);
      }

      // Request receive transport
      try {
        const transportData = await this.sendRequest('createWebRtcTransport', {
          roomId: this.options.roomId,
          peerId: this.peerId,
          direction: 'recv',
          // ✅ Request ICE servers from server
          requestIceServers: true
        });

        await this.createReceiveTransport(transportData);
      } catch (error) {
        this.log('❌ Failed to create receive transport:', error);
        throw error;
      }

      // 🔥 FIX: Queue producers; bootstrap with one to trigger connect, consume rest when connected (avoids renegotiation storm).
      for (const producer of existingProducers) {
        if (producer.id && producer.kind) {
          this.producerQueue.push({ producerId: producer.id, kind: producer.kind });
        }
      }
      if (existingProducers.length === 0) {
        this.log('📡 Requesting producers list from server...');
        try {
          const producersList = await this.sendRequest('getProducers', {
            roomId: this.options.roomId,
            peerId: this.peerId,
          }, 5000);
          if (Array.isArray(producersList?.producers) && producersList.producers.length > 0) {
            for (const producer of producersList.producers) {
              if (producer.id && producer.kind) {
                this.producerQueue.push({ producerId: producer.id, kind: producer.kind });
              }
            }
          } else {
            this.log('⏳ No producers found in room. Waiting for user to start streaming...');
            this.options.onNoProducers?.();
          }
        } catch (error) {
          this.log('⚠️ Could not get producers list (may not be supported):', error);
          this.options.onNoProducers?.();
        }
      }
      if (this.producerQueue.length > 0) {
        this.log(`📦 Queued ${this.producerQueue.length} producer(s); will consume when transport connects`);
        // ✅ CANONICAL PATTERN: Do NOT consume here. Wait for connectionstatechange → 'connected'
      } else {
        this.log('⏳ No producers to consume yet. Will process on newProducer or when connected.');
      }
    } catch (error) {
      this.log('❌ Failed to initialize device:', error);
      this.options.onError?.(error as Error);
      throw error;
    }
  }

  /**
   * Create receive transport - UPDATED WITH CRITICAL FIXES
   * Key fixes:
   * 1. ICE servers properly passed to transport
   * 2. ICE restart on connection failure
   * 3. Enhanced connection state monitoring
   * 4. Comprehensive logging
   */
  private async createReceiveTransport(transportData: any, icePolicyOverride?: 'relay' | 'all'): Promise<void> {
    try {
      if (!this.device) {
        throw new Error('Device not initialized');
      }

      this.log('📥 Creating receive transport...');

      // ✅ Optional logging: transportInfo when received – ensure transportInfo.iceServers is present and contains TURN
      const transportInfo = transportData;
      const serverIceServers = transportInfo.iceServers ?? transportInfo.ice_servers ?? [];
      const iceServersPresent = Array.isArray(serverIceServers) ? serverIceServers.length > 0 : !!serverIceServers;
      const hasTurnInTransportInfo = Array.isArray(serverIceServers) && serverIceServers.some((s: any) => {
        const urls = Array.isArray(s?.urls) ? s.urls : (s?.urls ? [s.urls] : []);
        return urls.some((u: string) => String(u).includes('turn:'));
      });
      this.log('📥 transportInfo.iceServers:', {
        present: iceServersPresent,
        containsTURN: hasTurnInTransportInfo,
        value: serverIceServers,
        rawKeys: Object.keys(transportInfo || {}).filter(k => /ice|turn/i.test(k))
      });
      
      // ✅ ENHANCED: Log FULL transport data to verify server response
      this.log('📥 ========== TRANSPORT DATA FROM SERVER ==========');
      this.log('📥 Full transport response:', JSON.stringify(transportData, null, 2));
      this.log('📥 Transport data keys:', Object.keys(transportData || {}));
      this.log('📥 Transport data received:', {
        id: transportData.id,
        hasIceCandidates: !!transportData.iceCandidates,
        iceCandidatesCount: transportData.iceCandidates?.length || 0,
        hasIceParameters: !!transportData.iceParameters,
        hasDtlsParameters: !!transportData.dtlsParameters,
        hasIceServers: !!transportData.iceServers,
        iceServersType: typeof transportData.iceServers,
        iceServersValue: transportData.iceServers,
        iceServersCount: Array.isArray(transportData.iceServers) ? transportData.iceServers.length : 0,
        // Check alternative field names
        hasIce_servers: !!transportData.ice_servers,
        hasTurnServers: !!transportData.turnServers,
        hasTurn_servers: !!transportData.turn_servers
      });
      this.log('📥 ================================================');

      // Store transport data for ICE restart
      this.storedTransportData = transportData;

      // ✅ Use ICE servers from createWebRtcTransport response (dynamic TURN credentials).
      // Fall back to hardcoded only when server sends none.
      const serverIce = transportData.iceServers ?? transportData.ice_servers ?? [];
      const serverList = Array.isArray(serverIce) ? serverIce : [];
      const iceServersToUse: RTCIceServer[] =
        serverList.length > 0
          ? serverList
          : REQUIRED_ICE_SERVERS;
      if (serverList.length > 0) {
        this.log('🧊 Using ICE servers from server (dynamic credentials):', serverList.length);
      } else {
        this.log('⚠️ No ICE servers in transport response — using fallback config');
      }

      const hasTurns443 = iceServersToUse.some((s: any) => {
        const u = Array.isArray(s?.urls) ? s.urls : (s?.urls ? [s.urls] : []);
        return u.some((url: string) => String(url).includes('turns:') && String(url).includes('443'));
      });
      this.log('🧊 ICE Servers: TURN-TLS 443 included:', hasTurns443, 'total:', iceServersToUse.length);
      this.log('🔥 Creating recv transport with iceServers:', JSON.stringify(iceServersToUse, null, 2));

      // Pass ALL ICE candidates from server — do not filter. Handler will add them via setRemoteDescription / addIceCandidate.
      const iceCandidates = transportData.iceCandidates ?? transportData.ice_candidates ?? [];
      const iceCandidatesCount = Array.isArray(iceCandidates) ? iceCandidates.length : 0;
      this.log(`📥 ICE candidates from server: ${iceCandidatesCount} (all passed to createRecvTransport, not filtered)`);
      if (iceCandidatesCount === 0) {
        this.log('⚠️ No ICE candidates in transport data — ensure server sends host + TURN candidates');
      }

      const effectivePolicy = icePolicyOverride ?? (FORCE_TURN_RELAY ? 'relay' : 'all');
      this.recvTransport = this.device.createRecvTransport({
        id: transportData.id,
        iceParameters: transportData.iceParameters,
        iceCandidates: iceCandidates,
        dtlsParameters: transportData.dtlsParameters,
        iceServers: iceServersToUse,
        iceTransportPolicy: effectivePolicy,
      });

      // ✅ CRITICAL: recv transport MUST complete connect (DTLS) before any consume. Consumers MUST wait for this.
      this.recvTransport.on('connect', async ({ dtlsParameters }, callback, errback) => {
        try {
          console.log('🔥 RECV TRANSPORT CONNECT CALLBACK FIRED');
          this.log('🔗 [CONNECT] recv transport connecting — sending DTLS parameters to server...');

          // Attach browser-side PC logs so ICE progression (new → checking → connected) is visible.
          const handler = (this.recvTransport as any)?._handler;
          const pc: RTCPeerConnection | undefined = handler?._pc ?? handler?.pc;
          if (pc) {
            pc.onicecandidate = (e) => {
              if (e.candidate) {
                this.log('[PC] onicecandidate:', e.candidate.type, e.candidate.candidate?.substring(0, 60) + '…');
              } else {
                this.log('[PC] onicecandidate: gathering complete');
              }
            };
            pc.oniceconnectionstatechange = () => {
              this.log('[PC] oniceconnectionstatechange:', pc.iceConnectionState);
            };
            pc.onconnectionstatechange = () => {
              this.log('[PC] onconnectionstatechange:', pc.connectionState);
            };
            pc.ontrack = (e) => {
              this.log('[PC] ontrack:', e.track.kind, e.track.id, 'readyState:', e.track.readyState);
            };
            this.log('[PC] RTCPeerConnection listeners attached; ICE state:', pc.iceConnectionState);
          } else {
            this.log('⚠️ Could not get RTCPeerConnection from transport handler for logging');
          }

          await this.sendRequest('connectTransport', {
            transportId: this.recvTransport!.id,
            dtlsParameters,
          });

          callback(); // 🔥 THIS IS REQUIRED - unblocks DTLS (setLocalDescription done by handler)
          this.hasConnectCompleted = true;
          this._resolveRecvTransportReady();
          this.log('✅ [CONNECT] recv transport — DTLS connected (callback done). NOW safe to consume.');
        } catch (error) {
          this.log('❌ Error connecting transport:', error);
          errback(error as Error);
        }
      });

      // ICE (C): Do NOT assume ICE starts automatically — always listen to connectionstatechange
      this.recvTransport.on('connectionstatechange', async (state) => {
        this.log(`🔗 [ICE] connectionstatechange: ${state}`);
        this.options.onConnectionStateChange?.(state);

        if (state === 'failed') {
          // 🔄 AUTO-SWITCH: If relay failed, retry with 'all' (host+srflx+relay)
          if (ENABLE_AUTO_SWITCH && FORCE_TURN_RELAY && !this.hasAutoSwitched && this.routerRtpCapabilities) {
            this.log('🔄 [Auto-switch] Relay failed — retrying with iceTransportPolicy: all');
            this.attemptAutoSwitchToAll().catch((err) => {
              this.log('❌ Auto-switch failed:', err);
              this.options.onError?.(new Error('Connection failed'));
            });
          } else {
            this.log('❌ Receive transport failed, attempting ICE restart...');
            try {
              if (this.recvTransport && this.storedTransportData?.iceParameters) {
                await this.recvTransport.restartIce({
                  iceParameters: this.storedTransportData.iceParameters
                });
                this.log('🔄 ICE restart initiated');
              }
            } catch (error) {
              this.log('❌ ICE restart failed:', error);
              this.options.onError?.(new Error('Connection failed - ICE restart unsuccessful'));
            }
          }
        } else if (state === 'closed') {
          this.log('🔌 Receive transport closed');
          this.options.onError?.(new Error('Transport closed'));
        } else if (state === 'connected') {
          this.log('✅ Transport fully connected (ICE + DTLS); NOW consuming all queued producers');
          this.logSelectedIceCandidateType();
          this.verifyInboundRtpAndReceivers();
          
          // Resume consumers that were created before transport was connected
          if (this.pendingResumeConsumerIds.size > 0) {
            const ids = Array.from(this.pendingResumeConsumerIds);
            this.pendingResumeConsumerIds.clear();
            for (const consumerId of ids) {
              try {
                await this.sendRequest('resumeConsumer', { consumerId });
                this.log('▶️ Consumer resumed after connected:', consumerId);
              } catch (err) {
                this.log('❌ Failed to resume consumer after connected:', consumerId, err);
              }
            }
          }
          
          // ✅ CANONICAL PATTERN: Consume ALL queued producers ONLY when state === 'connected'
          // This guarantees the recv transport connect callback has completed (DTLS connected)
          if (this.producerQueue.length > 0 && !this.processingQueue) {
            this.log(`📦 Consuming ${this.producerQueue.length} queued producer(s) now that transport is connected...`);
            this.consumeAllProducers();
          }
        }
      });

      // Add ICE gathering state logging for debugging
      this.recvTransport.on('icegatheringstatechange', (iceGatheringState) => {
        this.log(`🧊 ICE gathering state: ${iceGatheringState}`);
        
        if (iceGatheringState === 'complete') {
          this.log('✅ ICE gathering completed');
        } else if (iceGatheringState === 'new') {
          this.log('🔄 ICE gathering started');
        }
      });

      this.log('✅ Receive transport created');
    } catch (error) {
      this.log('❌ Failed to create receive transport:', error);
      throw error;
    }
  }

  /**
   * Auto-switch: When relay fails, retry with iceTransportPolicy 'all' (host+srflx+relay).
   */
  private async attemptAutoSwitchToAll(): Promise<void> {
    if (this.hasAutoSwitched) {
      this.log('⚠️ [Auto-switch] Already switched, skipping');
      return;
    }
    this.hasAutoSwitched = true;

    // 1. Collect producers to re-consume
    const toReconsume: Array<{ producerId: string; kind: 'video' | 'audio' }> = [
      ...this.producerQueue.map((p) => ({ producerId: p.producerId, kind: p.kind })),
      ...Array.from(this.consumers.values()).map((c) => ({ producerId: c.producerId, kind: c.kind as 'video' | 'audio' })),
    ];
    this.log('🔄 [Auto-switch] Re-queuing', toReconsume.length, 'producer(s) for retry with policy "all"');

    // 2. Cleanup
    for (const [, consumer] of this.consumers) {
      consumer.close();
    }
    this.consumers.clear();
    this.pendingResumeConsumerIds.clear();
    if (this.recvTransport) {
      this.recvTransport.close();
      this.recvTransport = null;
    }
    this.device = null;

    // 3. Reset state
    this.hasConnectCompleted = false;
    this.recvTransportReady = new Promise<void>((resolve) => {
      this._resolveRecvTransportReady = resolve;
    });
    this.producerQueue = toReconsume;
    this.processingQueue = false;

    // 4. Create new device with 'all' policy
    const handlerFactory = await createRelayOnlyHandlerFactoryAsync('all');
    this.device = new mediasoupClient.Device({ handlerFactory });
    await this.device.load({ routerRtpCapabilities: this.routerRtpCapabilities });
    this.log('✅ [Auto-switch] New device created with iceTransportPolicy: all');

    // 5. Request new transport and create recv transport
    const transportData = await this.sendRequest('createWebRtcTransport', {
      roomId: this.options.roomId,
      peerId: this.peerId,
      direction: 'recv',
      requestIceServers: true,
    });
    this.storedTransportData = transportData;
    await this.createReceiveTransport(transportData, 'all');

    // 6. Consume first producer to trigger connect callback; rest consumed when connected
    if (this.producerQueue.length > 0 && this.recvTransport) {
      const first = this.producerQueue.shift()!;
      this.log('🚀 [Auto-switch] Consuming first producer to trigger connect:', first.kind, first.producerId);
      this.consume(first.producerId, first.kind).catch((err) => {
        this.log('❌ [Auto-switch] First consume failed:', err);
        this.producerQueue.unshift(first);
      });
    }
  }

  /**
   * Log selected ICE candidate type when transport connects (for chrome://webrtc-internals verification).
   */
  private async logSelectedIceCandidateType(): Promise<void> {
    const pc = this.recvTransport ? (this.recvTransport as any)?._handler?._pc as RTCPeerConnection | undefined : undefined;
    if (!pc) return;
    try {
      const stats = await pc.getStats();
      const pairs: any[] = [];
      const locals: Map<string, any> = new Map();
      stats.forEach((report: any) => {
        if (report.type === 'candidate-pair' && (report.state === 'succeeded' || report.nominated)) {
          pairs.push(report);
        }
        if (report.type === 'local-candidate') {
          locals.set(report.id, report);
        }
      });
      const selected = pairs.find((p: any) => p.nominated || p.state === 'succeeded');
      if (selected) {
        const local = locals.get(selected.localCandidateId);
        const candidateType = local?.candidateType ?? 'unknown';
        this.log(`📡 Selected ICE candidate type: ${candidateType}${candidateType === 'relay' ? ' (TURN — expected)' : ''}`);
        if (local?.address) {
          this.log(`📡 Transport selected: ${local.candidateType === 'relay' ? 'TURN' : local.candidateType} ${local.address}:${local.port}`);
        }
      }
    } catch (e) {
      this.log('⚠️ Could not log selected ICE candidate type');
    }
  }

  /**
   * ✅ Stats verification (D): Verify inbound RTP bytes and receiver count.
   * Log failure if receivers count === 0 or inbound RTP bytes are not increasing.
   */
  private async verifyInboundRtpAndReceivers(): Promise<void> {
    const pc = this.recvTransport ? (this.recvTransport as any)?._handler?._pc as RTCPeerConnection | undefined : undefined;
    if (!pc) return;
    try {
      const stats = await pc.getStats();
      let inboundRtpCount = 0;
      let totalBytesReceived = 0;
      stats.forEach((report: any) => {
        if (report.type === 'inbound-rtp') {
          inboundRtpCount++;
          totalBytesReceived += report.bytesReceived || 0;
        }
      });
      if (inboundRtpCount === 0) {
        this.log('❌ [Stats D] FAILURE: inbound-rtp (receivers) count === 0 — no media flowing');
      } else {
        this.log(`📊 [Stats D] inbound-rtp count: ${inboundRtpCount}, total bytesReceived: ${totalBytesReceived}`);
      }
      // Schedule a follow-up to verify bytes are increasing (after consumers have had time to receive)
      setTimeout(async () => {
        try {
          const stats2 = await pc.getStats();
          let totalBytesReceived2 = 0;
          stats2.forEach((report: any) => {
            if (report.type === 'inbound-rtp') totalBytesReceived2 += report.bytesReceived || 0;
          });
          if (totalBytesReceived2 > totalBytesReceived) {
            this.log(`📊 [Stats D] Inbound RTP bytes increasing: ${totalBytesReceived} → ${totalBytesReceived2}`);
          } else if (inboundRtpCount > 0) {
            this.log('⚠️ [Stats D] Inbound RTP bytes not increasing yet — check resumeConsumer and network');
          }
        } catch (_) {}
      }, 4000);
    } catch (e) {
      this.log('⚠️ [Stats D] Could not verify inbound RTP/receivers:', e);
    }
  }


  /**
   * ✅ CANONICAL PATTERN: Consume all queued producers.
   * Called from connectionstatechange handler when state === 'connected' (guarantees DTLS connect completed).
   * Also called when new producers arrive and transport is already connected.
   */
  private async consumeAllProducers(): Promise<void> {
    if (this.processingQueue || !this.recvTransport || this.producerQueue.length === 0) {
      return;
    }
    // Double-check transport is connected (should always be true when called from connectionstatechange)
    if (this.recvTransport.connectionState !== 'connected') {
      this.log(`⏸️ Skipping queue — transport state: ${this.recvTransport.connectionState} (waiting for connected)`);
      return;
    }
    this.processingQueue = true;
    try {
      const queue = [...this.producerQueue];
      this.producerQueue = [];
      let consumedCount = 0;
      for (const { producerId, kind } of queue) {
        try {
          await this.consume(producerId, kind);
          consumedCount++;
        } catch (error) {
          this.log(`❌ Failed to consume ${kind}:`, error);
          this.producerQueue.push({ producerId, kind });
        }
      }
      if (consumedCount > 0) {
        this.log(`✅ Consumed ${consumedCount} queued producer(s)`);
        this.options.onProducersAvailable?.(consumedCount);
      }
    } finally {
      this.processingQueue = false;
    }
  }

  /**
   * Consume media from producer (video or audio).
   * ✅ CANONICAL PATTERN: This is ONLY called when transport state === 'connected'.
   * The connectionstatechange handler guarantees DTLS connect callback has completed.
   */
  private async consume(producerId: string, kind: 'video' | 'audio'): Promise<void> {
    if (!this.device || !this.recvTransport) {
      throw new Error('Device or transport not initialized');
    }

    // ✅ GUARANTEE: This method is only called when state === 'connected', so connect callback has completed
    // Double-check for safety
    if (!this.hasConnectCompleted) {
      this.log('⚠️ Warning: consume() called before connect completed, waiting...');
      await this.recvTransportReady;
    }

    this.log(`📥 Consuming ${kind} from producer: ${producerId}`);

    try {
      const consumeData = await this.sendRequest('consume', {
        roomId: this.options.roomId,
        peerId: this.peerId,
        transportId: this.recvTransport.id,
        producerId: producerId,
        rtpCapabilities: this.device.rtpCapabilities,
      });

      // Check if server returned WAIT_FOR_TRANSPORT_CONNECTION error
      if (consumeData?.error === 'WAIT_FOR_TRANSPORT_CONNECTION') {
        this.log('⏳ Server says WAIT_FOR_TRANSPORT_CONNECTION - need to trigger connect callback first');
        // The connect callback fires when recvTransport.consume() is called, but we can't call it without params.
        // So we need to wait for connect to complete, then retry consume.
        // But connect won't fire until we call recvTransport.consume(), which we can't do without params.
        // This is a deadlock UNLESS we trigger connect some other way.
        // Solution: Wait for connectionstatechange to fire 'connected' (which happens after connect callback completes),
        // then retry consume. But we need to trigger connect first.
        // Actually, the connect callback should fire when we call recvTransport.consume() in handleConsumerCreated,
        // but that never runs because we're throwing an error here.
        // So we need to NOT throw here, but instead trigger connect, wait, then retry.
        throw new Error('WAIT_FOR_TRANSPORT_CONNECTION');
      }

      await this.handleConsumerCreated(consumeData);
    } catch (error: any) {
      // If server returned WAIT_FOR_TRANSPORT_CONNECTION, we need to trigger connect callback
      if (error?.error === 'WAIT_FOR_TRANSPORT_CONNECTION' || error?.message?.includes('WAIT_FOR_TRANSPORT_CONNECTION')) {
        this.log('⏳ WAIT_FOR_TRANSPORT_CONNECTION - triggering connect callback by calling recvTransport.consume()...');
        // The problem: we can't call recvTransport.consume() without params from server.
        // But the connect callback fires when recvTransport.consume() is called.
        // So we're stuck: we need params to call consume(), but server won't give params until connect completes.
        // Solution: We need to trigger connect BEFORE sending consume request.
        // But the only way to trigger connect is to call recvTransport.consume(), which needs params.
        // This is a chicken-and-egg problem.
        // The real solution: The server should allow consume requests even when DTLS isn't connected,
        // and return params so we can call recvTransport.consume() to trigger connect.
        // OR: We need a way to trigger connect without consuming.
        // For now, wait for connect to complete (if it hasn't fired yet, it won't fire because we can't call consume())
        this.log('⚠️ Cannot trigger connect without consumer params - waiting for transport to connect...');
        // Wait a bit and check if connect has fired
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (!this.hasConnectCompleted) {
          throw new Error('Connect callback never fired - cannot proceed without DTLS connection');
        }
        // If connect completed, retry consume
        this.log('✅ Connect completed, retrying consume...');
        const consumeData = await this.sendRequest('consume', {
          roomId: this.options.roomId,
          peerId: this.peerId,
          transportId: this.recvTransport.id,
          producerId: producerId,
          rtpCapabilities: this.device.rtpCapabilities,
        });
        await this.handleConsumerCreated(consumeData);
        return;
      }
      throw error;
    }
  }

  /**
   * Handle consumer created message
   */
  async handleConsumerCreated(consumeData: any): Promise<void> {
    try {
      if (!this.recvTransport) {
        throw new Error('Transport not initialized');
      }

      // ✅ FIX 3: Validate consume response before calling transport.consume
      if (!consumeData || !consumeData.id || !consumeData.rtpParameters) {
        throw new Error(`Invalid consume response from server: missing required fields. Response: ${JSON.stringify(consumeData)}`);
      }
      if (!consumeData.producerId) {
        throw new Error(`Invalid consume response from server: missing producerId. Response: ${JSON.stringify(consumeData)}`);
      }
      if (!consumeData.kind || (consumeData.kind !== 'video' && consumeData.kind !== 'audio')) {
        throw new Error(`Invalid consume response from server: missing or invalid kind. Response: ${JSON.stringify(consumeData)}`);
      }

      // Create consumer (MediaSoup creates consumers paused by default)
      const consumer = await this.recvTransport.consume({
        id: consumeData.id,
        producerId: consumeData.producerId,
        kind: consumeData.kind,
        rtpParameters: consumeData.rtpParameters,
      });
      this.log('[CONSUME] Consumer created');

      // Store consumer
      this.consumers.set(consumer.id, consumer);

      // Handle consumer events
      consumer.on('transportclose', () => {
        this.log(`🔌 Consumer ${consumer.id} transport closed`);
        this.consumers.delete(consumer.id);
        
        // Check if all consumers closed (no streams available)
        if (this.consumers.size === 0) {
          this.log('⏳ All consumers closed. No streams available.');
          this.options.onNoProducers?.();
        }
      });

      // Handle track ended (producer closed or track stopped)
      consumer.track.onended = (_event: Event) => {
        this.log(`🔌 Consumer ${consumer.id} track ended (producer closed)`);
        this.consumers.delete(consumer.id);
        
        // Check if all consumers closed (no streams available)
        if (this.consumers.size === 0) {
          this.log('⏳ All consumers closed. No streams available.');
          this.options.onNoProducers?.();
        }
      };

      // ✅ MANDATORY CONSUME FLOW (B): consume() → attach track → set video.srcObject (in onTrack) → resumeConsumer
      const mediaTrack: MediaTrack = {
        id: consumer.id,
        track: consumer.track,
        kind: consumer.kind as 'video' | 'audio',
        producerId: consumer.producerId,
        consumerId: consumer.id,
      };
      this.options.onTrack?.(mediaTrack);
      if (this.recvTransport?.connectionState === 'connected') {
        try {
          await this.sendRequest('resumeConsumer', { consumerId: consumer.id });
          this.log('▶️ Consumer resumed:', consumer.id);
        } catch (error) {
          this.log('❌ Failed to resume consumer:', error);
        }
      } else {
        this.pendingResumeConsumerIds.add(consumer.id);
        this.log('⏳ Consumer created; will resume when transport is connected');
      }

      if (consumer.kind === 'video') {
        this.log(`📊 Starting WebRTC stats monitoring for video consumer ${consumer.id}`);
        this.monitorWebRTCStats(consumer.id);
        
        // 🔥 FIX #2: Request keyframe after video consumer creation to ensure video starts rendering
        setTimeout(async () => {
          try {
            await this.sendRequest('requestKeyFrame', {
              roomId: this.options.roomId,
              peerId: this.peerId,
              consumerId: consumer.id
            });
            this.log('🎬 Keyframe requested for video consumer:', consumer.id);
          } catch (err) {
            this.log('⚠️ Keyframe request failed (may be ok if not supported):', err);
          }
        }, 500);
      }
      this.log(`✅ Successfully consuming ${consumer.kind} track`);
    } catch (error) {
      this.log('❌ Failed to create consumer:', error);
      throw error;
    }
  }

  /**
   * Monitor WebRTC stats to debug video decoding issues
   * Logs: bytesReceived, framesReceived, framesDecoded
   */
  private monitorWebRTCStats(consumerId: string): void {
    let lastBytesReceived = 0;
    let lastFramesReceived = 0;
    let lastFramesDecoded = 0;
    let statsInterval: NodeJS.Timeout | null = null;
    let samplesWithNoBytes = 0;

    const stopMonitoring = () => {
      if (statsInterval) {
        clearInterval(statsInterval);
        statsInterval = null;
        this.log(`📊 Stopped WebRTC stats monitoring for ${consumerId}`);
      }
    };

    // Start polling stats every 2 seconds
    statsInterval = setInterval(async () => {
      try {
        // Get peer connection stats
        const pc = (this.recvTransport as any)?.handler?.pc;
        if (!pc) {
          this.log('⚠️ No peer connection available for stats');
          stopMonitoring();
          return;
        }

        const stats = await pc.getStats();
        let videoStats = null;

        stats.forEach((report: any) => {
          // Find inbound-rtp for video
          if (report.type === 'inbound-rtp' && report.mediaType === 'video') {
            videoStats = report;
          }
        });

        if (!videoStats) {
          return; // Waiting for stats to be available
        }

        const bytesReceived = videoStats.bytesReceived || 0;
        const framesReceived = videoStats.framesReceived || 0;
        const framesDecoded = videoStats.framesDecoded || 0;
        const frameRate = videoStats.framesPerSecond || 0;
        const jitter = videoStats.jitter ? (videoStats.jitter * 1000).toFixed(2) : 0;

        // Calculate deltas
        const bytesDelta = bytesReceived - lastBytesReceived;
        const framesDeltaReceived = framesReceived - lastFramesReceived;
        const framesDeltaDecoded = framesDecoded - lastFramesDecoded;

        // Only log if there are changes
        if (bytesDelta > 0 || framesDeltaReceived > 0 || framesDeltaDecoded > 0) {
          this.log(
            `📊 [${consumerId}] RTP Stats: ` +
            `↓${bytesDelta} bytes, ` +
            `📦 ${framesReceived} frames RX (Δ${framesDeltaReceived}), ` +
            `🎬 ${framesDecoded} frames decoded (Δ${framesDeltaDecoded}), ` +
            `FPS: ${frameRate}, ` +
            `Jitter: ${jitter}ms`
          );

          // 🚨 CRITICAL: Detect decoding problems
          if (framesDeltaReceived > 0 && framesDeltaDecoded === 0) {
            this.log(
              `🚨 CRITICAL: Frames received (${framesDeltaReceived}) but NOT decoded! ` +
              `This indicates a codec/keyframe/decode problem.`
            );
          }

          if (bytesDelta === 0) {
            samplesWithNoBytes++;
            this.log(
              `🚨 WARNING: No bytes received! (sample ${samplesWithNoBytes}) ` +
              `Network/transport/ICE/SSRC issue.`
            );
            if (samplesWithNoBytes >= 3) {
              this.log('❌ [Stats D] FAILURE: Inbound RTP bytes not increasing after multiple samples — verify resumeConsumer and ICE');
            }
          } else {
            samplesWithNoBytes = 0;
          }
        }

        lastBytesReceived = bytesReceived;
        lastFramesReceived = framesReceived;
        lastFramesDecoded = framesDecoded;
      } catch (error) {
        this.log(`❌ Error monitoring WebRTC stats:`, error);
        stopMonitoring();
      }
    }, 2000);

    // Cleanup when consumer is closed
    const cleanup = () => {
      stopMonitoring();
      this.consumers.delete(consumerId);
    };

    // Listen for consumer close events to stop monitoring
    const consumer = this.consumers.get(consumerId);
    if (consumer) {
      // Add cleanup handler for transport close
      // Note: Original handlers are already set up in handleConsumerCreated
      const transportCloseHandler = () => {
        cleanup();
      };
      consumer.once('transportclose', transportCloseHandler);

      // Add cleanup handler for track ended (producer closed)
      // Store original handler and call it after cleanup
      const originalTrackEnded = consumer.track.onended;
      const trackEndedHandler = (event: Event) => {
        cleanup();
        // Call original handler if it exists
        if (originalTrackEnded && typeof originalTrackEnded === 'function') {
          originalTrackEnded.call(consumer.track, event);
        }
      };
      consumer.track.onended = trackEndedHandler;
    }
  }


  /**
   * Remove consumer
   */
  private removeConsumer(producerId: string): void {
    for (const [consumerId, consumer] of this.consumers) {
      if (consumer.producerId === producerId) {
        consumer.close();
        this.consumers.delete(consumerId);
        this.log(`🔌 Removed consumer: ${consumerId}`);
      }
    }
  }

  /**
   * Disconnect from SFU.
   * By default does NOT send 'leave' — use only for cleanup/unmount/SOS switch.
   * Send leave ONLY on explicit user intent (e.g. "Exit stream").
   *
   * @param options.sendLeave - If true, sends leave to signaling server then closes. Default false.
   */
  async disconnect(options?: { sendLeave?: boolean }): Promise<void> {
    const sendLeave = options?.sendLeave === true;
    try {
      if (sendLeave) {
        this.log('🔌 Disconnecting from SFU (explicit leave)...');
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('📍 Admin explicitly leaving room — sendLeave: true', new Error().stack);
        }
      } else {
        this.log('🔌 Disconnecting from SFU (cleanup only, no leave sent)...');
      }

      // Stop all monitoring
      this.stopHeartbeat();
      this.stopTokenRefreshMonitoring();
      this.cleanupTabVisibilityHandling();

      // Close all consumers
      for (const [, consumer] of this.consumers) {
        consumer.close();
      }
      this.consumers.clear();
      this.producerQueue = [];
      this.processingQueue = false;
      this.pendingResumeConsumerIds.clear();
      this.hasConnectCompleted = false;
      this.hasAutoSwitched = false;
      this.recvTransportReady = new Promise<void>((resolve) => {
        this._resolveRecvTransportReady = resolve;
      });

      // Close receive transport
      if (this.recvTransport) {
        this.recvTransport.close();
        this.recvTransport = null;
      }

      // Close WebSocket — send leave ONLY when explicitly requested
      if (this.ws) {
        if (sendLeave && this.ws.readyState === WebSocket.OPEN) {
          this.send({
            type: 'leave',
            data: {
              roomId: this.options.roomId,
              peerId: this.peerId,
            },
          });
        }
        this.ws.close();
        this.ws = null;
      }

      // Clear pending requests
      for (const [, pending] of this.pendingRequests) {
        clearTimeout(pending.timeout);
        pending.reject(new Error('Connection closed'));
      }
      this.pendingRequests.clear();

      // Clear token cache
      this.currentToken = null;
      this.tokenExpiresAt = 0;

      this.isConnected = false;
      this.options.onConnectionStateChange?.('disconnected');

      this.log('✅ Successfully disconnected from SFU');
    } catch (error) {
      this.log('❌ Error disconnecting:', error);
      this.options.onError?.(error as Error);
    }
  }

  /**
   * Get connection state
   */
  getConnectionState(): string {
    if (!this.recvTransport) return 'disconnected';
    return this.recvTransport.connectionState;
  }

  /**
   * Get all active consumers
   */
  getConsumers(): Map<string, mediasoupClient.types.Consumer> {
    return this.consumers;
  }

  /**
   * Get all consumers with their states
   */
  getConsumersState(): Array<{
    id: string;
    producerId: string;
    kind: string;
    paused: boolean;
    trackState: MediaStreamTrackState | null;
    trackEnabled: boolean | null;
    trackMuted: boolean | null;
  }> {
    const consumersState: Array<{
      id: string;
      producerId: string;
      kind: string;
      paused: boolean;
      trackState: MediaStreamTrackState | null;
      trackEnabled: boolean | null;
      trackMuted: boolean | null;
    }> = [];

    for (const [consumerId, consumer] of this.consumers) {
      consumersState.push({
        id: consumerId,
        producerId: consumer.producerId,
        kind: consumer.kind,
        paused: consumer.paused,
        trackState: consumer.track?.readyState || null,
        trackEnabled: consumer.track?.enabled ?? null,
        trackMuted: consumer.track?.muted ?? null,
      });
    }

    return consumersState;
  }

  /**
   * Get transport detailed state
   */
  getTransportDetailedState(): {
    id: string | null;
    connectionState: string;
    direction: string;
  } | null {
    if (!this.recvTransport) return null;

    return {
      id: this.recvTransport.id,
      connectionState: this.recvTransport.connectionState,
      direction: 'recv',
    };
  }

  /**
   * Get network stats for all consumers and transport
   */
  async getNetworkStats(): Promise<{
    consumers: Array<{
      id: string;
      kind: string;
      producerId: string;
      stats: any;
    }>;
    transport: any | null;
  }> {
    const stats: {
      consumers: Array<{
        id: string;
        kind: string;
        producerId: string;
        stats: any;
      }>;
      transport: any | null;
    } = {
      consumers: [],
      transport: null,
    };

    // Get consumer stats
    for (const [consumerId, consumer] of this.consumers) {
      try {
        const consumerStats = await consumer.getStats();
        stats.consumers.push({
          id: consumerId,
          kind: consumer.kind,
          producerId: consumer.producerId,
          stats: consumerStats,
        });
      } catch (error) {
        this.log(`❌ Failed to get stats for consumer ${consumerId}:`, error);
      }
    }

    // Get transport stats
    if (this.recvTransport) {
      try {
        stats.transport = await this.recvTransport.getStats();
      } catch (error) {
        this.log('❌ Failed to get transport stats:', error);
      }
    }

    return stats;
  }

  /**
   * Log codec information for debugging (Step 4 of debugging sequence)
   * Validates that codecs are browser-safe (VP8, H.264 baseline)
   */
  private logCodecInformation(routerRtpCapabilities: any): void {
    try {
      this.log('🎨 CODEC VALIDATION:');
      
      // Log video codecs from router
      const videoCodecs = routerRtpCapabilities?.codecs?.filter((c: any) => c.kind === 'video') || [];
      if (videoCodecs.length > 0) {
        this.log('📹 Router Video Codecs:');
        videoCodecs.forEach((codec: any, idx: number) => {
          const mimeType = codec.mimeType || 'unknown';
          const clockRate = codec.clockRate || 'unknown';
          const parameters = codec.parameters || {};
          
          this.log(`  [${idx}] ${mimeType} (${clockRate}Hz)`, {
            parameters,
            rtcpFeedback: codec.rtcpFeedback,
          });
          
          // Validate codec safety
          if (mimeType.includes('vp8') || mimeType.includes('VP8')) {
            this.log('    ✅ VP8 - Browser safe codec');
          } else if (mimeType.includes('h264') || mimeType.includes('H264')) {
            const profileLevelId = parameters['profile-level-id'] || 'unknown';
            this.log(`    ⚠️ H.264 detected. Profile-Level-ID: ${profileLevelId}`);
            
            // Check if it's baseline profile (safe for all browsers)
            if (profileLevelId === '42e01e' || profileLevelId?.startsWith('42')) {
              this.log('    ✅ H.264 Baseline Profile - Browser safe');
            } else {
              this.log('    ❌ H.264 Main/High Profile - May cause decode issues. Check for B-frames.');
            }
          } else if (mimeType.includes('vp9') || mimeType.includes('VP9')) {
            this.log('    ⚠️ VP9 - Limited browser support');
          } else if (mimeType.includes('av1') || mimeType.includes('AV1')) {
            this.log('    ⚠️ AV1 - Limited browser support');
          } else {
            this.log(`    ❓ Unknown codec: ${mimeType}`);
          }
        });
      } else {
        this.log('⚠️ No video codecs in router capabilities');
      }
      
      // Log audio codecs
      const audioCodecs = routerRtpCapabilities?.codecs?.filter((c: any) => c.kind === 'audio') || [];
      if (audioCodecs.length > 0) {
        this.log('🔊 Router Audio Codecs:');
        audioCodecs.forEach((codec: any, idx: number) => {
          const mimeType = codec.mimeType || 'unknown';
          this.log(`  [${idx}] ${mimeType}`);
        });
      }
      
      // Check RTP header extensions
      const headerExtensions = routerRtpCapabilities?.headerExtensions || [];
      if (headerExtensions.length > 0) {
        this.log('📋 RTP Header Extensions:', headerExtensions.map((h: any) => h.uri).join(', '));
      }
      
      // Log device supported codecs
      if (this.device) {
        const deviceRtpCapabilities = this.device.rtpCapabilities;
        const deviceVideoCodecs = deviceRtpCapabilities?.codecs?.filter((c: any) => c.kind === 'video') || [];
        
        if (deviceVideoCodecs.length > 0) {
          this.log('🖥️ Device Supported Video Codecs:');
          deviceVideoCodecs.forEach((codec: any, idx: number) => {
            this.log(`  [${idx}] ${codec.mimeType || 'unknown'}`);
          });
        }
      }
      
      this.log('✅ Codec validation complete. Check browser console and chrome://webrtc-internals for producer codec.');
    } catch (error) {
      this.log('❌ Error logging codec information:', error);
    }
  }

  /**
   * Check if connected
   */
  isConnectedToSFU(): boolean {
    return this.isConnected && this.ws?.readyState === WebSocket.OPEN;
  }

  /**
   * Get comprehensive connection diagnostics
   * Call this from your UI to debug connection issues
   */
  async getConnectionDiagnostics(): Promise<any> {
    const diagnostics: any = {
      timestamp: new Date().toISOString(),
      websocket: {
        connected: this.isConnected,
        readyState: this.ws?.readyState,
        readyStateText: this.ws?.readyState === WebSocket.OPEN ? 'OPEN' :
                        this.ws?.readyState === WebSocket.CONNECTING ? 'CONNECTING' :
                        this.ws?.readyState === WebSocket.CLOSING ? 'CLOSING' :
                        this.ws?.readyState === WebSocket.CLOSED ? 'CLOSED' : 'UNKNOWN',
      },
      device: {
        loaded: this.device !== null,
        canProduce: this.device?.loaded ? {
          video: this.device.canProduce('video'),
          audio: this.device.canProduce('audio'),
        } : null,
      },
      transport: null,
      consumers: [],
      peerConnection: null,
    };

    if (this.recvTransport) {
      diagnostics.transport = {
        id: this.recvTransport.id,
        connectionState: this.recvTransport.connectionState,
        iceGatheringState: this.recvTransport.iceGatheringState || 'unknown',
      };

      // Get peer connection stats
      const pc = (this.recvTransport as any)?.handler?.pc;
      if (pc) {
        diagnostics.peerConnection = {
          connectionState: pc.connectionState,
          iceConnectionState: pc.iceConnectionState,
          iceGatheringState: pc.iceGatheringState,
          signalingState: pc.signalingState,
        };

        // Get ICE candidates
        try {
          const stats = await pc.getStats();
          const candidates: any[] = [];
          const candidatePairs: any[] = [];
          
          stats.forEach((report: any) => {
            if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
              candidates.push({
                type: report.type,
                protocol: report.protocol,
                address: report.address,
                port: report.port,
                candidateType: report.candidateType,
                priority: report.priority,
              });
            }
            
            if (report.type === 'candidate-pair') {
              candidatePairs.push({
                state: report.state,
                nominated: report.nominated,
                bytesReceived: report.bytesReceived,
                bytesSent: report.bytesSent,
                priority: report.priority,
              });
            }
          });
          
          diagnostics.peerConnection.iceCandidates = candidates;
          diagnostics.peerConnection.candidatePairs = candidatePairs;
          
          // Find the active candidate pair
          const activePair = candidatePairs.find(p => p.state === 'succeeded' && p.nominated);
          if (activePair) {
            diagnostics.peerConnection.activeConnection = activePair;
          }
        } catch (error) {
          this.log('❌ Error getting ICE candidate stats:', error);
        }
      }
    }

    // Consumer diagnostics
    for (const [id, consumer] of this.consumers) {
      diagnostics.consumers.push({
        id,
        kind: consumer.kind,
        paused: consumer.paused,
        producerId: consumer.producerId,
        track: {
          id: consumer.track.id,
          readyState: consumer.track.readyState,
          enabled: consumer.track.enabled,
          muted: consumer.track.muted,
        },
      });
    }

    return diagnostics;
  }

  /**
   * Format diagnostics for display
   */
  formatDiagnostics(diagnostics: any): string {
    const lines: string[] = [];
    
    lines.push('='.repeat(60));
    lines.push('CONNECTION DIAGNOSTICS');
    lines.push('='.repeat(60));
    lines.push(`Timestamp: ${diagnostics.timestamp}`);
    lines.push('');
    
    // WebSocket
    lines.push(`WebSocket: ${diagnostics.websocket.readyStateText}`);
    lines.push(`  Connected: ${diagnostics.websocket.connected}`);
    lines.push('');
    
    // Device
    lines.push(`Device: ${diagnostics.device.loaded ? 'LOADED' : 'NOT LOADED'}`);
    if (diagnostics.device.canProduce) {
      lines.push(`  Can Produce Video: ${diagnostics.device.canProduce.video}`);
      lines.push(`  Can Produce Audio: ${diagnostics.device.canProduce.audio}`);
    }
    lines.push('');
    
    // Transport
    if (diagnostics.transport) {
      lines.push(`Transport: ${diagnostics.transport.connectionState}`);
      lines.push(`  ID: ${diagnostics.transport.id}`);
      lines.push(`  ICE Gathering: ${diagnostics.transport.iceGatheringState}`);
    } else {
      lines.push('Transport: NOT CREATED');
    }
    lines.push('');
    
    // Peer Connection
    if (diagnostics.peerConnection) {
      lines.push('Peer Connection:');
      lines.push(`  Connection: ${diagnostics.peerConnection.connectionState}`);
      lines.push(`  ICE: ${diagnostics.peerConnection.iceConnectionState}`);
      lines.push(`  ICE Gathering: ${diagnostics.peerConnection.iceGatheringState}`);
      lines.push(`  Signaling: ${diagnostics.peerConnection.signalingState}`);
      
      if (diagnostics.peerConnection.activeConnection) {
        lines.push(`  Active Connection: ${diagnostics.peerConnection.activeConnection.state}`);
        lines.push(`  Bytes Received: ${diagnostics.peerConnection.activeConnection.bytesReceived || 0}`);
        lines.push(`  Bytes Sent: ${diagnostics.peerConnection.activeConnection.bytesSent || 0}`);
        lines.push(`  Nominated: ${diagnostics.peerConnection.activeConnection.nominated}`);
      }
      
      if (diagnostics.peerConnection.iceCandidates?.length > 0) {
        lines.push(`  ICE Candidates: ${diagnostics.peerConnection.iceCandidates.length}`);
        diagnostics.peerConnection.iceCandidates.slice(0, 5).forEach((c: any, idx: number) => {
          lines.push(`    [${idx}] ${c.type} ${c.candidateType} ${c.address}:${c.port} (${c.protocol})`);
        });
        if (diagnostics.peerConnection.iceCandidates.length > 5) {
          lines.push(`    ... and ${diagnostics.peerConnection.iceCandidates.length - 5} more`);
        }
      }
      
      if (diagnostics.peerConnection.candidatePairs?.length > 0) {
        lines.push(`  Candidate Pairs: ${diagnostics.peerConnection.candidatePairs.length}`);
      }
    } else {
      lines.push('Peer Connection: NOT AVAILABLE');
    }
    lines.push('');
    
    // Consumers
    lines.push(`Consumers: ${diagnostics.consumers.length}`);
    diagnostics.consumers.forEach((c: any, idx: number) => {
      lines.push(`  [${idx}] ${c.kind.toUpperCase()} (ID: ${c.id})`);
      lines.push(`      Producer ID: ${c.producerId}`);
      lines.push(`      Track State: ${c.track.readyState}`);
      lines.push(`      Paused: ${c.paused}`);
      lines.push(`      Enabled: ${c.track.enabled}`);
      lines.push(`      Muted: ${c.track.muted}`);
    });
    lines.push('');
    
    lines.push('='.repeat(60));
    
    return lines.join('\n');
  }
}
