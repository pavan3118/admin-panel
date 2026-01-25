/**
 * FIXED MediaSoup Consumer Service (Admin Panel)
 * All critical, moderate, and minor issues resolved
 * 🔍 Enhanced with WebRTC internal logging
 */

import * as mediasoupClient from 'mediasoup-client';

// 🔍 Enable MediaSoup debug logging in development
if (process.env.NODE_ENV === 'development') {
  // @ts-ignore - mediasoupClient debug logging
  window.mediasoupClient = mediasoupClient;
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

  private peerId = `admin_${Date.now()}`;

  private pendingRequests = new Map<string, PendingRequest>();
  private producerQueue: Array<{ producerId: string; kind: 'audio' | 'video'; retryCount: number }> = [];
  private consumedProducerIds = new Set<string>();
  private consumingProducers = new Set<string>();

  private transportConnected = false;
  private transportReady = false;
  private processingQueue = false;
  private isConnecting = false;
  private statsMonitoringInterval: NodeJS.Timeout | null = null;
  private consumers = new Map<string, mediasoupClient.types.Consumer>();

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

      // 🔥 FIX: Ensure headerExtensions exists (consumer mode can have empty headerExtensions)
      if (!res.rtpCapabilities.headerExtensions) {
        console.warn('⚠️ No headerExtensions in RTP capabilities, using empty array (normal for consumer mode)');
        res.rtpCapabilities.headerExtensions = [];
      } else if (!Array.isArray(res.rtpCapabilities.headerExtensions)) {
        console.error('❌ headerExtensions is not an array');
        throw new Error('Invalid RTP capabilities: headerExtensions is not an array');
      }

      console.log('✅ Valid RTP capabilities received:', {
        codecsCount: res.rtpCapabilities.codecs.length,
        codecs: res.rtpCapabilities.codecs.map((c: any) => c.mimeType),
        headerExtensionsCount: res.rtpCapabilities.headerExtensions.length
      });

      // Create and load device
      this.device = new mediasoupClient.Device();
      await this.device.load({ routerRtpCapabilities: res.rtpCapabilities });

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

      // 🔥 CRITICAL FIX: Don't process queue immediately - wait for transport to be fully connected
      // The transport connection state change handler will process the queue when ready
      // But also set up a fallback to process after a short delay if transport is already connected
      if (this.transportReady && this.recvTransport?.connectionState === 'connected') {
        console.log('✅ Transport already connected, processing queue immediately');
        // Process queue after a small delay to ensure everything is ready
        setTimeout(() => {
          this.processProducerQueue().catch(err => {
            console.error('❌ Error processing queue:', err);
          });
        }, 200);
      } else {
        console.log('⏳ Transport not fully connected yet, queue will be processed when transport connects');
        console.log('   Transport state:', this.recvTransport?.connectionState);
        console.log('   Transport ready flag:', this.transportReady);
        // The connectionstatechange handler will process the queue when transport becomes 'connected'
      }

      console.log('✅ Room joined successfully');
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
      direction: 'recv'
    });

    if (!data || !data.id) {
      throw new Error('Invalid transport data received from server');
    }

    console.log('📥 Transport data received:', {
      id: data.id,
      hasIceCandidates: !!data.iceCandidates,
      hasIceParameters: !!data.iceParameters,
      hasDtlsParameters: !!data.dtlsParameters
    });

    this.recvTransport = this.device.createRecvTransport(data);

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
        await this.send('connectTransport', {
          roomId: this.config.roomId,
          peerId: this.peerId,
          transportId: this.recvTransport!.id,
          dtlsParameters
        });
        
        console.log('✅ Transport connected');
        this.transportConnected = true;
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
        
        // 🔥 CRITICAL FIX: Process producer queue when transport becomes connected
        // This handles the case where admin joins after user has already started streaming
        if (queueProcessTimeout) {
          clearTimeout(queueProcessTimeout);
        }
        
        queueProcessTimeout = setTimeout(() => {
          if (this.producerQueue.length > 0 && !this.processingQueue) {
            console.log(`📦 Transport connected, processing ${this.producerQueue.length} queued producer(s)...`);
            this.processProducerQueue().catch(err => {
              console.error('❌ Error processing queue after connection:', err);
            });
          } else {
            console.log('ℹ️ No producers in queue to process');
          }
        }, 200); // Increased delay to 200ms to ensure transport is fully ready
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

    // Monitor connection state changes for DTLS info
    // Note: DTLS state is not directly exposed, but connection state reflects it
    // 'connected' means ICE + DTLS handshake completed successfully

    console.log('✅ Receive transport created:', this.recvTransport.id);
    
    // Mark transport as ready for consuming
    this.transportReady = true;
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

    if (!this.transportReady) {
      console.log('⏸️ Transport not ready, waiting...');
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

    if (!this.transportReady) {
      throw new Error('Transport not ready for consuming');
    }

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

      console.log(`✅ Consumer created for ${kind}, track state:`, consumer.track.readyState);
      
      // ✅ Track consumer for cleanup
      this.consumers.set(consumer.id, consumer);

      // Resume consumer
      await this.send('resumeConsumer', {
        roomId: this.config.roomId,
        peerId: this.peerId,
        consumerId: consumer.id
      });

      console.log(`▶️ Consumer resumed for ${kind}`);

      // Create MediaStream and notify
      const stream = new MediaStream([consumer.track]);
      
      this.onStreamCallback?.(stream, kind);
      this.onConsumerCallback?.(consumer);

      // Mark as consumed
      this.consumedProducerIds.add(producerId);
      this.consumingProducers.delete(producerId);

      console.log(`🔥 ${kind} track ready:`, consumer.track.readyState);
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
      this.recvTransport.removeAllListeners('icegatheringstatechange');
      this.recvTransport.close();
      this.recvTransport = null;
    }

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

    this.transportConnected = false;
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
   * Get WebRTC peer connection stats
   * Call this to see bitrate, packet loss, latency, etc.
   */
  async getWebRtcStats() {
    if (!this.recvTransport) {
      console.warn('⚠️ Transport not created, cannot get stats');
      return null;
    }

    try {
      // @ts-ignore - Access internal peer connection
      const pc = this.recvTransport._pc as RTCPeerConnection;
      
      if (!pc) {
        console.warn('⚠️ Peer connection not available');
        return null;
      }

      const stats = await pc.getStats();
      const result: any = {
        timestamp: new Date().toISOString(),
        inbound: {},
        outbound: {},
        connection: {},
        candidates: []
      };

      stats.forEach(report => {
        if (report.type === 'inbound-rtp') {
          result.inbound[report.mediaType] = {
            bytesReceived: report.bytesReceived,
            packetsReceived: report.packetsReceived,
            packetsLost: report.packetsLost,
            jitter: report.jitter,
            frameRate: report.framesPerSecond,
            decoderImplementation: report.decoderImplementation,
            codec: report.mimeType
          };
        } else if (report.type === 'outbound-rtp') {
          result.outbound[report.mediaType] = {
            bytesSent: report.bytesSent,
            packetsSent: report.packetsSent,
            frameRate: report.framesPerSecond,
            encoderImplementation: report.encoderImplementation,
            codec: report.mimeType
          };
        } else if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          result.connection = {
            currentRoundTripTime: report.currentRoundTripTime,
            availableOutgoingBitrate: report.availableOutgoingBitrate,
            availableIncomingBitrate: report.availableIncomingBitrate,
            state: report.state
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
        }
      });

      console.log('📊 WebRTC Stats:', result);
      return result;
    } catch (error) {
      console.error('❌ Error getting WebRTC stats:', error);
      return null;
    }
  }

  /**
   * Start continuous WebRTC stats logging
   * Logs stats every 2 seconds
   */
  startWebRtcStatsMonitoring(intervalMs = 2000) {
    // ✅ Clear existing interval first to prevent duplicates
    if (this.statsMonitoringInterval) {
      console.log('⚠️ Stopping existing stats monitoring');
      clearInterval(this.statsMonitoringInterval);
      this.statsMonitoringInterval = null;
    }

    console.log('📡 Starting WebRTC stats monitoring...');
    
    this.statsMonitoringInterval = setInterval(async () => {
      if (!this.recvTransport) {
        console.warn('⚠️ Transport closed, stopping stats monitoring');
        this.stopWebRtcStatsMonitoring(); // Use method instead
        return;
      }

      const stats = await this.getWebRtcStats();
      if (stats) {
        console.table({
          'Inbound Video': stats.inbound.video?.frameRate || 'N/A',
          'Inbound Audio': stats.inbound.audio?.jitter || 'N/A',
          'RTT (ms)': (stats.connection.currentRoundTripTime * 1000).toFixed(2) || 'N/A',
          'Incoming Bitrate': (stats.connection.availableIncomingBitrate / 1000).toFixed(2) + ' kbps' || 'N/A'
        });
      }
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
    if (!this.recvTransport) {
      console.warn('⚠️ Transport not created');
      return;
    }

    try {
      // @ts-ignore
      const pc = this.recvTransport._pc as RTCPeerConnection;
      
      if (!pc) {
        console.warn('⚠️ Peer connection not available');
        return;
      }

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
   * Disable verbose WebRTC logging
   * Removes all event handlers to prevent memory leaks
   */
  disableVerboseWebRtcLogging() {
    if (!this.recvTransport) {
      return;
    }
    
    try {
      // @ts-ignore
      const pc = this.recvTransport._pc as RTCPeerConnection;
      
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