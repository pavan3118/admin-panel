/**
 * Mediasoup Client Service
 * 
 * High-level wrapper around mediasoup-client for SFU (Selective Forwarding Unit) functionality.
 * This service handles:
 * - Device initialization and RTP capabilities
 * - Transport creation (send/receive)
 * - Consumer creation for receiving user's video/audio streams
 * - Producer creation for sending admin's audio back to user
 * - Connection state management
 * 
 * SFU Architecture:
 * - User produces video/audio → SFU forwards → Admin consumes
 * - Admin produces audio → SFU forwards → User consumes
 * - Multiple admins can consume the same stream simultaneously
 */

import * as mediasoupClient from 'mediasoup-client';
import { MediasoupSignalingService, SignalingMessage } from './mediasoupSignalingService';

export type MediaKind = 'audio' | 'video';

export interface ConsumerTrack {
  id: string;
  track: MediaStreamTrack;
  kind: MediaKind;
  producerId: string;
  consumerId: string;
  paused: boolean;
}

export interface ProducerTrack {
  id: string;
  track: MediaStreamTrack;
  kind: MediaKind;
  producerId: string;
  paused: boolean;
}

export interface MediasoupClientCallbacks {
  onConsumerTrack?: (track: ConsumerTrack) => void;
  onConsumerClosed?: (consumerId: string) => void;
  onProducerClosed?: (producerId: string) => void;
  onConnectionStateChange?: (state: string) => void;
  onError?: (error: Error) => void;
}

export class MediasoupClient {
  private device: mediasoupClient.types.Device | null = null;
  private signaling: MediasoupSignalingService;
  private recvTransport: mediasoupClient.types.Transport | null = null;
  private sendTransport: mediasoupClient.types.Transport | null = null;
  private consumers: Map<string, mediasoupClient.types.Consumer> = new Map();
  private producers: Map<string, mediasoupClient.types.Producer> = new Map();
  private callbacks: MediasoupClientCallbacks = {};
  private rtpCapabilities: mediasoupClient.types.RtpCapabilities | null = null;
  private isConnected = false;

  constructor(signaling: MediasoupSignalingService, callbacks?: MediasoupClientCallbacks) {
    this.signaling = signaling;
    if (callbacks) {
      this.callbacks = callbacks;
    }

    // Don't connect here - connection should be handled by the caller
    // This prevents callback conflicts and double connection attempts
    // Message handlers will be set up when messages arrive via the signaling service
  }

  /**
   * Set up message handler for signaling service
   * This should be called after connection is established
   */
  public setupMessageHandler(): void {
    // The signaling service will call this handler when messages arrive
    // We'll handle messages in joinRoom and other methods via sendRequest
    // For async messages like 'newConsumer', we need to handle them differently
  }

  /**
   * Initialize the mediasoup device with router RTP capabilities
   */
  async initialize(routerRtpCapabilities: mediasoupClient.types.RtpCapabilities): Promise<void> {
    try {
      console.log('🔧 Initializing mediasoup device...');
      
      // Load device with router capabilities
      this.device = new mediasoupClient.Device();
      await this.device.load({ routerRtpCapabilities });
      
      this.rtpCapabilities = this.device.rtpCapabilities;
      console.log('✅ Mediasoup device initialized');
      console.log('📋 Supported codecs:', this.device.rtpCapabilities.codecs);
    } catch (error) {
      console.error('❌ Error initializing mediasoup device:', error);
      throw error;
    }
  }

  /**
   * Join a room (connect to SOS event stream)
   */
  async joinRoom(sosEventId: string, adminId: string): Promise<mediasoupClient.types.RtpCapabilities> {
    try {
      console.log(`🚪 Joining room for SOS event: ${sosEventId}`);
      
      // Connect to signaling if not already connected
      if (!this.signaling.isConnected()) {
        await this.signaling.connect();
      }

      // Send join room request
      const response = await this.signaling.sendRequest<{ rtpCapabilities: mediasoupClient.types.RtpCapabilities }>({
        type: 'joinRoom',
        data: { sosEventId, adminId }
      });

      // Initialize device with router capabilities
      if (!this.device) {
        await this.initialize(response.rtpCapabilities);
      }

      console.log('✅ Joined room successfully');
      return this.rtpCapabilities!;
    } catch (error) {
      console.error('❌ Error joining room:', error);
      throw error;
    }
  }

  /**
   * Create receive transport for consuming user's media streams
   */
  async createRecvTransport(): Promise<void> {
    try {
      console.log('📥 Creating receive transport...');
      
      if (!this.device) {
        throw new Error('Device not initialized. Call joinRoom first.');
      }

      // Request transport creation from server
      const transportData = await this.signaling.sendRequest<{
        id: string;
        iceParameters: mediasoupClient.types.IceParameters;
        iceCandidates: mediasoupClient.types.IceCandidate[];
        dtlsParameters: mediasoupClient.types.DtlsParameters;
        sctpParameters?: mediasoupClient.types.SctpParameters;
      }>({
        type: 'createTransport',
        data: { direction: 'recv' }
      });

      // Create receive transport on device
      this.recvTransport = this.device.createRecvTransport({
        id: transportData.id,
        iceParameters: transportData.iceParameters,
        iceCandidates: transportData.iceCandidates,
        dtlsParameters: transportData.dtlsParameters,
        sctpParameters: transportData.sctpParameters,
      });

      // Handle transport events
      this.recvTransport.on('connect', ({ dtlsParameters }, callback, errback) => {
        console.log('🔌 Connecting receive transport...');
        this.signaling.send({
          type: 'connectTransport',
          data: {
            transportId: this.recvTransport!.id,
            dtlsParameters
          }
        }).then(() => {
          callback();
          console.log('✅ Receive transport connected');
        }).catch(errback);
      });

      this.recvTransport.on('connectionstatechange', (state) => {
        console.log('📥 Receive transport connection state:', state);
        this.callbacks.onConnectionStateChange?.(state);
      });

      console.log('✅ Receive transport created');
    } catch (error) {
      console.error('❌ Error creating receive transport:', error);
      throw error;
    }
  }

  /**
   * Create send transport for producing admin's audio
   */
  async createSendTransport(): Promise<void> {
    try {
      console.log('📤 Creating send transport...');
      
      if (!this.device) {
        throw new Error('Device not initialized. Call joinRoom first.');
      }

      // Request transport creation from server
      const transportData = await this.signaling.sendRequest<{
        id: string;
        iceParameters: mediasoupClient.types.IceParameters;
        iceCandidates: mediasoupClient.types.IceCandidate[];
        dtlsParameters: mediasoupClient.types.DtlsParameters;
        sctpParameters?: mediasoupClient.types.SctpParameters;
      }>({
        type: 'createTransport',
        data: { direction: 'send' }
      });

      // Create send transport on device
      this.sendTransport = this.device.createSendTransport({
        id: transportData.id,
        iceParameters: transportData.iceParameters,
        iceCandidates: transportData.iceCandidates,
        dtlsParameters: transportData.dtlsParameters,
        sctpParameters: transportData.sctpParameters,
      });

      // Handle transport events
      this.sendTransport.on('connect', ({ dtlsParameters }, callback, errback) => {
        console.log('🔌 Connecting send transport...');
        this.signaling.send({
          type: 'connectTransport',
          data: {
            transportId: this.sendTransport!.id,
            dtlsParameters
          }
        }).then(() => {
          callback();
          console.log('✅ Send transport connected');
        }).catch(errback);
      });

      this.sendTransport.on('produce', async ({ kind, rtpParameters }, callback, errback) => {
        try {
          console.log(`🎤 Producing ${kind} track...`);
          const { producerId } = await this.signaling.sendRequest<{ producerId: string }>({
            type: 'produce',
            data: {
              transportId: this.sendTransport!.id,
              kind,
              rtpParameters
            }
          });
          callback({ id: producerId });
          console.log(`✅ ${kind} producer created: ${producerId}`);
        } catch (error) {
          errback(error as Error);
        }
      });

      this.sendTransport.on('connectionstatechange', (state) => {
        console.log('📤 Send transport connection state:', state);
        this.callbacks.onConnectionStateChange?.(state);
      });

      console.log('✅ Send transport created');
    } catch (error) {
      console.error('❌ Error creating send transport:', error);
      throw error;
    }
  }

  /**
   * Create a consumer to receive user's media stream
   * This is the SFU consumer logic - receives forwarded stream from SFU
   */
  async consume(producerId: string): Promise<ConsumerTrack> {
    try {
      console.log(`🎬 Creating consumer for producer: ${producerId}`);
      
      if (!this.recvTransport) {
        throw new Error('Receive transport not created. Call createRecvTransport first.');
      }

      if (!this.device) {
        throw new Error('Device not initialized.');
      }

      // Request consumer creation from server
      const consumerData = await this.signaling.sendRequest<{
        id: string;
        producerId: string;
        kind: MediaKind;
        rtpParameters: mediasoupClient.types.RtpParameters;
      }>({
        type: 'createConsumer',
        data: {
          producerId,
          rtpCapabilities: this.device.rtpCapabilities
        }
      });

      // Create consumer on receive transport
      const consumer = await this.recvTransport.consume({
        id: consumerData.id,
        producerId: consumerData.producerId,
        kind: consumerData.kind,
        rtpParameters: consumerData.rtpParameters,
      });

      // Resume consumer (start receiving data)
      await this.signaling.sendRequest({
        type: 'resumeConsumer',
        data: { consumerId: consumer.id }
      });

      // Store consumer
      this.consumers.set(consumer.id, consumer);

      // Create consumer track object
      const consumerTrack: ConsumerTrack = {
        id: consumer.id,
        track: consumer.track,
        kind: consumer.kind,
        producerId: consumer.producerId,
        consumerId: consumer.id,
        paused: consumer.paused
      };

      // Handle consumer events
      consumer.on('transportclose', () => {
        console.log(`🔌 Consumer ${consumer.id} transport closed`);
        this.consumers.delete(consumer.id);
        this.callbacks.onConsumerClosed?.(consumer.id);
      });

      console.log(`✅ Consumer created: ${consumer.id} (${consumer.kind})`);
      this.callbacks.onConsumerTrack?.(consumerTrack);

      return consumerTrack;
    } catch (error) {
      console.error(`❌ Error creating consumer for producer ${producerId}:`, error);
      throw error;
    }
  }

  /**
   * Create a producer to send admin's audio to user
   */
  async produce(mediaStream: MediaStream, kind: MediaKind = 'audio'): Promise<ProducerTrack> {
    try {
      console.log(`🎤 Producing ${kind} track...`);
      
      if (!this.sendTransport) {
        throw new Error('Send transport not created. Call createSendTransport first.');
      }

      // Get track from media stream
      const track = kind === 'audio' 
        ? mediaStream.getAudioTracks()[0]
        : mediaStream.getVideoTracks()[0];

      if (!track) {
        throw new Error(`No ${kind} track found in media stream`);
      }

      // Produce track on send transport
      const producer = await this.sendTransport.produce({ track });

      // Store producer
      this.producers.set(producer.id, producer);

      // Handle producer events
      producer.on('transportclose', () => {
        console.log(`🔌 Producer ${producer.id} transport closed`);
        this.producers.delete(producer.id);
        this.callbacks.onProducerClosed?.(producer.id);
      });

      const producerTrack: ProducerTrack = {
        id: producer.id,
        track: producer.track,
        kind: producer.kind,
        producerId: producer.id,
        paused: producer.paused
      };

      console.log(`✅ Producer created: ${producer.id} (${producer.kind})`);
      return producerTrack;
    } catch (error) {
      console.error(`❌ Error producing ${kind} track:`, error);
      throw error;
    }
  }

  /**
   * Pause a consumer
   */
  pauseConsumer(consumerId: string): void {
    const consumer = this.consumers.get(consumerId);
    if (consumer) {
      consumer.pause();
      console.log(`⏸️ Consumer paused: ${consumerId}`);
    }
  }

  /**
   * Resume a consumer
   */
  resumeConsumer(consumerId: string): void {
    const consumer = this.consumers.get(consumerId);
    if (consumer) {
      consumer.resume();
      this.signaling.send({
        type: 'resumeConsumer',
        data: { consumerId }
      });
      console.log(`▶️ Consumer resumed: ${consumerId}`);
    }
  }

  /**
   * Pause a producer
   */
  pauseProducer(producerId: string): void {
    const producer = this.producers.get(producerId);
    if (producer) {
      producer.pause();
      console.log(`⏸️ Producer paused: ${producerId}`);
    }
  }

  /**
   * Resume a producer
   */
  resumeProducer(producerId: string): void {
    const producer = this.producers.get(producerId);
    if (producer) {
      producer.resume();
      console.log(`▶️ Producer resumed: ${producerId}`);
    }
  }

  /**
   * Close a consumer
   */
  closeConsumer(consumerId: string): void {
    const consumer = this.consumers.get(consumerId);
    if (consumer) {
      consumer.close();
      this.consumers.delete(consumerId);
      this.signaling.send({
        type: 'closeConsumer',
        data: { consumerId }
      });
      console.log(`🔌 Consumer closed: ${consumerId}`);
    }
  }

  /**
   * Close a producer
   */
  closeProducer(producerId: string): void {
    const producer = this.producers.get(producerId);
    if (producer) {
      producer.close();
      this.producers.delete(producerId);
      console.log(`🔌 Producer closed: ${producerId}`);
    }
  }

  /**
   * Disconnect and cleanup
   */
  disconnect(): void {
    console.log('🔌 Disconnecting mediasoup client...');
    
    // Close all consumers
    this.consumers.forEach((consumer, id) => {
      this.closeConsumer(id);
    });

    // Close all producers
    this.producers.forEach((producer, id) => {
      this.closeProducer(id);
    });

    // Close transports
    if (this.recvTransport) {
      this.recvTransport.close();
      this.recvTransport = null;
    }

    if (this.sendTransport) {
      this.sendTransport.close();
      this.sendTransport = null;
    }

    // Disconnect signaling
    this.signaling.disconnect();

    this.isConnected = false;
    console.log('✅ Mediasoup client disconnected');
  }

  /**
   * Handle signaling messages
   */
  private handleSignalingMessage(message: SignalingMessage): void {
    switch (message.type) {
      case 'newConsumer':
        // Server notifies about new producer available
        // In a real scenario, you'd create a consumer here
        console.log('📨 New consumer available:', message.data);
        break;

      case 'consumerClosed':
        const consumerId = message.data?.consumerId;
        if (consumerId) {
          this.closeConsumer(consumerId);
        }
        break;

      case 'producerClosed':
        const producerId = message.data?.producerId;
        if (producerId) {
          this.closeProducer(producerId);
        }
        break;

      default:
        console.log('📨 Unhandled signaling message:', message.type);
    }
  }

  /**
   * Get connection state
   */
  getConnectionState(): string {
    if (this.recvTransport && this.sendTransport) {
      const recvState = this.recvTransport.connectionState;
      const sendState = this.sendTransport.connectionState;
      
      if (recvState === 'connected' && sendState === 'connected') {
        return 'connected';
      } else if (recvState === 'failed' || sendState === 'failed') {
        return 'failed';
      } else {
        return 'connecting';
      }
    }
    return 'disconnected';
  }

  /**
   * Check if connected
   */
  isClientConnected(): boolean {
    return this.isConnected && this.getConnectionState() === 'connected';
  }
}
