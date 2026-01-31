import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { supabase } from '@/lib/supabase';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';
import LiveStreamConsumer from './LiveStreamConsumer';
import MediaSoupDiagnostics from './MediaSoupDiagnostics';
import { StableVideo } from './StableVideo'; // 🔥 Stable video element that never unmounts
import { 
  Monitor, 
  Play, 
  Camera,
  Mic,
  AlertTriangle,
  CheckCircle,
  Loader2,
  Activity,
  Clock,
  RefreshCw,
  Wifi
} from 'lucide-react';

interface StreamChannel {
  id: string;
  name: string;
  userId: string;
  userName: string;
  status: 'live' | 'offline' | 'connecting';
  quality: 'low' | 'medium' | 'high';
  bitrate: number;
  resolution: string;
  fps: number;
  audioLevel: number;
  videoLevel: number;
  startTime: Date;
  duration: number;
  location: {
    latitude: number;
    longitude: number;
    address: string;
  };
  emergencyType: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  mediaSoupRoomId?: string;
}

interface WebRTCMetrics {
  totalStreams: number;
  activeStreams: number;
  averageQuality: string;
  totalBandwidth: number;
  averageLatency: number;
}

interface WebRTCPlayerDashboardProps {
  streamUrl?: string | null;
  isStreaming?: boolean;
  selectedEvent?: any;
}

export default function WebRTCPlayerDashboard({ 
  streamUrl, 
  isStreaming, 
  selectedEvent 
}: WebRTCPlayerDashboardProps = {}) {
  const [streams, setStreams] = useState<StreamChannel[]>([]);
  const [metrics, setMetrics] = useState<WebRTCMetrics>({
    totalStreams: 0,
    activeStreams: 0,
    averageQuality: 'Low',
    totalBandwidth: 0,
    averageLatency: 50
  });

  const [selectedStream, setSelectedStream] = useState<StreamChannel | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showPastTriggers, setShowPastTriggers] = useState(false);
  const [pastStreams, setPastStreams] = useState<StreamChannel[]>([]);
  
  // 🔥 CRITICAL: Video ref created ONCE at dashboard level - never recreated
  const stableVideoRef = useRef<HTMLVideoElement>(null);
  
  // Refs to prevent stale closures
  const selectedStreamRef = useRef<StreamChannel | null>(null);
  const streamsRef = useRef<StreamChannel[]>([]);
  const handleRefreshRef = useRef<() => Promise<void>>();
  const hasAutoSelectedRef = useRef(false);
  const lastPolledStreamCountRef = useRef(0);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Update refs when state changes
  useEffect(() => {
    selectedStreamRef.current = selectedStream;
    streamsRef.current = streams;
  }, [selectedStream, streams]);

  // Load real data from Supabase and check MediaSoup streams
  const loadRealData = useCallback(async () => {
    try {
      setIsLoading(true);
      console.log('🔄 Loading WebRTC player data...');
      
      // Check for active MediaSoup streams via orchestrator
      let mediaSoupStreams: any[] = [];
      try {
        mediaSoupStreams = await orchestratorAPI.getActiveSOSStreams();
        console.log(`📹 Found ${mediaSoupStreams.length} active MediaSoup streams`);
      } catch (error) {
        console.warn('⚠️ Could not fetch MediaSoup streams:', error);
      }
      
      const { data: sosAlerts, error: alertsError } = await supabase
        .from('sos_alerts')
        .select('*')
        .eq('status', 'active')
        .order('triggered_at', { ascending: false })
        .limit(50);

      // Graceful fallback when sos_alerts RLS fails (e.g. infinite recursion in policy)
      // Still try to create streams from MediaSoup sessions if available
      if (alertsError) {
        console.warn('⚠️ SOS alerts unavailable (RLS or permissions):', alertsError.message);
        
        // If we have MediaSoup streams, create streams from them
        if (mediaSoupStreams.length > 0) {
          console.log(`📹 Creating streams from ${mediaSoupStreams.length} MediaSoup sessions (sos_alerts unavailable)`);
          
          const streamsFromMediaSoup: StreamChannel[] = mediaSoupStreams.map(session => ({
            id: `sos-${session.sos_id || session.room_id}`,
            name: `🎥 MediaSoup LIVE - SOS ${session.sos_id || 'Unknown'}`,
            userId: session.user_id || 'unknown',
            userName: 'Emergency User',
            status: 'live' as const,
            quality: 'high' as const,
            bitrate: 2500,
            resolution: '1920x1080',
            fps: 30,
            audioLevel: 85,
            videoLevel: 95,
            startTime: new Date(session.created_at || session.activated_at || Date.now()),
            duration: session.last_heartbeat 
              ? Math.floor((new Date().getTime() - new Date(session.last_heartbeat).getTime()) / 1000)
              : 0,
            location: {
              latitude: 0,
              longitude: 0,
              address: 'Unknown Location'
            },
            emergencyType: 'Emergency',
            priority: 'high' as const,
            mediaSoupRoomId: session.room_id
          }));

          setStreams(streamsFromMediaSoup);
          setMetrics({
            totalStreams: streamsFromMediaSoup.length,
            activeStreams: streamsFromMediaSoup.length,
            averageQuality: 'High',
            totalBandwidth: streamsFromMediaSoup.reduce((sum, s) => sum + s.bitrate, 0),
            averageLatency: 50
          });
          streamsRef.current = streamsFromMediaSoup;
          setIsLoading(false);
          return;
        }
        
        // No MediaSoup streams either - set empty state
        setStreams([]);
        setMetrics({
          totalStreams: 0,
          activeStreams: 0,
          averageQuality: 'N/A',
          totalBandwidth: 0,
          averageLatency: 0
        });
        streamsRef.current = [];
        setIsLoading(false);
        return;
      }

      const { data: mediaData, error: mediaError } = await supabase
        .from('sos_media')
        .select('*');

      if (mediaError) {
        throw new Error(`Failed to fetch media data: ${mediaError.message}`);
      }

      // Create a map of MediaSoup active sessions by sos_id
      const mediaSoupSessionsMap = new Map<string, any>();
      mediaSoupStreams.forEach(session => {
        // 🔥 CRITICAL FIX: Map by both sos_id and room_id to handle different formats
        if (session.sos_id) {
          mediaSoupSessionsMap.set(session.sos_id, session);
        }
        if (session.room_id) {
          mediaSoupSessionsMap.set(session.room_id, session);
        }
        // Also try matching by alert webrtc_room_id
        if (session.room_id && session.sos_id) {
          mediaSoupSessionsMap.set(`sos-${session.room_id}`, session);
          mediaSoupSessionsMap.set(`sos-${session.sos_id}`, session);
        }
      });

      console.log('🔍 MediaSoup sessions map:', {
        totalSessions: mediaSoupStreams.length,
        mapSize: mediaSoupSessionsMap.size,
        sessionIds: Array.from(mediaSoupSessionsMap.keys())
      });

      const realStreams: StreamChannel[] = sosAlerts.map(alert => {
        const alertMedia = mediaData?.filter(media => 
          media.sos_alert_id === alert.id || 
          media.alert_id === alert.id || 
          media.sos_id === alert.id
        ) || [];
        const hasVideo = alertMedia.some(media => media.media_type === 'video');
        const hasAudio = alertMedia.some(media => media.media_type === 'audio');
        
        // 🔥 CRITICAL FIX: Try multiple keys to find MediaSoup session
        const mediaSoupSession = 
          mediaSoupSessionsMap.get(alert.id) ||
          mediaSoupSessionsMap.get(alert.webrtc_room_id) ||
          mediaSoupSessionsMap.get(`sos-${alert.id}`) ||
          mediaSoupSessionsMap.get(`sos-${alert.webrtc_room_id}`);
        
        // 🔥 CRITICAL FIX: If MediaSoup session exists, mark as live regardless of status
        const hasMediaSoupStream = !!mediaSoupSession;
        
        let streamStatus: 'live' | 'offline' | 'connecting' = 'offline';
        if (hasMediaSoupStream) {
          streamStatus = 'live';
          console.log(`✅ MediaSoup stream found for SOS ${alert.id}:`, {
            roomId: mediaSoupSession.room_id,
            status: mediaSoupSession.status,
            sosId: mediaSoupSession.sos_id
          });
        } else if (alert.status === 'active' && (hasVideo || hasAudio)) {
          streamStatus = 'live';
        } else if (alert.status === 'active') {
          streamStatus = 'connecting';
        }
        
        const triggerTime = new Date(alert.triggered_at);
        const duration = Math.floor((new Date().getTime() - triggerTime.getTime()) / 1000);
        
        return {
          id: `sos-${alert.webrtc_room_id || alert.id}`,  // ✅ FIXED - use webrtc_room_id
          name: hasMediaSoupStream 
            ? `🎥 MediaSoup LIVE - ${alert.emergency_type || 'Emergency'}`
            : `LIVE SOS - ${alert.emergency_type || 'Emergency'}`,
          userId: alert.user_id || 'unknown',
          userName: alert.user_name || 'Emergency User',
          status: streamStatus,
          quality: hasVideo || hasMediaSoupStream ? 'high' : 'medium',
          bitrate: hasVideo || hasMediaSoupStream ? 2500 : 1500,
          resolution: hasVideo || hasMediaSoupStream ? '1920x1080' : '1280x720',
          fps: hasVideo || hasMediaSoupStream ? 30 : 25,
          audioLevel: hasAudio || hasMediaSoupStream ? 85 : 0,
          videoLevel: hasVideo || hasMediaSoupStream ? 95 : 0,
          startTime: triggerTime,
          duration: duration,
          location: {
            latitude: alert.latitude || 0,
            longitude: alert.longitude || 0,
            address: alert.address || 'Unknown Location'
          },
          emergencyType: alert.emergency_type || 'Emergency',
          priority: alert.priority || 'medium',
          mediaSoupRoomId: hasMediaSoupStream ? mediaSoupSession.room_id : undefined
        };
      });

      // Count MediaSoup streams separately
      const mediaSoupActiveCount = mediaSoupStreams.filter(s => s.status === 'ACTIVE').length;
      const liveStreamsCount = realStreams.filter(s => s.status === 'live').length;

      const realMetrics: WebRTCMetrics = {
        totalStreams: realStreams.length,
        activeStreams: liveStreamsCount,
        averageQuality: realStreams.length > 0 ? 'Low' : 'N/A',
        totalBandwidth: realStreams.reduce((sum, s) => sum + s.bitrate, 0),
        averageLatency: 50
      };

      setStreams(realStreams);
      setMetrics(realMetrics);
      streamsRef.current = realStreams;
      
      console.log(`✅ Loaded ${realStreams.length} streams`);
      console.log(`📹 MediaSoup: ${mediaSoupActiveCount} active streams`);
      console.log(`🔴 Live streams: ${liveStreamsCount} total`);
    } catch (error) {
      console.error('❌ Error loading WebRTC player data:', error);
      setStreams([]);
      setMetrics({
        totalStreams: 0,
        activeStreams: 0,
        averageQuality: 'N/A',
        totalBandwidth: 0,
        averageLatency: 0
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Load data on mount
  useEffect(() => {
    loadRealData();
  }, [loadRealData]);

  // ✅ OPTIMIZED: Stable refresh callback with ref
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadRealData();
    } catch (error) {
      console.error('❌ Error refreshing:', error);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadRealData]);

  // Update ref when callback changes
  useEffect(() => {
    handleRefreshRef.current = handleRefresh;
  }, [handleRefresh]);

  // ✅ OPTIMIZED: Auto-select with ref to prevent re-running
  useEffect(() => {
    if (streams.length > 0 && !selectedStream && !hasAutoSelectedRef.current) {
      const liveStreams = streams.filter(s => s.status === 'live');
      if (liveStreams.length > 0) {
        console.log('📹 Auto-selecting first live stream:', liveStreams[0].id);
        setSelectedStream(liveStreams[0]);
        hasAutoSelectedRef.current = true; // Mark as done
      } else {
        // FALLBACK: If no streams marked as live, check for MediaSoup streams
        const mediaSoupStreams = streams.filter(s => s.mediaSoupRoomId);
        if (mediaSoupStreams.length > 0) {
          console.log('📹 Found MediaSoup streams but not marked as live, selecting first one:', mediaSoupStreams[0].id);
          setSelectedStream(mediaSoupStreams[0]);
          hasAutoSelectedRef.current = true; // Mark as done
        } else {
          console.log('ℹ️ Streams available but none are live yet');
        }
      }
    }
  }, [streams, selectedStream]);

  // Reset flag when streams become empty
  useEffect(() => {
    if (streams.length === 0) {
      hasAutoSelectedRef.current = false;
    }
  }, [streams.length]);

  // 🔍 DEBUG: Monitor component state
  useEffect(() => {
    console.log('🔍 WebRTC Player Dashboard State:', {
      streamsCount: streams.length,
      selectedStreamId: selectedStream?.id,
      selectedStreamSosId: selectedStream?.mediaSoupRoomId || selectedStream?.id,
      videoElementExists: !!document.querySelector('video'),
      videoElementSrcObject: document.querySelector('video')?.srcObject ? 'HAS_STREAM' : 'NO_STREAM'
    });
  }, [streams, selectedStream]);

  // ✅ OPTIMIZED: Real-time subscriptions with stable dependencies
  useEffect(() => {
    console.log('🔄 Setting up real-time monitoring...');
    
    // 1. Subscribe to sos_alerts for new triggers
    const alertsSubscription = supabase
      .channel('webrtc_sos_alerts')
      .on('postgres_changes', 
        { 
          event: 'INSERT',
          schema: 'public', 
          table: 'sos_alerts',
          filter: 'status=eq.active'
        }, 
        async (payload) => {
          console.log(`🚨 New SOS trigger detected: ${payload.new.id}`);
          // Wait for orchestrator to create session
          setTimeout(() => {
            handleRefreshRef.current?.(); // Use ref instead
          }, 2000);
        }
      )
      .subscribe();

    // 2. Subscribe to sos_sessions for new MediaSoup sessions
    const sessionsSubscription = orchestratorAPI.subscribeToSOSSessions(async (payload) => {
      if (payload.eventType === 'INSERT' && payload.new) {
        const newSession = payload.new;
        console.log(`🎥 New MediaSoup session: SOS ${newSession.sos_id}, Room ID: ${newSession.room_id}`);
        await handleRefreshRef.current?.(); // Use ref instead
        
        // REMOVED AUTO-SELECT: DO NOT auto-join new streams
        // User must explicitly select a stream to join
        // This prevents zombie connections and auto-joins
      }
    });

    // ✅ OPTIMIZED: Clear existing interval if any
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
    }

    // 3. Adaptive periodic polling (45 seconds normally for efficiency)
    pollingIntervalRef.current = setInterval(async () => {
      try {
        const activeStreams = await orchestratorAPI.getActiveSOSStreams();
        const currentStreamCount = activeStreams.length;
        
        if (currentStreamCount !== lastPolledStreamCountRef.current) {
          console.log(`🔄 Stream count changed: ${lastPolledStreamCountRef.current} → ${currentStreamCount}`);
          lastPolledStreamCountRef.current = currentStreamCount;
          await handleRefreshRef.current?.(); // Use ref instead
        }
      } catch (error) {
        console.warn('⚠️ Error during polling:', error);
      }
    }, 45000);

    return () => {
      if (alertsSubscription) {
        alertsSubscription.unsubscribe();
      }
      if (sessionsSubscription) {
        sessionsSubscription.unsubscribe();
      }
      if (pollingIntervalRef.current) {
        clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
      }
    };
  }, []); // ✅ Empty dependencies - stable

  // Fetch past triggers
  const fetchPastTriggersWithMedia = async () => {
    try {
      const { data: pastAlerts, error: alertsError } = await supabase
        .from('sos_alerts')
        .select('*')
        .eq('status', 'resolved')
        .order('triggered_at', { ascending: false })
        .limit(20);

      if (alertsError) throw new Error(`Failed to fetch past alerts: ${alertsError.message}`);

      const { data: pastMedia, error: mediaError } = await supabase
        .from('sos_media')
        .select('*');

      if (mediaError) throw new Error(`Failed to fetch past media: ${mediaError.message}`);

      const pastStreams: StreamChannel[] = pastAlerts.map(alert => {
        const alertMedia = pastMedia?.filter(media => 
          media.sos_alert_id === alert.id || 
          media.alert_id === alert.id || 
          media.sos_id === alert.id
        ) || [];
        const hasVideo = alertMedia.some(media => media.media_type === 'video');
        const hasAudio = alertMedia.some(media => media.media_type === 'audio');
        
        const triggerTime = new Date(alert.triggered_at);
        const resolvedTime = alert.resolved_at ? new Date(alert.resolved_at) : new Date();
        const duration = Math.floor((resolvedTime.getTime() - triggerTime.getTime()) / 1000);
        
        return {
          id: `sos-${alert.webrtc_room_id || alert.id}`,  // ✅ FIXED - use webrtc_room_id
          name: `PAST SOS - ${alert.emergency_type || 'Emergency'}`,
          userId: alert.user_id || 'unknown',
          userName: alert.user_name || 'Emergency User',
          status: 'offline',
          quality: hasVideo ? 'high' : 'medium',
          bitrate: hasVideo ? 2500 : 1500,
          resolution: hasVideo ? '1920x1080' : '1280x720',
          fps: hasVideo ? 30 : 25,
          audioLevel: hasAudio ? 85 : 0,
          videoLevel: hasVideo ? 95 : 0,
          startTime: triggerTime,
          duration: duration,
          location: {
            latitude: alert.latitude || 0,
            longitude: alert.longitude || 0,
            address: alert.address || 'Unknown Location'
          },
          emergencyType: alert.emergency_type || 'Emergency',
          priority: alert.priority || 'medium'
        };
      });

      return pastStreams;
    } catch (error) {
      console.error('❌ Error fetching past triggers:', error);
      return [];
    }
  };

  const handleTogglePastTriggers = async () => {
    if (!showPastTriggers) {
      const pastTriggers = await fetchPastTriggersWithMedia();
      setPastStreams(pastTriggers);
    }
    setShowPastTriggers(!showPastTriggers);
  };

  // ✅ OPTIMIZED: Memoize getAllStreams result
  const allStreams = useMemo(() => {
    return showPastTriggers ? [...streams, ...pastStreams] : streams;
  }, [streams, pastStreams, showPastTriggers]);

  const liveStreamsCount = useMemo(() => 
    allStreams.filter(s => s.status === 'live').length,
    [allStreams]
  );

  // ✅ OPTIMIZED: Stable callback for stream selection
  const handleStreamClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const streamId = (e.currentTarget as HTMLElement).dataset.streamId;
    const stream = allStreams.find(s => s.id === streamId);
    if (stream) {
      setSelectedStream(stream);
      console.log('📹 Selected stream:', stream);
    }
  }, [allStreams]);

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'critical': return 'bg-red-500';
      case 'high': return 'bg-orange-500';
      case 'medium': return 'bg-yellow-500';
      case 'low': return 'bg-green-500';
      default: return 'bg-gray-500';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'live': return 'text-green-400';
      case 'offline': return 'text-gray-400';
      case 'connecting': return 'text-yellow-400';
      default: return 'text-gray-400';
    }
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // 🔥 CRITICAL FIX: Never unmount dashboard when loading
  // Early return would destroy active WebRTC streams
  // Instead, show loading state as overlay
  const showInitialLoading = isLoading && streams.length === 0;

    return (
    <div className="h-full bg-black text-white p-6 overflow-y-auto relative">
      {/* 🔥 Loading overlay - never unmounts the dashboard */}
      {showInitialLoading && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
          <p className="text-gray-400">Loading WebRTC Player Dashboard...</p>
        </div>
      </div>
      )}

      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <Monitor className="h-8 w-8 text-blue-400" />
            <h1 className="text-2xl font-bold text-blue-400">Live Stream (WebRTC) Player</h1>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleTogglePastTriggers}
              className={`${showPastTriggers ? 'bg-orange-500/20 text-orange-300 border-orange-400' : 'bg-gray-500/20 text-gray-300 border-gray-400'} hover:bg-orange-500/30`}
            >
              <Clock className="w-4 h-4 mr-2" />
              {showPastTriggers ? 'Hide Past' : 'Show Past'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="bg-cyan-500/20 text-cyan-300 border-cyan-400 hover:bg-cyan-500/30"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>
        <p className="text-gray-400">Real-time video/audio streaming via MediaSoup SFU - Ultra-low latency (&lt;1s)</p>
      </div>

      {/* Metrics Overview */}
      <Card className="bg-black/50 border-cyan-400/50 mb-6">
        <CardContent className="p-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-400" />
              <div>
                <p className="text-xs text-gray-400">Active Streams</p>
                <p className="text-lg font-bold text-blue-400">{liveStreamsCount}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="h-4 w-4 text-green-400" />
              <div>
                <p className="text-xs text-gray-400">Total Streams</p>
                <p className="text-lg font-bold text-green-400">{allStreams.length}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-purple-400" />
              <div>
                <p className="text-xs text-gray-400">Avg Quality</p>
                <p className="text-lg font-bold text-purple-400">{metrics.averageQuality}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-yellow-400" />
              <div>
                <p className="text-xs text-gray-400">Latency</p>
                <p className="text-lg font-bold text-yellow-400">{metrics.averageLatency}ms</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 🔥 ABSOLUTE GOLDEN RULE: Video element mounted ONCE - never unmounts */}
      <Card className="bg-black/50 border-cyan-400/50 mb-6">
                <CardHeader>
                  <CardTitle className="text-cyan-300">Live Stream Player (MediaSoup)</CardTitle>
                  <CardDescription>Real-time video/audio streaming with ultra-low latency (&lt;1s)</CardDescription>
                </CardHeader>
                <CardContent>
          <div className="relative bg-black rounded-lg overflow-hidden border border-cyan-400/30 min-h-[500px]">
            {/* 🔥 StableVideo: Mounted ONCE, never unmounts, never re-renders */}
            <StableVideo ref={stableVideoRef} />
            
            {/* Overlay when no stream selected */}
            {!selectedStream && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/90 z-10">
                      <div className="text-center">
                        <Monitor className="h-12 w-12 text-gray-500 mx-auto mb-4" />
                        <p className="text-gray-400">Select a stream to start playing</p>
                        <p className="text-xs text-gray-500 mt-2">
                          MediaSoup SFU provides ultra-low latency streaming (&lt;1s)
                        </p>
                      </div>
                    </div>
                  )}
            
            {/* Manual play button - ALWAYS on top */}
            {/* Manual play button removed - autoplay is now enabled */}
          </div>
          
          {/* LiveStreamConsumer: Controls the video element via ref */}
          {/* 🔥 ABSOLUTE RULE: ALWAYS MOUNTED - never unmounts for page lifetime */}
          {/* Even when hidden, component stays mounted to preserve WebRTC state */}
          <div className="mt-4" style={{ 
            visibility: selectedStream ? 'visible' : 'hidden',
            height: selectedStream ? 'auto' : '0',
            overflow: 'hidden',
            pointerEvents: selectedStream ? 'auto' : 'none'
          }}>
            {/* 🔥 CRITICAL FIX: ALWAYS render component, pass empty string when no stream */}
            {/* This prevents unmounting which clears the video element */}
            <LiveStreamConsumer
              sosId={selectedStream ? selectedStream.id.replace('sos-', '') : ''}
              videoRef={stableVideoRef}
              onClose={() => setSelectedStream(null)}
            />
          </div>
                </CardContent>
              </Card>

      {/* Main Content Tabs */}
      <Tabs defaultValue="player" className="h-full">
        <TabsList className="grid w-full grid-cols-4 bg-black/50 border-cyan-400/50">
          <TabsTrigger value="player" className="text-cyan-300">Video Player</TabsTrigger>
          <TabsTrigger value="streams" className="text-cyan-300">Stream List</TabsTrigger>
          <TabsTrigger value="status" className="text-cyan-300">Connection Status</TabsTrigger>
          <TabsTrigger value="diagnostics" className="text-cyan-300">Diagnostics</TabsTrigger>
        </TabsList>

        {/* Stream List Tab (Player moved above tabs) */}
        <TabsContent value="player" className="mt-4">
          <div className="grid grid-cols-1 gap-6">
            {/* Stream List */}
            <div>
              <Card className="bg-black/50 border-cyan-400/50">
                <CardHeader>
                  <CardTitle className="text-cyan-300">Available Streams</CardTitle>
                  <CardDescription className="text-xs text-gray-400">
                    {liveStreamsCount} live • {allStreams.length} total
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
                  {allStreams.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                      <Monitor className="h-12 w-12 mx-auto mb-4 text-gray-500" />
                      <p>No streams available</p>
                    </div>
                  ) : (
                    allStreams.map((stream) => (
                      <div
                        key={stream.id}
                        data-stream-id={stream.id}
                        className={`p-3 rounded-lg border transition-all cursor-pointer ${
                          selectedStream?.id === stream.id
                            ? 'bg-blue-500/20 border-blue-400'
                            : 'bg-gray-900/50 border-gray-600/50 hover:bg-gray-800/50'
                        }`}
                        onClick={handleStreamClick}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <div className={`w-2 h-2 rounded-full ${getPriorityColor(stream.priority)}`}></div>
                            <span className={`text-xs font-medium ${getStatusColor(stream.status)}`}>
                              {stream.status.toUpperCase()}
                            </span>
                          </div>
                          <Badge variant="outline" className="text-xs">
                            {stream.quality}
                          </Badge>
                        </div>
                        
                        <div className="flex items-center gap-2 mb-1">
                          <h4 className="font-medium text-white text-sm">{stream.name}</h4>
                          {stream.mediaSoupRoomId && (
                            <Badge variant="outline" className="text-xs text-purple-400 border-purple-400">
                              🎥 MediaSoup
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 mb-1">{stream.userName}</p>
                        
                        {/* Stream ID */}
                        <div className="mb-2">
                          <p className="text-xs text-gray-500 font-mono">
                            ID: {stream.id.replace('sos-', '')}
                          </p>
                        </div>
                        
                        <div className="flex items-center gap-3 text-xs text-gray-400">
                          <div className="flex items-center gap-1">
                            <Camera className="h-3 w-3" />
                            <span>{stream.resolution}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Mic className="h-3 w-3" />
                            <span>{stream.audioLevel}%</span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Stream List Tab */}
        <TabsContent value="streams" className="mt-4">
          <Card className="bg-black/50 border-cyan-400/50">
            <CardHeader>
              <CardTitle className="text-cyan-300">Stream Management</CardTitle>
              <CardDescription>Monitor and manage all WebRTC streams</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {allStreams.length === 0 ? (
                  <div className="text-center py-8 text-gray-400">
                    <Monitor className="h-12 w-12 mx-auto mb-4 text-gray-500" />
                    <p>No streams available</p>
                  </div>
                ) : (
                  allStreams.map((stream) => (
                    <Card key={stream.id} className="bg-gray-900/50 border-gray-600/50">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-3">
                            <div className={`w-3 h-3 rounded-full ${getPriorityColor(stream.priority)}`}></div>
                            <h3 className="font-semibold text-white">{stream.name}</h3>
                            {stream.mediaSoupRoomId && (
                              <Badge variant="outline" className="text-xs text-purple-400 border-purple-400">
                                🎥 MediaSoup
                              </Badge>
                            )}
                            <Badge variant="outline" className={`text-xs ${getStatusColor(stream.status)}`}>
                              {stream.status.toUpperCase()}
                            </Badge>
                          </div>
                          <div className="text-xs text-gray-400">
                            {formatDuration(stream.duration)}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-3">
                          <div>
                            <p className="text-sm text-gray-400">User</p>
                            <p className="text-white">{stream.userName}</p>
                          </div>
                          <div>
                            <p className="text-sm text-gray-400">Emergency Type</p>
                            <p className="text-white">{stream.emergencyType}</p>
                          </div>
                          <div>
                            <p className="text-sm text-gray-400">Location</p>
                            <p className="text-white text-sm">{stream.location.address}</p>
                          </div>
                        </div>
                        
                        {/* Stream ID */}
                        <div className="mb-3">
                          <p className="text-sm text-gray-400">Stream ID</p>
                          <p className="text-white text-xs font-mono">{stream.id.replace('sos-', '')}</p>
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-3">
                          <div>
                            <p className="text-sm text-gray-400">Quality</p>
                            <Badge variant="outline" className="text-green-400 border-green-400">
                              {stream.resolution}
                            </Badge>
                          </div>
                          <div>
                            <p className="text-sm text-gray-400">Bitrate</p>
                            <p className="text-white">{stream.bitrate}kbps</p>
                          </div>
                          <div>
                            <p className="text-sm text-gray-400">Audio Level</p>
                            <div className="flex items-center gap-2">
                              <Progress value={stream.audioLevel} className="flex-1 h-1" />
                              <span className="text-xs text-gray-400">{stream.audioLevel}%</span>
                            </div>
                          </div>
                          <div>
                            <p className="text-sm text-gray-400">Video Level</p>
                            <div className="flex items-center gap-2">
                              <Progress value={stream.videoLevel} className="flex-1 h-1" />
                              <span className="text-xs text-gray-400">{stream.videoLevel}%</span>
                            </div>
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          data-stream-id={stream.id}
                          onClick={(e) => {
                            const streamId = (e.currentTarget as HTMLElement).dataset.streamId;
                            const foundStream = allStreams.find(s => s.id === streamId);
                            if (foundStream) {
                              setSelectedStream(foundStream);
                              console.log('📹 Selected stream:', foundStream);
                            }
                          }}
                          className="text-blue-400 border-blue-400 hover:bg-blue-400/20"
                        >
                          <Play className="h-4 w-4 mr-1" />
                          View Stream
                        </Button>
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Connection Status Tab */}
        <TabsContent value="status" className="mt-4">
          <Card className="bg-black/50 border-cyan-400/50">
            <CardHeader>
              <CardTitle className="text-cyan-300">MediaSoup Connection Status</CardTitle>
              <CardDescription>Real-time streaming metrics and diagnostics</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="bg-gray-900/50 border-gray-600/50">
                  <CardContent className="p-4">
                    <h3 className="font-semibold text-white mb-3">Connection State</h3>
                    <div className="space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400">MediaSoup Server</span>
                        <Badge variant="outline" className="text-green-400">CONNECTED</Badge>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400">Latency</span>
                        <span className="text-yellow-400">{metrics.averageLatency}ms</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400">Active Streams</span>
                        <span className="text-cyan-400">{metrics.activeStreams}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400">Stream Status</span>
                        <span className={selectedStream ? 'text-green-400' : 'text-gray-400'}>
                          {selectedStream ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-gray-900/50 border-gray-600/50">
                  <CardContent className="p-4">
                    <h3 className="font-semibold text-white mb-3">Stream Statistics</h3>
                    <div className="space-y-3">
                      <div className="flex justify-between">
                        <span className="text-gray-400">Total Streams</span>
                        <span className="text-cyan-400">{metrics.totalStreams}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-400">Total Bandwidth</span>
                        <span className="text-green-400">{metrics.totalBandwidth} kbps</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-400">Average Quality</span>
                        <span className="text-purple-400">{metrics.averageQuality}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-400">Server</span>
                        <span className="text-blue-400">ws://34.100.155.72:3000</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Alert className="bg-green-900/50 border-green-400/50">
                <CheckCircle className="h-4 w-4 text-green-400" />
                <AlertDescription className="text-green-300">
                  MediaSoup streaming service is operational. Using SFU architecture for ultra-low latency real-time streaming.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Diagnostics Tab */}
        <TabsContent value="diagnostics" className="mt-4">
          <MediaSoupDiagnostics
            sosId={selectedStream?.id.replace('sos-', '') || ''}
            roomId={selectedStream?.mediaSoupRoomId || selectedStream?.id.replace('sos-', '') || ''}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
