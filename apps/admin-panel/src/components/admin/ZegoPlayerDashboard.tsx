import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { supabase } from '@/lib/supabase';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';
import { SOSDataService } from '@/lib/services/sosDataService';
import LiveSosView from './LiveSosView'; // ZEGOCLOUD viewer-only — replaces legacy LiveStreamConsumer/MediaSoup
import { getZegoRoomId, getZegoStreamId, getRawSosId } from '@/lib/services/zegoAdminRTC';
import { 
  Monitor, 
  Play, 
  Camera,
  Mic,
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
  /** User/victim phone from users table (enriched via SOSDataService) */
  phone?: string;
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
  /** Canonical 36-char SOS UUID from session.sos_id or getRawSosId(alert). Use this for token request and LiveSosView. */
  sosIdRaw?: string;
  /** ZEGO room ID: sos_<SOS_ID> (for joinRoom). Do NOT use sos-<uuid> for ZEGO. */
  mediaSoupRoomId?: string;
  /** ZEGO stream ID for media: sos_stream_<SOS_ID>. Use for subscribe/play; do NOT use sos-<uuid>. */
  zegoStreamId?: string;
}

interface ZegoPlayerMetrics {
  totalStreams: number;
  activeStreams: number;
  averageQuality: string;
  totalBandwidth: number;
  averageLatency: number;
}

interface ZegoPlayerDashboardProps {
  streamUrl?: string | null;
  isStreaming?: boolean;
  selectedEvent?: any;
}

export default function ZegoPlayerDashboard({ 
  streamUrl: _streamUrl, 
  isStreaming: _isStreaming, 
  selectedEvent 
}: ZegoPlayerDashboardProps = {}) {
  const [streams, setStreams] = useState<StreamChannel[]>([]);
  const [metrics, setMetrics] = useState<ZegoPlayerMetrics>({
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

  // When dashboard opens with selectedEvent (e.g. "View Stream" from Real-time SOS), auto-select that stream for ZEGO viewer
  useEffect(() => {
    if (!selectedEvent?.id) return;
    const sosId = String(selectedEvent.id);
    const streamId = `sos-${sosId}`;
    const altId = selectedEvent.webrtc_room_id ? `sos-${selectedEvent.webrtc_room_id}` : null;
    const existing = streamsRef.current.find(s => s.id === streamId || s.id === altId);
    if (existing) {
      setSelectedStream(existing);
      return;
    }
    const ev = selectedEvent as any;
    const userName =
      ev.user_name ?? ev.user?.displayName ?? ev.user?.full_name ?? ev.user?.name ??
      (ev.user?.first_name && ev.user?.last_name ? `${ev.user.first_name} ${ev.user.last_name}`.trim() : null) ??
      ev.user?.email?.split('@')[0] ?? selectedEvent.emergency_type ?? 'Emergency';
    const phone =
      ev.user_phone ?? ev.phone ?? ev.user?.displayPhone ?? ev.user?.phone ?? ev.user?.phone_number ?? undefined;
    const synthetic: StreamChannel = {
      id: streamId,
      name: `🎥 LIVE - SOS ${sosId}`,
      userId: selectedEvent.user_id || 'unknown',
      userName: userName || 'Emergency',
      phone: phone || undefined,
      status: 'live',
      quality: 'high',
      bitrate: 2500,
      resolution: '1920x1080',
      fps: 30,
      audioLevel: 85,
      videoLevel: 95,
      startTime: new Date(selectedEvent.created_at || Date.now()),
      duration: 0,
      location: {
        latitude: Number(selectedEvent.latitude) || 0,
        longitude: Number(selectedEvent.longitude) || 0,
        address: (selectedEvent as any).address || 'Unknown'
      },
      emergencyType: selectedEvent.emergency_type || 'Emergency',
      priority: (selectedEvent.priority as StreamChannel['priority']) || 'high',
      mediaSoupRoomId: getZegoRoomId(selectedEvent.webrtc_room_id || sosId),
      zegoStreamId: getZegoStreamId(sosId)
    };
    setSelectedStream(synthetic);
  }, [selectedEvent?.id]);

  // Load real data from Supabase and active SOS streams (ZEGOCLOUD rooms = sos_<SOS_ID>)
  const loadRealData = useCallback(async () => {
    try {
      setIsLoading(true);
      console.log('🔄 Loading ZEGO player data...');
      
      // Active SOS sessions: orchestrator is source of truth (get_active_sos). Fallback to DB.
      let activeSOSStreams: any[] = [];
      try {
        activeSOSStreams = await orchestratorAPI.getActiveSessionsFromOrchestrator();
        console.log(`📹 Found ${activeSOSStreams.length} active SOS sessions (orchestrator)`);
      } catch (_) {
        try {
          activeSOSStreams = await orchestratorAPI.getActiveSOSStreams();
          console.log(`📹 Found ${activeSOSStreams.length} active SOS streams (DB fallback)`);
        } catch (error) {
          console.warn('⚠️ Could not fetch active SOS streams:', error);
        }
      }
      
      const { data: sosAlerts, error: alertsError } = await supabase
        .from('sos_alerts')
        .select('*')
        .eq('status', 'active')
        .order('triggered_at', { ascending: false })
        .limit(50);

      // Graceful fallback when sos_alerts RLS fails (e.g. infinite recursion in policy)
      // Still try to create streams from active SOS sessions if available
      if (alertsError) {
        console.warn('⚠️ SOS alerts unavailable (RLS or permissions):', alertsError.message);
        
        if (activeSOSStreams.length > 0) {
          console.log(`📹 Creating streams from ${activeSOSStreams.length} active SOS sessions (sos_alerts unavailable)`);
          
          // Use session.sos_id (full UUID) for ZEGO; room_id may be sos_<uuid>_timestamp — never pass that to getZegoStreamId
          const streamsFromSessions: StreamChannel[] = activeSOSStreams.map(session => {
            const sosId = session.sos_id || getRawSosId(String(session.room_id || ''));
            return {
              id: `sos-${sosId}`,
              name: `🎥 ZEGO LIVE - SOS ${sosId || 'Unknown'}`,
              userId: session.user_id || 'unknown',
              userName: 'Emergency User',
              phone: undefined,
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
          sosIdRaw: sosId,
          mediaSoupRoomId: session.room_id,
          zegoStreamId: getZegoStreamId(sosId)
            };
          });

          setStreams(streamsFromSessions);
          setMetrics({
            totalStreams: streamsFromSessions.length,
            activeStreams: streamsFromSessions.length,
            averageQuality: 'High',
            totalBandwidth: streamsFromSessions.reduce((sum, s) => sum + s.bitrate, 0),
            averageLatency: 50
          });
          streamsRef.current = streamsFromSessions;
          setIsLoading(false);
          return;
        }
        
        // No active SOS streams - set empty state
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

      // Enrich alerts with user/victim data from users table (name, phone)
      const enrichedAlerts = await SOSDataService.enrichAlertsWithUserData(sosAlerts || []);

      // Map active SOS sessions by sos_id (for ZEGO room sos_<SOS_ID>)
      const activeSessionsMap = new Map<string, any>();
      activeSOSStreams.forEach(session => {
        if (session.sos_id) activeSessionsMap.set(session.sos_id, session);
        if (session.room_id) activeSessionsMap.set(session.room_id, session);
        if (session.room_id && session.sos_id) {
          activeSessionsMap.set(`sos-${session.room_id}`, session);
          activeSessionsMap.set(`sos-${session.sos_id}`, session);
        }
      });

      console.log('🔍 Active SOS sessions (ZEGO):', {
        totalSessions: activeSOSStreams.length,
        mapSize: activeSessionsMap.size,
        sessionIds: Array.from(activeSessionsMap.keys())
      });

      const realStreams: StreamChannel[] = enrichedAlerts.map(alert => {
        const alertMedia = mediaData?.filter(media => 
          media.sos_alert_id === alert.id || 
          media.alert_id === alert.id || 
          media.sos_id === alert.id
        ) || [];
        const hasVideo = alertMedia.some(media => media.media_type === 'video');
        const hasAudio = alertMedia.some(media => media.media_type === 'audio');
        
        const activeSession = 
          activeSessionsMap.get(alert.id) ||
          activeSessionsMap.get(alert.webrtc_room_id) ||
          activeSessionsMap.get(`sos-${alert.id}`) ||
          activeSessionsMap.get(`sos-${alert.webrtc_room_id}`);
        
        const hasActiveStream = !!activeSession;
        
        let streamStatus: 'live' | 'offline' | 'connecting' = 'offline';
        if (hasActiveStream) {
          streamStatus = 'live';
          console.log(`✅ Active ZEGO stream for SOS ${alert.id}:`, {
            roomId: activeSession.room_id,
            status: activeSession.status,
            sosId: activeSession.sos_id
          });
        } else if (alert.status === 'active' && (hasVideo || hasAudio)) {
          streamStatus = 'live';
        } else if (alert.status === 'active') {
          streamStatus = 'connecting';
        }
        
        const triggerTime = new Date(alert.triggered_at);
        const duration = Math.floor((new Date().getTime() - triggerTime.getTime()) / 1000);
        
        const canonicalSosId = hasActiveStream
          ? (activeSession.sos_id || getRawSosId(alert.webrtc_room_id || alert.id))
          : getRawSosId(alert.webrtc_room_id || alert.id);
        return {
          id: `sos-${alert.webrtc_room_id || alert.id}`,
          name: hasActiveStream 
            ? `🎥 ZEGO LIVE - ${alert.emergency_type || 'Emergency'}`
            : `LIVE SOS - ${alert.emergency_type || 'Emergency'}`,
          userId: alert.user_id || 'unknown',
          userName: alert.user_name || 'Emergency User',
          phone: alert.user_phone && alert.user_phone !== 'N/A' ? alert.user_phone : undefined,
          status: streamStatus,
          quality: hasVideo || hasActiveStream ? 'high' : 'medium',
          bitrate: hasVideo || hasActiveStream ? 2500 : 1500,
          resolution: hasVideo || hasActiveStream ? '1920x1080' : '1280x720',
          fps: hasVideo || hasActiveStream ? 30 : 25,
          audioLevel: hasAudio || hasActiveStream ? 85 : 0,
          videoLevel: hasVideo || hasActiveStream ? 95 : 0,
          startTime: triggerTime,
          duration: duration,
          location: {
            latitude: alert.latitude || 0,
            longitude: alert.longitude || 0,
            address: alert.address || 'Unknown Location'
          },
          emergencyType: alert.emergency_type || 'Emergency',
          priority: (alert.priority as StreamChannel['priority']) || 'medium',
          sosIdRaw: canonicalSosId,
          mediaSoupRoomId: hasActiveStream ? activeSession.room_id : undefined,
          zegoStreamId: getZegoStreamId(canonicalSosId)
        };
      });

      const activeCount = activeSOSStreams.filter(s => s.status === 'ACTIVE').length;
      const liveStreamsCount = realStreams.filter(s => s.status === 'live').length;

      const realMetrics: ZegoPlayerMetrics = {
        totalStreams: realStreams.length,
        activeStreams: liveStreamsCount,
        averageQuality: realStreams.length > 0 ? 'Low' : 'N/A',
        totalBandwidth: realStreams.reduce((sum, s) => sum + s.bitrate, 0),
        averageLatency: 50
      };

      setStreams(realStreams);
      setMetrics(realMetrics);
      streamsRef.current = realStreams;
      
      console.log(`✅ Loaded ${realStreams.length} active alerts into list`);
      console.log(`📹 ZEGO: Active sessions (orchestrator)=${activeCount} | Streams marked live in list=${liveStreamsCount} | Total alerts in list=${realStreams.length}`);
    } catch (error) {
      console.error('❌ Error loading ZEGO player data:', error);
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
        // FALLBACK: If no streams marked as live, check for ZEGO streams (mediaSoupRoomId = room id)
        const zegoStreams = streams.filter(s => s.mediaSoupRoomId);
        if (zegoStreams.length > 0) {
          console.log('📹 Found ZEGO streams but not marked as live, selecting first one:', zegoStreams[0].id);
          setSelectedStream(zegoStreams[0]);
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

  // 🔍 DEBUG: Monitor component state (selectedStreamId = display id sos-<uuid>; ZEGO remote stream = sos_stream_<sosId> from Flutter)
  useEffect(() => {
    const liveInList = streams.filter(s => s.status === 'live').length;
    console.log('🔍 Live Stream State:', {
      totalAlertsInList: streams.length,
      liveStreamsInList: liveInList,
      selectedStreamId: selectedStream?.id,
      selectedStreamSosId: selectedStream?.mediaSoupRoomId || selectedStream?.id,
      zegoStreamId: selectedStream?.zegoStreamId,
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

    // 2. Subscribe to sos_sessions for new active SOS (ZEGO room = sos_<SOS_ID>)
    const sessionsSubscription = orchestratorAPI.subscribeToSOSSessions(async (payload) => {
      if (payload.eventType === 'INSERT' && payload.new) {
        const newSession = payload.new;
        console.log(`🎥 New active SOS session: SOS ${newSession.sos_id}, Room ID: ${newSession.room_id}`);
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
        let activeStreams: any[] = [];
        try {
          activeStreams = await orchestratorAPI.getActiveSessionsFromOrchestrator();
        } catch {
          activeStreams = await orchestratorAPI.getActiveSOSStreams();
        }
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

      const enrichedPast = await SOSDataService.enrichAlertsWithUserData(pastAlerts || []);

      const { data: pastMedia, error: mediaError } = await supabase
        .from('sos_media')
        .select('*');

      if (mediaError) throw new Error(`Failed to fetch past media: ${mediaError.message}`);

      const pastStreams: StreamChannel[] = enrichedPast.map(alert => {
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
          phone: alert.user_phone && alert.user_phone !== 'N/A' ? alert.user_phone : undefined,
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

  // ✅ OPTIMIZED: Memoize getAllStreams result (past streams only when "Show Past" is on)
  const allStreams = useMemo(() => {
    return showPastTriggers ? [...streams, ...pastStreams] : streams;
  }, [streams, pastStreams, showPastTriggers]);

  /** Available Streams list shows only LIVE streams (no past/connecting/offline). */
  const liveStreamsOnly = useMemo(() =>
    streams.filter(s => s.status === 'live'),
    [streams]
  );

  const liveStreamsCount = liveStreamsOnly.length;

  // ✅ OPTIMIZED: Stable callback for stream selection (resolve from streams so we get full object)
  const handleStreamClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const streamId = (e.currentTarget as HTMLElement).dataset.streamId;
    const stream = streams.find(s => s.id === streamId) ?? allStreams.find(s => s.id === streamId);
    if (stream) {
      setSelectedStream(stream);
      console.log('📹 Selected stream:', stream);
    }
  }, [streams, allStreams]);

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
  // Early return would destroy active streams
  // Instead, show loading state as overlay
  const showInitialLoading = isLoading && streams.length === 0;

    return (
    <div className="h-full bg-black text-white p-6 overflow-y-auto relative">
      {/* 🔥 Loading overlay - never unmounts the dashboard */}
      {showInitialLoading && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
          <p className="text-gray-400">Loading Live Stream...</p>
        </div>
      </div>
      )}

      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <Monitor className="h-8 w-8 text-blue-400" />
            <h1 className="text-2xl font-bold text-blue-400">Live Stream</h1>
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
        <p className="text-gray-400">Viewer-only live video/audio via ZEGOCLOUD UI Kit — Control Room</p>
      </div>

      {/* Metrics Overview */}
      <Card className="bg-black/50 border-cyan-400/50 mb-6">
        <CardContent className="p-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-400" />
              <div>
                <p className="text-xs text-gray-400">Live Streams</p>
                <p className="text-lg font-bold text-blue-400">{liveStreamsCount}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="h-4 w-4 text-green-400" />
              <div>
                <p className="text-xs text-gray-400">Current (from API)</p>
                <p className="text-lg font-bold text-green-400">{streams.length}</p>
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

      {/* LIVE SOS VIEW — ZEGOCLOUD viewer-only; fullscreen video container, black background */}
      <Card className="bg-black/50 border-cyan-400/50 mb-6">
                <CardHeader>
                  <CardTitle className="text-cyan-300">Live Stream</CardTitle>
                  <CardDescription>Viewer-only live video/audio — Camera OFF, Microphone OFF</CardDescription>
                </CardHeader>
                <CardContent>
          <div className="relative bg-black rounded-lg overflow-hidden border border-cyan-400/30 min-h-[500px]">
            {!selectedStream ? (
              <div className="absolute inset-0 flex items-center justify-center bg-black/90 z-10">
                <div className="text-center">
                  <Monitor className="h-12 w-12 text-gray-500 mx-auto mb-4" />
                  <p className="text-gray-400">Select a stream to view live</p>
                  <p className="text-xs text-gray-500 mt-2">
                    ZEGOCLOUD UI Kit — Room: sos_&lt;SOS_ID&gt;
                  </p>
                </div>
              </div>
            ) : (
              <LiveSosView
                sosId={selectedStream.sosIdRaw ?? getRawSosId(selectedStream.zegoStreamId ?? selectedStream.id)}
                onClose={() => setSelectedStream(null)}
                label={`SOS ${selectedStream.sosIdRaw ?? getRawSosId(selectedStream.id)}`}
                initialRoomId={selectedStream.mediaSoupRoomId ?? undefined}
                metadata={{
                  userName: selectedStream.userName,
                  phone: selectedStream.phone ?? undefined,
                  location: selectedStream.location?.address || [selectedStream.location?.latitude, selectedStream.location?.longitude].filter(Boolean).length ? `${selectedStream.location?.latitude}, ${selectedStream.location?.longitude}` : undefined,
                  triggerTime: selectedStream.startTime,
                  emergencyType: selectedStream.emergencyType,
                }}
              />
            )}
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
                    {liveStreamsCount} live {liveStreamsCount === 1 ? 'stream' : 'streams'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
                  {liveStreamsOnly.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                      <Monitor className="h-12 w-12 mx-auto mb-4 text-gray-500" />
                      <p>No live streams</p>
                      <p className="text-xs mt-2">Trigger an SOS to see a stream here</p>
                    </div>
                  ) : (
                    liveStreamsOnly.map((stream) => (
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
                          {(stream.mediaSoupRoomId || stream.status === 'live') && (
                            <Badge variant="outline" className="text-xs text-purple-400 border-purple-400">
                              ZEGOCLOUD
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-gray-400 mb-1">{stream.userName}</p>
                        
                        {/* Stream ID — display only; use getRawSosId so we never wrong-strip (slice(5) → 35-char UUID) */}
                        <div className="mb-2">
                          <p className="text-xs text-gray-500 font-mono">
                            ID: {getRawSosId(stream.id)}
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
              <CardDescription>{liveStreamsCount} live ZEGO stream{liveStreamsCount !== 1 ? 's' : ''}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {liveStreamsOnly.length === 0 ? (
                  <div className="text-center py-8 text-gray-400">
                    <Monitor className="h-12 w-12 mx-auto mb-4 text-gray-500" />
                    <p>No live streams</p>
                  </div>
                ) : (
                  liveStreamsOnly.map((stream) => (
                    <Card key={stream.id} className="bg-gray-900/50 border-gray-600/50">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-3">
                            <div className={`w-3 h-3 rounded-full ${getPriorityColor(stream.priority)}`}></div>
                            <h3 className="font-semibold text-white">{stream.name}</h3>
                            {(stream.mediaSoupRoomId || stream.status === 'live') && (
                              <Badge variant="outline" className="text-xs text-purple-400 border-purple-400">
                                ZEGO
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
                        
                        {/* Stream ID — display only; use getRawSosId so we never wrong-strip */}
                        <div className="mb-3">
                          <p className="text-sm text-gray-400">Stream ID</p>
                          <p className="text-white text-xs font-mono">{getRawSosId(stream.id)}</p>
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
                            const foundStream = streams.find(s => s.id === streamId);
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
              <CardTitle className="text-cyan-300">ZEGOCLOUD Connection Status</CardTitle>
              <CardDescription>Viewer-only live streaming metrics</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="bg-gray-900/50 border-gray-600/50">
                  <CardContent className="p-4">
                    <h3 className="font-semibold text-white mb-3">Connection State</h3>
                    <div className="space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400">ZEGOCLOUD</span>
                        <Badge variant="outline" className="text-green-400">VIEWER ONLY</Badge>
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
                        <span className="text-gray-400">Room format</span>
                        <span className="text-blue-400">sos_&lt;SOS_ID&gt;</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Alert className="bg-green-900/50 border-green-400/50">
                <CheckCircle className="h-4 w-4 text-green-400" />
                <AlertDescription className="text-green-300">
                  ZEGOCLOUD UI Kit — viewer-only live streaming. Configure credentials in zegoAdminRTC (no camera/mic).
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Diagnostics Tab — ZEGOCLOUD only; no legacy mediasoup diagnostics */}
        <TabsContent value="diagnostics" className="mt-4">
          <Card className="bg-black/50 border-cyan-400/50">
            <CardHeader>
              <CardTitle className="text-cyan-300">ZEGOCLOUD Viewer</CardTitle>
              <CardDescription>Live viewing uses ZEGOCLOUD UI Kit. Legacy MediaSoup diagnostics disabled.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-gray-400">
                Configure AppID and Server (and token via Orchestrator or token API) via <code className="text-cyan-400">setZegoAdminRTCConfig</code> or env (VITE_ZEGO_APP_ID).
                Room ID format: <code className="text-cyan-400">sos_&lt;SOS_ID&gt;</code>. Admin is viewer-only: camera OFF, microphone OFF.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
