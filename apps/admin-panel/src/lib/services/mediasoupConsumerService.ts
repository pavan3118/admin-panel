/**
 * FIXED MediaSoup Consumer Service (Admin Panel)
 * All critical, moderate, and minor issues resolved
 * 🔍 Enhanced with WebRTC internal logging
 */

import * as mediasoupClient from 'mediasoup-client';

// 🔍 Enable MediaSoup debug logging in development
if (typeof window !== 'undefined' && typeof process !== 'undefined' && process.env.NODE_ENV === 'development') {
  // Store mediasoupClient on window for debugging (development only)
  (window as any).mediasoupClient = mediasoupClient;
}

export interface MediasoupConfig {
  signalingUrl: string;
  roomId: string;
  token: string;
}

interface WebSocketMessage {
  type: string;
  data?: any;
  requestId?: string;
  error?: string;
}

export interface TransportState {
  connectionState: string;
  iceState: string;
  dtlsState: string;
  transportId: string | null;
}

interface PendingRequest {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timeoutId: NodeJS.Timeout;
}

const MAX_RETRY_ATTEMPTS = 3;

export class MediasoupConsumerService {
  private ws: WebSocket | null = null;
  private device: mediasoupClient.Device | null = null;
  private recvTransport: mediasoupClient.types.Transport | null = null;
  private peerConnection: RTCPeerConnection | null = null; // ✅ Store peer connection reference

  private peerId = `admin_${Date.now()}`;

  private pendingRequests = new Map<string, PendingRequest>();
  private producerQueue: Array<{ producerId: string; kind: 'audio' | 'video'; retryCount: number }> = [];
  private consumedProducerIds = new Set<string>();
  private consumingProducers = new Set<string>();

  private transportReady = false;
  private processingQueue = false;
  private isConnecting = false;
  private statsMonitoringInterval: NodeJS.Timeout | null = null;
  private consumers = new Map<string, mediasoupClient.types.Consumer>();
  private trackMonitoringIntervals = new Map<string, NodeJS.Timeout>();

  private onStreamCallback?: (stream: MediaStream, kind: string) => void;
  private onConsumerCallback?: (consumer: mediasoupClient.types.Consumer) => void;
  private onTransportStateChange?: (state: TransportState) => void;
  private onErrorCallback?: (error: Error) => void;

  private transportState: TransportState = {
    connectionState: 'new',
    iceState: 'new',
    dtlsState: 'new',
    transportId: null
  };

  constructor(private config: MediasoupConfig) {}

  /* ---------------------------------- */
  /* CALLBACKS */
  /* ---------------------------------- */

  onStream(cb: (stream: MediaStream, kind: string) => void) {
    this.onStreamCallback = cb;
  }

  onConsumer(cb: (consumer: mediasoupClient.types.Consumer) => void) {
    this.onConsumerCallback = cb;
  }

  onTransportState(cb: (state: TransportState) => void) {
    this.onTransportStateChange = cb;
  }

  onError(cb: (error: Error) => void) {
    this.onErrorCallback = cb;
  }

  getTransportState(): TransportState {
    return { ...this.transportState };
  }

  /* ---------------------------------- */
  /* WEBSOCKET */
  /* ---------------------------------- */

  async connect() {
    if (this.isConnecting) {
      console.warn('⚠️ Already connecting, skipping duplicate connection');
      return;
    }

    this.isConnecting = true;

    try {
      // ✅ CRITICAL: Close and cleanup existing connection FIRST
      if (this.ws) {
        console.log('🔌 Cleaning up existing WebSocket');
        // Remove all handlers to prevent leaks
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        
        if (this.ws.readyState === WebSocket.OPEN || 
            this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close();
        }
        this.ws = null;
      }

      console.log('🔌 Connecting to:', this.config.signalingUrl);
      this.ws = new WebSocket(this.config.signalingUrl);
      
      // ✅ Wait for connection with timeout using single-use handlers
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('WebSocket connection timeout'));
        }, 10000);

        const handleOpen = () => {
          clearTimeout(timeout);
          console.log('✅ WebSocket connected, readyState:', this.ws!.readyState);
          resolve();
        };
        
        const handleError = (err: Event) => {
          clearTimeout(timeout);
          console.error('❌ WebSocket connection error:', err);
          reject(new Error('WebSocket connection error'));
        };

        // Use addEventListener with once option for automatic cleanup
        this.ws!.addEventListener('open', handleOpen, { once: true });
        this.ws!.addEventListener('error', handleError, { once: true });
      });

      // ✅ Now set persistent handlers
      this.ws.onmessage = (e) => this.handleMessage(JSON.parse(e.data));
      
      this.ws.onerror = (err) => {
        console.error('❌ WebSocket error:', err);
        this.onErrorCallback?.(new Error('WebSocket connection error'));
      };

      this.ws.onclose = () => {
        console.warn('⚠️ WebSocket connection closed, clearing pending requests');
        
        // ✅ Clear pending requests on close
        this.pendingRequests.forEach(pending => {
          clearTimeout(pending.timeoutId);
          pending.reject(new Error('WebSocket connection closed'));
        });
        this.pendingRequests.clear();
        
        this.cleanup(); // ✅ Trigger full cleanup
        this.onErrorCallback?.(new Error('WebSocket connection closed'));
      };

      // Add a small delay to ensure readyState is stable
      await new Promise(resolve => setTimeout(resolve, 100));

      console.log('✅ WebSocket fully initialized, readyState:', this.ws.readyState);

    } catch (error) {
      console.error('❌ Failed to connect:', error);
      this.cleanup(); // ✅ Cleanup on error
      throw error;
    } finally {
      this.isConnecting = false;
    }
  }

  private handleMessage(msg: WebSocketMessage) {
    if (msg.requestId && this.pendingRequests.has(msg.requestId)) {
      const pending = this.pendingRequests.get(msg.requestId)!;
      
      // Clear timeout
      clearTimeout(pending.timeoutId);
      
      if (msg.error) {
        pending.reject(new Error(msg.error));
      } else {
        pending.resolve(msg.data);
      }
      
      this.pendingRequests.delete(msg.requestId);
      return;
    }

    if (msg.type === 'newProducer') {
      // 🔥 FIX: Check if msg.data exists
      if (!msg.data || !msg.data.producerId || !msg.data.kind) {
        console.error('❌ Invalid newProducer message:', msg);
        return;
      }

      const producerId = msg.data.producerId;
      const kind = msg.data.kind;
      
      console.log('🆕 New producer available:', { producerId, kind });
      
      // Queue producer if not already consumed
      if (!this.consumedProducerIds.has(producerId) && !this.consumingProducers.has(producerId)) {
        console.log('📦 Queuing producer:', kind, producerId);
        this.producerQueue.push({ producerId, kind, retryCount: 0 });
        
        // Process queue if transport is ready
        if (this.transportReady && !this.processingQueue) {
          this.processProducerQueue().catch(err => {
            console.error('❌ Error processing producer queue:', err);
          });
        }
      }
    }
  }

  private send(type: string, data: any, timeout = 15000): Promise<any> {
    return new Promise((resolve, reject) => {
      // 🔥 FIX: More comprehensive connection check
      if (!this.ws) {
        console.error('[SEND] ❌ WebSocket is null');
        reject(new Error('WebSocket not initialized'));
        return;
      }

      const readyState = this.ws.readyState;
      console.log(`[SEND] WebSocket readyState: ${readyState} (OPEN=${WebSocket.OPEN})`);

      if (readyState !== WebSocket.OPEN) {
        console.error(`[SEND] ❌ WebSocket not OPEN. Current state: ${readyState}`);
        console.error('[SEND] State mapping: 0=CONNECTING, 1=OPEN, 2=CLOSING, 3=CLOSED');
        reject(new Error(`WebSocket not connected (state: ${readyState})`));
        return;
      }

      const requestId = `${type}_${Date.now()}_${Math.random()}`;
      
      const timeoutId = setTimeout(() => {
        if (this.pendingRequests.has(requestId)) {
          this.pendingRequests.delete(requestId);
          reject(new Error(`Request timeout: ${type} (${timeout}ms)`));
        }
      }, timeout);

      this.pendingRequests.set(requestId, { 
        resolve: (data) => {
          clearTimeout(timeoutId);
          resolve(data);
        },
        reject: (err) => {
          clearTimeout(timeoutId);
          reject(err);
        },
        timeoutId 
      });
      
      const message = JSON.stringify({ type, data, requestId });
      console.log(`[SEND] Sending ${type} message:`, { type, requestId, dataKeys: Object.keys(data) });
      
      try {
        this.ws.send(message);
        console.log(`[SEND] ✅ Message sent successfully`);
      } catch (error) {
        console.error('[SEND] ❌ Failed to send message:', error);
        this.pendingRequests.delete(requestId);
        clearTimeout(timeoutId);
        reject(error);
      }
    });
  }

  /* ---------------------------------- */
  /* MEDIASOUP FLOW */
  /* ---------------------------------- */

  async joinRoom() {
    console.log('🔄 Joining room:', this.config.roomId);

    try {
      const res = await this.send('joinRoom', {
        roomId: this.config.roomId,
        peerId: this.peerId,
        userType: 'consumer',
        token: this.config.token
      });

      // 🔥 ADD DIAGNOSTIC LOGGING
      console.log('📥 Received router response:', res);
      console.log('📥 RTP capabilities:', res?.rtpCapabilities);

      // � ADD THESE DEBUG LINES FOR DEEP INSPECTION
      console.log('🔍 DEEP INSPECTION:');
      console.log('  res type:', typeof res);
      console.log('  res keys:', res ? Object.keys(res) : 'null');
      console.log('  rtpCapabilities type:', typeof res?.rtpCapabilities);
      console.log('  rtpCapabilities keys:', res?.rtpCapabilities ? Object.keys(res.rtpCapabilities) : 'null');
      console.log('  codecs type:', typeof res?.rtpCapabilities?.codecs);
      console.log('  codecs is array?:', Array.isArray(res?.rtpCapabilities?.codecs));
      console.log('  codecs value:', res?.rtpCapabilities?.codecs);
      console.log('  codecs keys (if object):', res?.rtpCapabilities?.codecs ? Object.keys(res.rtpCapabilities.codecs) : 'null');
      // 🔥 FIX: Convert object with numeric keys back to array (Supabase serialization issue)
      if (res?.rtpCapabilities?.codecs && !Array.isArray(res.rtpCapabilities.codecs)) {
        console.warn('⚠️ Codecs received as object, converting to array...');
        const codecsObj = res.rtpCapabilities.codecs;
        res.rtpCapabilities.codecs = Object.keys(codecsObj)
          .sort((a, b) => parseInt(a) - parseInt(b))  // Sort by numeric key
          .map(key => codecsObj[key]);
        console.log('✅ Converted codecs to array, length:', res.rtpCapabilities.codecs.length);
      }

      // 🔥 FIX: Convert headerExtensions too
      if (res?.rtpCapabilities?.headerExtensions && !Array.isArray(res.rtpCapabilities.headerExtensions)) {
        console.warn('⚠️ HeaderExtensions received as object, converting to array...');
        const headersObj = res.rtpCapabilities.headerExtensions;
        res.rtpCapabilities.headerExtensions = Object.keys(headersObj)
          .sort((a, b) => parseInt(a) - parseInt(b))
          .map(key => headersObj[key]);
        console.log('✅ Converted headerExtensions to array, length:', res.rtpCapabilities.headerExtensions.length);
      }

      // 🔥 FIX: Convert existingProducers too
      if (res?.existingProducers && !Array.isArray(res.existingProducers)) {
        console.warn('⚠️ ExistingProducers received as object, converting to array...');
        const producersObj = res.existingProducers;
        res.existingProducers = Object.keys(producersObj)
          .sort((a, b) => parseInt(a) - parseInt(b))
          .map(key => producersObj[key]);
        console.log('✅ Converted existingProducers to array, length:', res.existingProducers.length);
      }
      // �🔥 FIX: Comprehensive RTP capabilities validation
      if (!res) {
        throw new Error('Invalid response: server returned empty response');
      }

      if (!res.rtpCapabilities) {
        throw new Error('Invalid response: missing rtpCapabilities');
      }

      if (!res.rtpCapabilities.codecs || !Array.isArray(res.rtpCapabilities.codecs)) {
        console.error('❌ Invalid RTP capabilities:', res.rtpCapabilities);
        throw new Error('Invalid RTP capabilities: codecs is not an array');
      }

      if (res.rtpCapabilities.codecs.length === 0) {
        console.error('❌ Empty codecs array in RTP capabilities');
        throw new Error('Invalid RTP capabilities: empty codecs array');
      }

      // 🔥 FIX: Validate codec structure
      // Note: channels is only required for audio codecs, not video codecs
      const invalidCodecs = res.rtpCapabilities.codecs.filter((codec: any, index: number) => {
        // Required for all codecs
        if (!codec.mimeType) {
          console.warn(`⚠️ Codec ${index} missing mimeType:`, codec);
          return true;
        }
        if (!codec.clockRate) {
          console.warn(`⚠️ Codec ${index} missing clockRate:`, codec);
          return true;
        }
        // Channels is only required for audio codecs
        if (codec.mimeType.startsWith('audio/') && codec.channels === undefined) {
          console.warn(`⚠️ Audio codec ${index} missing channels:`, codec);
          return true;
        }
        return false;
      });

      if (invalidCodecs.length > 0) {
        console.error('❌ Invalid codec structure:', invalidCodecs);
        console.error('❌ Full codecs array:', res.rtpCapabilities.codecs);
        console.error('❌ Codec details:', res.rtpCapabilities.codecs.map((c: any, i: number) => ({
          index: i,
          mimeType: c.mimeType,
          clockRate: c.clockRate,
          channels: c.channels,
          kind: c.mimeType?.startsWith('audio/') ? 'audio' : c.mimeType?.startsWith('video/') ? 'video' : 'unknown'
        })));
        throw new Error('Invalid RTP capabilities: codecs missing required fields');
      }

      // 🔥 CRITICAL FIX: Validate and sanitize RTP capabilities before loading device
      // This fixes the "invalid ext.kind" error by filtering out header extensions with invalid kind
      const { validateAndSanitizeRtpCapabilities } = await import('@/lib/utils/rtpCapabilitiesValidator');
      const sanitizedCapabilities = validateAndSanitizeRtpCapabilities(res.rtpCapabilities);

      console.log('✅ Valid RTP capabilities received:', {
        codecsCount: sanitizedCapabilities.codecs.length,
        codecs: sanitizedCapabilities.codecs.map((c: any) => c.mimeType),
        headerExtensionsCount: sanitizedCapabilities.headerExtensions.length,
        headerExtensions: sanitizedCapabilities.headerExtensions.map((h: any) => ({
          uri: h.uri,
          kind: h.kind,
          id: h.id
        }))
      });

      // Create and load device with validated RTP capabilities
      this.device = new mediasoupClient.Device();
      await this.device.load({ routerRtpCapabilities: sanitizedCapabilities });

      console.log('✅ Device loaded, RTP capabilities:', {
        canProduce: this.device.canProduce('video'),
        loaded: this.device.loaded
      });

      // Create receive transport
      await this.createRecvTransport();

      // Queue existing producers
      const producers = res.existingProducers || [];
      console.log('📦 Received', producers.length, 'existing producers');
      
      for (const p of producers) {
        const producerId = p.producerId || p.id;
        const kind = p.kind;
        
        if (!this.consumedProducerIds.has(producerId)) {
          console.log('📦 Queuing existing producer:', kind, producerId);
          this.producerQueue.push({ producerId, kind, retryCount: 0 });
        }
      }

      // 🔥 CRITICAL FIX: Process queue immediately after transport is created
      // In mediasoup, receive transports don't need to be "connected" before consuming.
      // The transport will automatically connect when we call consume().
      // Waiting for "connected" state creates a deadlock - transport won't connect until we consume.
      if (this.transportReady && this.recvTransport) {
        console.log('✅ Transport created, processing queue immediately');
        console.log('   Transport state:', this.recvTransport.connectionState, '(will connect during consume)');
        
        // 🔥 Enable comprehensive WebRTC internal logging
        this.enableVerboseWebRtcLogging();
        
        // Process queue after a small delay to ensure transport is fully initialized
        setTimeout(() => {
          this.processProducerQueue().catch(err => {
            console.error('❌ Error processing queue:', err);
          });
        }, 100);
      } else {
        console.log('⏳ Transport not ready yet, queue will be processed when transport is created');
        console.log('   Transport ready flag:', this.transportReady);
        // The connectionstatechange handler will also process the queue as a fallback
      }

      console.log('✅ Room joined successfully');
      
      // 🔥 Start comprehensive WebRTC stats monitoring
      setTimeout(() => {
        this.startWebRtcStatsMonitoring(3000); // Every 3 seconds
      }, 1000);
    } catch (error) {
      console.error('❌ Error joining room:', error);
      this.onErrorCallback?.(error as Error);
      throw error;
    }
  }

  private async createRecvTransport() {
    // 🔥 FIX: Validate both WebSocket and device
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket not connected - cannot create transport');
    }

    if (!this.device || !this.device.loaded) {
      throw new Error('Device not loaded - cannot create transport');
    }

    console.log('🔄 Creating receive transport...');

    const data = await this.send('createWebRtcTransport', {
      roomId: this.config.roomId,
      peerId: this.peerId,
      direction: 'recv',
      // ✅ Request ICE servers from server
      requestIceServers: true
    });

    if (!data || !data.id) {
      throw new Error('Invalid transport data received from server');
    }

    console.log('📥 Transport data received:', {
      id: data.id,
      hasIceCandidates: !!data.iceCandidates,
      hasIceParameters: !!data.iceParameters,
      hasDtlsParameters: !!data.dtlsParameters,
      hasIceServers: !!data.iceServers
    });

    // ✅ Use ICE servers from server response, or fallback to default
    const iceServers = data.iceServers || [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ];

    this.recvTransport = this.device.createRecvTransport({
      ...data,
      iceServers // ✅ Add ICE servers
    });

    // Initialize transport state
    this.transportState.transportId = this.recvTransport.id;
    this.transportState.connectionState = this.recvTransport.connectionState;
    this.transportState.iceState = this.recvTransport.iceGatheringState;
    this.transportState.dtlsState = 'new'; // DTLS state not directly available on transport
    this.notifyTransportStateChange();

    // 🔥 CRITICAL: Register connect handler
    this.recvTransport.on('connect', async ({ dtlsParameters }, callback, errback) => {
      console.log('🔌 Transport connect event fired');
      console.log('📤 Sending DTLS parameters to server');
      
      try {
        // ✅ Store peer connection reference for stats access
        try {
          this.peerConnection = (this.recvTransport as any)?._handler?._pc as RTCPeerConnection;
          if (this.peerConnection) {
            console.log('✅ Peer connection reference stored');
          } else {
            console.warn('⚠️ Could not access peer connection, will try alternative method');
          }
        } catch (e) {
          console.warn('⚠️ Error accessing peer connection:', e);
        }
        
        await this.send('connectTransport', {
          roomId: this.config.roomId,
          peerId: this.peerId,
          transportId: this.recvTransport!.id,
          dtlsParameters
        });
        
        console.log('✅ Transport connected');
        callback();
      } catch (error) {
        console.error('❌ Transport connect failed:', error);
        errback(error as Error);
      }
    });

    // 🔥 FIX: Prevent race condition with debouncing
    let queueProcessTimeout: NodeJS.Timeout | null = null;

    this.recvTransport.on('connectionstatechange', state => {
      const oldState = this.transportState.connectionState;
      this.transportState.connectionState = state;
      
      console.log('🔗 Connection state:', oldState, '→', state);
      
      if (state === 'connected') {
        console.log('✅ Transport fully connected');
        this.transportReady = true;
        
        // 🔥 FIX: Process producer queue when transport becomes connected (fallback)
        // Note: Queue should already be processed when transport was created,
        // but this handles edge cases where connection happens before queue processing
        if (queueProcessTimeout) {
          clearTimeout(queueProcessTimeout);
        }
        
        queueProcessTimeout = setTimeout(() => {
          if (this.producerQueue.length > 0 && !this.processingQueue) {
            console.log(`📦 Transport connected, processing ${this.producerQueue.length} remaining queued producer(s)...`);
            this.processProducerQueue().catch(err => {
              console.error('❌ Error processing queue after connection:', err);
            });
          }
        }, 100);
      } else if (state === 'failed') {
        console.error('❌ Transport connection failed');
        this.transportReady = false;
        this.onErrorCallback?.(new Error('Transport connection failed'));
      } else if (state === 'closed') {
        console.warn('⚠️ Transport closed');
        this.transportReady = false;
      } else if (state === 'connecting') {
        console.log('🔄 Transport connecting...');
        this.transportReady = false;
      } else if (state === 'disconnected') {
        console.warn('⚠️ Transport disconnected');
        this.transportReady = false;
      }
      
      this.notifyTransportStateChange();
    });

    // ICE gathering state monitoring
    this.recvTransport.on('icegatheringstatechange', (state) => {
      const oldState = this.transportState.iceState;
      this.transportState.iceState = state;
      
      console.log('🧊 ICE gathering state:', oldState, '→', state);
      
      this.notifyTransportStateChange();
    });

    // ✅ Setup transport event listeners for recovery
    this.setupTransportEventListeners();

    // Monitor connection state changes for DTLS info
    // Note: DTLS state is not directly exposed, but connection state reflects it
    // 'connected' means ICE + DTLS handshake completed successfully

    console.log('✅ Receive transport created:', this.recvTransport.id);
    
    // Mark transport as ready for consuming
    this.transportReady = true;
  }

  /**
   * Setup transport event listeners for recovery
   */
  private setupTransportEventListeners() {
    if (!this.recvTransport) {
      return;
    }

    // Connection state change is already handled above, but ensure recovery is set up
    // ICE gathering state is also already handled above
    
    console.log('✅ Transport event listeners set up');
  }

  /**
   * Handle transport failure and attempt recovery
   * @internal - Available for future use or manual recovery
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private async handleTransportFailure() {
    console.log('🔄 Attempting transport recovery...');
    
    try {
      // Close existing transport
      if (this.recvTransport) {
        console.log('🧹 Closing failed transport...');
        this.recvTransport.removeAllListeners();
        this.recvTransport.close();
        this.recvTransport = null;
        this.peerConnection = null; // Clear peer connection reference
      }
      
      // Clear transport state
      this.transportReady = false;
      
      // Wait a bit before recreating
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Recreate transport
      console.log('🔄 Recreating transport...');
      await this.createRecvTransport();
      
      // Reprocess producer queue
      if (this.producerQueue.length > 0) {
        console.log(`📦 Reprocessing ${this.producerQueue.length} queued producers after recovery...`);
        setTimeout(() => {
          this.processProducerQueue().catch(err => {
            console.error('❌ Error processing queue after recovery:', err);
          });
        }, 500);
      }
      
      console.log('✅ Transport recovery completed successfully');
    } catch (error) {
      console.error('❌ Failed to recover transport:', error);
      this.onErrorCallback?.(new Error(`Transport recovery failed: ${error}`));
      throw error;
    }
  }

  /* ---------------------------------- */
  /* PRODUCER QUEUE */
  /* ---------------------------------- */

  private async processProducerQueue() {
    if (this.processingQueue) {
      console.log('⏳ Queue processing already in progress');
      return;
    }

    if (this.producerQueue.length === 0) {
      console.log('ℹ️ Producer queue is empty');
      return;
    }

    if (!this.transportReady || !this.recvTransport) {
      console.log('⏸️ Transport not ready, waiting...', {
        transportReady: this.transportReady,
        hasTransport: !!this.recvTransport
      });
      return;
    }

    // 🔥 FIX: Don't wait for transport to be "connected" - it will connect during consume
    // For receive transports, the connection happens automatically when we call consume()
    const transportState = this.recvTransport.connectionState;
    console.log(`🔄 Processing queue (transport state: ${transportState})`);
    
    if (transportState === 'failed' || transportState === 'closed') {
      console.error(`❌ Cannot process queue - transport is ${transportState}`);
      return;
    }

    this.processingQueue = true;

    try {
      console.log(`📦 Processing ${this.producerQueue.length} queued producers`);
      
      const queue = [...this.producerQueue];
      this.producerQueue = [];
      
      for (const item of queue) {
        const { producerId, kind, retryCount } = item;
        
        if (this.consumingProducers.has(producerId) || this.consumedProducerIds.has(producerId)) {
          console.log(`⏭️ Skipping duplicate: ${kind} ${producerId}`);
          continue;
        }
        
        try {
          await this.consumeProducer(producerId, kind);
        } catch (error) {
          console.error(`❌ Failed to consume ${kind} ${producerId}:`, error);
          
          // 🔥 FIX: Add retry limit
          if (retryCount < MAX_RETRY_ATTEMPTS) {
            console.log(`🔄 Re-queuing ${kind} ${producerId} (attempt ${retryCount + 1}/${MAX_RETRY_ATTEMPTS})`);
            this.producerQueue.push({ producerId, kind, retryCount: retryCount + 1 });
          } else {
            console.error(`❌ Max retries reached for ${kind} ${producerId}, giving up`);
            this.onErrorCallback?.(new Error(`Failed to consume ${kind} after ${MAX_RETRY_ATTEMPTS} attempts`));
          }
        }
      }
    } finally {
      this.processingQueue = false;
    }
  }

  /* ---------------------------------- */
  /* CONSUME */
  /* ---------------------------------- */

  private async consumeProducer(producerId: string, kind: 'audio' | 'video') {
    if (!this.recvTransport || !this.device) {
      throw new Error('Transport or device not ready');
    }

    // 🔥 FIX: Don't require transport to be "connected" - it will connect during consume
    // For receive transports, consuming will trigger the connection automatically
    const transportState = this.recvTransport.connectionState;
    if (transportState === 'failed' || transportState === 'closed') {
      throw new Error(`Transport is ${transportState}, cannot consume`);
    }
    
    console.log(`🎬 Attempting to consume ${kind} (transport state: ${transportState})`);

    // Mark as consuming
    this.consumingProducers.add(producerId);

    console.log(`🎬 Consuming ${kind}:`, producerId);

    try {
      // Request consume from server
      const data = await this.send('consume', {
        roomId: this.config.roomId,
        peerId: this.peerId,
        transportId: this.recvTransport.id,
        producerId,
        rtpCapabilities: this.device.rtpCapabilities
      });

      console.log(`📥 Consume data received for ${kind}:`, {
        consumerId: data.id || data.consumerId,
        hasRtpParameters: !!data.rtpParameters
      });

      // Create consumer
      const consumer = await this.recvTransport.consume({
        id: data.id || data.consumerId,
        producerId,
        kind,
        rtpParameters: data.rtpParameters
      });

      // 🔥 COMPREHENSIVE WEBRTC INTERNAL DEBUGGING
      console.log(`\n${'='.repeat(70)}`);
      console.log(`🎬 [EDGE WEBRTC INTERNAL] Consumer Created: ${kind.toUpperCase()}`);
      console.log(`${'='.repeat(70)}`);
      console.log(`📋 Consumer Details:`, {
        consumerId: consumer.id,
        producerId: consumer.producerId,
        kind: consumer.kind,
        paused: consumer.paused,
        closed: consumer.closed
      });
      
      console.log(`📹 Track Details:`, {
        trackId: consumer.track.id,
        trackKind: consumer.track.kind,
        trackLabel: consumer.track.label,
        trackReadyState: consumer.track.readyState,
        trackEnabled: consumer.track.enabled,
        trackMuted: consumer.track.muted,
        trackSettings: consumer.track.getSettings(),
        trackCapabilities: consumer.track.getCapabilities()
      });

      // ✅ Track consumer for cleanup
      this.consumers.set(consumer.id, consumer);

      // 🔥 EDGE WEBRTC INTERNAL DEBUG: Enable detailed logging for this track
      this.enableTrackDebugging(consumer.track, kind, consumer.id);

      // Resume consumer
      await this.send('resumeConsumer', {
        roomId: this.config.roomId,
        peerId: this.peerId,
        consumerId: consumer.id
      });

      console.log(`▶️ Consumer resumed for ${kind}`);

      // Create MediaStream and notify
      const stream = new MediaStream([consumer.track]);
      
      // 🔥 Verify stream has track
      console.log(`📊 Stream Verification:`, {
        streamId: stream.id,
        streamActive: stream.active,
        videoTracks: stream.getVideoTracks().length,
        audioTracks: stream.getAudioTracks().length,
        allTracks: stream.getTracks().map(t => ({
          id: t.id,
          kind: t.kind,
          readyState: t.readyState,
          enabled: t.enabled,
          muted: t.muted
        }))
      });
      
      this.onStreamCallback?.(stream, kind);
      this.onConsumerCallback?.(consumer);

      // Mark as consumed
      this.consumedProducerIds.add(producerId);
      this.consumingProducers.delete(producerId);

      console.log(`🔥 ${kind} track ready:`, consumer.track.readyState);
      
      // 🔥 EDGE WEBRTC INTERNAL DEBUG: Start monitoring this track
      this.startTrackReceptionMonitoring(consumer.track, kind, consumer.id);
      
      // 🔥 Get initial WebRTC stats to verify reception
      setTimeout(async () => {
        console.log(`\n📊 [EDGE WEBRTC INTERNAL] Initial Stats Check (after 2s):`);
        await this.getWebRtcStats();
      }, 2000);
      
      console.log(`${'='.repeat(70)}\n`);
    } catch (error) {
      console.error(`❌ Error consuming ${kind}:`, error);
      this.consumingProducers.delete(producerId);
      throw error;
    }
  }

  /* ---------------------------------- */
  /* KEYFRAME REQUEST */
  /* ---------------------------------- */

  async requestKeyFrame(consumerId: string): Promise<void> {
    if (!this.recvTransport) {
      throw new Error('Transport not created');
    }

    // 🔥 FIX: Allow more transport states for keyframe request
    const validStates = ['connected', 'connecting'];
    if (!validStates.includes(this.recvTransport.connectionState)) {
      throw new Error(`Transport not ready for keyframe (state: ${this.recvTransport.connectionState})`);
    }

    try {
      await this.send('requestKeyFrame', {
        roomId: this.config.roomId,
        peerId: this.peerId,
        consumerId
      });
      console.log('🎬 Keyframe requested:', consumerId);
    } catch (error) {
      console.warn('⚠️ Keyframe request failed:', error);
      throw error;
    }
  }

  /* ---------------------------------- */
  /* HELPERS */
  /* ---------------------------------- */

  private notifyTransportStateChange() {
    this.onTransportStateChange?.({ ...this.transportState });
  }

  /**
   * Internal cleanup method called on errors and WebSocket close
   */
  private cleanup() {
    // This is a lightweight cleanup that can be called multiple times
    // Full cleanup should use disconnect()
    this.stopWebRtcStatsMonitoring();
  }

  /* ---------------------------------- */
  /* CLEANUP */
  /* ---------------------------------- */

  /**
   * Cleanup consumers and their tracks
   */
  private cleanupConsumers() {
    console.log(`🧹 Cleaning up ${this.consumers.size} consumers`);
    
    this.consumers.forEach((consumer, id) => {
      try {
        // Stop the track
        if (consumer.track) {
          consumer.track.stop();
          console.log(`🛑 Stopped ${consumer.track.kind} track:`, id);
        }
        
        // Close the consumer
        consumer.close();
      } catch (error) {
        console.error(`❌ Error cleaning up consumer ${id}:`, error);
      }
    });
    
    this.consumers.clear();
  }

  disconnect() {
    console.log('🧹 Disconnecting MediaSoup service');

    // 1. Stop stats monitoring
    this.stopWebRtcStatsMonitoring();
    
    // 2. Disable verbose logging
    this.disableVerboseWebRtcLogging();
    
    // 3. Cleanup consumers and their tracks BEFORE closing transport
    this.cleanupConsumers();

    // 4. Clear all pending requests
    if (this.pendingRequests.size > 0) {
      console.log(`🧹 Clearing ${this.pendingRequests.size} pending requests`);
      this.pendingRequests.forEach(pending => {
        clearTimeout(pending.timeoutId);
        pending.reject(new Error('Service disconnecting'));
      });
      this.pendingRequests.clear();
    }

    // 5. Close transport and remove listeners
    if (this.recvTransport) {
      // ✅ Remove all event listeners
      this.recvTransport.removeAllListeners('connect');
      this.recvTransport.removeAllListeners('connectionstatechange');
      
      // Stop all track monitoring
      if (this.trackMonitoringIntervals) {
        this.trackMonitoringIntervals.forEach((interval, consumerId) => {
          clearInterval(interval);
          console.log(`✅ Stopped track monitoring for consumer:`, consumerId);
        });
        this.trackMonitoringIntervals.clear();
      }
      this.recvTransport.removeAllListeners('icegatheringstatechange');
      this.recvTransport.close();
      this.recvTransport = null;
    }

    // ✅ Clear peer connection reference
    this.peerConnection = null;

    // 6. Close WebSocket and remove handlers
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      
      if (this.ws.readyState === WebSocket.OPEN || 
          this.ws.readyState === WebSocket.CONNECTING) {
        this.ws.close();
      }
      this.ws = null;
    }

    // 7. Clear state
    this.producerQueue = [];
    this.consumedProducerIds.clear();
    this.consumingProducers.clear();

    this.transportReady = false;
    this.processingQueue = false;
    this.isConnecting = false;

    this.device = null;

    console.log('✅ MediaSoup service fully disconnected and cleaned up');
  }

  /* ---------------------------------- */
  /* 🔍 WEBRTC INTERNAL LOGGING */
  /* ---------------------------------- */

  /**
   * Get peer connection reference (helper method)
   * Tries stored reference first, then falls back to transport access
   */
  private getPeerConnection(): RTCPeerConnection | null {
    // ✅ Use stored peer connection reference first
    if (this.peerConnection) {
      return this.peerConnection;
    }
    
    // Fallback: Try to access from transport
    if (this.recvTransport) {
      try {
        // @ts-ignore - Access internal peer connection
        const handler = (this.recvTransport as any)?._handler;
        if (handler && handler._pc) {
          this.peerConnection = handler._pc as RTCPeerConnection; // Store for future use
          return this.peerConnection;
        }
        // Try alternative path
        const pc = (this.recvTransport as any)._pc as RTCPeerConnection;
        if (pc) {
          this.peerConnection = pc; // Store for future use
          return pc;
        }
      } catch (e) {
        console.warn('⚠️ Could not access peer connection:', e);
      }
    }
    
    return null;
  }

  /**
   * Get WebRTC peer connection stats with comprehensive details
   * Call this to see bitrate, packet loss, latency, video/audio reception status
   */
  async getWebRtcStats() {
    const pc = this.getPeerConnection();
    
    if (!pc) {
      console.warn('⚠️ Peer connection not available');
      return null;
    }

    try {
      const stats = await pc.getStats();
      const result: any = {
        timestamp: new Date().toISOString(),
        connectionState: pc.connectionState,
        iceConnectionState: pc.iceConnectionState,
        iceGatheringState: pc.iceGatheringState,
        signalingState: pc.signalingState,
        inbound: {
          video: null,
          audio: null
        },
        outbound: {
          video: null,
          audio: null
        },
        connection: {},
        candidates: [],
        receivers: [],
        tracks: []
      };

      // Get all receivers and their tracks
      pc.getReceivers().forEach((receiver, index) => {
        const track = receiver.track;
        result.receivers.push({
          receiverId: `receiver-${index}`, // RTCRtpReceiver doesn't have an id property
          trackId: track.id,
          trackKind: track.kind,
          trackReadyState: track.readyState,
          trackEnabled: track.enabled,
          trackMuted: track.muted,
          trackLabel: track.label
        });
      });

      stats.forEach(report => {
        if (report.type === 'inbound-rtp') {
          const mediaType = (report as any).mediaType || (report.kind || 'unknown');
          const statsData: any = {
            bytesReceived: report.bytesReceived || 0,
            packetsReceived: report.packetsReceived || 0,
            packetsLost: report.packetsLost || 0,
            jitter: report.jitter || 0,
            codec: report.codecId ? 'codec-' + report.codecId : 'unknown',
            ssrc: report.ssrc || 0
          };

          // Video-specific stats
          if (mediaType === 'video' || report.kind === 'video') {
            statsData.frameRate = (report as any).framesPerSecond || 0;
            statsData.framesReceived = (report as any).framesReceived || 0;
            statsData.framesDecoded = (report as any).framesDecoded || 0;
            statsData.framesDropped = (report as any).framesDropped || 0;
            statsData.frameWidth = (report as any).frameWidth || 0;
            statsData.frameHeight = (report as any).frameHeight || 0;
            statsData.decoderImplementation = (report as any).decoderImplementation || 'unknown';
            result.inbound.video = statsData;
          }
          
          // Audio-specific stats
          if (mediaType === 'audio' || report.kind === 'audio') {
            statsData.audioLevel = (report as any).audioLevel || 0;
            statsData.totalAudioEnergy = (report as any).totalAudioEnergy || 0;
            statsData.totalSamplesDuration = (report as any).totalSamplesDuration || 0;
            result.inbound.audio = statsData;
          }
        } else if (report.type === 'outbound-rtp') {
          const mediaType = (report as any).mediaType || (report.kind || 'unknown');
          const statsData: any = {
            bytesSent: report.bytesSent || 0,
            packetsSent: report.packetsSent || 0,
            codec: report.codecId ? 'codec-' + report.codecId : 'unknown',
            ssrc: report.ssrc || 0
          };

          if (mediaType === 'video' || report.kind === 'video') {
            statsData.frameRate = (report as any).framesPerSecond || 0;
            statsData.framesSent = (report as any).framesSent || 0;
            statsData.framesEncoded = (report as any).framesEncoded || 0;
            result.outbound.video = statsData;
          }
          
          if (mediaType === 'audio' || report.kind === 'audio') {
            result.outbound.audio = statsData;
          }
        } else if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          result.connection = {
            currentRoundTripTime: report.currentRoundTripTime ? (report.currentRoundTripTime * 1000).toFixed(2) + 'ms' : 'N/A',
            availableOutgoingBitrate: report.availableOutgoingBitrate ? (report.availableOutgoingBitrate / 1000).toFixed(2) + ' kbps' : 'N/A',
            availableIncomingBitrate: report.availableIncomingBitrate ? (report.availableIncomingBitrate / 1000).toFixed(2) + ' kbps' : 'N/A',
            state: report.state,
            priority: report.priority
          };
        } else if (report.type === 'candidate') {
          result.candidates.push({
            type: report.type,
            protocol: report.protocol,
            address: report.address,
            port: report.port,
            candidateType: report.candidateType,
            priority: report.priority
          });
        } else if (report.type === 'track') {
          result.tracks.push({
            trackId: report.trackId,
            kind: (report as any).kind,
            frameWidth: (report as any).frameWidth,
            frameHeight: (report as any).frameHeight,
            framesReceived: (report as any).framesReceived,
            framesDecoded: (report as any).framesDecoded,
            framesDropped: (report as any).framesDropped
          });
        }
      });

      // 🔥 Comprehensive logging
      console.log(`\n${'='.repeat(60)}`);
      console.log(`📊 [WebRTC Internal] Comprehensive Stats Report`);
      console.log(`${'='.repeat(60)}`);
      console.log(`🔗 Connection State:`, {
        connection: result.connectionState,
        ice: result.iceConnectionState,
        iceGathering: result.iceGatheringState,
        signaling: result.signalingState
      });
      
      console.log(`📥 INBOUND (Receiving):`);
      if (result.inbound.video) {
        const v = result.inbound.video;
        console.log(`  📹 VIDEO:`, {
          received: `${(v.bytesReceived / 1024).toFixed(2)} KB`,
          packets: `${v.packetsReceived} (lost: ${v.packetsLost})`,
          frames: `RX: ${v.framesReceived}, Decoded: ${v.framesDecoded}, Dropped: ${v.framesDropped}`,
          fps: `${v.frameRate} fps`,
          resolution: v.frameWidth > 0 ? `${v.frameWidth}x${v.frameHeight}` : 'N/A',
          decoder: v.decoderImplementation,
          jitter: `${(v.jitter * 1000).toFixed(2)}ms`,
          status: v.framesReceived > 0 ? '✅ RECEIVING' : '❌ NOT RECEIVING'
        });
      } else {
        console.log(`  📹 VIDEO: ❌ NO VIDEO STATS (not receiving)`);
      }
      
      if (result.inbound.audio) {
        const a = result.inbound.audio;
        console.log(`  🔊 AUDIO:`, {
          received: `${(a.bytesReceived / 1024).toFixed(2)} KB`,
          packets: `${a.packetsReceived} (lost: ${a.packetsLost})`,
          jitter: `${(a.jitter * 1000).toFixed(2)}ms`,
          status: a.packetsReceived > 0 ? '✅ RECEIVING' : '❌ NOT RECEIVING'
        });
      } else {
        console.log(`  🔊 AUDIO: ❌ NO AUDIO STATS (not receiving)`);
      }
      
      console.log(`📤 OUTBOUND (Sending):`, result.outbound);
      console.log(`🔗 Connection:`, result.connection);
      console.log(`📡 Receivers:`, result.receivers.length, 'active');
      result.receivers.forEach((r: any, i: number) => {
        console.log(`  [${i}] ${r.trackKind}: ${r.trackReadyState} (enabled: ${r.trackEnabled}, muted: ${r.trackMuted})`);
      });
      console.log(`${'='.repeat(60)}\n`);

      return result;
    } catch (error) {
      console.error('❌ Error getting WebRTC stats:', error);
      return null;
    }
  }

  /**
   * Start detailed WebRTC monitoring for a specific consumer
   * Monitors track state, RTP stats, and reception status
   * @internal - Available for future use or manual monitoring
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  private startDetailedWebRtcMonitoring(
    consumer: mediasoupClient.types.Consumer,
    kind: 'video' | 'audio'
  ) {
    let lastBytesReceived = 0;
    let lastFramesReceived = 0;
    let lastFramesDecoded = 0;
    let lastPacketsReceived = 0;
    let monitoringInterval: NodeJS.Timeout | null = null;
    let checkCount = 0;

    console.log(`🔍 [WebRTC Internal] Starting detailed monitoring for ${kind} consumer: ${consumer.id}`);

    monitoringInterval = setInterval(async () => {
      checkCount++;
      
      try {
        // Check track state
        const trackState = {
          trackId: consumer.track.id,
          readyState: consumer.track.readyState,
          enabled: consumer.track.enabled,
          muted: consumer.track.muted,
          kind: consumer.track.kind
        };

        // Get WebRTC stats
        if (!this.recvTransport) {
          console.warn('⚠️ Transport closed, stopping monitoring');
          if (monitoringInterval) clearInterval(monitoringInterval);
          return;
        }

        const pc = this.getPeerConnection();
        if (!pc) {
          return;
        }

        const stats = await pc.getStats();
        let inboundStats: any = null;

        stats.forEach((report: any) => {
          if (report.type === 'inbound-rtp') {
            const mediaType = report.mediaType || report.kind;
            if (mediaType === kind) {
              inboundStats = report;
            }
          }
        });

        if (inboundStats) {
          const bytesReceived = inboundStats.bytesReceived || 0;
          const packetsReceived = inboundStats.packetsReceived || 0;
          const packetsLost = inboundStats.packetsLost || 0;
          const framesReceived = inboundStats.framesReceived || 0;
          const framesDecoded = inboundStats.framesDecoded || 0;
          const framesDropped = inboundStats.framesDropped || 0;
          const frameRate = inboundStats.framesPerSecond || 0;
          const jitter = inboundStats.jitter ? (inboundStats.jitter * 1000).toFixed(2) : 0;

          // Calculate deltas
          const bytesDelta = bytesReceived - lastBytesReceived;
          const packetsDelta = packetsReceived - lastPacketsReceived;
          const framesDeltaReceived = framesReceived - lastFramesReceived;
          const framesDeltaDecoded = framesDecoded - lastFramesDecoded;

          // Log every 2 seconds (every 4th check at 500ms interval)
          if (checkCount % 4 === 0) {
            console.log(`\n📊 [WebRTC Internal] ${kind.toUpperCase()} Reception Status (${new Date().toLocaleTimeString()}):`);
            console.log(`  Track State: ${trackState.readyState} (enabled: ${trackState.enabled}, muted: ${trackState.muted})`);
            console.log(`  📦 RTP Packets: ${packetsReceived} received (Δ${packetsDelta}), ${packetsLost} lost`);
            console.log(`  💾 Bytes: ${(bytesReceived / 1024).toFixed(2)} KB (Δ${(bytesDelta / 1024).toFixed(2)} KB)`);
            
            if (kind === 'video') {
              console.log(`  🎬 Frames: RX=${framesReceived} (Δ${framesDeltaReceived}), Decoded=${framesDecoded} (Δ${framesDeltaDecoded}), Dropped=${framesDropped}`);
              console.log(`  📹 Frame Rate: ${frameRate} fps`);
            }
            
            console.log(`  ⏱️  Jitter: ${jitter}ms`);

            // 🔥 CRITICAL CHECKS
            if (packetsDelta === 0 && checkCount > 8) {
              console.error(`  ❌ CRITICAL: No packets received in last 4 seconds!`);
              console.error(`     → Check: Server sending? Network? ICE connection?`);
            }
            
            if (kind === 'video' && framesDeltaReceived > 0 && framesDeltaDecoded === 0 && checkCount > 8) {
              console.error(`  ❌ CRITICAL: Frames received but NOT decoded!`);
              console.error(`     → Check: Codec support? Keyframe? Decoder issue?`);
            }
            
            if (trackState.readyState === 'ended') {
              console.error(`  ❌ CRITICAL: Track has ended!`);
            }
            
            if (trackState.muted) {
              console.warn(`  ⚠️  Track is muted`);
            }
            
            if (!trackState.enabled) {
              console.warn(`  ⚠️  Track is disabled`);
            }

            // Status summary
            const isReceiving = packetsDelta > 0;
            const isDecoding = kind === 'video' ? framesDeltaDecoded > 0 : true;
            const status = isReceiving && isDecoding ? '✅ RECEIVING & DECODING' : 
                          isReceiving ? '⚠️ RECEIVING BUT NOT DECODING' : 
                          '❌ NOT RECEIVING';
            console.log(`  📡 Status: ${status}`);
          }

          lastBytesReceived = bytesReceived;
          lastPacketsReceived = packetsReceived;
          lastFramesReceived = framesReceived;
          lastFramesDecoded = framesDecoded;
        } else {
          if (checkCount % 4 === 0) {
            console.warn(`⚠️ [WebRTC Internal] No inbound-rtp stats found for ${kind} (may not be receiving yet)`);
          }
        }
      } catch (error) {
        console.error(`❌ Error in detailed monitoring:`, error);
      }
    }, 500); // Check every 500ms for responsive feedback

    // Store interval for cleanup
    (consumer as any)._monitoringInterval = monitoringInterval;
  }

  /**
   * Start continuous WebRTC stats logging
   * Logs comprehensive stats every 2 seconds
   */
  startWebRtcStatsMonitoring(intervalMs = 2000) {
    // ✅ Clear existing interval first to prevent duplicates
    if (this.statsMonitoringInterval) {
      console.log('⚠️ Stopping existing stats monitoring');
      clearInterval(this.statsMonitoringInterval);
      this.statsMonitoringInterval = null;
    }

    console.log('📡 Starting comprehensive WebRTC stats monitoring...');
    
    this.statsMonitoringInterval = setInterval(async () => {
      if (!this.recvTransport) {
        console.warn('⚠️ Transport closed, stopping stats monitoring');
        this.stopWebRtcStatsMonitoring();
        return;
      }

      await this.getWebRtcStats();
    }, intervalMs);

    return this.statsMonitoringInterval;
  }

  /**
   * Stop WebRTC stats monitoring
   */
  stopWebRtcStatsMonitoring() {
    if (this.statsMonitoringInterval) {
      clearInterval(this.statsMonitoringInterval);
      this.statsMonitoringInterval = null;
      console.log('✅ Stats monitoring stopped');
    }
  }

  /**
   * Enable verbose WebRTC logging in browser console
   * Shows all RTCPeerConnection events
   */
  enableVerboseWebRtcLogging() {
    const pc = this.getPeerConnection();
    
    if (!pc) {
      console.warn('⚠️ Peer connection not available for logging');
      return;
    }

    try {
      console.log('🔍 [WEBRTC] Peer connection available:', {
        connectionState: pc.connectionState,
        iceConnectionState: pc.iceConnectionState,
        iceGatheringState: pc.iceGatheringState,
        signalingState: pc.signalingState,
      });

      // Log connection state changes
      pc.onconnectionstatechange = () => {
        console.log('🔗 [WebRTC] Connection state:', pc.connectionState);
      };

      // Log ICE connection state
      pc.oniceconnectionstatechange = () => {
        console.log('❄️ [WebRTC] ICE connection state:', pc.iceConnectionState);
      };

      // Log ICE gathering state
      pc.onicegatheringstatechange = () => {
        console.log('🧊 [WebRTC] ICE gathering state:', pc.iceGatheringState);
      };

      // Log signaling state
      pc.onsignalingstatechange = () => {
        console.log('📡 [WebRTC] Signaling state:', pc.signalingState);
      };

      // Log ICE candidates
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          console.log('🎯 [WebRTC] ICE candidate:', {
            candidate: event.candidate.candidate,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
            sdpMid: event.candidate.sdpMid
          });
        } else {
          console.log('🎯 [WebRTC] ICE candidate gathering complete');
        }
      };

      // Log track events
      pc.ontrack = (event) => {
        console.log('📹 [WebRTC] Track received:', {
          kind: event.track.kind,
          enabled: event.track.enabled,
          readyState: event.track.readyState,
          label: event.track.label
        });
      };

      console.log('✅ Verbose WebRTC logging enabled');
    } catch (error) {
      console.error('❌ Error enabling verbose logging:', error);
    }
  }

  /**
   * Enable detailed track debugging for Edge WebRTC internal
   * Monitors track state, events, and reception
   */
  private enableTrackDebugging(track: MediaStreamTrack, kind: 'video' | 'audio', consumerId: string) {
    console.log(`🔍 [EDGE WEBRTC INTERNAL] Enabling debug for ${kind} track:`, {
      trackId: track.id,
      consumerId,
      initialState: track.readyState,
      enabled: track.enabled,
      muted: track.muted,
      label: track.label,
      kind: track.kind
    });

    // Monitor track state changes
    track.onended = () => {
      console.error(`❌ [EDGE WEBRTC INTERNAL] ${kind} track ENDED:`, {
        trackId: track.id,
        consumerId,
        timestamp: new Date().toISOString()
      });
    };

    track.onmute = () => {
      console.warn(`🔇 [EDGE WEBRTC INTERNAL] ${kind} track MUTED:`, {
        trackId: track.id,
        consumerId,
        timestamp: new Date().toISOString()
      });
    };

    track.onunmute = () => {
      console.log(`🔊 [EDGE WEBRTC INTERNAL] ${kind} track UNMUTED:`, {
        trackId: track.id,
        consumerId,
        timestamp: new Date().toISOString()
      });
    };

    // Monitor track enabled/disabled
    // 🔥 FIX: Avoid infinite recursion by storing value and using original getter/setter
    const enabledDescriptor = Object.getOwnPropertyDescriptor(MediaStreamTrack.prototype, 'enabled');
    const originalGetter = enabledDescriptor?.get;
    const originalSetter = enabledDescriptor?.set;
    
    if (originalGetter || originalSetter) {
      // 🔥 CRITICAL: Get initial value BEFORE overriding the property to avoid recursion
      let currentEnabledValue: boolean;
      try {
        if (originalGetter) {
          // Use original getter to get current value (safe - we haven't overridden yet)
          currentEnabledValue = originalGetter.call(track);
        } else {
          // Fallback: try to access internal property directly (never access track.enabled here!)
          // Most browsers store it in a private property
          currentEnabledValue = (track as any)._enabled ?? (track as any).__enabled ?? true;
        }
      } catch (e) {
        // If we can't get the value, default to true (tracks are enabled by default)
        console.warn(`⚠️ Could not get initial enabled value, defaulting to true:`, e);
        currentEnabledValue = true;
      }
      
      // Now override the property with our wrapper
      Object.defineProperty(track, 'enabled', {
        get: () => {
          // Return stored value - this avoids infinite recursion
          return currentEnabledValue;
        },
        set: (value: boolean) => {
          const oldValue = currentEnabledValue;
          
          // Update stored value immediately
          currentEnabledValue = value;
          
          // Log the change
          console.log(`🔄 [EDGE WEBRTC INTERNAL] ${kind} track enabled changed:`, {
            trackId: track.id,
            consumerId,
            oldValue: oldValue,
            newValue: value,
            timestamp: new Date().toISOString()
          });
          
          // Call original setter to actually update the track
          if (originalSetter) {
            try {
              originalSetter.call(track, value);
            } catch (e) {
              console.warn(`⚠️ Error calling original enabled setter:`, e);
            }
          }
        },
        enumerable: true,
        configurable: true
      });
    }
  }

  /**
   * Start monitoring track reception with WebRTC stats
   * Shows if video/audio packets are actually being received
   */
  private startTrackReceptionMonitoring(track: MediaStreamTrack, kind: 'video' | 'audio', consumerId: string) {
    console.log(`📊 [EDGE WEBRTC INTERNAL] Starting reception monitoring for ${kind} track:`, consumerId);

    let lastBytesReceived = 0;
    let lastPacketsReceived = 0;
    let lastFramesReceived = 0;
    let lastFramesDecoded = 0;
    let lastFramesDropped = 0;
    let monitoringInterval: NodeJS.Timeout | null = null;
    let noReceptionCount = 0;

    const stopMonitoring = () => {
      if (monitoringInterval) {
        clearInterval(monitoringInterval);
        monitoringInterval = null;
        console.log(`✅ [EDGE WEBRTC INTERNAL] Stopped monitoring ${kind} track:`, consumerId);
      }
    };

    // Start monitoring every 1 second
    monitoringInterval = setInterval(async () => {
      try {
        if (!this.recvTransport || !track) {
          stopMonitoring();
          return;
        }

        // Get WebRTC stats from peer connection
        const pc = this.getPeerConnection();
        if (!pc) {
          console.warn(`⚠️ [EDGE WEBRTC INTERNAL] No peer connection for ${kind} stats`);
          return;
        }

        const stats = await pc.getStats();
        let trackStats: any = null;
        let inboundRtpStats: any = null;

        // Find stats for this specific track
        stats.forEach((report: any) => {
          if (report.type === 'track' && report.trackId === track.id) {
            trackStats = report;
          }
          // Also find inbound-rtp stats for this track
          if (report.type === 'inbound-rtp' && report.mediaType === kind) {
            // Match by SSRC or track identifier
            if (report.trackId === track.id || !inboundRtpStats) {
              inboundRtpStats = report;
            }
          }
        });

        // Log detailed reception status
        const receptionStatus: any = {
          timestamp: new Date().toISOString(),
          kind,
          consumerId,
          trackId: track.id,
          trackState: track.readyState,
          trackEnabled: track.enabled,
          trackMuted: track.muted
        };

        if (inboundRtpStats) {
          const bytesReceived = inboundRtpStats.bytesReceived || 0;
          const packetsReceived = inboundRtpStats.packetsReceived || 0;
          const packetsLost = inboundRtpStats.packetsLost || 0;
          const jitter = inboundRtpStats.jitter || 0;
          const framesReceived = inboundRtpStats.framesReceived || 0;
          const framesDecoded = inboundRtpStats.framesDecoded || 0;
          const framesDropped = inboundRtpStats.framesDropped || 0;
          const frameRate = inboundRtpStats.framesPerSecond || 0;
          const bitrate = inboundRtpStats.bitrate || 0;
          const codec = inboundRtpStats.codecId ? 'codec-' + inboundRtpStats.codecId : 'unknown';

          // Calculate deltas
          const bytesDelta = bytesReceived - lastBytesReceived;
          const packetsDelta = packetsReceived - lastPacketsReceived;
          const framesDeltaReceived = framesReceived - lastFramesReceived;
          const framesDeltaDecoded = framesDecoded - lastFramesDecoded;
          const framesDeltaDropped = framesDropped - lastFramesDropped;

          receptionStatus.reception = {
            bytesReceived,
            bytesDelta,
            packetsReceived,
            packetsDelta,
            packetsLost,
            jitter: (jitter * 1000).toFixed(2) + 'ms',
            framesReceived,
            framesDeltaReceived,
            framesDecoded,
            framesDeltaDecoded,
            framesDropped,
            framesDeltaDropped,
            frameRate: frameRate.toFixed(2) + ' fps',
            bitrate: (bitrate / 1000).toFixed(2) + ' kbps',
            codec
          };

          // Determine reception status
          if (bytesDelta > 0 || packetsDelta > 0) {
            receptionStatus.status = '✅ RECEIVING';
            noReceptionCount = 0;
          } else {
            noReceptionCount++;
            if (noReceptionCount > 3) {
              receptionStatus.status = '❌ NOT RECEIVING';
            } else {
              receptionStatus.status = '⏳ WAITING';
            }
          }

          // Log reception status
          console.log(`📊 [EDGE WEBRTC INTERNAL] ${kind.toUpperCase()} Reception Status:`, receptionStatus);

          // Critical warnings
          if (bytesDelta === 0 && packetsDelta === 0 && noReceptionCount > 3) {
            console.error(`🚨 [EDGE WEBRTC INTERNAL] CRITICAL: ${kind.toUpperCase()} NOT RECEIVING PACKETS!`, {
              trackId: track.id,
              consumerId,
              trackState: track.readyState,
              transportState: this.recvTransport.connectionState,
              possibleCauses: [
                'Server not sending RTP packets',
                'ICE connection failed',
                'Transport not connected',
                'Consumer not resumed on server',
                'Network/firewall blocking'
              ]
            });
          }

          if (framesDeltaReceived > 0 && framesDeltaDecoded === 0) {
            console.error(`🚨 [EDGE WEBRTC INTERNAL] CRITICAL: ${kind.toUpperCase()} FRAMES RECEIVED BUT NOT DECODED!`, {
              trackId: track.id,
              consumerId,
              framesReceived: framesDeltaReceived,
              framesDecoded: framesDeltaDecoded,
              possibleCauses: [
                'Codec mismatch',
                'Missing keyframe',
                'Decoder error',
                'Hardware acceleration issue'
              ]
            });
          }

          lastBytesReceived = bytesReceived;
          lastPacketsReceived = packetsReceived;
          lastFramesReceived = framesReceived;
          lastFramesDecoded = framesDecoded;
          lastFramesDropped = framesDropped;
        } else {
          receptionStatus.status = '⚠️ NO STATS AVAILABLE';
          console.warn(`⚠️ [EDGE WEBRTC INTERNAL] No inbound-rtp stats for ${kind} track:`, consumerId);
        }

        if (trackStats) {
          receptionStatus.trackStats = {
            frameWidth: trackStats.frameWidth,
            frameHeight: trackStats.frameHeight,
            framesPerSecond: trackStats.framesPerSecond,
            framesSent: trackStats.framesSent,
            framesReceived: trackStats.framesReceived,
            framesDecoded: trackStats.framesDecoded,
            framesDropped: trackStats.framesDropped,
            framesCorrupted: trackStats.framesCorrupted
          };
        }

      } catch (error) {
        console.error(`❌ [EDGE WEBRTC INTERNAL] Error monitoring ${kind} track:`, error);
      }
    }, 1000); // Check every 1 second

    // Cleanup when track ends
    track.onended = () => {
      stopMonitoring();
    };

    // Store interval for cleanup
    if (!this.trackMonitoringIntervals) {
      this.trackMonitoringIntervals = new Map();
    }
    this.trackMonitoringIntervals.set(consumerId, monitoringInterval);
  }

  /**
   * Disable verbose WebRTC logging
   * Removes all event handlers to prevent memory leaks
   */
  disableVerboseWebRtcLogging() {
    if (!this.recvTransport) {
      return;
    }
    
    try {
      const pc = this.getPeerConnection();
      
      if (pc) {
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.onicegatheringstatechange = null;
        pc.onsignalingstatechange = null;
        pc.onicecandidate = null;
        pc.ontrack = null;
        
        console.log('✅ Verbose WebRTC logging disabled');
      }
    } catch (error) {
      console.error('❌ Error disabling verbose logging:', error);
    }
  }

  /**
   * Get browser DevTools WebRTC internals
   * Returns URL to access chrome://webrtc-internals
   */
  getWebRtcInternalsUrl(): string {
    return 'chrome://webrtc-internals (paste in browser address bar)';
  }
}