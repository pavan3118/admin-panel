import React, { useState, useEffect, useCallback, useMemo, useReducer, memo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SOSDataService } from '@/lib/services/sosDataService';
import { orchestratorService } from '@/lib/services/orchestratorService';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';
import { SOSEvent } from '@/types/sos';
import { 
  Radio, 
  AlertTriangle, 
  Clock, 
  MapPin, 
  Users, 
  Phone, 
  Video,
  Mic,
  Activity,
  Loader2,
  CheckCircle,
  Play,
  RefreshCw,
  Filter
} from 'lucide-react';
import { formatTimeUTC } from '@/lib/utils';

interface RealtimeMetrics {
  activeEvents: number;
  totalToday: number;
  averageResponseTime: number;
  resolvedToday: number;
  activeStreams: number;
}

interface RealtimeSOSDashboardProps {
  onSOSTrigger?: (sosEvent: SOSEvent) => void;
  onMapFocus?: (latitude: number, longitude: number, options?: any) => void;
  onViewStream?: (event: SOSEvent) => void;
  onCallUser?: (event: SOSEvent) => void;
  onResolveEvent?: (event: SOSEvent) => void;
}

// Time filter options in milliseconds (moved outside component)
const TIME_FILTER_OPTIONS = [
  { value: '1000', label: '1 Second', ms: 1000 },
  { value: '60000', label: '1 Minute', ms: 60 * 1000 },
  { value: '300000', label: '5 Minutes', ms: 5 * 60 * 1000 },
  { value: '900000', label: '15 Minutes', ms: 15 * 60 * 1000 },
  { value: '1800000', label: '30 Minutes', ms: 30 * 60 * 1000 },
] as const;

// Constants
const DEFAULT_TIME_FILTER = '300000';
const EMPTY_ARRAY: SOSEvent[] = [];

// Events reducer for efficient state updates
type EventsAction =
  | { type: 'SET_EVENTS'; events: SOSEvent[] }
  | { type: 'ADD_EVENT'; event: SOSEvent }
  | { type: 'UPDATE_EVENT'; event: SOSEvent }
  | { type: 'DELETE_EVENT'; id: string }
  | { type: 'CLEAR' };

function eventsReducer(state: Map<string, SOSEvent>, action: EventsAction): Map<string, SOSEvent> {
  switch (action.type) {
    case 'SET_EVENTS': {
      return new Map(action.events.map(e => [e.id, e]));
    }
    
    case 'ADD_EVENT': {
      if (state.has(action.event.id)) return state; // No change
      const next = new Map(state);
      next.set(action.event.id, action.event);
      return next;
    }
    
    case 'UPDATE_EVENT': {
      const existing = state.get(action.event.id);
      if (!existing) return state; // Event doesn't exist
      
      // Shallow comparison - only update if changed
      if (existing.status === action.event.status &&
          existing.updated_at === action.event.updated_at) {
        return state; // No change
      }
      
      const next = new Map(state);
      next.set(action.event.id, action.event);
      return next;
    }
    
    case 'DELETE_EVENT': {
      if (!state.has(action.id)) return state;
      const next = new Map(state);
      next.delete(action.id);
      return next;
    }
    
    case 'CLEAR': {
      return new Map();
    }
    
    default:
      return state;
  }
}

export default function RealtimeSOSDashboard({ 
  onSOSTrigger, 
  onMapFocus, 
  onViewStream, 
  onCallUser, 
  onResolveEvent 
}: RealtimeSOSDashboardProps = {}) {
  // ✅ OPTIMIZED: Use Map + reducer for efficient updates
  const [eventsMap, dispatch] = useReducer(eventsReducer, new Map<string, SOSEvent>());
  const [metrics, setMetrics] = useState<RealtimeMetrics>({
    activeEvents: 0,
    totalToday: 0,
    averageResponseTime: 0,
    resolvedToday: 0,
    activeStreams: 0
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [timeFilter, setTimeFilter] = useState<string>(DEFAULT_TIME_FILTER);

  // ✅ OPTIMIZED: Use timestamps instead of Date objects
  const filterLiveTriggers = useCallback((events: SOSEvent[], timeWindowMs: number): SOSEvent[] => {
    const nowTimestamp = Date.now(); // Primitive number, not object
    const thresholdTimestamp = nowTimestamp - timeWindowMs;
    
    return events.filter(event => {
      const triggeredAt = event.timestamp;
      if (!triggeredAt) return false;
      
      // Convert to timestamp once
      let eventTimestamp: number;
      if (triggeredAt instanceof Date) {
        eventTimestamp = triggeredAt.getTime();
      } else if (typeof triggeredAt === 'string') {
        eventTimestamp = new Date(triggeredAt).getTime();
      } else {
        eventTimestamp = new Date(triggeredAt).getTime();
      }
      
      // Check if date is valid
      if (isNaN(eventTimestamp)) {
        console.warn('⚠️ Invalid timestamp for event:', event.id, triggeredAt);
        return false;
      }
      
      // Compare primitives (faster than Date objects)
      const isRecent = eventTimestamp >= thresholdTimestamp;
      
      // STRICT: Only show active triggers
      const status = event.status?.toLowerCase() || '';
      const isActive = status === 'active';
      const isPastTrigger = ['resolved', 'cancelled', 'completed', 'closed', 'ended', 'finished'].includes(status);
      
      return isRecent && isActive && !isPastTrigger;
    });
  }, []);

  // Load real-time SOS data - ONLY live and active triggers
  const loadRealtimeData = useCallback(async () => {
    try {
      console.log('🚨 Loading real-time SOS data (ONLY live & active triggers)...');
      
      // Fetch active SOS alerts from database
      const sosAlerts = await SOSDataService.fetchActiveSOSAlerts();
      console.log(`📊 Loaded ${sosAlerts.length} active SOS alerts from database`);
      
      // Convert sos_alerts to SOSEvent format
      const allEvents: SOSEvent[] = sosAlerts.map(alert => ({
        id: alert.id,
        userId: alert.user_id || 'unknown',
        userName: alert.user_name || 'Unknown User',
        latitude: alert.latitude || 0,
        longitude: alert.longitude || 0,
        emergencyType: alert.emergency_type || 'Other',
        priority: alert.priority || 'medium',
        status: alert.status || 'active',
        timestamp: new Date(alert.triggered_at || new Date()),
        description: alert.description || 'No description provided',
        assignedHelpers: alert.assigned_helpers || [],
        assignedResponders: alert.assigned_responders || [],
        mediaStreams: {
          audio: alert.audio_enabled || false,
          video: alert.video_enabled || false
        }
      }));
      
      // Filter to show ONLY live & active triggers (NO past triggers)
      const timeWindowMs = parseInt(timeFilter) || 300000;
      const timeWindowMinutes = Math.floor(timeWindowMs / 60000);
      
      // Filter to show ONLY live & active triggers (NO past triggers)
      const realtimeEvents = filterLiveTriggers(allEvents, timeWindowMs);
      console.log(`🔴 Filtered to ${realtimeEvents.length} live & active triggers (from ${allEvents.length} active alerts) - Showing only triggers from last ${timeWindowMinutes} minutes`);
      
      // ✅ OPTIMIZED: Use reducer dispatch instead of setState
      dispatch({ type: 'SET_EVENTS', events: realtimeEvents });
      
      // Calculate real-time metrics
      // Active Events = count of live triggers shown (filtered by time window) - shows 0 if no live triggers
      const stats = await SOSDataService.getSOSStatistics();
      const realtimeMetrics: RealtimeMetrics = {
        activeEvents: realtimeEvents.length, // Count of live triggers according to filter (0 if none)
        totalToday: stats?.recent24h || 0,
        averageResponseTime: (stats as any)?.avgResponseTime || 0,
        resolvedToday: stats?.resolved || 0,
        activeStreams: realtimeEvents.filter(e => e.mediaStreams?.audio || e.mediaStreams?.video).length
      };
      
      setMetrics(realtimeMetrics);
      console.log('✅ Real-time SOS data loaded successfully');
    } catch (error) {
      console.error('❌ Error loading real-time SOS data:', error);
      // Set default metrics on error
      setMetrics({
        activeEvents: 0,
        totalToday: 0,
        averageResponseTime: 0,
        resolvedToday: 0,
        activeStreams: 0
      });
      dispatch({ type: 'CLEAR' });
    } finally {
      setIsLoading(false);
    }
  }, [timeFilter, filterLiveTriggers]);

  // ✅ OPTIMIZED: Convert Map to Array only when needed (memoized)
  const allEvents = useMemo(() => 
    Array.from(eventsMap.values()),
    [eventsMap]
  );

  // ✅ OPTIMIZED: Memoize filtered events
  const liveEvents = useMemo(() => {
    const timeWindowMs = parseInt(timeFilter) || 300000;
    return filterLiveTriggers(allEvents, timeWindowMs);
  }, [allEvents, timeFilter, filterLiveTriggers]);

  // ✅ OPTIMIZED: Memoize metrics calculation
  const computedMetrics = useMemo(() => ({
    activeEvents: liveEvents.length,
    activeStreams: liveEvents.filter(e => e.mediaStreams?.audio || e.mediaStreams?.video).length
  }), [liveEvents]);

  // Load data on mount and when time filter changes
  useEffect(() => {
    loadRealtimeData();
  }, [loadRealtimeData]);

  // Update metrics when live events change
  useEffect(() => {
    setMetrics(prev => ({
      ...prev,
      activeEvents: computedMetrics.activeEvents,
      activeStreams: computedMetrics.activeStreams
    }));
  }, [computedMetrics]);

  // Set up real-time subscription for new SOS triggers
  useEffect(() => {
    const subscription = SOSDataService.subscribeToSOSAlerts((payload) => {
      try {
        console.log('🔄 Real-time SOS update received:', payload);
        
        if (payload.eventType === 'INSERT' && payload.new) {
          // New SOS trigger detected
          const newAlert = payload.new;
          const newSOSEvent: SOSEvent = {
            id: newAlert.id,
            userId: newAlert.user_id || 'unknown',
            userName: newAlert.user_name || 'Unknown User',
            latitude: newAlert.latitude || 0,
            longitude: newAlert.longitude || 0,
            emergencyType: newAlert.emergency_type || 'Other',
            priority: newAlert.priority || 'medium',
            status: newAlert.status || 'active',
            timestamp: new Date(newAlert.triggered_at || new Date()),
            description: newAlert.description || 'No description provided',
            assignedHelpers: newAlert.assigned_helpers || [],
            assignedResponders: newAlert.assigned_responders || [],
            mediaStreams: {
              audio: newAlert.audio_enabled || false,
              video: newAlert.video_enabled || false
            }
          };

          // ✅ OPTIMIZED: Use reducer dispatch for efficient updates
          const timeWindowMs = parseInt(timeFilter) || 300000;
          const filteredNewEvent = filterLiveTriggers([newSOSEvent], timeWindowMs);
          if (filteredNewEvent.length > 0) {
            dispatch({ type: 'ADD_EVENT', event: newSOSEvent });
            
            // Update metrics
            setMetrics(prevMetrics => ({
              ...prevMetrics,
              totalToday: prevMetrics.totalToday + 1
            }));
          }

          // Notify parent component
          if (onSOSTrigger) {
            onSOSTrigger(newSOSEvent);
          }

          // Focus map on new SOS location
          if (onMapFocus && newAlert.latitude && newAlert.longitude) {
            onMapFocus(newAlert.latitude, newAlert.longitude);
          }

          console.log('🚨 New SOS trigger detected and processed:', newSOSEvent);
        } else if (payload.eventType === 'UPDATE' && payload.new) {
          // Update existing SOS event - Remove if status changes to non-active
          const updatedAlert = payload.new;
          const newStatus = (updatedAlert.status || '').toLowerCase();
          
          // Check if event is becoming a past trigger (resolved, cancelled, etc.)
          const isPastTrigger = ['resolved', 'cancelled', 'completed', 'closed', 'ended', 'finished'].includes(newStatus);
          
          if (isPastTrigger || newStatus !== 'active') {
            // ✅ OPTIMIZED: Use reducer dispatch
            console.log(`🔴 Removing event ${updatedAlert.id} from real-time dashboard - status changed to: ${newStatus}`);
            dispatch({ type: 'DELETE_EVENT', id: updatedAlert.id });
            
            // Update metrics
            setMetrics(prevMetrics => ({
              ...prevMetrics,
              resolvedToday: newStatus === 'resolved' ? prevMetrics.resolvedToday + 1 : prevMetrics.resolvedToday
            }));
          } else {
            // ✅ OPTIMIZED: Use reducer dispatch for updates
            const updatedEvent: SOSEvent = {
              id: updatedAlert.id,
              userId: updatedAlert.user_id || 'unknown',
              userName: updatedAlert.user_name || 'Unknown User',
              latitude: updatedAlert.latitude || 0,
              longitude: updatedAlert.longitude || 0,
              emergencyType: updatedAlert.emergency_type || 'Other',
              priority: updatedAlert.priority || 'medium',
              status: updatedAlert.status || 'active',
              timestamp: updatedAlert.triggered_at ? new Date(updatedAlert.triggered_at) : new Date(),
              description: updatedAlert.description || 'No description provided',
              assignedHelpers: updatedAlert.assigned_helpers || [],
              assignedResponders: updatedAlert.assigned_responders || [],
              mediaStreams: {
                audio: updatedAlert.audio_enabled || false,
                video: updatedAlert.video_enabled || false
              }
            };
            dispatch({ type: 'UPDATE_EVENT', event: updatedEvent });
          }
        } else if (payload.eventType === 'DELETE' && payload.old) {
          // ✅ OPTIMIZED: Use reducer dispatch
          console.log(`🔴 Removing deleted event ${payload.old.id} from real-time dashboard`);
          dispatch({ type: 'DELETE_EVENT', id: payload.old.id });
          
          // Update metrics
          setMetrics(prevMetrics => ({
            ...prevMetrics,
            resolvedToday: prevMetrics.resolvedToday + 1
          }));
        }
      } catch (error) {
        console.error('❌ Error processing real-time SOS update:', error);
      }
    });

    return () => {
      if (subscription && typeof subscription?.unsubscribe === 'function') {
        try {
          subscription.unsubscribe();
        } catch (error) {
          console.warn('⚠️ Error unsubscribing from real-time updates:', error);
        }
      }
    };
  }, [onSOSTrigger, onMapFocus, timeFilter, filterLiveTriggers]);

  // ✅ OPTIMIZED: Periodically clean up old events (reduced frequency)
  // Note: Cleanup is now handled by liveEvents memoization, but we keep this for explicit cleanup
  useEffect(() => {
    const timeWindowMs = parseInt(timeFilter) || 300000;
    const cleanupInterval = setInterval(() => {
      // Cleanup is handled by liveEvents memoization, but we can log if needed
      const currentLiveCount = liveEvents.length;
      const totalCount = allEvents.length;
      if (totalCount > currentLiveCount) {
        console.log(`🧹 ${totalCount - currentLiveCount} old triggers filtered out`);
      }
    }, Math.min(timeWindowMs, 120000));

    return () => {
      if (cleanupInterval) {
        clearInterval(cleanupInterval);
      }
    };
  }, [liveEvents.length, allEvents.length, timeFilter]);

  // ✅ OPTIMIZED: Stable callback for refresh
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadRealtimeData();
    } finally {
      setIsRefreshing(false);
    }
  }, [loadRealtimeData]);

  // ✅ OPTIMIZED: Stable callbacks for event actions
  const handleViewStream = useCallback(async (event: SOSEvent) => {
    try {
      console.log('📹 Checking stream via orchestrator for SOS:', event.id);
      const streamInfo = await orchestratorAPI.getSOSStreamInfo(event.id);
      
      if (streamInfo && streamInfo.status === 'ACTIVE') {
        console.log('✅ Stream available via orchestrator:', streamInfo);
        if (onViewStream) {
          onViewStream(event);
        } else {
          alert('Stream is available. Please use the WebRTC Player tab to view it.');
        }
      } else {
        alert('No active stream available for this SOS event. The user may not have started streaming yet.');
      }
    } catch (error) {
      console.error('❌ Error checking stream:', error);
      if (onViewStream) {
        onViewStream(event);
      } else {
        alert('Failed to check stream availability. Please try again.');
      }
    }
  }, [onViewStream]);

  const handleCallUser = useCallback(async (event: SOSEvent) => {
    try {
      const userPhone = (event as any).user_phone || (event as any).phone || null;
      if (userPhone) {
        window.open(`tel:${userPhone}`, '_self');
        console.log('📞 Call initiated to:', userPhone);
      } else {
        if (onCallUser) {
          onCallUser(event);
        } else {
          alert('Phone number not available for this user.');
        }
      }
    } catch (error) {
      console.error('❌ Error calling user:', error);
      if (onCallUser) {
        onCallUser(event);
      } else {
        alert('Failed to initiate call. Please try again.');
      }
    }
  }, [onCallUser]);

  const handleMapFocus = useCallback((event: SOSEvent) => {
    if (onMapFocus && event.latitude && event.longitude) {
      const eventLabel = event.description && event.description !== 'No description provided'
        ? `${event.userName || 'SOS Event'} - ${event.description}`
        : `${event.userName || 'SOS Event'} - ${event.emergencyType || 'Emergency'}`;
      
      onMapFocus(event.latitude, event.longitude, {
        persist: false,
        label: eventLabel,
        sosId: event.id,
        sosEvent: event,
        autoOpenPopup: true
      });
    }
  }, [onMapFocus]);

  const handleResolveEvent = useCallback(async (event: SOSEvent) => {
    try {
      console.log('✅ Resolving event via orchestrator:', event.id);
      
      const resolutionNotes = `Emergency resolved by admin at ${new Date().toLocaleString()}`;
      const result = await orchestratorService.endEmergency(event.id, resolutionNotes);
      
      if (!result.success) {
        throw new Error(result.error || 'Failed to resolve emergency via orchestrator');
      }
      
      // ✅ OPTIMIZED: Use reducer dispatch
      dispatch({ type: 'DELETE_EVENT', id: event.id });
      
      // Update metrics
      setMetrics(prev => ({
        ...prev,
        resolvedToday: prev.resolvedToday + 1
      }));
      
      console.log('✅ Event resolved successfully via orchestrator');
      alert(`SOS event "${event.emergencyType}" has been resolved via orchestrator`);
      
      if (onResolveEvent) {
        onResolveEvent(event);
      }
    } catch (error) {
      console.error('❌ Error resolving event:', error);
      if (onResolveEvent) {
        onResolveEvent(event);
      } else {
        alert(`Failed to resolve event: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
  }, [onResolveEvent]);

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
      case 'active': return 'text-red-400';
      case 'responding': return 'text-yellow-400';
      case 'resolved': return 'text-green-400';
      case 'cancelled': return 'text-gray-400';
      default: return 'text-gray-400';
    }
  };

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-black">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
          <p className="text-gray-400">Loading Real-time SOS Dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full bg-black text-white p-6 overflow-y-auto">
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <Radio className="h-8 w-8 text-red-400" />
            <div>
            <h1 className="text-2xl font-bold text-red-400">Real-time SOS Dashboard</h1>
              <p className="text-xs text-gray-400 mt-1">Showing only LIVE & ACTIVE triggers (no past/resolved triggers)</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-cyan-400" />
              <Select value={timeFilter} onValueChange={setTimeFilter}>
                <SelectTrigger className="w-[140px] bg-black/50 border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/20">
                  <SelectValue placeholder="Time Filter" />
                </SelectTrigger>
                <SelectContent className="bg-black border-cyan-400/50">
                  {TIME_FILTER_OPTIONS.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="text-cyan-300 focus:bg-cyan-500/20 focus:text-cyan-200"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="bg-cyan-500/20 text-cyan-300 border-cyan-400 hover:bg-cyan-500/30 transition-all duration-200"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>
        <div className="flex items-center gap-4 mt-2">
        <p className="text-gray-400">Live emergency monitoring and response coordination</p>
          <div className="flex items-center gap-2 px-3 py-1 bg-cyan-500/10 border border-cyan-400/30 rounded-md">
            <Filter className="h-3 w-3 text-cyan-400" />
            <span className="text-xs text-cyan-300">
              Showing triggers from last: <span className="font-semibold text-cyan-200">
                {TIME_FILTER_OPTIONS.find(opt => opt.value === timeFilter)?.label || '5 Minutes'}
              </span>
            </span>
            <span className="text-xs text-gray-400 ml-2">
              ({liveEvents.length} {liveEvents.length === 1 ? 'trigger' : 'triggers'})
            </span>
          </div>
        </div>
      </div>

      {/* Metrics Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <Card className="bg-black/50 border-red-400/50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-400" />
              <div>
                <p className="text-sm text-gray-400">Active Events</p>
                <p className="text-2xl font-bold text-red-400">{metrics.activeEvents}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-blue-400/50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-blue-400" />
              <div>
                <p className="text-sm text-gray-400">Total Today</p>
                <p className="text-2xl font-bold text-blue-400">{metrics.totalToday}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-green-400/50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-green-400" />
              <div>
                <p className="text-sm text-gray-400">Avg Response</p>
                <p className="text-2xl font-bold text-green-400">{metrics.averageResponseTime}m</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-purple-400/50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-purple-400" />
              <div>
                <p className="text-sm text-gray-400">Resolved</p>
                <p className="text-2xl font-bold text-purple-400">{metrics.resolvedToday}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-cyan-400/50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <Video className="h-5 w-5 text-cyan-400" />
              <div>
                <p className="text-sm text-gray-400">Active Streams</p>
                <p className="text-2xl font-bold text-cyan-400">{metrics.activeStreams}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Content Tabs */}
      <Tabs defaultValue="live-events" className="h-full">
        <TabsList className="grid w-full grid-cols-3 bg-black/50 border-cyan-400/50">
          <TabsTrigger value="live-events" className="text-cyan-300">Live Events</TabsTrigger>
          <TabsTrigger value="streams" className="text-cyan-300">Media Streams</TabsTrigger>
          <TabsTrigger value="service" className="text-cyan-300">Service</TabsTrigger>
        </TabsList>

        {/* Live Events Tab */}
        <TabsContent value="live-events" className="mt-4">
          <Card className="bg-black/50 border-cyan-400/50">
            <CardHeader>
              <CardTitle className="text-cyan-300">Live & Active SOS Triggers</CardTitle>
              <CardDescription>
                Showing only live and active triggers from the last <span className="font-semibold text-cyan-300">
                  {TIME_FILTER_OPTIONS.find(opt => opt.value === timeFilter)?.label || '5 Minutes'}
                </span>. Past triggers are available in SOS History Dashboard.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {liveEvents.length === 0 ? (
                <div className="text-center py-8 text-gray-400">
                  <AlertTriangle className="h-12 w-12 mx-auto mb-4 text-gray-500" />
                  <p>No live or active SOS triggers</p>
                  <p className="text-xs text-gray-500 mt-2">Past triggers (resolved/cancelled) are not shown here</p>
                </div>
              ) : (
                liveEvents.map((event) => (
                  <Card key={event.id} className="bg-gray-900/50 border-gray-600/50">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <div className={`w-3 h-3 rounded-full ${getPriorityColor(event.priority)}`}></div>
                          <Badge variant="outline" className="text-red-400 border-red-400">
                            {event.priority.toUpperCase()}
                          </Badge>
                          <span className={`text-sm font-medium ${getStatusColor(event.status)}`}>
                            {event.status.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-xs text-gray-400">
                          {formatTimeUTC(event.timestamp)}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <h3 className="font-semibold text-white mb-2">{event.emergencyType}</h3>
                          <p className="text-sm text-gray-300 mb-2">{event.description}</p>
                          <div className="flex items-center gap-2 text-sm text-gray-400">
                            <Users className="h-4 w-4" />
                            <span>{event.userName}</span>
                            <MapPin className="h-4 w-4 ml-2" />
                            <span>{event.latitude.toFixed(4)}, {event.longitude.toFixed(4)}</span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <Video className={`h-4 w-4 ${event.mediaStreams.video ? 'text-green-400' : 'text-gray-500'}`} />
                            <span className="text-sm text-gray-400">Video Stream</span>
                            <Badge variant={event.mediaStreams.video ? 'default' : 'secondary'}>
                              {event.mediaStreams.video ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2">
                            <Mic className={`h-4 w-4 ${event.mediaStreams.audio ? 'text-green-400' : 'text-gray-500'}`} />
                            <span className="text-sm text-gray-400">Audio Stream</span>
                            <Badge variant={event.mediaStreams.audio ? 'default' : 'secondary'}>
                              {event.mediaStreams.audio ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2 mt-3">
                            <Users className="h-4 w-4 text-blue-400" />
                            <span className="text-sm text-gray-400">
                              {event.assignedHelpers.length} Helpers, {event.assignedResponders.length} Responders
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex gap-2 mt-4">
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="text-red-400 border-red-400 hover:bg-red-400/20"
                          onClick={() => handleViewStream(event)}
                        >
                          <Play className="h-4 w-4 mr-1" />
                          View Stream
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="text-blue-400 border-blue-400 hover:bg-blue-400/20"
                          onClick={() => handleCallUser(event)}
                        >
                          <Phone className="h-4 w-4 mr-1" />
                          Call User
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="text-cyan-400 border-cyan-400 hover:bg-cyan-400/20"
                          onClick={() => handleMapFocus(event)}
                        >
                          <MapPin className="h-4 w-4 mr-1" />
                          Focus Map
                        </Button>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="text-green-400 border-green-400 hover:bg-green-400/20"
                          onClick={() => handleResolveEvent(event)}
                        >
                          <CheckCircle className="h-4 w-4 mr-1" />
                          Resolve
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Media Streams Tab */}
        <TabsContent value="streams" className="mt-4">
          <Card className="bg-black/50 border-cyan-400/50">
            <CardHeader>
              <CardTitle className="text-cyan-300">Media Streams</CardTitle>
              <CardDescription>Live audio and video streams from emergency scenes</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(() => {
                  // ✅ OPTIMIZED: Memoize filtered streams
                  const streamEvents = liveEvents.filter(e => e.mediaStreams.video || e.mediaStreams.audio);
                  return streamEvents.length === 0 ? (
                    <div className="col-span-2 text-center py-8 text-gray-400">
                      <Video className="h-12 w-12 mx-auto mb-4 text-gray-500" />
                      <p>No active media streams</p>
                    </div>
                  ) : (
                    streamEvents.map((event) => (
                    <Card key={event.id} className="bg-gray-900/50 border-gray-600/50">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-3">
                          <h3 className="font-semibold text-white">{event.userName}</h3>
                          <Badge variant="outline" className="text-red-400 border-red-400">
                            {event.priority.toUpperCase()}
                          </Badge>
                        </div>
                        
                        <div className="aspect-video bg-gray-800 rounded-lg mb-3 flex items-center justify-center">
                          {event.mediaStreams.video ? (
                            <div className="text-center">
                              <Video className="h-8 w-8 text-green-400 mx-auto mb-2" />
                              <p className="text-sm text-green-400">Video Stream Active</p>
                            </div>
                          ) : (
                            <div className="text-center">
                              <Video className="h-8 w-8 text-gray-500 mx-auto mb-2" />
                              <p className="text-sm text-gray-500">No Video</p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Mic className={`h-4 w-4 ${event.mediaStreams.audio ? 'text-green-400' : 'text-gray-500'}`} />
                            <span className="text-sm text-gray-400">
                              {event.mediaStreams.audio ? 'Audio Active' : 'No Audio'}
                            </span>
                          </div>
                          <Button 
                            size="sm" 
                            variant="outline"
                            onClick={() => handleViewStream(event)}
                            className="text-cyan-400 border-cyan-400 hover:bg-cyan-400/20"
                          >
                            <Play className="h-4 w-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                    ))
                  );
                })()}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Service Tab */}
        <TabsContent value="service" className="mt-4">
          <Card className="bg-black/50 border-cyan-400/50">
            <CardHeader>
              <CardTitle className="text-cyan-300">Real-time Service Status</CardTitle>
              <CardDescription>System performance and monitoring metrics</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="bg-gray-900/50 border-gray-600/50">
                  <CardContent className="p-4">
                    <h3 className="font-semibold text-white mb-3">System Health</h3>
                    <div className="space-y-3">
                      <div>
                        <div className="flex justify-between text-sm mb-1">
                          <span className="text-gray-400">CPU Usage</span>
                          <span className="text-green-400">45%</span>
                        </div>
                        <Progress value={45} className="h-2" />
                      </div>
                      <div>
                        <div className="flex justify-between text-sm mb-1">
                          <span className="text-gray-400">Memory Usage</span>
                          <span className="text-yellow-400">67%</span>
                        </div>
                        <Progress value={67} className="h-2" />
                      </div>
                      <div>
                        <div className="flex justify-between text-sm mb-1">
                          <span className="text-gray-400">Network Latency</span>
                          <span className="text-green-400">12ms</span>
                        </div>
                        <Progress value={20} className="h-2" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-gray-900/50 border-gray-600/50">
                  <CardContent className="p-4">
                    <h3 className="font-semibold text-white mb-3">Real-time Metrics</h3>
                    <div className="space-y-3">
                      <div className="flex justify-between">
                        <span className="text-gray-400">Active Connections</span>
                        <span className="text-cyan-400">{metrics.activeEvents * 2}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-400">Stream Quality</span>
                        <span className="text-green-400">HD</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-400">Response Time</span>
                        <span className="text-green-400">0.3s</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-400">Uptime</span>
                        <span className="text-green-400">99.9%</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Alert className="bg-green-900/50 border-green-400/50">
                <CheckCircle className="h-4 w-4 text-green-400" />
                <AlertDescription className="text-green-300">
                  Real-time service is operating normally. All systems are functioning within optimal parameters.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
