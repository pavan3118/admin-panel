/**
 * MediaSoup Diagnostic Utilities
 * 
 * Browser console diagnostic functions for troubleshooting MediaSoup streaming
 * 
 * Usage in browser console:
 * 1. Open admin panel in browser
 * 2. Open DevTools (F12)
 * 3. Go to Console tab
 * 4. Import: const diagnostics = await import('/src/lib/utils/mediaSoupDiagnostics.ts')
 * 5. Run: await diagnostics.runDiagnostics()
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
 * Expose diagnostic functions to window for easy console access
 */
if (typeof window !== 'undefined') {
  (window as any).diagnoseVideoIssue = diagnoseVideoIssue;
  (window as any).checkWebRTCStats = checkWebRTCStats;
  (window as any).runDiagnostics = runDiagnostics;
  (window as any).monitorWebSocket = monitorWebSocket;
  
  // Log availability on first load
  if (!(window as any).__diagnostics_logged) {
    console.log('💡 Diagnostic functions available:');
    console.log('   - diagnoseVideoIssue() - Comprehensive video diagnostic');
    console.log('   - checkWebRTCStats() - Check RTP stats');
    console.log('   - runDiagnostics() - Full system diagnostic');
    console.log('   - monitorWebSocket() - Monitor WebSocket messages');
    (window as any).__diagnostics_logged = true;
  }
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
    monitorWebSocket
  };
  
  // Also expose directly for easier access
  (window as any).diagnoseVideoIssue = diagnoseVideoIssue;
  (window as any).checkWebRTCStats = checkWebRTCStats;
  (window as any).runDiagnostics = runDiagnostics;
  (window as any).monitorWebSocket = monitorWebSocket;
  
  // Log availability on first load
  if (!(window as any).__diagnostics_logged) {
    console.log('💡 MediaSoup diagnostic functions loaded!');
    console.log('   Quick access:');
    console.log('     await diagnoseVideoIssue() - Comprehensive video diagnostic');
    console.log('     await checkWebRTCStats() - Check RTP stats');
    console.log('     await runDiagnostics() - Full system diagnostic');
    console.log('     monitorWebSocket() - Monitor WebSocket messages');
    console.log('   Or via namespace:');
    console.log('     await window.mediaSoupDiagnostics.diagnoseVideoIssue()');
    (window as any).__diagnostics_logged = true;
  }
}
