/**
 * LEGACY WEBRTC / MEDIASOUP SFU — DISABLED (Replaced by ZEGOCLOUD)
 * MediaSoup Diagnostics — not used in main dashboard; Live viewing uses ZEGOCLOUD only.
 * Original: Troubleshooting and diagnostic tool for MediaSoup stream connectivity.
 */

import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Loader2, 
  RefreshCw,
  Activity,
  Radio
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';

interface DiagnosticStep {
  id: string;
  name: string;
  status: 'pending' | 'checking' | 'pass' | 'fail' | 'warning';
  message: string;
  details?: any;
}

interface MediaSoupDiagnosticsProps {
  sosId: string;
  roomId?: string;
  onDiagnosticsComplete?: (results: DiagnosticStep[]) => void;
}

const WEBSOCKET_URL = 'ws://34.100.155.72:3000';

export default function MediaSoupDiagnostics({
  sosId,
  roomId,
  onDiagnosticsComplete
}: MediaSoupDiagnosticsProps) {
  const [diagnostics, setDiagnostics] = useState<DiagnosticStep[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  const updateDiagnostic = (id: string, updates: Partial<DiagnosticStep>) => {
    setDiagnostics(prev => prev.map(d => d.id === id ? { ...d, ...updates } : d));
  };

  const initializeDiagnostics = () => {
    const steps: DiagnosticStep[] = [
      {
        id: 'ws-connection',
        name: 'WebSocket Connection',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'token-auth',
        name: 'Token Authentication',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'join-room',
        name: 'Join Room Request/Response',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'room-id-verification',
        name: 'Room ID Verification',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'library-load',
        name: 'MediaSoup Library Loading',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'device-init',
        name: 'Device Initialization',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'producer-discovery',
        name: 'Producer Discovery',
        status: 'pending',
        message: 'Not checked'
      },
      {
        id: 'html-elements',
        name: 'HTML Video/Audio Elements',
        status: 'pending',
        message: 'Not checked'
      }
    ];
    setDiagnostics(steps);
  };

  // WebSocket Connection Check
  const checkWebSocketConnection = async (): Promise<boolean> => {
    updateDiagnostic('ws-connection', { status: 'checking', message: 'Connecting to WebSocket...' });
    
    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(WEBSOCKET_URL);

        const timeout = setTimeout(() => {
          ws.close();
          updateDiagnostic('ws-connection', {
            status: 'fail',
            message: 'Connection timeout - Check if server is running and port 3000 is accessible'
          });
          resolve(false);
        }, 5000);

        ws.onopen = () => {
          clearTimeout(timeout);
          console.log('✅ Connected to SFU');
          updateDiagnostic('ws-connection', {
            status: 'pass',
            message: `✅ Connected to SFU (State: ${ws.readyState} = OPEN)`
          });
          ws.close();
          resolve(true);
        };

        ws.onerror = (error) => {
          clearTimeout(timeout);
          console.error('❌ Connection failed:', error);
          updateDiagnostic('ws-connection', {
            status: 'fail',
            message: '❌ Connection failed - Check firewall and server status'
          });
          resolve(false);
        };

        ws.onclose = (event) => {
          clearTimeout(timeout);
          if (event.code !== 1000 && ws.readyState === WebSocket.CLOSED) {
            updateDiagnostic('ws-connection', {
              status: 'fail',
              message: `WebSocket closed (Code: ${event.code}, Reason: ${event.reason || 'Unknown'})`
            });
            resolve(false);
          }
        };
      } catch (error) {
        updateDiagnostic('ws-connection', {
          status: 'fail',
          message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
        });
        resolve(false);
      }
    });
  };

  // Token Authentication Check
  const checkTokenAuthentication = async (): Promise<boolean> => {
    updateDiagnostic('token-auth', { status: 'checking', message: 'Checking authentication token...' });

    try {
      let session = null;
      let authError = null;
      
      const result = await supabase.auth.getSession();
      session = result.data?.session;
      authError = result.error;
      
      if (!session && !authError) {
        await new Promise(resolve => setTimeout(resolve, 500));
        const retryResult = await supabase.auth.getSession();
        session = retryResult.data?.session;
        authError = retryResult.error;
      }
      
      if (authError) {
        updateDiagnostic('token-auth', {
          status: 'fail',
          message: `Authentication error: ${authError.message || 'Unknown error'}`
        });
        return false;
      }
      
      if (!session) {
        try {
          const { error: testError } = await supabase
            .from('sos_alerts')
            .select('id')
            .limit(1);
          
          if (!testError) {
            updateDiagnostic('token-auth', {
              status: 'pass',
              message: 'Service role authentication active (no user session required)'
            });
            return true;
          }
        } catch {
          // Continue to warning
        }
        
        updateDiagnostic('token-auth', {
          status: 'warning',
          message: 'No user session - Using service role authentication'
        });
        return false;
      }

      const token = session.access_token;
      if (!token || token.length < 50) {
        updateDiagnostic('token-auth', {
          status: 'fail',
          message: 'Invalid token format - Token too short'
        });
        return false;
      }

      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        const exp = payload.exp * 1000;
        const now = Date.now();
        
        if (exp < now) {
          updateDiagnostic('token-auth', {
            status: 'fail',
            message: 'Token expired - Please refresh session'
          });
          return false;
        }

        const expiresIn = Math.floor((exp - now) / 1000 / 60);
        updateDiagnostic('token-auth', {
          status: 'pass',
          message: `Token valid (expires in ${expiresIn} minutes)`
        });
        return true;
      } catch {
        updateDiagnostic('token-auth', {
          status: 'warning',
          message: 'Token present but expiration check failed - Assuming valid'
        });
        return true;
      }
    } catch (error) {
      updateDiagnostic('token-auth', {
        status: 'fail',
        message: `Error checking authentication: ${error instanceof Error ? error.message : 'Unknown error'}`
      });
      return false;
    }
  };

  // Join Room Check
  const checkJoinRoom = async (): Promise<{ success: boolean; rtpCapabilities?: any; existingProducers?: any[] }> => {
    updateDiagnostic('join-room', { status: 'checking', message: 'Sending joinRoom request...' });

    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(WEBSOCKET_URL);
        let messageHandler: ((event: MessageEvent) => void) | null = null;

        const timeout = setTimeout(() => {
          if (messageHandler) {
            ws.removeEventListener('message', messageHandler);
          }
          ws.close();
          updateDiagnostic('join-room', {
            status: 'fail',
            message: 'No response received - Server may be down or room not found'
          });
          resolve({ success: false });
        }, 10000);

        ws.onopen = async () => {
          const { data: { session } } = await supabase.auth.getSession();
          const token = session?.access_token;

          const requestId = `joinRoom_${Date.now()}`;
          const message = {
            type: 'joinRoom',
            data: {
              roomId: roomId || sosId,
              peerId: `diagnostic_${Date.now()}`,
              userType: 'admin',
              token: token || 'service-role'
            },
            requestId
          };

          messageHandler = (event: MessageEvent) => {
            try {
              const response = JSON.parse(event.data);
              if (response.requestId === requestId || response.type === 'joinRoom') {
                clearTimeout(timeout);
                if (messageHandler) {
                  ws.removeEventListener('message', messageHandler);
                }
                ws.close();

                if (response.error) {
                  updateDiagnostic('join-room', {
                    status: 'fail',
                    message: `Error: ${response.error}`
                  });
                  resolve({ success: false });
                } else if (response.data?.rtpCapabilities) {
                  updateDiagnostic('join-room', {
                    status: 'pass',
                    message: `Success - RTP capabilities received (${response.data.existingProducers?.length || 0} producers)`,
                    details: {
                      hasRtpCapabilities: !!response.data.rtpCapabilities,
                      hasIceServers: !!response.data.iceServers,
                      producers: response.data.existingProducers?.length || 0
                    }
                  });
                  resolve({ 
                    success: true, 
                    rtpCapabilities: response.data.rtpCapabilities,
                    existingProducers: response.data.existingProducers || []
                  });
                } else {
                  updateDiagnostic('join-room', {
                    status: 'warning',
                    message: 'Response received but missing RTP capabilities'
                  });
                  resolve({ success: false });
                }
              }
            } catch {
              // Continue waiting
            }
          };

          ws.addEventListener('message', messageHandler);
          ws.send(JSON.stringify(message));
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          updateDiagnostic('join-room', {
            status: 'fail',
            message: 'WebSocket connection failed'
          });
          resolve({ success: false });
        };
      } catch (error) {
        updateDiagnostic('join-room', {
          status: 'fail',
          message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
        });
        resolve({ success: false });
      }
    });
  };

  // Room ID Verification Check
  const checkRoomIdVerification = async (): Promise<boolean> => {
    updateDiagnostic('room-id-verification', { status: 'checking', message: 'Verifying room ID from orchestrator...' });

    if (!sosId || sosId.trim() === '') {
      updateDiagnostic('room-id-verification', {
        status: 'warning',
        message: 'SOS ID not provided - Cannot verify room ID',
        details: {
          note: 'Select a stream first to enable room ID verification'
        }
      });
      return false;
    }

    try {
      const sessionInfo = await orchestratorAPI.getSOSStreamInfo(sosId);
      
      if (sessionInfo) {
        const actualRoomId = sessionInfo.room_id;
        const expectedRoomId = roomId || sosId;
        
        if (actualRoomId !== expectedRoomId) {
          updateDiagnostic('room-id-verification', {
            status: 'warning',
            message: `Room ID mismatch! Expected: ${expectedRoomId}, Actual: ${actualRoomId}`,
            details: {
              sosId: sosId,
              expectedRoomId: expectedRoomId,
              actualRoomId: actualRoomId,
              note: 'Flutter app might be using different room ID. Use actualRoomId for connection.'
            }
          });
        } else {
          updateDiagnostic('room-id-verification', {
            status: 'pass',
            message: `Room ID verified: ${actualRoomId}`,
            details: {
              sosId: sosId,
              actualRoomId: actualRoomId,
              sessionStatus: sessionInfo.status,
              lastHeartbeat: sessionInfo.last_heartbeat
            }
          });
        }
        
        return true;
      } else {
        updateDiagnostic('room-id-verification', {
          status: 'warning',
          message: `No MediaSoup session found for SOS ${sosId}. Flutter app may not have started streaming yet.`,
          details: {
            sosId: sosId,
            note: 'Check if Flutter app is in active SOS mode and streaming to MediaSoup'
          }
        });
        return false;
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 
                          typeof error === 'string' ? error :
                          error && typeof error === 'object' && 'message' in error ? String(error.message) :
                          'Unknown error';
      
      updateDiagnostic('room-id-verification', {
        status: 'fail',
        message: `Error verifying room ID: ${errorMessage}`,
        details: {
          sosId: sosId || 'Not provided',
          error: errorMessage,
          note: 'Check if SOS ID is valid and orchestrator API is accessible'
        }
      });
      return false;
    }
  };

  // Library Loading Check
  const checkLibraryLoading = async (): Promise<boolean> => {
    updateDiagnostic('library-load', { status: 'checking', message: 'Checking MediaSoup library...' });

    try {
      if (typeof window !== 'undefined' && (window as any).mediasoupClient) {
        updateDiagnostic('library-load', {
          status: 'pass',
          message: 'MediaSoup client library loaded'
        });
        return true;
      }

      try {
        const { Device } = await import('mediasoup-client');
        if (Device) {
          updateDiagnostic('library-load', {
            status: 'pass',
            message: 'MediaSoup Device class available via import'
          });
          return true;
        }
      } catch {
        // Continue to fail case
      }

      updateDiagnostic('library-load', {
        status: 'fail',
        message: 'MediaSoup library not found - Check script loading'
      });
      return false;
    } catch (error) {
      updateDiagnostic('library-load', {
        status: 'fail',
        message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
      });
      return false;
    }
  };

  // Device Initialization Check
  const checkDeviceInitialization = async (rtpCapabilities: any): Promise<boolean> => {
    updateDiagnostic('device-init', { status: 'checking', message: 'Initializing MediaSoup device...' });

    try {
      let Device: any;
      if (typeof window !== 'undefined' && (window as any).mediasoupClient?.Device) {
        Device = (window as any).mediasoupClient.Device;
      } else {
        try {
          const mediasoupModule = await import('mediasoup-client');
          Device = mediasoupModule.Device;
        } catch {
          updateDiagnostic('device-init', {
            status: 'fail',
            message: 'MediaSoup Device class not available'
          });
          return false;
        }
      }

      if (!Device) {
        updateDiagnostic('device-init', {
          status: 'fail',
          message: 'MediaSoup Device class not found'
        });
        return false;
      }

      const device = new Device();
      
      if (!rtpCapabilities) {
        updateDiagnostic('device-init', {
          status: 'warning',
          message: 'RTP capabilities not available - Cannot test device loading'
        });
        return false;
      }

      await device.load({ routerRtpCapabilities: rtpCapabilities });
      
      updateDiagnostic('device-init', {
        status: 'pass',
        message: 'Device loaded successfully',
        details: {
          canProduceVideo: device.canProduce('video'),
          canProduceAudio: device.canProduce('audio')
        }
      });
      return true;
    } catch (error) {
      updateDiagnostic('device-init', {
        status: 'fail',
        message: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
      });
      return false;
    }
  };

  // HTML Elements Check
  const checkHTMLElements = (): boolean => {
    updateDiagnostic('html-elements', { status: 'checking', message: 'Checking HTML elements...' });

    let videoEl = document.getElementById('remote-video') as HTMLVideoElement;
    let audioEl = document.getElementById('remote-audio') as HTMLAudioElement;
    
    if (!videoEl) {
      const videoElements = document.querySelectorAll('video');
      if (videoElements.length > 0) {
        videoEl = videoElements[0] as HTMLVideoElement;
      }
    }
    
    if (!audioEl) {
      const audioElements = document.querySelectorAll('audio');
      if (audioElements.length > 0) {
        audioEl = audioElements[0] as HTMLAudioElement;
      }
    }

    if (videoEl) {
      const hasStream = videoEl.srcObject !== null;
      const hasDimensions = videoEl.videoWidth > 0 && videoEl.videoHeight > 0;
      const issues: string[] = [];
      if (!videoEl.autoplay) issues.push('Video missing autoplay');
      if (videoEl.offsetParent === null) issues.push('Video element hidden');
      
      updateDiagnostic('html-elements', {
        status: hasStream && hasDimensions ? 'pass' : issues.length > 0 ? 'warning' : 'warning',
        message: `Video element found${hasStream ? ' with stream' : ''}${hasDimensions ? ` (${videoEl.videoWidth}x${videoEl.videoHeight})` : ''}${issues.length > 0 ? ` - ${issues.join(', ')}` : ''}`,
        details: {
          hasStream,
          autoplay: videoEl.autoplay,
          dimensions: `${videoEl.videoWidth}x${videoEl.videoHeight}`,
          readyState: videoEl.readyState,
          paused: videoEl.paused
        }
      });
    } else {
      updateDiagnostic('html-elements', {
        status: 'warning',
        message: 'Video element not found - LiveStreamConsumer component may not be mounted'
      });
    }
    
    if (audioEl && !videoEl) {
      const hasStream = audioEl.srcObject !== null;
      updateDiagnostic('html-elements', {
        status: hasStream ? 'pass' : 'warning',
        message: `Audio element found${hasStream ? ' with stream' : ''}`,
        details: {
          hasStream,
          autoplay: audioEl.autoplay,
          muted: audioEl.muted,
          volume: audioEl.volume
        }
      });
    } else if (!videoEl && !audioEl) {
      updateDiagnostic('html-elements', {
        status: 'warning',
        message: 'Audio element not found - LiveStreamConsumer component may not be mounted'
      });
    }

    return !!(videoEl || audioEl);
  };

  // Run all diagnostics
  const runDiagnostics = async () => {
    setIsRunning(true);
    initializeDiagnostics();

    try {
      const wsConnected = await checkWebSocketConnection();
      if (!wsConnected) {
        setIsRunning(false);
        return;
      }

      const tokenValid = await checkTokenAuthentication();
      if (!tokenValid) {
        setIsRunning(false);
        return;
      }

      const joinResult = await checkJoinRoom();
      if (!joinResult.success) {
        setIsRunning(false);
        return;
      }

      await checkRoomIdVerification();

      const libraryLoaded = await checkLibraryLoading();
      if (!libraryLoaded) {
        setIsRunning(false);
        return;
      }

      if (joinResult.rtpCapabilities) {
        await checkDeviceInitialization(joinResult.rtpCapabilities);
      } else {
        updateDiagnostic('device-init', {
          status: 'warning',
          message: 'Device initialization requires RTP capabilities from joinRoom response'
        });
      }

      if (joinResult.existingProducers && joinResult.existingProducers.length > 0) {
        updateDiagnostic('producer-discovery', {
          status: 'pass',
          message: `Found ${joinResult.existingProducers.length} existing producer(s)`,
          details: {
            producers: joinResult.existingProducers.map((p: any) => ({
              id: p.producerId,
              kind: p.kind
            }))
          }
        });
      } else {
        updateDiagnostic('producer-discovery', {
          status: 'warning',
          message: 'No producers found in room',
          details: {
            note: 'This could mean: Flutter app not streaming yet, room ID mismatch, or Flutter app in different room',
            roomId: roomId || sosId,
            suggestion: 'Check Flutter app logs for the room ID it\'s using and compare with admin panel room ID'
          }
        });
      }

      checkHTMLElements();

    } catch (error) {
      console.error('Diagnostics error:', error);
    } finally {
      setIsRunning(false);
      if (onDiagnosticsComplete) {
        onDiagnosticsComplete(diagnostics);
      }
    }
  };

  useEffect(() => {
    initializeDiagnostics();
  }, []);

  const getStatusIcon = (status: DiagnosticStep['status']) => {
    switch (status) {
      case 'pass':
        return <CheckCircle2 className="h-4 w-4 text-green-400" />;
      case 'fail':
        return <XCircle className="h-4 w-4 text-red-400" />;
      case 'warning':
        return <AlertCircle className="h-4 w-4 text-yellow-400" />;
      case 'checking':
        return <Loader2 className="h-4 w-4 text-blue-400 animate-spin" />;
      default:
        return <Radio className="h-4 w-4 text-gray-400" />;
    }
  };

  const getStatusBadge = (status: DiagnosticStep['status']) => {
    const variants = {
      pass: 'default',
      fail: 'destructive',
      warning: 'secondary',
      checking: 'default',
      pending: 'outline'
    } as const;

    return variants[status] || 'outline';
  };

  const passedCount = diagnostics.filter(d => d.status === 'pass').length;
  const failedCount = diagnostics.filter(d => d.status === 'fail').length;
  const warningCount = diagnostics.filter(d => d.status === 'warning').length;

  return (
    <Card className="bg-black/90 border-cyan-400/50">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-cyan-300 flex items-center gap-2">
              <Activity className="h-5 w-5" />
              MediaSoup Diagnostics
            </CardTitle>
            <CardDescription className="text-gray-400">
              Comprehensive troubleshooting checklist for MediaSoup stream connectivity
            </CardDescription>
          </div>
          <Button
            onClick={runDiagnostics}
            disabled={isRunning}
            variant="outline"
            className="border-cyan-400/50 text-cyan-300 hover:bg-cyan-400/20"
          >
            {isRunning ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Running...
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4 mr-2" />
                Run Diagnostics
              </>
            )}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Summary */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-4">
            <div className="text-2xl font-bold text-green-400">{passedCount}</div>
            <div className="text-sm text-gray-400">Passed</div>
          </div>
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
            <div className="text-2xl font-bold text-red-400">{failedCount}</div>
            <div className="text-sm text-gray-400">Failed</div>
          </div>
          <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
            <div className="text-2xl font-bold text-yellow-400">{warningCount}</div>
            <div className="text-sm text-gray-400">Warnings</div>
          </div>
        </div>

        {/* Diagnostic Steps */}
        <div className="space-y-2">
          {diagnostics.map((diagnostic) => (
            <div
              key={diagnostic.id}
              className="flex items-start gap-3 p-3 bg-gray-900/50 rounded-lg border border-gray-700/50"
            >
              <div className="mt-0.5">{getStatusIcon(diagnostic.status)}</div>
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-medium text-white">{diagnostic.name}</span>
                  <Badge variant={getStatusBadge(diagnostic.status)} className="text-xs">
                    {diagnostic.status}
                  </Badge>
                </div>
                <p className="text-sm text-gray-400">{diagnostic.message}</p>
                {diagnostic.details && (
                  <div className="mt-2 text-xs text-gray-500">
                    <pre className="whitespace-pre-wrap break-words">{JSON.stringify(diagnostic.details, null, 2)}</pre>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Info Alert */}
        <Alert className="bg-blue-500/10 border-blue-400/50">
          <AlertCircle className="h-4 w-4 text-blue-400" />
          <AlertDescription className="text-blue-300">
            <strong>Note:</strong> Some diagnostics require an active connection to MediaSoup.
            Run diagnostics while attempting to connect to a stream for complete results.
            <br />
            <br />
            <strong>Quick WebSocket Test:</strong> Run this in console:
            <br />
            <code className="block mt-2 p-2 bg-gray-800 rounded text-xs font-mono">
              const ws = new WebSocket('ws://34.100.155.72:3000');<br />
              ws.onopen = () =&gt; console.log('✅ Connected to SFU');<br />
              ws.onerror = (e) =&gt; console.error('❌ Connection failed:', e);
            </code>
          </AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  );
}

// Export standalone WebSocket test function for console use
if (typeof window !== 'undefined') {
  (window as any).testWebSocketConnection = () => {
    console.log('🔗 Testing WebSocket connection to ws://34.100.155.72:3000...');
    const ws = new WebSocket('ws://34.100.155.72:3000');
    ws.onopen = () => {
      console.log('✅ Connected to SFU');
      console.log('   WebSocket state:', ws.readyState, '(1 = OPEN)');
      ws.close();
    };
    ws.onerror = (e) => {
      console.error('❌ Connection failed:', e);
      console.error('   Check if server is running at ws://34.100.155.72:3000');
      console.error('   Check firewall and network connectivity');
    };
    ws.onclose = (event) => {
      if (event.code !== 1000) {
        console.warn('⚠️ WebSocket closed:', {
          code: event.code,
          reason: event.reason || 'Unknown',
          wasClean: event.wasClean
        });
      }
    };
    return ws;
  };
  
  console.log('💡 WebSocket test function available: testWebSocketConnection()');
}
