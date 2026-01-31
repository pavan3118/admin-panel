/**
 * MediaSoup Diagnostic Utilities
 * 
 * Browser console diagnostic functions for troubleshooting MediaSoup streaming
 * 
 * Usage in browser console:
 * 1. Open admin panel in browser
 * 2. Open DevTools (F12)
 * 3. Go to Console tab
 * 4. Run: await runDiagnostics() or await checkCriticalIssues()
 * 
 * Critical Issues Covered:
 * 1. Transport connection failures (DTLS/ICE)
 * 2. TURN server not working when direct connection fails
 * 3. Producer notifications not reaching admin panel
 * 4. Codec incompatibility between Flutter and browser
 * 5. Consumer not resuming after creation
 * 6. WebSocket signaling drops during active streaming
 */

import { supabase } from '@/lib/supabase';

interface DiagnosticResults {
  connection: boolean;
  authentication: boolean;
  device: boolean;
  transport: boolean;
  consumers: boolean;
  display: boolean;
}

/**
 * Run comprehensive diagnostics
 */
export async function runDiagnostics(): Promise<DiagnosticResults> {
  console.log('🔍 Starting Admin Panel Diagnostics...\n');
  
  const results: DiagnosticResults = {
    connection: false,
    authentication: false,
    device: false,
    transport: false,
    consumers: false,
    display: false
  };
  
  // 1. Check WebSocket Connection
  console.log('1️⃣ Checking WebSocket Connection...');
  const ws = (window as any).__mediasoup_ws;
  if (ws) {
    const wsState = ws.readyState;
    if (wsState === 1) {
      console.log('✅ WebSocket connected (state: OPEN)');
      results.connection = true;
    } else {
      console.log(`❌ WebSocket not connected (state: ${wsState})`);
      console.log('   States: 0=CONNECTING, 1=OPEN, 2=CLOSING, 3=CLOSED');
    }
  } else {
    console.log('❌ WebSocket not found');
    console.log('   Note: WebSocket is managed internally by MediasoupConsumerService');
    console.log('   Check browser Network tab for WebSocket connection to ws://34.100.155.72:3000');
  }
  console.log('');
  
  // 2. Check Authentication
  console.log('2️⃣ Checking Authentication...');
  try {
    const { data: { session }, error: authError } = await supabase.auth.getSession();
    if (authError) {
      console.log('❌ Error getting session:', authError.message);
    } else if (session && session.access_token) {
      const tokenPreview = session.access_token.substring(0, 20) + '...';
      console.log('✅ Supabase session found');
      console.log(`   Token preview: ${tokenPreview}`);
      console.log(`   Token length: ${session.access_token.length}`);
      
      // Check expiration
      const expiresAt = session.expires_at;
      if (expiresAt) {
        const now = Math.floor(Date.now() / 1000);
        if (expiresAt > now) {
          const expiresIn = expiresAt - now;
          console.log(`   Token expires in: ${Math.floor(expiresIn / 60)} minutes`);
          results.authentication = true;
        } else {
          console.log('❌ Token expired');
        }
      } else {
        results.authentication = true; // Assume valid if no expiration
      }
    } else {
      console.log('❌ No session found');
    }
  } catch (error) {
    console.log('❌ Error checking session:', error);
  }
  console.log('');
  
  // 3. Check Mediasoup Device
  console.log('3️⃣ Checking Mediasoup Device...');
  const device = (window as any).__mediasoup_device;
  if (device) {
    if (device.rtpCapabilities) {
      console.log('✅ Device initialized');
      console.log(`   Can produce video: ${device.canProduce('video')}`);
      console.log(`   Can produce audio: ${device.canProduce('audio')}`);
      
      // Check codec support
      const videoCodecs = device.rtpCapabilities.codecs.filter((c: any) => c.kind === 'video');
      const audioCodecs = device.rtpCapabilities.codecs.filter((c: any) => c.kind === 'audio');
      console.log(`   Supported video codecs: ${videoCodecs.map((c: any) => c.mimeType).join(', ')}`);
      console.log(`   Supported audio codecs: ${audioCodecs.map((c: any) => c.mimeType).join(', ')}`);
      
      results.device = true;
    } else {
      console.log('❌ Device not loaded (rtpCapabilities is null)');
    }
  } else {
    console.log('❌ Device not found');
    console.log('   Note: Device is managed internally by MediasoupConsumerService');
    console.log('   Check if LiveStreamConsumer component is mounted and connected');
  }
  console.log('');
  
  // 4. Check Receive Transport
  console.log('4️⃣ Checking Receive Transport...');
  const recvTransport = (window as any).__mediasoup_transport;
  if (recvTransport) {
    console.log('✅ Receive transport found');
    console.log(`   Transport ID: ${recvTransport.id}`);
    console.log(`   Connection state: ${recvTransport.connectionState}`);
    
    if (recvTransport.connectionState === 'connected') {
      results.transport = true;
    } else {
      console.log(`   ⚠️ Transport not connected (state: ${recvTransport.connectionState})`);
      console.log('   States: new → connecting → connected → disconnected | failed | closed');
    }
  } else {
    console.log('❌ Receive transport not found');
    console.log('   Note: Transport is managed internally by MediasoupConsumerService');
  }
  console.log('');
  
  // 5. Check Consumers
  console.log('5️⃣ Checking Consumers...');
  const consumers = (window as any).__mediasoup_consumers || [];
  const videoConsumer = consumers.find((c: any) => c.kind === 'video');
  const audioConsumer = consumers.find((c: any) => c.kind === 'audio');
  
  if (videoConsumer || audioConsumer) {
    if (videoConsumer) {
      console.log('✅ Video consumer found');
      if (videoConsumer.track) {
        console.log(`   Track readyState: ${videoConsumer.track.readyState}`);
        console.log(`   Track enabled: ${videoConsumer.track.enabled}`);
        console.log(`   Track muted: ${videoConsumer.track.muted}`);
        results.consumers = true;
      } else {
        console.log('❌ Video consumer has no track');
      }
    }
    
    if (audioConsumer) {
      console.log('✅ Audio consumer found');
      if (audioConsumer.track) {
        console.log(`   Track readyState: ${audioConsumer.track.readyState}`);
        console.log(`   Track enabled: ${audioConsumer.track.enabled}`);
        console.log(`   Track muted: ${audioConsumer.track.muted}`);
        results.consumers = true;
      } else {
        console.log('❌ Audio consumer has no track');
      }
    }
  } else {
    console.log('❌ No consumers found');
    console.log('   Check if newProducer events are being received');
    console.log('   Check if producers exist in the room');
  }
  console.log('');
  
  // 6. Check Video/Audio Elements
  console.log('6️⃣ Checking Video/Audio Elements...');
  const videoEl = document.getElementById('remote-video') as HTMLVideoElement;
  const audioEl = document.getElementById('remote-audio') as HTMLAudioElement;
  
  if (videoEl) {
    console.log('✅ Video element found');
    console.log(`   Has stream: ${videoEl.srcObject !== null}`);
    console.log(`   Autoplay: ${videoEl.autoplay}`);
    console.log(`   Dimensions: ${videoEl.videoWidth}x${videoEl.videoHeight}`);
    console.log(`   Ready state: ${videoEl.readyState} (4 = HAVE_ENOUGH_DATA)`);
    console.log(`   Paused: ${videoEl.paused}`);
    
    if (videoEl.srcObject && videoEl.videoWidth > 0) {
      results.display = true;
    }
  } else {
    console.log('❌ Video element not found (id="remote-video")');
    console.log('   Check if LiveStreamConsumer component is rendered');
  }
  
  if (audioEl) {
    console.log('✅ Audio element found');
    console.log(`   Has stream: ${audioEl.srcObject !== null}`);
    console.log(`   Autoplay: ${audioEl.autoplay}`);
    console.log(`   Muted: ${audioEl.muted}`);
    console.log(`   Volume: ${audioEl.volume}`);
    console.log(`   Paused: ${audioEl.paused}`);
  } else {
    console.log('❌ Audio element not found (id="remote-audio")');
    console.log('   Check if LiveStreamConsumer component is rendered');
  }
  console.log('');
  
  // Summary
  console.log('📊 DIAGNOSTIC SUMMARY:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`Connection:     ${results.connection ? '✅' : '❌'}`);
  console.log(`Authentication: ${results.authentication ? '✅' : '❌'}`);
  console.log(`Device:         ${results.device ? '✅' : '❌'}`);
  console.log(`Transport:      ${results.transport ? '✅' : '❌'}`);
  console.log(`Consumers:      ${results.consumers ? '✅' : '❌'}`);
  console.log(`Display:        ${results.display ? '✅' : '❌'}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const allPassed = Object.values(results).every(r => r === true);
  if (allPassed) {
    console.log('✅ All checks passed! Streams should be working.');
  } else {
    console.log('❌ Some checks failed. Review the errors above.');
    console.log('\n💡 Next steps:');
    if (!results.connection) {
      console.log('   - Check WebSocket connection to ws://34.100.155.72:3000');
      console.log('   - Check browser Network tab for WebSocket connection');
    }
    if (!results.authentication) {
      console.log('   - Check Supabase session and token');
      console.log('   - Try refreshing the page to get a new token');
    }
    if (!results.device) {
      console.log('   - Check if device.load() was called with rtpCapabilities');
      console.log('   - Check if joinRoom response contains rtpCapabilities');
    }
    if (!results.transport) {
      console.log('   - Check if receive transport was created and connected');
      console.log('   - Check transport connection state in console logs');
    }
    if (!results.consumers) {
      console.log('   - Check if newProducer events are received');
      console.log('   - Check if producers exist in the room');
      console.log('   - Verify room ID matches between Flutter app and admin panel');
    }
    if (!results.display) {
      console.log('   - Check if tracks are assigned to video/audio elements');
      console.log('   - Check if video element has autoplay attribute');
      console.log('   - Check browser autoplay policy');
    }
  }
  
  return results;
}

/**
 * Comprehensive Video Diagnostic - Checks codec, RTP, video element, and decoder
 */
export async function diagnoseVideoIssue(): Promise<void> {
  console.log('🔍 ========== COMPREHENSIVE VIDEO DIAGNOSTIC ==========\n');
  
  const consumers = (window as any).__mediasoup_consumers || [];
  const videoConsumer = consumers.find((c: any) => c.kind === 'video');
  
  if (!videoConsumer) {
    console.error('❌ Video consumer not found');
    console.log('💡 Make sure you have consumed a video producer');
    return;
  }
  
  // 1. Check Consumer State
  console.log('1️⃣ Checking Consumer State...');
  console.log(`   Consumer ID: ${videoConsumer.id}`);
  console.log(`   Producer ID: ${videoConsumer.producerId}`);
  console.log(`   Kind: ${videoConsumer.kind}`);
  console.log(`   Closed: ${videoConsumer.closed ? '❌ YES' : '✅ NO'}`);
  console.log(`   Paused: ${videoConsumer.paused ? '⚠️ YES' : '✅ NO'}`);
  
  if (videoConsumer.closed) {
    console.error('❌ Consumer is closed! Cannot get stats.');
    console.error('❌ ROOT CAUSE: Consumer is closed - this is why video is 2x2 pixels!');
    console.error('💡 Possible reasons:');
    console.error('   1. Transport was closed');
    console.error('   2. Producer was closed on server');
    console.error('   3. WebSocket disconnected');
    console.error('   4. Service disconnect() was called');
    console.error('   5. Component unmounted/remounted');
    console.error('\n💡 Check console logs for:');
    console.error('   - "transportclose" events');
    console.error('   - "producerclose" events');
    console.error('   - "Disconnecting MediaSoup consumer service"');
    console.error('   - "WebSocket closed" messages');
    return;
  }
  
  if (videoConsumer.paused) {
    console.warn('⚠️ Consumer is paused! It needs to be resumed to receive data.');
    console.warn('💡 Check if resumeConsumer was called after creating the consumer.');
  }
  
  // 2. Check Codec Support
  console.log('\n2️⃣ Checking Codec Support...');
  const device = (window as any).__mediasoup_device;
  if (device?.rtpCapabilities) {
    const videoCodecs = device.rtpCapabilities.codecs.filter((c: any) => c.kind === 'video');
    console.log(`   Browser supports ${videoCodecs.length} video codecs:`);
    videoCodecs.forEach((codec: any) => {
      const isVP8 = codec.mimeType.includes('VP8');
      const isH264 = codec.mimeType.includes('H264') || codec.mimeType.includes('h264');
      console.log(`     ${codec.mimeType}${isVP8 || isH264 ? ' ✅' : ''}`);
    });
    
    const hasVP8 = videoCodecs.some((c: any) => c.mimeType.includes('VP8'));
    const hasH264 = videoCodecs.some((c: any) => c.mimeType.includes('H264') || c.mimeType.includes('h264'));
    console.log(`   VP8 support: ${hasVP8 ? '✅' : '❌'}`);
    console.log(`   H264 support: ${hasH264 ? '✅' : '❌'}`);
  } else {
    console.error('❌ Device RTP capabilities not found');
  }
  
  // 3. Check RTP Parameters (Negotiated Codec)
  console.log('\n3️⃣ Checking RTP Parameters (Negotiated Codec)...');
  if (videoConsumer.rtpParameters?.codecs) {
    const negotiatedCodec = videoConsumer.rtpParameters.codecs[0];
    console.log(`   Negotiated codec: ${negotiatedCodec.mimeType}`);
    console.log(`   Payload type: ${negotiatedCodec.payloadType}`);
    console.log(`   Clock rate: ${negotiatedCodec.clockRate}`);
    console.log(`   Channels: ${negotiatedCodec.channels || 'N/A'}`);
    
    // Check if negotiated codec is supported
    if (device?.rtpCapabilities) {
      const browserCodecs = device.rtpCapabilities.codecs.filter((c: any) => c.kind === 'video');
      const isSupported = browserCodecs.some((c: any) => c.mimeType === negotiatedCodec.mimeType);
      if (isSupported) {
        console.log(`   ✅ Codec ${negotiatedCodec.mimeType} is supported by browser`);
      } else {
        console.error(`   ❌ Codec ${negotiatedCodec.mimeType} is NOT supported by browser!`);
        console.error(`   ❌ This is a CODEC MISMATCH - video will not decode!`);
      }
    }
  } else {
    console.error('❌ RTP parameters not found');
  }
  
  // 4. Check RTP Stats (Packet Reception & Decoding)
  console.log('\n4️⃣ Checking RTP Stats (Packet Reception & Decoding)...');
  try {
    const stats = await videoConsumer.getStats();
    
    // Handle different stats formats
    let statsArray: any[] = [];
    if (stats instanceof Map) {
      statsArray = Array.from(stats.values());
    } else if (Array.isArray(stats)) {
      statsArray = stats;
    } else if (stats && typeof stats === 'object') {
      // Try to extract stats from object - check if it's RTCStatsReport-like
      if ('forEach' in stats && typeof (stats as any).forEach === 'function') {
        // It's a Map-like object
        (stats as any).forEach((value: any) => {
          statsArray.push(value);
        });
      } else {
        // Regular object - try Object.values
        statsArray = Object.values(stats);
      }
    }
    
    console.log(`   📊 Stats format: ${stats instanceof Map ? 'Map' : Array.isArray(stats) ? 'Array' : 'Object'}`);
    console.log(`   📊 Total stats entries: ${statsArray.length}`);
    
    // If no stats, try getting stats from the track directly
    if (statsArray.length === 0 && videoConsumer.track) {
      console.log('   💡 No stats from consumer, trying track.getStats()...');
      try {
        const trackStats = await videoConsumer.track.getStats();
        if (trackStats instanceof Map) {
          statsArray = Array.from(trackStats.values());
        } else if (Array.isArray(trackStats)) {
          statsArray = trackStats;
        } else if (trackStats && typeof trackStats === 'object') {
          if ('forEach' in trackStats && typeof (trackStats as any).forEach === 'function') {
            (trackStats as any).forEach((value: any) => {
              statsArray.push(value);
            });
          } else {
            statsArray = Object.values(trackStats);
          }
        }
        console.log(`   📊 Track stats entries: ${statsArray.length}`);
      } catch (e) {
        console.warn('   ⚠️ Could not get track stats:', e);
      }
    }
    
    // Log all stat types for debugging
    const statTypes = [...new Set(statsArray.map((r: any) => r.type || r.kind))];
    console.log(`   📊 Stat types found: ${statTypes.length > 0 ? statTypes.join(', ') : 'none'}`);
    
    // Find RTP stats - try multiple ways
    let rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video'));
    if (!rtpStats) {
      // Try without kind filter
      rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp');
    }
    if (!rtpStats) {
      // Try finding by mediaType
      rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp' && r.mediaType === 'video');
    }
    if (!rtpStats && statsArray.length > 0) {
      // Log first few stats entries for debugging
      console.log('   📊 Sample stats entries:', statsArray.slice(0, 3));
    }
    
    if (rtpStats) {
      console.log('   📊 RTP Statistics:');
      console.log(`      Packets received: ${rtpStats.packetsReceived || 0}`);
      console.log(`      Packets lost: ${rtpStats.packetsLost || 0}`);
      console.log(`      Bytes received: ${rtpStats.bytesReceived || 0}`);
      console.log(`      Frames received: ${rtpStats.framesReceived || 0}`);
      console.log(`      Frames decoded: ${rtpStats.framesDecoded || 0} ${rtpStats.framesDecoded > 0 ? '✅' : '❌'}`);
      console.log(`      Frames dropped: ${rtpStats.framesDropped || 0}`);
      console.log(`      Jitter: ${rtpStats.jitter || 0}`);
      
      // Diagnose issues
      if (rtpStats.packetsReceived === 0) {
        console.error('   ❌ NO RTP PACKETS RECEIVED!');
        console.error('   💡 Consumer is not receiving data from server');
        console.error('   💡 Check: Transport connection, Consumer resume, Network connectivity');
      } else if (rtpStats.framesDecoded === 0) {
        console.error('   ❌ RTP PACKETS RECEIVED BUT NO FRAMES DECODED!');
        console.error('   ❌ This indicates a CODEC/DECODER issue');
        console.error('   💡 Check: Codec compatibility, Browser decoder support');
      } else {
        console.log(`   ✅ Video is receiving and decoding frames!`);
      }
    } else {
      console.warn('   ⚠️ Could not find inbound-rtp stats');
    }
    
    // Find codec stats
    const codecStats = statsArray.find((r: any) => r.type === 'codec');
    if (codecStats) {
      console.log('   📋 Codec Statistics:');
      console.log(`      Codec ID: ${codecStats.codecId || 'N/A'}`);
      console.log(`      MIME type: ${codecStats.mimeType || 'N/A'}`);
      console.log(`      Clock rate: ${codecStats.clockRate || 'N/A'}`);
    }
  } catch (error: any) {
    if (error?.name === 'InvalidStateError' && error?.message?.includes('closed')) {
      console.error('   ❌ Consumer is closed, cannot get stats');
    } else {
      console.error('   ❌ Error getting stats:', error);
    }
  }
  
  // 5. Check Track State
  console.log('\n5️⃣ Checking Track State...');
  const track = videoConsumer.track;
  if (track) {
    console.log(`   Track ID: ${track.id}`);
    console.log(`   Track kind: ${track.kind}`);
    console.log(`   Track enabled: ${track.enabled ? '✅' : '❌'}`);
    console.log(`   Track muted: ${track.muted ? '⚠️ YES' : '✅ NO'}`);
    console.log(`   Track readyState: ${track.readyState}`);
    
    if (track.readyState === 'ended') {
      console.error('   ❌ Track has ended!');
    } else if (track.readyState === 'live') {
      console.log('   ✅ Track is live');
    }
    
    // Get track settings
    try {
      const settings = track.getSettings();
      console.log('   📋 Track settings:', settings);
    } catch (e) {
      console.warn('   ⚠️ Could not get track settings');
    }
  } else {
    console.error('   ❌ Track not found');
  }
  
  // 6. Check Video Element
  console.log('\n6️⃣ Checking Video Element...');
  const videoEl = document.querySelector('video');
  if (videoEl) {
    console.log(`   Video element found: ✅`);
    console.log(`   Has srcObject: ${videoEl.srcObject ? '✅' : '❌'}`);
    console.log(`   Video width: ${videoEl.videoWidth}px ${videoEl.videoWidth > 0 ? '✅' : '❌ (2x2 pixels issue!)'}`);
    console.log(`   Video height: ${videoEl.videoHeight}px ${videoEl.videoHeight > 0 ? '✅' : '❌ (2x2 pixels issue!)'}`);
    console.log(`   Autoplay: ${videoEl.autoplay ? '✅' : '❌'}`);
    console.log(`   Muted: ${videoEl.muted ? '✅' : '❌'}`);
    console.log(`   Paused: ${videoEl.paused ? '❌ YES' : '✅ NO'}`);
    console.log(`   Ready state: ${videoEl.readyState}`);
    console.log(`   Is visible: ${videoEl.offsetParent !== null ? '✅' : '❌'}`);
    
    // Check if stream is attached
    if (videoEl.srcObject) {
      const stream = videoEl.srcObject as MediaStream;
      const videoTracks = stream.getVideoTracks();
      console.log(`   Video tracks in stream: ${videoTracks.length}`);
      if (videoTracks.length > 0) {
        const videoTrack = videoTracks[0];
        const trackMatches = videoTrack.id === track?.id;
        console.log(`   Track ID matches: ${trackMatches ? '✅' : '❌'}`);
        if (!trackMatches) {
          console.error(`   ❌ TRACK ID MISMATCH!`);
          console.error(`   💡 Video element track ID: ${videoTrack.id}`);
          console.error(`   💡 Consumer track ID: ${track?.id || 'N/A'}`);
          console.error(`   💡 This means the wrong track is attached to the video element`);
          console.error(`   💡 The video element should have the consumer's track`);
        }
      }
    }
    
    // Diagnose 2x2 pixels issue
    if ((videoEl.videoWidth === 0 || videoEl.videoWidth <= 2) && (videoEl.videoHeight === 0 || videoEl.videoHeight <= 2) && track?.readyState === 'live') {
      console.error('   ❌ 2X2 PIXELS ISSUE DETECTED!');
      console.error(`   💡 Video dimensions: ${videoEl.videoWidth}x${videoEl.videoHeight} (should be > 2x2)`);
      console.error('   💡 Track is live but video element has no actual frames');
      
      // Check transport state
      const transport = (window as any).__mediasoup_transport;
      if (transport) {
        const connectionState = transport.connectionState || 'unknown';
        const iceConnectionState = (transport as any).iceConnectionState || 'unknown';
        const iceGatheringState = (transport as any).iceGatheringState || 'unknown';
        
        console.error(`   💡 Transport connectionState: ${connectionState} (should be "connected")`);
        console.error(`   💡 Transport iceConnectionState: ${iceConnectionState}`);
        console.error(`   💡 Transport iceGatheringState: ${iceGatheringState}`);
        
        if (connectionState !== 'connected') {
          console.error('   ❌ ROOT CAUSE: TRANSPORT NOT CONNECTED!');
          console.error('   ❌ Transport must be "connected" to receive RTP packets');
          console.error('   💡 Transport states: new → connecting → connected');
          
          if (connectionState === 'new') {
            console.error('   💡 Transport is still in "new" state');
            console.error('   💡 This means the connect event has not fired yet');
            console.error('   💡 Check: ICE candidates gathering, DTLS handshake');
          } else if (connectionState === 'connecting') {
            console.error('   💡 Transport is "connecting" - waiting for connection...');
          } else if (connectionState === 'failed' || connectionState === 'disconnected') {
            console.error(`   💡 Transport connection ${connectionState} - check network/ICE`);
          }
        } else {
          console.error('   ⚠️ Transport says "connected" but no RTP packets received');
          console.error('   💡 This might indicate:');
          console.error('      - Consumer not resumed');
          console.error('      - Producer not active');
          console.error('      - Network/firewall blocking RTP');
        }
      } else {
        console.error('   ❌ Transport not found in window.__mediasoup_transport');
      }
      
      console.error('   💡 Other possible causes:');
      console.error('      1. Codec mismatch preventing decoding');
      console.error('      2. Decoder not producing frames');
      console.error('      3. Track is muted (no data being received)');
    }
  } else {
    console.error('   ❌ Video element not found in DOM');
  }
  
  // 7. Summary & Recommendations
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 DIAGNOSTIC SUMMARY');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  // Collect issues
  const issues: string[] = [];
  
  if (videoConsumer.closed) {
    issues.push('Consumer is closed');
  }
  if (videoConsumer.paused) {
    issues.push('Consumer is paused');
  }
  if (track && !track.enabled) {
    issues.push('Track is disabled');
  }
  if (track && track.readyState === 'ended') {
    issues.push('Track has ended');
  }
  if (videoEl && videoEl.videoWidth === 0) {
    issues.push('Video element has no dimensions (2x2 pixels)');
  }
  if (videoEl && videoEl.paused) {
    issues.push('Video element is paused');
  }
  
  if (issues.length === 0) {
    console.log('✅ No obvious issues detected');
    console.log('💡 If video still not showing, check:');
    console.log('   - Browser console for decoder errors');
    console.log('   - Network tab for RTP packet reception');
    console.log('   - Try different browser (Chrome/Firefox)');
  } else {
    console.log('❌ Issues detected:');
    issues.forEach((issue, i) => {
      console.log(`   ${i + 1}. ${issue}`);
    });
  }
  
  console.log('\n💡 Quick Fixes to Try:');
  console.log('   1. Ensure video element is playing: videoEl.play()');
  console.log('   2. Check codec compatibility (VP8/H264)');
  console.log('   3. Verify RTP packets are being received');
  console.log('   4. Check if frames are being decoded');
  console.log('   5. Try different browser');
  console.log('   6. Check browser hardware acceleration');
  
  console.log('\n✅ Diagnostic complete!\n');
}

/**
 * Check WebRTC Stats
 */
export async function checkWebRTCStats(): Promise<void> {
  console.log('📊 Checking WebRTC Statistics...\n');
  
  const consumers = (window as any).__mediasoup_consumers || [];
  const videoConsumer = consumers.find((c: any) => c.kind === 'video');
  const audioConsumer = consumers.find((c: any) => c.kind === 'audio');
  
  if (videoConsumer) {
    try {
      if (videoConsumer.closed) {
        console.warn('⚠️ Video consumer is closed, cannot get stats');
        return;
      }
      
      const stats = await videoConsumer.getStats();
      const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
      
      statsArray.forEach((report: any) => {
        if (report.type === 'inbound-rtp') {
          console.log('📹 Video RTP Stats:');
          console.log(`   Bytes received: ${report.bytesReceived || 0}`);
          console.log(`   Packets received: ${report.packetsReceived || 0}`);
          console.log(`   Packets lost: ${report.packetsLost || 0}`);
          console.log(`   Frames per second: ${report.framesPerSecond || 'N/A'}`);
          console.log(`   Frames decoded: ${report.framesDecoded || 'N/A'}`);
          console.log(`   Frame width: ${report.frameWidth || 'N/A'}`);
          console.log(`   Frame height: ${report.frameHeight || 'N/A'}`);
          console.log(`   Jitter: ${report.jitter || 'N/A'}`);
          console.log(`   Codec ID: ${report.codecId || 'N/A'}`);
        }
        if (report.type === 'codec') {
          console.log('📋 Codec Info:');
          console.log(`   Codec ID: ${report.codecId || 'N/A'}`);
          console.log(`   MIME type: ${report.mimeType || 'N/A'}`);
          console.log(`   Clock rate: ${report.clockRate || 'N/A'}`);
        }
      });
    } catch (error: any) {
      if (error?.name === 'InvalidStateError' && error?.message?.includes('closed')) {
        console.warn('⚠️ Consumer is closed, cannot get stats');
      } else {
        console.log('❌ Error getting video stats:', error);
      }
    }
  } else {
    console.log('❌ Video consumer not found');
  }
  
  if (audioConsumer) {
    try {
      if (audioConsumer.closed) {
        console.warn('⚠️ Audio consumer is closed, cannot get stats');
        return;
      }
      
      const stats = await audioConsumer.getStats();
      const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
      
      statsArray.forEach((report: any) => {
        if (report.type === 'inbound-rtp') {
          console.log('🔊 Audio RTP Stats:');
          console.log(`   Bytes received: ${report.bytesReceived || 0}`);
          console.log(`   Packets received: ${report.packetsReceived || 0}`);
          console.log(`   Packets lost: ${report.packetsLost || 0}`);
          console.log(`   Jitter: ${report.jitter || 'N/A'}`);
        }
      });
    } catch (error: any) {
      if (error?.name === 'InvalidStateError' && error?.message?.includes('closed')) {
        console.warn('⚠️ Consumer is closed, cannot get stats');
      } else {
        console.log('❌ Error getting audio stats:', error);
      }
    }
  } else {
    console.log('❌ Audio consumer not found');
  }
}

/**
 * Monitor WebSocket Messages (if available)
 */
export function monitorWebSocket(): void {
  console.log('📡 Monitoring WebSocket messages...\n');
  
  const ws = (window as any).__mediasoup_ws;
  if (ws) {
    const originalOnMessage = ws.onmessage;
    
    ws.onmessage = function(event: MessageEvent) {
      try {
        const message = JSON.parse(event.data);
        console.log('📥 Received:', message.type, message);
      } catch (error) {
        console.log('📥 Received (non-JSON):', event.data);
      }
      
      if (originalOnMessage) {
        originalOnMessage.call(this, event);
      }
    };
    
    const originalSend = ws.send.bind(ws);
    ws.send = function(data: string | ArrayBuffer) {
      try {
        const message = JSON.parse(data as string);
        console.log('📤 Sending:', message.type, message);
      } catch (error) {
        console.log('📤 Sending (non-JSON):', data);
      }
      originalSend(data);
    };
    
    console.log('✅ WebSocket monitoring enabled');
    console.log('   All messages will be logged to console');
  } else {
    console.log('❌ WebSocket not found');
    console.log('   WebSocket is managed internally and may not be accessible');
    console.log('   Check browser Network tab for WebSocket messages');
  }
}

/**
 * Check Critical Issue #1: Transport Connection Failures (DTLS/ICE)
 */
export async function checkTransportConnectionFailures(): Promise<void> {
  console.log('🔍 ========== CHECKING TRANSPORT CONNECTION FAILURES (DTLS/ICE) ==========\n');
  
  const transport = (window as any).__mediasoup_transport;
  if (!transport) {
    console.error('❌ Transport not found');
    console.error('💡 Transport should be available after joining room');
    return;
  }
  
  // Check connection state
  console.log('1️⃣ Transport Connection State:');
  const connectionState = transport.connectionState || 'unknown';
  console.log(`   Connection State: ${connectionState}`);
  
  if (connectionState === 'connected') {
    console.log('   ✅ Transport is connected');
  } else if (connectionState === 'connecting') {
    console.warn('   ⚠️ Transport is still connecting...');
    console.warn('   💡 This may indicate slow ICE gathering or DTLS handshake');
  } else if (connectionState === 'failed') {
    console.error('   ❌ Transport connection FAILED!');
  } else if (connectionState === 'disconnected') {
    console.error('   ❌ Transport disconnected');
  } else if (connectionState === 'closed') {
    console.error('   ❌ Transport is closed');
  }
  
  // Check ICE connection state
  console.log('\n2️⃣ ICE Connection State:');
  const iceConnectionState = (transport as any).iceConnectionState || 
                             (transport as any).iceState || 
                             'unknown';
  console.log(`   ICE State: ${iceConnectionState}`);
  
  if (iceConnectionState === 'connected' || iceConnectionState === 'completed') {
    console.log('   ✅ ICE connection established');
  } else if (iceConnectionState === 'checking') {
    console.warn('   ⚠️ ICE is checking candidates...');
    console.warn('   💡 This may take time if TURN servers are needed');
  } else if (iceConnectionState === 'failed') {
    console.error('   ❌ ICE connection FAILED!');
    console.error('   💡 Possible causes:');
    console.error('      - No TURN servers configured');
    console.error('      - TURN servers not accessible');
    console.error('      - Firewall blocking UDP/TCP');
    console.error('      - NAT traversal failed');
  } else if (iceConnectionState === 'disconnected') {
    console.error('   ❌ ICE disconnected');
  }
  
  // Check ICE gathering state
  console.log('\n3️⃣ ICE Gathering State:');
  const iceGatheringState = (transport as any).iceGatheringState || 'unknown';
  console.log(`   ICE Gathering: ${iceGatheringState}`);
  
  if (iceGatheringState === 'complete') {
    console.log('   ✅ ICE gathering complete');
  } else if (iceGatheringState === 'gathering') {
    console.warn('   ⚠️ ICE is still gathering candidates...');
  }
  
  // Check DTLS state
  console.log('\n4️⃣ DTLS State:');
  const dtlsState = (transport as any).dtlsState || 'unknown';
  console.log(`   DTLS State: ${dtlsState}`);
  
  if (dtlsState === 'connected') {
    console.log('   ✅ DTLS handshake successful');
  } else if (dtlsState === 'connecting') {
    console.warn('   ⚠️ DTLS handshake in progress...');
  } else if (dtlsState === 'failed') {
    console.error('   ❌ DTLS handshake FAILED!');
    console.error('   💡 Possible causes:');
    console.error('      - Server certificate issue');
    console.error('      - Server IP misconfiguration (should not use 0.0.0.0)');
    console.error('      - Network blocking DTLS packets');
  } else if (dtlsState === 'closed') {
    console.error('   ❌ DTLS connection closed');
  }
  
  // Get ICE candidates if available
  console.log('\n5️⃣ ICE Candidates:');
  try {
    const stats = await transport.getStats();
    const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
    
    const localCandidates = statsArray.filter((r: any) => r.type === 'local-candidate');
    const remoteCandidates = statsArray.filter((r: any) => r.type === 'remote-candidate');
    const candidatePairs = statsArray.filter((r: any) => r.type === 'candidate-pair');
    
    console.log(`   Local candidates: ${localCandidates.length}`);
    console.log(`   Remote candidates: ${remoteCandidates.length}`);
    console.log(`   Candidate pairs: ${candidatePairs.length}`);
    
    if (candidatePairs.length > 0) {
      const activePair = candidatePairs.find((p: any) => p.selected || p.nominated);
      if (activePair) {
        console.log('   ✅ Active candidate pair found');
        console.log(`   Local candidate type: ${activePair.localCandidateId || 'N/A'}`);
        console.log(`   Remote candidate type: ${activePair.remoteCandidateId || 'N/A'}`);
        
        // Check if using TURN relay
        const localCandidate = localCandidates.find((c: any) => c.id === activePair.localCandidateId);
        if (localCandidate) {
          const candidateType = localCandidate.candidateType || localCandidate.type || 'unknown';
          console.log(`   Candidate type: ${candidateType}`);
          if (candidateType === 'relay') {
            console.log('   ✅ Using TURN relay (good for NAT traversal)');
          } else if (candidateType === 'host') {
            console.log('   ✅ Using direct connection (host)');
          } else if (candidateType === 'srflx') {
            console.log('   ✅ Using STUN reflexive (NAT traversal)');
          }
        }
      } else {
        console.warn('   ⚠️ No active candidate pair selected');
      }
    }
  } catch (error: any) {
    console.warn('   ⚠️ Could not get transport stats:', error.message);
  }
  
  // Summary
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 TRANSPORT CONNECTION DIAGNOSIS:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const issues: string[] = [];
  if (connectionState === 'failed' || connectionState === 'disconnected' || connectionState === 'closed') {
    issues.push(`Transport connection: ${connectionState}`);
  }
  if (iceConnectionState === 'failed') {
    issues.push('ICE connection failed');
  }
  if (dtlsState === 'failed') {
    issues.push('DTLS handshake failed');
  }
  
  if (issues.length === 0) {
    if (connectionState === 'connected' && iceConnectionState === 'connected' && dtlsState === 'connected') {
      console.log('✅ All transport checks passed!');
    } else {
      console.log('⚠️ Transport is still connecting...');
      console.log('💡 Wait a few seconds and check again');
    }
  } else {
    console.log('❌ Issues detected:');
    issues.forEach((issue, i) => {
      console.log(`   ${i + 1}. ${issue}`);
    });
    console.log('\n💡 Troubleshooting steps:');
    console.log('   1. Check TURN server configuration');
    console.log('   2. Verify firewall allows UDP/TCP traffic');
    console.log('   3. Check server IP configuration (should not be 0.0.0.0)');
    console.log('   4. Try different network (mobile hotspot)');
    console.log('   5. Check browser console for detailed errors');
  }
  
  console.log('\n✅ Transport connection check complete!\n');
}

/**
 * Check Critical Issue #2: TURN Server Not Working When Direct Connection Fails
 */
export async function checkTURNServer(): Promise<void> {
  console.log('🔍 ========== CHECKING TURN SERVER CONFIGURATION ==========\n');
  
  const transport = (window as any).__mediasoup_transport;
  if (!transport) {
    console.error('❌ Transport not found');
    return;
  }
  
  // Check ICE servers configuration
  console.log('1️⃣ ICE Servers Configuration:');
  const device = (window as any).__mediasoup_device;
  if (device) {
    // Try to get ICE servers from transport or device
    const iceServers = (transport as any).iceServers || 
                       (device as any).iceServers ||
                       (window as any).__mediasoup_ice_servers;
    
    if (iceServers && Array.isArray(iceServers)) {
      console.log(`   Found ${iceServers.length} ICE server(s):`);
      let hasSTUN = false;
      let hasTURN = false;
      
      iceServers.forEach((server: any, index: number) => {
        const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
        const isTURN = urls.some((url: string) => url.includes('turn:'));
        const isSTUN = urls.some((url: string) => url.includes('stun:'));
        
        if (isTURN) {
          hasTURN = true;
          console.log(`   ${index + 1}. TURN server: ${urls.join(', ')}`);
          if (server.username) {
            console.log(`      Username: ${server.username}`);
          }
        } else if (isSTUN) {
          hasSTUN = true;
          console.log(`   ${index + 1}. STUN server: ${urls.join(', ')}`);
        } else {
          console.log(`   ${index + 1}. Unknown: ${urls.join(', ')}`);
        }
      });
      
      if (hasTURN) {
        console.log('   ✅ TURN servers configured');
      } else {
        console.error('   ❌ NO TURN SERVERS CONFIGURED!');
        console.error('   💡 TURN servers are required when direct connection fails');
        console.error('   💡 Add TURN servers to transport configuration');
      }
      
      if (hasSTUN) {
        console.log('   ✅ STUN servers configured');
      } else {
        console.warn('   ⚠️ No STUN servers configured');
      }
    } else {
      console.warn('   ⚠️ Could not find ICE servers configuration');
      console.warn('   💡 Check transport creation code for ICE servers');
    }
  } else {
    console.warn('   ⚠️ Device not found');
  }
  
  // Check actual ICE candidate usage
  console.log('\n2️⃣ ICE Candidate Usage:');
  try {
    const stats = await transport.getStats();
    const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
    
    const localCandidates = statsArray.filter((r: any) => r.type === 'local-candidate');
    const candidatePairs = statsArray.filter((r: any) => r.type === 'candidate-pair');
    
    const hostCandidates = localCandidates.filter((c: any) => 
      (c.candidateType || c.type) === 'host'
    );
    const srflxCandidates = localCandidates.filter((c: any) => 
      (c.candidateType || c.type) === 'srflx'
    );
    const relayCandidates = localCandidates.filter((c: any) => 
      (c.candidateType || c.type) === 'relay'
    );
    
    console.log(`   Host candidates: ${hostCandidates.length} (direct connection)`);
    console.log(`   SRFLX candidates: ${srflxCandidates.length} (STUN reflexive)`);
    console.log(`   Relay candidates: ${relayCandidates.length} (TURN relay)`);
    
    if (relayCandidates.length === 0) {
      console.warn('   ⚠️ No TURN relay candidates gathered');
      console.warn('   💡 This may indicate TURN servers are not accessible');
    }
    
    // Check active candidate pair
    const activePair = candidatePairs.find((p: any) => p.selected || p.nominated);
    if (activePair) {
      const localCandidate = localCandidates.find((c: any) => c.id === activePair.localCandidateId);
      if (localCandidate) {
        const candidateType = localCandidate.candidateType || localCandidate.type || 'unknown';
        console.log(`\n   Active connection type: ${candidateType}`);
        
        if (candidateType === 'relay') {
          console.log('   ✅ Using TURN relay - connection should work through NAT/firewall');
        } else if (candidateType === 'host') {
          console.log('   ✅ Using direct connection (host) - no NAT traversal needed');
        } else if (candidateType === 'srflx') {
          console.log('   ✅ Using STUN reflexive - NAT traversal successful');
        }
      }
    } else {
      console.warn('   ⚠️ No active candidate pair');
      console.warn('   💡 Connection may be failing - check ICE state');
    }
  } catch (error: any) {
    console.warn('   ⚠️ Could not get transport stats:', error.message);
  }
  
  // Test TURN server connectivity (if possible)
  console.log('\n3️⃣ TURN Server Connectivity Test:');
  console.log('   💡 To test TURN server connectivity:');
  console.log('      1. Check browser Network tab for TURN server requests');
  console.log('      2. Monitor ICE candidate gathering in console');
  console.log('      3. If no relay candidates appear, TURN servers may be blocked');
  
  // Summary
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 TURN SERVER DIAGNOSIS:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const issues: string[] = [];
  const transportState = transport.connectionState || 'unknown';
  const iceState = (transport as any).iceConnectionState || (transport as any).iceState || 'unknown';
  
  if (transportState === 'failed' && iceState === 'failed') {
    issues.push('Connection failed - TURN servers may not be working');
  }
  
  if (issues.length === 0) {
    console.log('✅ TURN server check complete');
    console.log('💡 If connection fails, verify TURN servers are accessible');
  } else {
    console.log('❌ Issues detected:');
    issues.forEach((issue, i) => {
      console.log(`   ${i + 1}. ${issue}`);
    });
    console.log('\n💡 Troubleshooting steps:');
    console.log('   1. Verify TURN server URLs are correct');
    console.log('   2. Check TURN server credentials');
    console.log('   3. Test TURN server connectivity from browser');
    console.log('   4. Check firewall allows TURN server traffic');
    console.log('   5. Try alternative TURN servers');
  }
  
  console.log('\n✅ TURN server check complete!\n');
}

/**
 * Check Critical Issue #3: Producer Notifications Not Reaching Admin Panel
 */
export async function checkProducerNotifications(): Promise<void> {
  console.log('🔍 ========== CHECKING PRODUCER NOTIFICATIONS ==========\n');
  
  // Check WebSocket connection
  console.log('1️⃣ WebSocket Connection:');
  const ws = (window as any).__mediasoup_ws;
  if (ws) {
    const wsState = ws.readyState;
    console.log(`   WebSocket state: ${wsState} (${wsState === 1 ? 'OPEN' : wsState === 0 ? 'CONNECTING' : wsState === 2 ? 'CLOSING' : 'CLOSED'})`);
    
    if (wsState === 1) {
      console.log('   ✅ WebSocket is connected');
    } else {
      console.error(`   ❌ WebSocket is not open (state: ${wsState})`);
      console.error('   💡 Producer notifications require active WebSocket connection');
      return;
    }
  } else {
    console.error('   ❌ WebSocket not found');
    console.error('   💡 Check if MediasoupConsumerService is initialized');
    return;
  }
  
  // Check for newProducer event listeners
  console.log('\n2️⃣ Producer Event Handling:');
  const service = (window as any).__mediasoup_service;
  if (service) {
    console.log('   ✅ MediaSoup service found');
    
    // Check if service has producer queue or handlers
    const hasProducerQueue = (service as any).producerQueue !== undefined;
    const hasConsumedProducers = (service as any).consumedProducerIds !== undefined;
    
    console.log(`   Has producer queue: ${hasProducerQueue ? '✅' : '❌'}`);
    console.log(`   Has consumed producers tracking: ${hasConsumedProducers ? '✅' : '❌'}`);
  } else {
    console.warn('   ⚠️ MediaSoup service not found in window');
  }
  
  // Check for received producer notifications
  console.log('\n3️⃣ Producer Notification History:');
  const producerNotifications = (window as any).__mediasoup_producer_notifications || [];
  if (producerNotifications.length > 0) {
    console.log(`   ✅ Received ${producerNotifications.length} producer notification(s):`);
    producerNotifications.forEach((notif: any, index: number) => {
      console.log(`   ${index + 1}. ${notif.type} - Producer ID: ${notif.producerId}, Kind: ${notif.kind}, Time: ${new Date(notif.timestamp).toLocaleTimeString()}`);
    });
  } else {
    console.warn('   ⚠️ No producer notifications recorded');
    console.warn('   💡 This may indicate:');
    console.warn('      - No producers have been created yet');
    console.warn('      - newProducer events are not being received');
    console.warn('      - WebSocket messages are not being parsed correctly');
  }
  
  // Check consumers
  console.log('\n4️⃣ Active Consumers:');
  const consumers = (window as any).__mediasoup_consumers || [];
  if (consumers.length > 0) {
    console.log(`   ✅ Found ${consumers.length} consumer(s):`);
    consumers.forEach((consumer: any, index: number) => {
      console.log(`   ${index + 1}. ${consumer.kind} - Producer ID: ${consumer.producerId}, Consumer ID: ${consumer.id}`);
    });
  } else {
    console.warn('   ⚠️ No consumers found');
    console.warn('   💡 This may indicate:');
    console.warn('      - No producers available in the room');
    console.warn('      - Producer notifications not received');
    console.warn('      - Consumer creation failed');
  }
  
  // Monitor WebSocket for newProducer messages
  console.log('\n5️⃣ Monitoring for newProducer Messages:');
  console.log('   💡 Setting up temporary listener for newProducer events...');
  
  let newProducerReceived = false;
  const timeout = setTimeout(() => {
    if (!newProducerReceived) {
      console.warn('   ⚠️ No newProducer message received in 10 seconds');
      console.warn('   💡 This may indicate:');
      console.warn('      - No active producers in the room');
      console.warn('      - Producer notifications are not being sent');
      console.warn('      - WebSocket message parsing issue');
    }
  }, 10000);
  
  if (ws) {
    const originalOnMessage = ws.onmessage;
    ws.onmessage = function(event: MessageEvent) {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'newProducer' || message.type === 'producerAdded') {
          newProducerReceived = true;
          clearTimeout(timeout);
          console.log('   ✅ newProducer message received!');
          console.log('   Message:', message);
        }
      } catch (error) {
        // Not JSON, ignore
      }
      
      if (originalOnMessage) {
        originalOnMessage.call(this, event);
      }
    };
    
    console.log('   ✅ Listener active for 10 seconds');
    console.log('   💡 If a producer starts streaming, you should see a notification above');
  }
  
  // Summary
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 PRODUCER NOTIFICATION DIAGNOSIS:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const issues: string[] = [];
  if (!ws || ws.readyState !== 1) {
    issues.push('WebSocket not connected');
  }
  if (consumers.length === 0 && producerNotifications.length === 0) {
    issues.push('No producer notifications received');
  }
  
  if (issues.length === 0) {
    console.log('✅ Producer notification check complete');
    console.log('💡 If producers are not appearing, check:');
    console.log('   1. Flutter app is actually streaming');
    console.log('   2. Room ID matches between Flutter and admin panel');
    console.log('   3. Server is sending newProducer events');
  } else {
    console.log('❌ Issues detected:');
    issues.forEach((issue, i) => {
      console.log(`   ${i + 1}. ${issue}`);
    });
    console.log('\n💡 Troubleshooting steps:');
    console.log('   1. Verify WebSocket connection is active');
    console.log('   2. Check server logs for newProducer events');
    console.log('   3. Verify room ID matches between Flutter app and admin panel');
    console.log('   4. Check browser Network tab for WebSocket messages');
    console.log('   5. Enable WebSocket monitoring: monitorWebSocket()');
  }
  
  console.log('\n✅ Producer notification check complete!\n');
}

/**
 * Check Critical Issue #4: Codec Incompatibility Between Flutter and Browser
 */
export async function checkCodecCompatibility(): Promise<void> {
  console.log('🔍 ========== CHECKING CODEC COMPATIBILITY ==========\n');
  
  const device = (window as any).__mediasoup_device;
  if (!device || !device.rtpCapabilities) {
    console.error('❌ Device or RTP capabilities not found');
    console.error('💡 Device must be initialized before checking codecs');
    return;
  }
  
  // Check browser codec support
  console.log('1️⃣ Browser Codec Support:');
  const browserCodecs = device.rtpCapabilities.codecs || [];
  const videoCodecs = browserCodecs.filter((c: any) => c.kind === 'video');
  const audioCodecs = browserCodecs.filter((c: any) => c.kind === 'audio');
  
  console.log(`   Video codecs supported: ${videoCodecs.length}`);
  videoCodecs.forEach((codec: any) => {
    const mimeType = codec.mimeType || 'unknown';
    const isVP8 = mimeType.includes('VP8');
    const isVP9 = mimeType.includes('VP9');
    const isH264 = mimeType.includes('H264') || mimeType.includes('h264');
    const isAV1 = mimeType.includes('AV1');
    
    let compatibility = '';
    if (isVP8) {
      compatibility = '✅ (Common, Flutter supports)';
    } else if (isH264) {
      compatibility = '✅ (Common, Flutter supports)';
    } else if (isVP9) {
      compatibility = '⚠️ (Less common)';
    } else if (isAV1) {
      compatibility = '⚠️ (New, limited support)';
    }
    
    console.log(`     - ${mimeType}${compatibility}`);
  });
  
  console.log(`\n   Audio codecs supported: ${audioCodecs.length}`);
  audioCodecs.forEach((codec: any) => {
    const mimeType = codec.mimeType || 'unknown';
    const isOpus = mimeType.includes('opus') || mimeType.includes('Opus');
    const isPCMU = mimeType.includes('PCMU') || mimeType.includes('pcmu');
    const isPCMA = mimeType.includes('PCMA') || mimeType.includes('pcma');
    
    let compatibility = '';
    if (isOpus) {
      compatibility = '✅ (Common, Flutter supports)';
    } else if (isPCMU || isPCMA) {
      compatibility = '✅ (Common)';
    }
    
    console.log(`     - ${mimeType}${compatibility}`);
  });
  
  // Check negotiated codecs for consumers
  console.log('\n2️⃣ Negotiated Codecs (Active Consumers):');
  const consumers = (window as any).__mediasoup_consumers || [];
  
  if (consumers.length === 0) {
    console.warn('   ⚠️ No consumers found');
    console.warn('   💡 Cannot check negotiated codecs without active consumers');
  } else {
    consumers.forEach((consumer: any, index: number) => {
      console.log(`\n   Consumer ${index + 1} (${consumer.kind}):`);
      
      if (consumer.rtpParameters && consumer.rtpParameters.codecs) {
        const negotiatedCodec = consumer.rtpParameters.codecs[0];
        const mimeType = negotiatedCodec.mimeType || 'unknown';
        
        console.log(`     Negotiated codec: ${mimeType}`);
        console.log(`     Payload type: ${negotiatedCodec.payloadType}`);
        console.log(`     Clock rate: ${negotiatedCodec.clockRate}`);
        
        // Check if negotiated codec is supported by browser
        const browserCodecsForKind = browserCodecs.filter((c: any) => c.kind === consumer.kind);
        const isSupported = browserCodecsForKind.some((c: any) => c.mimeType === mimeType);
        
        if (isSupported) {
          console.log(`     ✅ Codec is supported by browser`);
        } else {
          console.error(`     ❌ CODEC MISMATCH! Browser does not support ${mimeType}`);
          console.error(`     💡 This will prevent decoding and cause video/audio issues`);
          
          // Suggest alternatives
          if (consumer.kind === 'video') {
            const hasVP8 = browserCodecsForKind.some((c: any) => c.mimeType.includes('VP8'));
            const hasH264 = browserCodecsForKind.some((c: any) => c.mimeType.includes('H264') || c.mimeType.includes('h264'));
            
            console.error(`     💡 Browser supports:`);
            if (hasVP8) console.error(`        - VP8 (recommended)`);
            if (hasH264) console.error(`        - H264`);
            console.error(`     💡 Flutter should use one of these codecs`);
          }
        }
      } else {
        console.warn(`     ⚠️ No RTP parameters found`);
      }
    });
  }
  
  // Check for codec-related stats issues
  console.log('\n3️⃣ Codec Decoding Status:');
  for (const consumer of consumers) {
    if (consumer.kind === 'video' && !consumer.closed) {
      try {
        const stats = await consumer.getStats();
        const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
        
        const rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp');
        if (rtpStats) {
          const packetsReceived = rtpStats.packetsReceived || 0;
          const framesDecoded = rtpStats.framesDecoded || 0;
          
          console.log(`   ${consumer.kind} consumer:`);
          console.log(`     Packets received: ${packetsReceived}`);
          console.log(`     Frames decoded: ${framesDecoded}`);
          
          if (packetsReceived > 0 && framesDecoded === 0) {
            console.error(`     ❌ PACKETS RECEIVED BUT NO FRAMES DECODED!`);
            console.error(`     ❌ This indicates a CODEC/DECODER issue`);
            console.error(`     💡 Browser cannot decode the negotiated codec`);
          } else if (framesDecoded > 0) {
            console.log(`     ✅ Frames are being decoded successfully`);
          }
        }
      } catch (error: any) {
        console.warn(`   ⚠️ Could not get stats for ${consumer.kind} consumer:`, error.message);
      }
    }
  }
  
  // Summary
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 CODEC COMPATIBILITY DIAGNOSIS:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const issues: string[] = [];
  const hasVP8 = videoCodecs.some((c: any) => c.mimeType.includes('VP8'));
  const hasH264 = videoCodecs.some((c: any) => c.mimeType.includes('H264') || c.mimeType.includes('h264'));
  
  if (!hasVP8 && !hasH264) {
    issues.push('Browser does not support common video codecs (VP8/H264)');
  }
  
  for (const consumer of consumers) {
    if (consumer.rtpParameters && consumer.rtpParameters.codecs) {
      const negotiatedCodec = consumer.rtpParameters.codecs[0].mimeType;
      const browserCodecsForKind = browserCodecs.filter((c: any) => c.kind === consumer.kind);
      const isSupported = browserCodecsForKind.some((c: any) => c.mimeType === negotiatedCodec);
      
      if (!isSupported) {
        issues.push(`Codec mismatch: ${negotiatedCodec} not supported by browser`);
      }
    }
  }
  
  if (issues.length === 0) {
    console.log('✅ Codec compatibility check passed');
    console.log('💡 Recommended codecs for Flutter:');
    if (hasVP8) console.log('   - VP8 (preferred for web compatibility)');
    if (hasH264) console.log('   - H264 (good compatibility)');
  } else {
    console.log('❌ Issues detected:');
    issues.forEach((issue, i) => {
      console.log(`   ${i + 1}. ${issue}`);
    });
    console.log('\n💡 Troubleshooting steps:');
    console.log('   1. Configure Flutter to use VP8 or H264 codec');
    console.log('   2. Verify server codec negotiation logic');
    console.log('   3. Check browser codec support (try different browser)');
    console.log('   4. Ensure RTP capabilities are exchanged correctly');
  }
  
  console.log('\n✅ Codec compatibility check complete!\n');
}

/**
 * Check Critical Issue #5: Consumer Not Resuming After Creation
 */
export async function checkConsumerResume(): Promise<void> {
  console.log('🔍 ========== CHECKING CONSUMER RESUME STATUS ==========\n');
  
  const consumers = (window as any).__mediasoup_consumers || [];
  
  if (consumers.length === 0) {
    console.warn('⚠️ No consumers found');
    console.warn('💡 Cannot check resume status without consumers');
    return;
  }
  
  console.log(`Found ${consumers.length} consumer(s):\n`);
  
  let pausedCount = 0;
  let closedCount = 0;
  let resumedCount = 0;
  
  for (let i = 0; i < consumers.length; i++) {
    const consumer = consumers[i];
    console.log(`${i + 1}. Consumer ${consumer.id} (${consumer.kind}):`);
    console.log(`   Producer ID: ${consumer.producerId}`);
    console.log(`   Closed: ${consumer.closed ? '❌ YES' : '✅ NO'}`);
    console.log(`   Paused: ${consumer.paused ? '❌ YES' : '✅ NO'}`);
    
    if (consumer.closed) {
      closedCount++;
      console.log('   ⚠️ Consumer is closed - cannot receive data');
    } else if (consumer.paused) {
      pausedCount++;
      console.error('   ❌ Consumer is PAUSED - not receiving data!');
      console.error('   💡 Consumer must be resumed to receive media');
      console.error('   💡 Check if resumeConsumer was called after creation');
      
      // Try to get stats to confirm
      try {
        const stats = await consumer.getStats();
        const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
        const rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp');
        
        if (rtpStats) {
          const packetsReceived = rtpStats.packetsReceived || 0;
          console.log(`   📊 Packets received: ${packetsReceived}`);
          
          if (packetsReceived === 0) {
            console.error('   ❌ Confirmed: No packets received (consumer is paused)');
          }
        }
      } catch (error: any) {
        console.warn(`   ⚠️ Could not get stats: ${error.message}`);
      }
    } else {
      resumedCount++;
      console.log('   ✅ Consumer is resumed - should be receiving data');
      
      // Verify with stats
      try {
        const stats = await consumer.getStats();
        const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
        const rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp');
        
        if (rtpStats) {
          const packetsReceived = rtpStats.packetsReceived || 0;
          const framesDecoded = rtpStats.framesDecoded || 0;
          
          console.log(`   📊 Packets received: ${packetsReceived}`);
          if (consumer.kind === 'video') {
            console.log(`   📊 Frames decoded: ${framesDecoded}`);
          }
          
          if (packetsReceived > 0) {
            console.log('   ✅ Confirmed: Receiving data');
          } else {
            console.warn('   ⚠️ Consumer resumed but no packets received yet');
            console.warn('   💡 May need to wait a moment for data to start flowing');
          }
        }
      } catch (error: any) {
        console.warn(`   ⚠️ Could not get stats: ${error.message}`);
      }
    }
    
    // Check track state
    if (consumer.track) {
      console.log(`   Track readyState: ${consumer.track.readyState}`);
      console.log(`   Track enabled: ${consumer.track.enabled ? '✅' : '❌'}`);
      
      if (consumer.track.readyState === 'ended') {
        console.error('   ❌ Track has ended');
      }
    }
    
    console.log('');
  }
  
  // Summary
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 CONSUMER RESUME DIAGNOSIS:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`Total consumers: ${consumers.length}`);
  console.log(`Resumed: ${resumedCount} ✅`);
  console.log(`Paused: ${pausedCount} ${pausedCount > 0 ? '❌' : '✅'}`);
  console.log(`Closed: ${closedCount} ${closedCount > 0 ? '❌' : '✅'}`);
  
  if (pausedCount > 0) {
    console.log('\n❌ ISSUE DETECTED: Some consumers are paused!');
    console.log('💡 Consumers are created paused by default and must be resumed');
    console.log('💡 Check your code for:');
    console.log('   1. resumeConsumer() call after consumer creation');
    console.log('   2. Server-side resumeConsumer handler');
    console.log('   3. Consumer resume callback/event handling');
    
    console.log('\n💡 Quick fix (for testing):');
    console.log('   consumers.forEach(c => { if (!c.closed && c.paused) c.resume(); });');
  } else if (closedCount > 0) {
    console.log('\n⚠️ Some consumers are closed');
    console.log('💡 Closed consumers cannot receive data');
    console.log('💡 Check for transport close events or producer close events');
  } else {
    console.log('\n✅ All active consumers are resumed!');
  }
  
  console.log('\n✅ Consumer resume check complete!\n');
}

/**
 * Video Element Rendering Check - Comprehensive video rendering diagnostics
 * Checks: Video element rendering, track state, MediaStream attachment, automatic issue detection
 */
export async function checkVideoRendering(): Promise<void> {
  console.log('🔍 ========== CHECKING VIDEO ELEMENT RENDERING ==========\n');
  
  interface RenderingIssue {
    severity: 'error' | 'warning' | 'info';
    category: string;
    message: string;
    fix?: string;
  }
  
  const issues: RenderingIssue[] = [];
  
  // 1. Video Element Checks - Is video rendering?
  console.log('1️⃣ Video Element Checks - Is video rendering?');
  const videoEl = document.querySelector('video') as HTMLVideoElement;
  
  if (!videoEl) {
    issues.push({
      severity: 'error',
      category: 'Video Element',
      message: 'Video element not found in DOM',
      fix: 'Ensure video element exists with id="remote-video" or querySelector("video")'
    });
    console.error('   ❌ Video element not found');
    console.error('   💡 Check if video element is rendered in the DOM');
  } else {
    console.log('   ✅ Video element found');
    console.log(`   Element ID: ${videoEl.id || 'none'}`);
    console.log(`   Element tag: ${videoEl.tagName}`);
    
    // Check video dimensions
    const videoWidth = videoEl.videoWidth;
    const videoHeight = videoEl.videoHeight;
    console.log(`   Video dimensions: ${videoWidth}x${videoHeight}`);
    
    if (videoWidth === 0 || videoHeight === 0) {
      issues.push({
        severity: 'error',
        category: 'Video Rendering',
        message: `Video has no dimensions (${videoWidth}x${videoHeight}) - not rendering`,
        fix: 'Check track state, MediaStream attachment, and codec compatibility'
      });
      console.error(`   ❌ Video has no dimensions (${videoWidth}x${videoHeight})`);
    } else if (videoWidth <= 2 && videoHeight <= 2) {
      issues.push({
        severity: 'error',
        category: 'Video Rendering',
        message: `Video is 2x2 pixels - not rendering properly`,
        fix: 'Check consumer resume status, transport connection, and codec decoding'
      });
      console.error(`   ❌ Video is only ${videoWidth}x${videoHeight} pixels (2x2 issue)`);
    } else {
      console.log(`   ✅ Video has valid dimensions (${videoWidth}x${videoHeight})`);
    }
    
    // Check video element properties
    console.log('\n   Video Element Properties:');
    console.log(`   Has srcObject: ${videoEl.srcObject ? '✅' : '❌'}`);
    console.log(`   Autoplay: ${videoEl.autoplay ? '✅' : '❌'}`);
    console.log(`   Muted: ${videoEl.muted ? '✅' : '❌'}`);
    console.log(`   Paused: ${videoEl.paused ? '❌ YES' : '✅ NO'}`);
    console.log(`   Ready state: ${videoEl.readyState} (4 = HAVE_ENOUGH_DATA)`);
    console.log(`   Is visible: ${videoEl.offsetParent !== null ? '✅' : '❌'}`);
    console.log(`   Display style: ${window.getComputedStyle(videoEl).display}`);
    console.log(`   Visibility: ${window.getComputedStyle(videoEl).visibility}`);
    console.log(`   Opacity: ${window.getComputedStyle(videoEl).opacity}`);
    
    if (!videoEl.srcObject) {
      issues.push({
        severity: 'error',
        category: 'MediaStream',
        message: 'Video element has no srcObject (MediaStream not attached)',
        fix: 'Attach MediaStream: videoEl.srcObject = stream'
      });
      console.error('   ❌ Video element has no srcObject');
    }
    
    if (videoEl.paused) {
      issues.push({
        severity: 'warning',
        category: 'Video Playback',
        message: 'Video element is paused',
        fix: 'Call videoEl.play() to start playback'
      });
      console.warn('   ⚠️ Video element is paused');
    }
    
    if (videoEl.readyState < 4) {
      issues.push({
        severity: 'warning',
        category: 'Video Playback',
        message: `Video readyState is ${videoEl.readyState} (should be 4 = HAVE_ENOUGH_DATA)`,
        fix: 'Wait for video to load or check if data is being received'
      });
      console.warn(`   ⚠️ Video readyState: ${videoEl.readyState} (should be 4)`);
    }
    
    if (videoEl.offsetParent === null) {
      issues.push({
        severity: 'warning',
        category: 'Video Visibility',
        message: 'Video element is not visible (offsetParent is null)',
        fix: 'Check CSS: display, visibility, opacity, or parent element visibility'
      });
      console.warn('   ⚠️ Video element is not visible');
    }
  }
  
  // 2. Track State Validation - Is track live?
  console.log('\n2️⃣ Track State Validation - Is track live?');
  const consumers = (window as any).__mediasoup_consumers || [];
  const videoConsumer = consumers.find((c: any) => c.kind === 'video');
  
  if (!videoConsumer) {
    issues.push({
      severity: 'error',
      category: 'Consumer',
      message: 'Video consumer not found',
      fix: 'Check if producer exists and consumer was created'
    });
    console.error('   ❌ Video consumer not found');
  } else {
    console.log('   ✅ Video consumer found');
    console.log(`   Consumer ID: ${videoConsumer.id}`);
    console.log(`   Producer ID: ${videoConsumer.producerId}`);
    console.log(`   Consumer closed: ${videoConsumer.closed ? '❌ YES' : '✅ NO'}`);
    console.log(`   Consumer paused: ${videoConsumer.paused ? '❌ YES' : '✅ NO'}`);
    
    if (videoConsumer.closed) {
      issues.push({
        severity: 'error',
        category: 'Consumer',
        message: 'Video consumer is closed',
        fix: 'Check transport state and producer status'
      });
      console.error('   ❌ Consumer is closed');
    }
    
    if (videoConsumer.paused) {
      issues.push({
        severity: 'error',
        category: 'Consumer',
        message: 'Video consumer is paused - not receiving data',
        fix: 'Call resumeConsumer() to start receiving data'
      });
      console.error('   ❌ Consumer is paused');
    }
    
    // Check track
    const track = videoConsumer.track;
    if (!track) {
      issues.push({
        severity: 'error',
        category: 'Track',
        message: 'Consumer has no track',
        fix: 'Check consumer creation and track assignment'
      });
      console.error('   ❌ Consumer has no track');
    } else {
      console.log('\n   Track Details:');
      console.log(`   Track ID: ${track.id}`);
      console.log(`   Track kind: ${track.kind}`);
      console.log(`   Track enabled: ${track.enabled ? '✅' : '❌'}`);
      console.log(`   Track muted: ${track.muted ? '⚠️ YES' : '✅ NO'}`);
      console.log(`   Track readyState: ${track.readyState}`);
      
      if (track.readyState === 'live') {
        console.log('   ✅ Track is LIVE');
      } else if (track.readyState === 'ended') {
        issues.push({
          severity: 'error',
          category: 'Track',
          message: 'Track has ended',
          fix: 'Check if producer stopped or transport closed'
        });
        console.error('   ❌ Track has ended');
      } else {
        issues.push({
          severity: 'warning',
          category: 'Track',
          message: `Track readyState is "${track.readyState}" (should be "live")`,
          fix: 'Wait for track to become live or check producer status'
        });
        console.warn(`   ⚠️ Track readyState: ${track.readyState}`);
      }
      
      if (!track.enabled) {
        issues.push({
          severity: 'error',
          category: 'Track',
          message: 'Track is disabled',
          fix: 'Enable track: track.enabled = true'
        });
        console.error('   ❌ Track is disabled');
      }
      
      // Get track settings
      try {
        const settings = track.getSettings();
        console.log('\n   Track Settings:');
        console.log(`   Width: ${settings.width || 'N/A'}`);
        console.log(`   Height: ${settings.height || 'N/A'}`);
        console.log(`   Frame rate: ${settings.frameRate || 'N/A'}`);
        console.log(`   Aspect ratio: ${settings.aspectRatio || 'N/A'}`);
      } catch (e) {
        console.warn('   ⚠️ Could not get track settings');
      }
      
      // Get track capabilities
      try {
        const capabilities = track.getCapabilities();
        console.log('\n   Track Capabilities:');
        console.log(`   Supported widths: ${capabilities.width?.min || 'N/A'} - ${capabilities.width?.max || 'N/A'}`);
        console.log(`   Supported heights: ${capabilities.height?.min || 'N/A'} - ${capabilities.height?.max || 'N/A'}`);
        console.log(`   Supported frame rates: ${capabilities.frameRate?.min || 'N/A'} - ${capabilities.frameRate?.max || 'N/A'}`);
      } catch (e) {
        console.warn('   ⚠️ Could not get track capabilities');
      }
    }
  }
  
  // 3. MediaStream Verification - Is stream attached?
  console.log('\n3️⃣ MediaStream Verification - Is stream attached?');
  
  if (videoEl && videoEl.srcObject) {
    const stream = videoEl.srcObject as MediaStream;
    console.log('   ✅ MediaStream is attached to video element');
    console.log(`   Stream ID: ${stream.id}`);
    
    const videoTracks = stream.getVideoTracks();
    const audioTracks = stream.getAudioTracks();
    
    console.log(`   Video tracks in stream: ${videoTracks.length}`);
    console.log(`   Audio tracks in stream: ${audioTracks.length}`);
    
    if (videoTracks.length === 0) {
      issues.push({
        severity: 'error',
        category: 'MediaStream',
        message: 'MediaStream has no video tracks',
        fix: 'Add video track to stream: stream.addTrack(videoTrack)'
      });
      console.error('   ❌ MediaStream has no video tracks');
    } else {
      const streamVideoTrack = videoTracks[0];
      console.log(`   Stream video track ID: ${streamVideoTrack.id}`);
      console.log(`   Stream video track enabled: ${streamVideoTrack.enabled ? '✅' : '❌'}`);
      console.log(`   Stream video track readyState: ${streamVideoTrack.readyState}`);
      
      // Check if track matches consumer track
      if (videoConsumer && videoConsumer.track) {
        const trackMatches = streamVideoTrack.id === videoConsumer.track.id;
        console.log(`   Track ID matches consumer: ${trackMatches ? '✅' : '❌'}`);
        
        if (!trackMatches) {
          issues.push({
            severity: 'error',
            category: 'MediaStream',
            message: 'Stream track ID does not match consumer track ID',
            fix: 'Ensure correct track is added to stream: stream.addTrack(consumer.track)'
          });
          console.error('   ❌ Track ID mismatch!');
          console.error(`   Stream track ID: ${streamVideoTrack.id}`);
          console.error(`   Consumer track ID: ${videoConsumer.track.id}`);
        }
      }
      
      // Check stream track state
      if (streamVideoTrack.readyState === 'ended') {
        issues.push({
          severity: 'error',
          category: 'MediaStream',
          message: 'Stream video track has ended',
          fix: 'Check if producer stopped or track was removed'
        });
        console.error('   ❌ Stream video track has ended');
      }
      
      if (!streamVideoTrack.enabled) {
        issues.push({
          severity: 'error',
          category: 'MediaStream',
          message: 'Stream video track is disabled',
          fix: 'Enable track: streamVideoTrack.enabled = true'
        });
        console.error('   ❌ Stream video track is disabled');
      }
    }
    
    // Check stream active state
    console.log(`   Stream active: ${stream.active ? '✅' : '❌'}`);
    if (!stream.active) {
      issues.push({
        severity: 'warning',
        category: 'MediaStream',
        message: 'MediaStream is not active',
        fix: 'Ensure at least one track in stream is enabled and live'
      });
      console.warn('   ⚠️ MediaStream is not active');
    }
  } else {
    issues.push({
      severity: 'error',
      category: 'MediaStream',
      message: 'No MediaStream attached to video element',
      fix: 'Attach MediaStream: videoEl.srcObject = stream'
    });
    console.error('   ❌ No MediaStream attached to video element');
  }
  
  // 4. Automatic Issue Detection - Reports problems
  console.log('\n4️⃣ Automatic Issue Detection - Reports problems');
  
  // Additional checks
  if (videoEl && videoConsumer && !videoConsumer.closed && !videoConsumer.paused) {
    // Check if video is actually playing
    try {
      const stats = await videoConsumer.getStats();
      const statsArray = stats instanceof Map ? Array.from(stats.values()) : Array.isArray(stats) ? stats : [];
      const rtpStats = statsArray.find((r: any) => r.type === 'inbound-rtp');
      
      if (rtpStats) {
        const packetsReceived = rtpStats.packetsReceived || 0;
        const framesDecoded = rtpStats.framesDecoded || 0;
        const framesDropped = rtpStats.framesDropped || 0;
        
        console.log('\n   RTP Statistics:');
        console.log(`   Packets received: ${packetsReceived}`);
        console.log(`   Frames decoded: ${framesDecoded}`);
        console.log(`   Frames dropped: ${framesDropped}`);
        
        if (packetsReceived === 0) {
          issues.push({
            severity: 'error',
            category: 'RTP Reception',
            message: 'No RTP packets received',
            fix: 'Check transport connection, consumer resume, and producer status'
          });
          console.error('   ❌ No RTP packets received');
        } else if (framesDecoded === 0) {
          issues.push({
            severity: 'error',
            category: 'Video Decoding',
            message: 'Packets received but no frames decoded',
            fix: 'Check codec compatibility and browser decoder support'
          });
          console.error('   ❌ Packets received but no frames decoded (codec issue?)');
        } else if (videoWidth === 0 || videoHeight === 0) {
          issues.push({
            severity: 'error',
            category: 'Video Rendering',
            message: 'Frames decoded but video not rendering',
            fix: 'Check video element srcObject, autoplay, and CSS visibility'
          });
          console.error('   ❌ Frames decoded but video not rendering');
        }
      }
    } catch (error: any) {
      console.warn(`   ⚠️ Could not get RTP stats: ${error.message}`);
    }
  }
  
  // Check transport state
  const transport = (window as any).__mediasoup_transport;
  if (transport) {
    const connectionState = transport.connectionState || 'unknown';
    if (connectionState !== 'connected') {
      issues.push({
        severity: 'error',
        category: 'Transport',
        message: `Transport not connected (state: ${connectionState})`,
        fix: 'Wait for transport to connect or check ICE/DTLS state'
      });
    }
  }
  
  // Summary Report
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 AUTOMATIC ISSUE DETECTION REPORT');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const errors = issues.filter(i => i.severity === 'error');
  const warnings = issues.filter(i => i.severity === 'warning');
  const infos = issues.filter(i => i.severity === 'info');
  
  console.log(`\n❌ Errors: ${errors.length}`);
  console.log(`⚠️ Warnings: ${warnings.length}`);
  console.log(`ℹ️ Info: ${infos.length}`);
  
  if (errors.length > 0) {
    console.log('\n❌ CRITICAL ISSUES:');
    errors.forEach((issue, i) => {
      console.log(`\n   ${i + 1}. [${issue.category}] ${issue.message}`);
      if (issue.fix) {
        console.log(`      💡 Fix: ${issue.fix}`);
      }
    });
  }
  
  if (warnings.length > 0) {
    console.log('\n⚠️ WARNINGS:');
    warnings.forEach((issue, i) => {
      console.log(`\n   ${i + 1}. [${issue.category}] ${issue.message}`);
      if (issue.fix) {
        console.log(`      💡 Fix: ${issue.fix}`);
      }
    });
  }
  
  if (issues.length === 0) {
    console.log('\n✅ No issues detected! Video should be rendering correctly.');
    console.log('💡 If video still not showing, check:');
    console.log('   - Browser console for decoder errors');
    console.log('   - Network tab for RTP packet reception');
    console.log('   - CSS styling (display, visibility, opacity)');
    console.log('   - Browser hardware acceleration');
  } else {
    console.log('\n💡 Quick Fixes Summary:');
    const uniqueFixes = [...new Set(issues.map(i => i.fix).filter(Boolean))];
    uniqueFixes.forEach((fix, i) => {
      console.log(`   ${i + 1}. ${fix}`);
    });
  }
  
  // Return issues for programmatic access
  (window as any).__video_rendering_issues = issues;
  
  console.log('\n✅ Video rendering check complete!\n');
  return;
}

/**
 * Check Critical Issue #6: WebSocket Signaling Drops During Active Streaming
 */
export async function checkWebSocketDrops(): Promise<void> {
  console.log('🔍 ========== CHECKING WEBSOCKET SIGNALING DROPS ==========\n');
  
  const ws = (window as any).__mediasoup_ws;
  if (!ws) {
    console.error('❌ WebSocket not found');
    console.error('💡 WebSocket should be available when MediaSoup service is active');
    return;
  }
  
  // Current WebSocket state
  console.log('1️⃣ Current WebSocket State:');
  const wsState = ws.readyState;
  const stateNames: { [key: number]: string } = {
    0: 'CONNECTING',
    1: 'OPEN',
    2: 'CLOSING',
    3: 'CLOSED'
  };
  console.log(`   State: ${wsState} (${stateNames[wsState] || 'UNKNOWN'})`);
  
  if (wsState === 1) {
    console.log('   ✅ WebSocket is currently connected');
  } else {
    console.error(`   ❌ WebSocket is not open (${stateNames[wsState]})`);
    console.error('   💡 WebSocket must be OPEN for signaling to work');
  }
  
  // Check for close events
  console.log('\n2️⃣ WebSocket Close History:');
  const closeHistory = (window as any).__mediasoup_ws_close_history || [];
  if (closeHistory.length > 0) {
    console.warn(`   ⚠️ WebSocket closed ${closeHistory.length} time(s):`);
    closeHistory.forEach((close: any, index: number) => {
      console.warn(`   ${index + 1}. Closed at ${new Date(close.timestamp).toLocaleTimeString()}`);
      console.warn(`      Code: ${close.code}, Reason: ${close.reason || 'none'}`);
      if (close.wasClean) {
        console.warn('      ✅ Clean close');
      } else {
        console.warn('      ❌ Unexpected close');
      }
    });
  } else {
    console.log('   ✅ No close events recorded');
  }
  
  // Check for error events
  console.log('\n3️⃣ WebSocket Error History:');
  const errorHistory = (window as any).__mediasoup_ws_error_history || [];
  if (errorHistory.length > 0) {
    console.error(`   ❌ WebSocket errors: ${errorHistory.length}`);
    errorHistory.forEach((error: any, index: number) => {
      console.error(`   ${index + 1}. Error at ${new Date(error.timestamp).toLocaleTimeString()}`);
      console.error(`      Message: ${error.message || 'unknown'}`);
    });
  } else {
    console.log('   ✅ No errors recorded');
  }
  
  // Monitor WebSocket for drops
  console.log('\n4️⃣ Monitoring WebSocket for Drops (30 seconds):');
  console.log('   💡 Monitoring WebSocket state changes...');
  
  let dropDetected = false;
  let reconnectDetected = false;
  let lastState = wsState;
  
  const monitorInterval = setInterval(() => {
    const currentState = ws.readyState;
    
    if (currentState !== lastState) {
      if (lastState === 1 && currentState !== 1) {
        dropDetected = true;
        console.error(`   ❌ WEBSOCKET DROP DETECTED!`);
        console.error(`   State changed from OPEN (${lastState}) to ${currentState} (${stateNames[currentState]})`);
        console.error(`   Time: ${new Date().toLocaleTimeString()}`);
      } else if (lastState !== 1 && currentState === 1) {
        reconnectDetected = true;
        console.log(`   ✅ WebSocket reconnected`);
        console.log(`   State changed from ${stateNames[lastState]} (${lastState}) to OPEN (${currentState})`);
        console.log(`   Time: ${new Date().toLocaleTimeString()}`);
      }
      
      lastState = currentState;
    }
  }, 1000);
  
  // Stop monitoring after 30 seconds
  setTimeout(() => {
    clearInterval(monitorInterval);
    
    if (!dropDetected && !reconnectDetected) {
      console.log('   ✅ No drops detected during monitoring period');
    }
    
    console.log('\n5️⃣ WebSocket Health Check:');
    const finalState = ws.readyState;
    console.log(`   Final state: ${finalState} (${stateNames[finalState]})`);
    
    if (finalState === 1) {
      console.log('   ✅ WebSocket is stable');
    } else {
      console.error('   ❌ WebSocket is not stable');
    }
    
    // Check if consumers are still active (indicates streaming was happening)
    const consumers = (window as any).__mediasoup_consumers || [];
    if (consumers.length > 0) {
      console.log(`\n   Active consumers during monitoring: ${consumers.length}`);
      console.log('   💡 If WebSocket dropped while consumers were active, streaming would be affected');
    }
  }, 30000);
  
  // Set up event listeners to track future drops
  console.log('\n6️⃣ Setting Up Drop Detection Listeners:');
  
  const originalOnClose = ws.onclose;
  ws.onclose = function(event: CloseEvent) {
    if (!(window as any).__mediasoup_ws_close_history) {
      (window as any).__mediasoup_ws_close_history = [];
    }
    (window as any).__mediasoup_ws_close_history.push({
      timestamp: Date.now(),
      code: event.code,
      reason: event.reason,
      wasClean: event.wasClean
    });
    
    console.error('❌ WebSocket closed!');
    console.error(`   Code: ${event.code}, Reason: ${event.reason || 'none'}`);
    
    if (originalOnClose) {
      originalOnClose.call(this, event);
    }
  };
  
  const originalOnError = ws.onerror;
  ws.onerror = function(event: Event) {
    if (!(window as any).__mediasoup_ws_error_history) {
      (window as any).__mediasoup_ws_error_history = [];
    }
    (window as any).__mediasoup_ws_error_history.push({
      timestamp: Date.now(),
      message: 'WebSocket error'
    });
    
    console.error('❌ WebSocket error!');
    
    if (originalOnError) {
      originalOnError.call(this, event);
    }
  };
  
  console.log('   ✅ Drop detection listeners active');
  console.log('   💡 Future WebSocket drops will be logged');
  
  // Summary
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('📋 WEBSOCKET DROP DIAGNOSIS:');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
  const issues: string[] = [];
  if (wsState !== 1) {
    issues.push('WebSocket is not currently connected');
  }
  if (closeHistory.length > 0) {
    issues.push(`WebSocket closed ${closeHistory.length} time(s)`);
  }
  if (errorHistory.length > 0) {
    issues.push(`WebSocket errors: ${errorHistory.length}`);
  }
  
  if (issues.length === 0) {
    console.log('✅ WebSocket appears stable');
    console.log('💡 Continue monitoring for drops during active streaming');
  } else {
    console.log('❌ Issues detected:');
    issues.forEach((issue, i) => {
      console.log(`   ${i + 1}. ${issue}`);
    });
    console.log('\n💡 Troubleshooting steps:');
    console.log('   1. Check network stability');
    console.log('   2. Verify WebSocket server is not closing connections');
    console.log('   3. Check for proxy/firewall timeouts');
    console.log('   4. Implement WebSocket reconnection logic');
    console.log('   5. Add keepalive/ping messages to prevent timeouts');
  }
  
  console.log('\n✅ WebSocket drop check complete!\n');
}

/**
 * Check All Critical Issues - Comprehensive Diagnostic
 */
export async function checkCriticalIssues(): Promise<void> {
  console.log('🔍 ========== COMPREHENSIVE CRITICAL ISSUES CHECK ==========\n');
  console.log('Checking all 6 most common WebRTC issues:\n');
  console.log('1. Transport connection failures (DTLS/ICE)');
  console.log('2. TURN server not working when direct connection fails');
  console.log('3. Producer notifications not reaching admin panel');
  console.log('4. Codec incompatibility between Flutter and browser');
  console.log('5. Consumer not resuming after creation');
  console.log('6. WebSocket signaling drops during active streaming');
  console.log('\n' + '='.repeat(70) + '\n');
  
  await checkTransportConnectionFailures();
  await checkTURNServer();
  await checkProducerNotifications();
  await checkCodecCompatibility();
  await checkConsumerResume();
  await checkWebSocketDrops();
  
  // Also check video rendering
  console.log('\n' + '='.repeat(70));
  console.log('7. Video rendering & track validation');
  console.log('='.repeat(70) + '\n');
  await checkVideoRendering();
  
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('✅ ALL CRITICAL ISSUES CHECK COMPLETE');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('\n💡 Individual checks available:');
  console.log('   - checkTransportConnectionFailures()');
  console.log('   - checkTURNServer()');
  console.log('   - checkProducerNotifications()');
  console.log('   - checkCodecCompatibility()');
  console.log('   - checkConsumerResume()');
  console.log('   - checkWebSocketDrops()');
  console.log('   - checkVideoRendering()');
  console.log('\n');
}

/**
 * Expose diagnostic functions to window for console access
 */
if (typeof window !== 'undefined') {
  // Expose via namespace
  (window as any).mediaSoupDiagnostics = {
    runDiagnostics,
    diagnoseVideoIssue,
    checkWebRTCStats,
    monitorWebSocket,
    checkCriticalIssues,
    checkTransportConnectionFailures,
    checkTURNServer,
    checkProducerNotifications,
    checkCodecCompatibility,
    checkConsumerResume,
    checkWebSocketDrops,
    checkVideoRendering
  };
  
  // Also expose directly for easier access
  (window as any).diagnoseVideoIssue = diagnoseVideoIssue;
  (window as any).checkWebRTCStats = checkWebRTCStats;
  (window as any).runDiagnostics = runDiagnostics;
  (window as any).monitorWebSocket = monitorWebSocket;
  (window as any).checkCriticalIssues = checkCriticalIssues;
  (window as any).checkTransportConnectionFailures = checkTransportConnectionFailures;
  (window as any).checkTURNServer = checkTURNServer;
  (window as any).checkProducerNotifications = checkProducerNotifications;
  (window as any).checkCodecCompatibility = checkCodecCompatibility;
  (window as any).checkConsumerResume = checkConsumerResume;
  (window as any).checkWebSocketDrops = checkWebSocketDrops;
  (window as any).checkVideoRendering = checkVideoRendering;
  
  // Log availability on first load
  if (!(window as any).__diagnostics_logged) {
    console.log('💡 MediaSoup diagnostic functions loaded!');
    console.log('   Quick access:');
    console.log('     await runDiagnostics() - Full system diagnostic');
    console.log('     await checkCriticalIssues() - Check all 6 critical issues');
    console.log('     await checkVideoRendering() - Video rendering & track validation');
    console.log('     await diagnoseVideoIssue() - Comprehensive video diagnostic');
    console.log('     await checkWebRTCStats() - Check RTP stats');
    console.log('     monitorWebSocket() - Monitor WebSocket messages');
    console.log('\n   Critical Issue Checks:');
    console.log('     await checkTransportConnectionFailures() - DTLS/ICE issues');
    console.log('     await checkTURNServer() - TURN server configuration');
    console.log('     await checkProducerNotifications() - Producer event handling');
    console.log('     await checkCodecCompatibility() - Codec mismatch detection');
    console.log('     await checkConsumerResume() - Consumer resume status');
    console.log('     await checkWebSocketDrops() - WebSocket stability');
    console.log('     await checkVideoRendering() - Video element & track validation');
    console.log('\n   Or via namespace:');
    console.log('     await window.mediaSoupDiagnostics.checkCriticalIssues()');
    (window as any).__diagnostics_logged = true;
  }
}
