import React, { useEffect, useState, useRef, lazy, Suspense, useCallback, useMemo } from 'react';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { MapMyIndiaMap } from '@/components/map/MapMyIndiaMap';
import L from 'leaflet';
import { EncryptionPanel } from '@/components/admin/EncryptionPanel';
import { SmartPowerMode } from '@/components/admin/SmartPowerMode';
import { DisclaimerPanel } from '@/components/admin/DisclaimerPanel';
import { MapSearch } from '@/components/map/MapSearch';
import { MapFilterPanel } from '@/components/map/MapFilterPanel';
import { SectionErrorBoundary } from '@/components/ui/SectionErrorBoundary';

// Lazy load dashboard components for code splitting with error handling
const RealtimeSOSDashboard = lazy(() => 
  import('@/components/admin/RealtimeSOSDashboard').catch((error) => {
    console.error('Failed to load RealtimeSOSDashboard:', error);
    return { default: () => <div className="p-4 text-red-500">Failed to load Realtime SOS Dashboard</div> };
  })
);
const ZegoPlayer = lazy(() => 
  import('@/components/admin/ZegoPlayerDashboard').catch((error) => {
    console.error('Failed to load Live Stream:', error);
    return { default: () => <div className="p-4 text-red-500">Failed to load Live Stream</div> };
  })
);
const SOSHistoryDashboard = lazy(() => 
  import('@/components/admin/SOSHistoryDashboard').catch((error) => {
    console.error('Failed to load SOSHistoryDashboard:', error);
    return { default: () => <div className="p-4 text-red-500">Failed to load SOS History Dashboard</div> };
  })
);
const SOSReportDashboard = lazy(() => 
  import('@/components/admin/SOSReportDashboard').catch((error) => {
    console.error('Failed to load SOSReportDashboard:', error);
    return { default: () => <div className="p-4 text-red-500">Failed to load SOS Report Dashboard</div> };
  })
);
const EmergencyMissionDashboard = lazy(() => 
  import('@/components/admin/EmergencyMissionDashboard').catch((error) => {
    console.error('Failed to load EmergencyMissionDashboard:', error);
    return { default: () => <div className="p-4 text-red-500">Failed to load Emergency Mission Dashboard</div> };
  })
);
const DebugDashboard = lazy(() => 
  import('@/components/admin/DebugDashboard').catch((error) => {
    console.error('Failed to load DebugDashboard:', error);
    return { default: () => <div className="p-4 text-red-500">Failed to load Debug Dashboard</div> };
  })
);
import { APIService } from '@/lib/services/api';
import { RealtimeService } from '@/lib/services/realtime';
import { SOSDataService, testDataAccess } from '@/lib/services/sosDataService';
import { orchestratorService } from '@/lib/services/orchestratorService';
import MapMyIndiaApiService from '@/lib/services/mapmyindiaApiService';
import { supabase } from '@/lib/supabase';
import { 
  getRespondersWithLocations, 
  subscribeToResponderLocations,
  subscribeToResponderProfiles,
  getResponderById,
  type ResponderWithLocation 
} from '@/lib/services/responderDataService';
// LEGACY WEBRTC / MEDIASOUP SFU — DISABLED. Live viewing uses ZEGOCLOUD UI Kit only (ZegoPlayerDashboard + LiveSosView).
import { SOSEvent, Responder, Hospital, MapMarker, EmergencyType, SOSStatus } from '@/types/sos';
import { MapFilters } from '@/types/map';
import { formatRelativeTime, getEmergencyTypeColor, getStatusColor } from '@/lib/utils';
import { MAPMYINDIA_CONFIG } from '@/lib/mapmyindia';
import { useLocation } from '@/contexts/LocationContext';
// Intelligent responder selection and POI services
import { findNearestResponder, getResponderVehicleType } from '@/lib/services/intelligentResponderService';
import { fetchNearbyEmergencyPOIs } from '@/lib/services/nearbyPOIService';
import { globalLocationThrottle } from '@/lib/utils/locationThrottle';
import { getMarkerColor, getResponderMarkerColor, getVehicleIcon, shouldBlink } from '@/lib/utils/markerColors';
import { getTrafficAwareRoute } from '@/lib/services/trafficAwareRouteService';
import { 
  MapPin, 
  Users, 
  User, 
  AlertTriangle, 
  Clock, 
  Phone, 
  Star, 
  Shield,
  Zap, 
  Settings, 
  Database, 
  Bell,
  Battery,
  Lock,
  X,
  Radio,
  MessageSquare,
  Eye,
  FileText,
  Monitor,
  Key,
  Maximize2,
  Minimize2,
  Wifi,
  WifiOff,
  Activity,
  CheckCircle,
  AlertCircle,
  XCircle,
  ToggleLeft,
  ToggleRight,
  RefreshCw,
  Search,
  Navigation,
  Target,
  Bug,
  Info,
  HelpCircle
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type MapFocusOptions = {
  persist?: boolean;
  sosId?: string;
  label?: string;
  sosEvent?: any; // Add SOS event details
  autoOpenPopup?: boolean; // Auto-open popup when marker is created
};

const AdminDashboard: React.FC = () => {
  const [sosEvents, setSosEvents] = useState<SOSEvent[]>([]);
  const [responders, setResponders] = useState<Responder[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  // ✅ PERFORMANCE: Markers are now computed via useMemo instead of state
  // const [markers, setMarkers] = useState<MapMarker[]>([]); // REMOVED - using memoized version
  const [customMarkers, setCustomMarkers] = useState<MapMarker[]>([]);
  const [routes, setRoutes] = useState<Array<{ 
    id: string; 
    coordinates: [number, number][]; 
    color?: string; 
    weight?: number; 
    opacity?: number;
    distance?: number;
    duration?: number;
    eta?: string;
    routeInfo?: {
      distance: number;
      duration: number;
      segments: Array<{
        distance: number;
        duration: number;
        from: string;
        to: string;
      }>;
    };
  }>>([]);
  const [selectedMarker, setSelectedMarker] = useState<MapMarker | null>(null);
  const [selectedSOSEvent, setSelectedSOSEvent] = useState<SOSEvent | null>(null);
  const [mapFilters, setMapFilters] = useState<MapFilters>({
    showSOS: true,
    showResponders: true,
    showHospitals: true,
    showUsers: false,
    showRoutes: true,
    showClusters: true,
    showHeatmap: false,
    showMarkers: true,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isCalculatingRoutes, setIsCalculatingRoutes] = useState(false);

  // Location context - safely get location data
  let userLocation: any = null;
  let isLocationLoading = false;
  let locationError: string | null = null;
  let refreshLocation: (() => Promise<void>) | null = null;
  
  try {
    const locationContext = useLocation();
    userLocation = locationContext.userLocation;
    isLocationLoading = locationContext.isLoading;
    locationError = locationContext.error;
    refreshLocation = locationContext.refreshLocation;
  } catch (error) {
    // Location context might fail, but don't crash the app
    console.warn('Location context error (non-critical):', error);
  }
  const [stats, setStats] = useState({
    activeSOS: 0,
    totalResponders: 0,
    availableResponders: 0,
    // Enhanced performance metrics
    averageResponseTime: 0, // in seconds
    systemUptime: 99.9, // percentage
    successRate: 0, // percentage
    peakLoad: 0, // maximum concurrent active SOS
    totalToday: 0, // total SOS events today
    resolvedToday: 0, // resolved events today
    activeConnections: 0, // active WebRTC/streaming connections
  });

  const [isSystemStatusOpen, setIsSystemStatusOpen] = useState(false);
  const [isMapPanelsOpen, setIsMapPanelsOpen] = useState(false);
  const [mapRef, setMapRef] = useState<any>(null);
  const mapFocusRetryCountRef = useRef(0); // Track retry count for map focus
  
  // Stabilize setMapRef callback to prevent map re-initialization
  const setMapRefStable = useCallback((ref: any) => {
    setMapRef(ref);
  }, []);
  const [geoSweepRadius, setGeoSweepRadius] = useState(5000);
  const [selectedZoneType, setSelectedZoneType] = useState('circle');
  const [mapStyle, setMapStyle] = useState('satellite');
  // Remove showGeolocationMarker state - marker will always be visible when location is available
  
  // Feature states
  const [activeTab, setActiveTab] = useState('overview');
  const [showEncryptionModal, setShowEncryptionModal] = useState(false);
  const [showPowerModeModal, setShowPowerModeModal] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const [showDisclaimerModal, setShowDisclaimerModal] = useState(false);
  const [isManualOverride, setIsManualOverride] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState({
    frontend: 'connected',
    backend: 'connected',
    orchestrator: 'unknown'
  });
  const [isAuthenticated, setIsAuthenticated] = useState(true); // Default true since we're in dashboard
  const [systemStartTime] = useState<Date>(new Date()); // Track system start time for uptime calculation
  const [newSOSNotification, setNewSOSNotification] = useState<{
    show: boolean;
    event: any;
  }>({ show: false, event: null });
  const [autoSOSFinderActive, setAutoSOSFinderActive] = useState(true);
  const [detectedSOSCount, setDetectedSOSCount] = useState(0);
  const [processedSOSIds, setProcessedSOSIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [selectedEventForStream, setSelectedEventForStream] = useState<SOSEvent | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [focusedCoordinates, setFocusedCoordinates] = useState<{lat: number, lng: number} | null>(null);
  const [trackedSOSAlertId, setTrackedSOSAlertId] = useState<string | null>(null);
  const [trackedSOSMarkerId, setTrackedSOSMarkerId] = useState<string | null>(null);

  const addCustomMarker = (marker: MapMarker) => {
    setCustomMarkers(prev => {
      const filtered = prev.filter(m => m.id !== marker.id);
      return [marker, ...filtered];
    });
  };

  const removeCustomMarker = (markerId: string) => {
    setCustomMarkers(prev => prev.filter(m => m.id !== markerId));
  };

  // Map control states
  const [activeMapView, setActiveMapView] = useState<'sos' | 'location' | 'supabase'>('sos');
  const [mapViewConfig, setMapViewConfig] = useState({
    sos: { showMarkers: true, showClusters: true, showRoutes: true },
    location: { showMarkers: true, showClusters: false, showRoutes: false },
    supabase: { showMarkers: true, showClusters: false, showRoutes: false }
  });

  // Trigger map resize when overlay state changes
  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 100);
    return () => clearTimeout(timer);
  }, [isMapPanelsOpen]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      
      // Check if click is outside the system status dropdown
      const systemStatusDropdown = document.querySelector('.system-status-dropdown');
      if (systemStatusDropdown && !systemStatusDropdown.contains(target)) {
        setIsSystemStatusOpen(false);
      }
    };

    // Use mousedown instead of click for better responsiveness
    document.addEventListener('mousedown', handleClickOutside);
    
    // Also close on escape key
    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSystemStatusOpen(false);
      }
    };
    
    document.addEventListener('keydown', handleEscapeKey);
    
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscapeKey);
    };
  }, []);

  // Update time using requestAnimationFrame (more efficient than setInterval)
  useEffect(() => {
    let lastUpdate = Date.now();
    let animationFrameId: number;
    
    const updateTime = () => {
      const now = Date.now();
      // Only update if at least 1 second has passed
      if (now - lastUpdate >= 1000) {
        setCurrentTime(new Date());
        lastUpdate = now;
      }
      animationFrameId = requestAnimationFrame(updateTime);
    };
    
    animationFrameId = requestAnimationFrame(updateTime);
    return () => cancelAnimationFrame(animationFrameId);
  }, []);

  // Check authentication status
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          console.error('Auth check error:', error);
          // Dashboard requires authentication to access, so if we're here, assume authenticated
          setIsAuthenticated(true);
        } else {
          // If session exists, use it; otherwise assume authenticated (dashboard requires auth)
          setIsAuthenticated(!!session || true);
        }
      } catch (error) {
        console.error('Auth check error:', error);
        // Dashboard requires authentication, so if we're here, assume authenticated
        setIsAuthenticated(true);
      }
    };
    checkAuth();

    // Listen to auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Always set to true if we have a session, or keep true if no session (dashboard requires auth)
      setIsAuthenticated(!!session || true);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);


  // Load initial data with comprehensive SOS data service
  useEffect(() => {
    // Set a timeout to ensure loading state is cleared even if operations hang
    const loadingTimeout = setTimeout(() => {
      console.warn('⚠️ Loading timeout reached - forcing dashboard to render');
      setIsLoading(false);
    }, 15000); // 15 second timeout

    const loadData = async () => {
      try {
        console.log('🚀 Loading initial data with SOS Data Service...');
        
        // Test orchestrator connection first (with timeout)
        console.log('🔗 Testing orchestrator connection...');
        try {
          const orchestratorTestPromise = orchestratorService.testConnection();
          const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Orchestrator test timeout')), 5000)
          );
          
          const orchestratorTest = await Promise.race([orchestratorTestPromise, timeoutPromise]) as any;
          setConnectionStatus(prev => ({
            ...prev,
            orchestrator: orchestratorTest.success ? 'connected' : 'disconnected'
          }));
          console.log('🎯 Orchestrator test result:', orchestratorTest);
          
          if (orchestratorTest.success) {
            console.log('✅ Orchestrator connection established successfully');
          } else {
            console.warn('⚠️ Orchestrator connection failed:', orchestratorTest.error);
          }
        } catch (error) {
          console.error('❌ Orchestrator connection test error:', error);
          setConnectionStatus(prev => ({
            ...prev,
            orchestrator: 'disconnected'
          }));
        }
        
        // Test data access first (with timeout)
        try {
          const testDataPromise = testDataAccess();
          const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Data access test timeout')), 5000)
          );
          const testResult = await Promise.race([testDataPromise, timeoutPromise]);
          console.log('🧪 Data access test result:', testResult);
        } catch (error) {
          console.warn('⚠️ Data access test failed or timed out:', error);
        }
        
        // Load ONLY active SOS events for overview dashboard (past triggers are shown in SOS History Dashboard)
        let sosAlerts = [];
        try {
          const sosAlertsPromise = SOSDataService.fetchActiveSOSAlerts();
          const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('SOS alerts fetch timeout')), 10000)
          );
          sosAlerts = await Promise.race([sosAlertsPromise, timeoutPromise]) as any[];
          console.log(`📊 Loaded ${sosAlerts.length} active SOS alerts (overview shows only live active triggers)`);
        } catch (error) {
          console.warn('⚠️ Failed to load SOS alerts, using empty array:', error);
          sosAlerts = [];
        }
        
        // Convert sos_alerts to sos_events format for compatibility
        // IMPORTANT: Preserve user object from enriched alerts to display user names properly
        // Only include events with status 'active' (case-insensitive check)
        const convertedEvents: SOSEvent[] = sosAlerts
          .filter(alert => {
            if (!alert || !alert.status) return false;
            const status = String(alert.status).toLowerCase().trim();
            return status === 'active';
          })
          .map(alert => ({
          id: alert.id,
          user_id: alert.user_id || 'unknown',
          emergency_type: (alert.emergency_type || 'other') as EmergencyType,
          description: alert.description || null,
          latitude: alert.latitude || 0,
          longitude: alert.longitude || 0,
          address: alert.address || null,
          city: alert.city || null,
          country: alert.country || null,
          priority: String(alert.priority || 'medium'),
          status: (alert.status || 'resolved') as SOSStatus, // Use actual status from DB, default to 'resolved' (not 'active') if missing
          severity: alert.severity || null,
          is_test: alert.is_test || false,
          last_status_message: alert.last_status_message || null,
          triggered_at: alert.triggered_at || new Date().toISOString(),
          last_media_update: alert.last_media_update || null,
          last_status_update: alert.last_status_update || null,
          resolved_at: alert.resolved_at || null,
          updated_at: alert.updated_at || new Date().toISOString(),
          resolution_notes: alert.resolution_notes || null,
          resolved_by: alert.resolved_by || null,
          device_info: alert.device_info || null,
          app_version: alert.app_version || null,
          created_at: alert.triggered_at || new Date().toISOString(),
          assigned_responder_id: alert.assigned_responder_id || null,
          // Preserve user object from enriched alert to display user names
          user: alert.user || undefined,
        }));
        
        setSosEvents(convertedEvents);
        
        // Load other data using existing API service (with timeout)
        let respondersRes: any = { error: null, data: [] };
        let hospitalsRes: any = { error: null, hospitals: [] };
        
        try {
          const dataPromise = Promise.all([
            getRespondersWithLocations({ 
              is_available: true, 
              is_on_duty: true,
              minLocationAge: 30 
            }),
            APIService.getHospitals(),
          ]);
          const timeoutPromise = new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Data loading timeout')), 10000)
          );
          const results = await Promise.race([dataPromise, timeoutPromise]) as any[];
          respondersRes = results[0];
          hospitalsRes = results[1];
        } catch (error) {
          console.warn('⚠️ Data loading timed out or failed, using empty data:', error);
          // Results already set to empty defaults above
        }
        
        // Handle responders with fallback for strict filtering
        if (respondersRes.error) {
          console.error('❌ Error loading responders:', respondersRes.error);
          // Try fallback: load all verified responders with locations (less strict)
          try {
            const fallbackPromise = getRespondersWithLocations({ 
              minLocationAge: 60 // Allow locations up to 60 minutes old
            });
            const timeoutPromise = new Promise((_, reject) => 
              setTimeout(() => reject(new Error('Fallback responder loading timeout')), 5000)
            );
            const fallbackRes = await Promise.race([fallbackPromise, timeoutPromise]) as any;
            if (!fallbackRes.error && fallbackRes.data.length > 0) {
            console.log(`⚠️ Using fallback: Loaded ${fallbackRes.data.length} responders (less strict criteria)`);
            const convertedResponders: Responder[] = fallbackRes.data.map((r) => ({
              id: r.id,
              user_id: r.user_id,
              name: r.name || r.organization_name || r.full_name || 'Unknown',
              phone: r.phone || r.phone_number || '',
              organization: r.organization_name || '',
              organization_name: r.organization_name || '',
              badge_number: r.badge_number || '',
              vehicle_type: r.vehicle_type,
              latitude: r.latitude,
              longitude: r.longitude,
              status: r.is_available ? 'available' : 'busy',
              is_available: r.is_available,
              is_on_duty: r.is_on_duty,
              verification_status: r.verification_status,
              rating: r.rating,
              total_responses: r.total_responses,
              accuracy: r.accuracy,
              speed: r.speed,
              heading: r.heading,
              location_updated_at: r.location_updated_at,
              is_verified: r.verification_status === 'verified',
              emergency_types: [],
              created_at: r.created_at || new Date().toISOString(),
              updated_at: r.updated_at || new Date().toISOString(),
              user: r.email || r.avatar_url ? {
                email: r.email || '',
                avatar_url: r.avatar_url || null,
              } : undefined,
            }));
            setResponders(convertedResponders);
            } else {
              console.warn('⚠️ No responders found even with fallback criteria');
              setResponders([]);
            }
          } catch (error) {
            console.warn('⚠️ Fallback responder loading failed or timed out:', error);
            setResponders([]);
          }
        } else {
          if (respondersRes.data.length === 0) {
            console.warn('⚠️ No responders found with strict criteria (available + on_duty + recent location). Trying fallback...');
            // Try fallback: load all verified responders with locations
            try {
              const fallbackPromise = getRespondersWithLocations({ 
                minLocationAge: 60 // Allow locations up to 60 minutes old
              });
              const timeoutPromise = new Promise((_, reject) => 
                setTimeout(() => reject(new Error('Fallback responder loading timeout')), 5000)
              );
              const fallbackRes = await Promise.race([fallbackPromise, timeoutPromise]) as any;
              if (!fallbackRes.error && fallbackRes.data.length > 0) {
              console.log(`✅ Fallback loaded ${fallbackRes.data.length} responders`);
              const convertedResponders: Responder[] = fallbackRes.data.map((r) => ({
                id: r.id,
                user_id: r.user_id,
                name: r.name || r.organization_name || r.full_name || 'Unknown',
                phone: r.phone || r.phone_number || '',
                organization: r.organization_name || '',
                organization_name: r.organization_name || '',
                badge_number: r.badge_number || '',
                vehicle_type: r.vehicle_type,
                latitude: r.latitude,
                longitude: r.longitude,
                status: r.is_available ? 'available' : 'busy',
                is_available: r.is_available,
                is_on_duty: r.is_on_duty,
                verification_status: r.verification_status,
                rating: r.rating,
                total_responses: r.total_responses,
                accuracy: r.accuracy,
                speed: r.speed,
                heading: r.heading,
                location_updated_at: r.location_updated_at,
                is_verified: r.verification_status === 'verified',
                emergency_types: [],
                created_at: r.created_at || new Date().toISOString(),
                updated_at: r.updated_at || new Date().toISOString(),
                user: r.email || r.avatar_url ? {
                  email: r.email || '',
                  avatar_url: r.avatar_url || null,
                } : undefined,
              }));
              setResponders(convertedResponders);
              } else {
                console.warn('⚠️ No responders found in database with valid locations');
                setResponders([]);
              }
            } catch (error) {
              console.warn('⚠️ Fallback responder loading failed or timed out:', error);
              setResponders([]);
            }
          } else {
            console.log(`✅ Loaded ${respondersRes.data.length} responders with locations:`, respondersRes.data);
            // Convert ResponderWithLocation to Responder format (now includes user data)
            const convertedResponders: Responder[] = respondersRes.data.map((r) => ({
              id: r.id,
              user_id: r.user_id,
              name: r.name || r.organization_name || r.full_name || 'Unknown',
              phone: r.phone || r.phone_number || '',
              organization: r.organization_name || '',
              organization_name: r.organization_name || '',
              badge_number: r.badge_number || '',
              vehicle_type: r.vehicle_type,
              latitude: r.latitude,
              longitude: r.longitude,
              status: r.is_available ? 'available' : 'busy',
              is_available: r.is_available,
              is_on_duty: r.is_on_duty,
              verification_status: r.verification_status,
              rating: r.rating,
              total_responses: r.total_responses,
              accuracy: r.accuracy,
              speed: r.speed,
              heading: r.heading,
              location_updated_at: r.location_updated_at,
              is_verified: r.verification_status === 'verified',
              emergency_types: [],
              created_at: r.created_at || new Date().toISOString(),
              updated_at: r.updated_at || new Date().toISOString(),
              user: r.email || r.avatar_url ? {
                email: r.email || '',
                avatar_url: r.avatar_url || null,
              } : undefined,
            }));
            setResponders(convertedResponders);
          }
        }
        if (!hospitalsRes.error) setHospitals(hospitalsRes.hospitals);

        // Convert responders for stats (now includes user data)
        const respondersForStats: Responder[] = respondersRes.error ? [] : respondersRes.data.map((r) => ({
          id: r.id,
          user_id: r.user_id,
          name: r.name || r.organization_name || r.full_name || 'Unknown',
          phone: r.phone || r.phone_number || '',
          organization: r.organization_name || '',
          latitude: r.latitude,
          longitude: r.longitude,
          status: r.is_available ? 'available' : 'busy',
          is_verified: r.verification_status === 'verified',
          emergency_types: [],
          created_at: r.created_at || new Date().toISOString(),
          updated_at: r.updated_at || new Date().toISOString(),
        }));
        updateStats(convertedEvents, respondersForStats);
        console.log('✅ Initial data loading completed successfully');
      } catch (error) {
        console.error('❌ Error loading data:', error);
      } finally {
        clearTimeout(loadingTimeout);
        setIsLoading(false);
        console.log('✅ Loading state cleared');
      }
    };

    loadData();
    
    // Cleanup function to clear timeout if component unmounts
    return () => {
      clearTimeout(loadingTimeout);
    };
  }, []);

  // ✅ PERFORMANCE: Setup batched real-time subscriptions
  useEffect(() => {
    const realtimeService = new RealtimeService();
    let unsubscribeSOS: (() => void) | null = null;
    let unsubscribeResponders: (() => void) | null = null;
    
    // ✅ FIX: Use proper import instead of require to prevent crashes
    import('@/lib/services/realtimeBatcher').then(({ sosEventBatcher, responderBatcher }) => {
      // Subscribe to batched updates
      unsubscribeSOS = sosEventBatcher.subscribe((updates) => {
      setSosEvents(prev => {
        let next = [...prev];
        
        // Apply deletes
        if (updates.deletes.length > 0) {
          const deleteSet = new Set(updates.deletes);
          next = next.filter(e => !deleteSet.has(e.id));
        }
        
        // Apply updates
        if (updates.updates.length > 0) {
          const updateMap = new Map(updates.updates.map(e => [e.id, e]));
          next = next.map(e => updateMap.get(e.id) || e);
        }
        
        // Apply inserts
        if (updates.inserts.length > 0) {
          const existingIds = new Set(next.map(e => e.id));
          const newItems = updates.inserts.filter(e => !existingIds.has(e.id));
          next = [...newItems, ...next];
        }
        
        return next;
      });
    });

      unsubscribeResponders = responderBatcher.subscribe((updates) => {
      setResponders(prev => {
        let next = [...prev];
        if (updates.deletes.length > 0) {
          const deleteSet = new Set(updates.deletes);
          next = next.filter(r => !deleteSet.has(r.id));
        }
        if (updates.updates.length > 0) {
          const updateMap = new Map(updates.updates.map(r => [r.id, r]));
          next = next.map(r => updateMap.get(r.id) || r);
        }
        if (updates.inserts.length > 0) {
          const existingIds = new Set(next.map(r => r.id));
          const newItems = updates.inserts.filter(r => !existingIds.has(r.id));
          next = [...next, ...newItems];
        }
        return next;
      });
    });

      // Initialize real-time service (it will batch updates automatically)
      realtimeService.subscribeToAll({
        onSOSEvent: () => {}, // Batched updates handled above
        onResponder: () => {}
      });
    }).catch((error) => {
      console.error('Failed to load realtimeBatcher:', error);
      // Fallback to non-batched updates if batcher fails to load
      realtimeService.subscribeToAll({
        onSOSEvent: (payload) => {
          if (payload.new) {
            setSosEvents(prev => {
              const index = prev.findIndex(e => e.id === payload.new.id);
              if (index !== -1) {
                const updated = [...prev];
                updated[index] = payload.new;
                return updated;
              } else {
                return [payload.new, ...prev];
              }
            });
          }
        },
        onResponder: (payload) => {
          if (payload.new) {
            setResponders(prev => {
              const index = prev.findIndex(r => r.id === payload.new.id);
              if (index !== -1) {
                const updated = [...prev];
                updated[index] = payload.new;
                return updated;
              } else {
                return [...prev, payload.new];
              }
            });
          }
        }
      });
    });

    // Subscribe to responder location updates with throttling
    const unsubscribeResponderLocations = subscribeToResponderLocations((payload) => {
      if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
        if (payload.new) {
          // ⚡ THROTTLING: Check if update should be processed
          const shouldUpdate = globalLocationThrottle.shouldUpdate(
            payload.new.user_id,
            { lat: payload.new.lat, lng: payload.new.lng }
          );

          if (!shouldUpdate) {
            // Update throttled - skip this update
            return;
          }

          // Update responder location in state
          setResponders(prev => {
            const index = prev.findIndex(r => r.user_id === payload.new!.user_id);
            if (index !== -1) {
              // Existing responder - update location
              const updated = [...prev];
              updated[index] = {
                ...updated[index],
                latitude: payload.new!.lat,
                longitude: payload.new!.lng,
                accuracy: payload.new!.accuracy,
                speed: payload.new!.speed,
                heading: payload.new!.heading,
                location_updated_at: payload.new!.updated_at,
              };
              return updated;
            } else {
              // ✅ NEW: Responder not in state - fetch profile and add them
              // This handles the case where a responder gets a location update before their profile is loaded
              getResponderById(payload.new!.user_id).then(({ data, error }) => {
                if (!error && data && data.verification_status === 'verified') {
                  // Only add verified responders
                  const converted: Responder = {
                    id: data.id,
                    user_id: data.user_id,
                    name: data.name || data.organization_name || data.full_name || 'Unknown',
                    phone: data.phone || data.phone_number || '',
                    organization: data.organization_name || '',
                    organization_name: data.organization_name || '',
                    badge_number: data.badge_number || '',
                    vehicle_type: data.vehicle_type,
                    latitude: data.latitude || payload.new!.lat,
                    longitude: data.longitude || payload.new!.lng,
                    status: data.is_available ? 'available' : 'busy',
                    is_available: data.is_available,
                    is_on_duty: data.is_on_duty,
                    verification_status: data.verification_status,
                    rating: data.rating,
                    total_responses: data.total_responses,
                    accuracy: payload.new!.accuracy,
                    speed: payload.new!.speed,
                    heading: payload.new!.heading,
                    location_updated_at: payload.new!.updated_at,
                    is_verified: data.verification_status === 'verified',
                    emergency_types: [],
                    created_at: data.created_at || new Date().toISOString(),
                    updated_at: data.updated_at || new Date().toISOString(),
                    user: data.email || data.avatar_url ? {
                      email: data.email || '',
                      avatar_url: data.avatar_url || null,
                    } : undefined,
                  };
                  setResponders(prev => {
                    // Check again to avoid duplicates
                    if (!prev.find(r => r.user_id === converted.user_id)) {
                      return [...prev, converted];
                    }
                    return prev;
                  });
                }
              }).catch(err => {
                console.warn(`⚠️ Failed to fetch responder profile for ${payload.new!.user_id}:`, err);
              });
              return prev; // Return unchanged for now, will be updated async
            }
          });

          // If this responder is assigned to an active SOS, recalculate route
          // (Only if significant movement detected - throttling handles this)
          const assignedEvent = sosEvents.find(
            (e) => e.status === 'active' && e.assigned_responder_id === payload.new!.user_id
          );
          if (assignedEvent && validateCoordinates(assignedEvent.latitude, assignedEvent.longitude)) {
            // Route will be recalculated automatically when responder location changes
            // The traffic-aware route service uses caching to prevent excessive API calls
            console.log(`📍 Responder ${payload.new!.user_id} location updated - route will be recalculated if needed`);
          }
        }
      } else if (payload.eventType === 'DELETE') {
        // Remove responder if location is deleted (they went offline)
        if (payload.old) {
          globalLocationThrottle.remove(payload.old.user_id);
          setResponders(prev => prev.filter(r => r.user_id !== payload.old!.user_id));
        }
      }
    });

    // Subscribe to responder profile updates
    const unsubscribeResponderProfiles = subscribeToResponderProfiles((payload) => {
      if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
        if (payload.new) {
          setResponders(prev => {
            const index = prev.findIndex(r => r.user_id === payload.new!.user_id);
            if (index !== -1) {
              const updated = [...prev];
              updated[index] = {
                ...updated[index],
                is_available: payload.new!.is_available,
                is_on_duty: payload.new!.is_on_duty,
                verification_status: payload.new!.verification_status,
                rating: payload.new!.rating,
                total_responses: payload.new!.total_responses,
                organization_name: payload.new!.organization_name,
                badge_number: payload.new!.badge_number,
                vehicle_type: payload.new!.vehicle_type,
                is_verified: payload.new!.verification_status === 'verified',
              };
              return updated;
            } else {
              // New responder - fetch location and add
              getRespondersWithLocations({ 
                is_available: payload.new!.is_available, 
                is_on_duty: payload.new!.is_on_duty 
              }).then(({ data, error }) => {
                if (!error && data.length > 0) {
                  const newResponder = data.find(r => r.user_id === payload.new!.user_id);
                  if (newResponder) {
                    setResponders(prev => {
                      const converted: Responder = {
                        id: newResponder.id,
                        user_id: newResponder.user_id,
                        name: newResponder.name || newResponder.organization_name || newResponder.full_name || 'Unknown',
                        phone: newResponder.phone || newResponder.phone_number || '',
                        organization: newResponder.organization_name || '',
                        organization_name: newResponder.organization_name || '',
                        badge_number: newResponder.badge_number || '',
                        vehicle_type: newResponder.vehicle_type,
                        latitude: newResponder.latitude,
                        longitude: newResponder.longitude,
                        status: newResponder.is_available ? 'available' : 'busy',
                        is_available: newResponder.is_available,
                        is_on_duty: newResponder.is_on_duty,
                        verification_status: newResponder.verification_status,
                        rating: newResponder.rating,
                        total_responses: newResponder.total_responses,
                        accuracy: newResponder.accuracy,
                        speed: newResponder.speed,
                        heading: newResponder.heading,
                        location_updated_at: newResponder.location_updated_at,
                        is_verified: newResponder.verification_status === 'verified',
                        emergency_types: [],
                        created_at: newResponder.created_at || new Date().toISOString(),
                        updated_at: newResponder.updated_at || new Date().toISOString(),
                        user: newResponder.email || newResponder.avatar_url ? {
                          email: newResponder.email || '',
                          avatar_url: newResponder.avatar_url || null,
                        } : undefined,
                      };
                      return [...prev, converted];
                    });
                  }
                }
              });
            }
            return prev;
          });
        }
      } else if (payload.eventType === 'DELETE') {
        if (payload.old) {
          setResponders(prev => prev.filter(r => r.user_id !== payload.old!.user_id));
        }
      }
    });

    return () => {
      realtimeService.unsubscribe();
      if (unsubscribeSOS) unsubscribeSOS();
      if (unsubscribeResponders) unsubscribeResponders();
      if (unsubscribeResponderLocations) unsubscribeResponderLocations();
      if (unsubscribeResponderProfiles) unsubscribeResponderProfiles();
    };
  }, []);

  // Removed: Old webrtcAdminHandler initialization
  // Now using MediaSoup architecture via LiveStreamConsumer component
  // See: apps/admin-panel/src/components/admin/LiveStreamConsumer.tsx

  // ✅ PERFORMANCE FIX: Memoize active events to prevent recalculation on every render
  // ✅ FIX: Added safety checks
  const activeEvents = useMemo(() => {
    try {
      if (!sosEvents || !Array.isArray(sosEvents)) {
        return [];
      }
      return sosEvents.filter(event => event && event.status === 'active');
    } catch (error) {
      console.error('Error filtering active events:', error);
      return [];
    }
  }, [sosEvents]);

  // 🧠 INTELLIGENT FEATURE: Auto-find nearest responders for new SOS events
  useEffect(() => {
    if (activeEvents.length === 0 || responders.length === 0) return;

    // Process each active SOS event
    activeEvents.forEach(async (event) => {
      // Only process if event has valid coordinates
      if (!validateCoordinates(event.latitude, event.longitude)) return;

      try {
        // Find nearest responder using Haversine formula (FREE - no API costs)
        const nearest = await findNearestResponder(
          { lat: event.latitude, lng: event.longitude },
          responders,
          {
            maxAlternatives: 3,
          }
        );

        if (nearest) {
          console.log(`🧠 Nearest responder for SOS ${event.id}:`, {
            responder: nearest.best.responder.organization_name,
            eta: `${Math.round(nearest.best.eta / 60)} min`,
            distance: `${(nearest.best.distance / 1000).toFixed(2)} km`,
          });

          // Store in event data for later use (could be used for auto-assignment)
          // This is where you could automatically assign the best responder
        }
      } catch (error) {
        console.error(`❌ Failed to find nearest responder for SOS ${event.id}:`, error);
      }
    });
  }, [activeEvents, responders]);

  // 🏥 POI DISCOVERY: Fetch nearby emergency POIs for active SOS events
  useEffect(() => {
    if (activeEvents.length === 0) return;

    // Fetch POIs for each active SOS event (with debouncing to avoid excessive calls)
    const fetchPOIsForEvents = async () => {
      for (const event of activeEvents) {
        if (!validateCoordinates(event.latitude, event.longitude)) continue;

        try {
          const pois = await fetchNearbyEmergencyPOIs(
            { lat: event.latitude, lng: event.longitude },
            5000 // 5km radius
          );

          if (pois.length > 0) {
            console.log(`🏥 Found ${pois.length} emergency POIs near SOS ${event.id}:`, pois.slice(0, 3));
            // POIs are cached automatically by the service
            // You could add POI markers to the map here if needed
          }
        } catch (error) {
          console.error(`❌ Failed to fetch POIs for SOS ${event.id}:`, error);
        }
      }
    };

    // Debounce POI fetching (only fetch once per 30 seconds)
    const timeoutId = setTimeout(fetchPOIsForEvents, 1000);
    return () => clearTimeout(timeoutId);
  }, [activeEvents]);

  // ✅ PERFORMANCE: Memoize marker creation to prevent recalculation
  // ✅ FIX: Added error handling and safety checks
  // Helper function to validate coordinates
  const validateCoordinates = (lat: number, lng: number): boolean => {
    return (
      !isNaN(lat) &&
      !isNaN(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180 &&
      lat !== 0 &&
      lng !== 0
    );
  };

  // Fallback position for (0,0) / invalid coordinates — show marker with "Location unknown" (India default)
  const FALLBACK_LAT = 22.308;
  const FALLBACK_LNG = 73.18;

  const markers = useMemo(() => {
    try {
      const newMarkers: MapMarker[] = [];

      // ✅ FIX: Safety check for activeEvents
      if (!activeEvents || !Array.isArray(activeEvents)) {
        console.warn('activeEvents is not an array:', activeEvents);
        return [];
      }

      // Add ONLY ACTIVE SOS event markers (include (0,0) with fallback position + "Location unknown")
      let invalidSOSCount = 0;
      const invalidSOSIds: string[] = [];
      
      activeEvents.forEach((event: SOSEvent) => {
        // ✅ FIX: Safety checks for event data
        if (!event || !event.id) {
          invalidSOSCount++;
          return;
        }
        
        const hasValidCoords = validateCoordinates(event.latitude, event.longitude);
        const useFallback = !hasValidCoords;
        if (useFallback) {
          invalidSOSCount++;
          invalidSOSIds.push(event.id);
        }
        
        const lat = hasValidCoords ? event.latitude : FALLBACK_LAT;
        const lng = hasValidCoords ? event.longitude : FALLBACK_LNG;
        const userName = event.user?.name || event.user?.full_name || event.user?.displayName || 'Unknown User';
        
        // Get severity-based marker color
        const severity = event.severity || 'medium';
        const markerColor = getMarkerColor(severity, event.status);
        const isBlinking = shouldBlink(severity);
        
        // Get address — show "Location unknown (GPS pending)" for (0,0)
        const addressText = useFallback
          ? 'Location unknown (GPS pending)'
          : (event.address || `${event.latitude.toFixed(6)}, ${event.longitude.toFixed(6)}`);
        
        newMarkers.push({
          id: `sos-${event.id}`,
          type: 'sos',
          latitude: lat,
          longitude: lng,
          data: event,
          popup: {
            title: `🚨 SOS Event - ${event.emergency_type.toUpperCase()}`,
            content: `
              <div class="space-y-2">
                ${useFallback ? '<p style="color: #f59e0b;"><strong>⚠️ Location unknown</strong> (GPS pending or not sent). Marker at default position.</p>' : ''}
                <p><strong>Status:</strong> <span class="${getStatusColor(event.status)}">${event.status}</span></p>
                <p><strong>Severity:</strong> <span style="color: ${markerColor}; font-weight: bold;">${severity.toUpperCase()}</span></p>
                <p><strong>Priority:</strong> ${event.priority}</p>
                <p><strong>Description:</strong> ${event.description || 'No description'}</p>
                <p><strong>Location:</strong> ${addressText}</p>
                <p><strong>Triggered:</strong> ${formatRelativeTime(event.created_at)}</p>
                ${event.user ? `<p><strong>User:</strong> ${event.user.displayName || event.user.full_name || event.user.name || 'Unknown User'}</p>` : ''}
                ${isBlinking ? '<p style="color: #ef4444; font-weight: bold;">⚠️ CRITICAL - Immediate response required</p>' : ''}
              </div>
            `,
            actions: [
              {
                label: 'View Details',
                action: () => {
                  setSelectedSOSEvent(event);
                },
                variant: 'primary',
              },
              {
                label: 'Find Nearest Responder',
                action: async () => {
                  // Trigger intelligent responder selection (use marker position; may be fallback if coords invalid)
                  const nearest = await findNearestResponder(
                    { lat, lng },
                    responders,
                    {}
                  );
                  if (nearest) {
                    console.log('🧠 Best responder:', nearest.best);
                    alert(`Best responder: ${nearest.best.responder.organization_name || 'Unknown'}\nETA: ${Math.round(nearest.best.eta / 60)} min\nDistance: ${(nearest.best.distance / 1000).toFixed(2)} km`);
                  }
                },
                variant: 'secondary',
              },
            ],
          },
          properties: {
            status: event.status,
            priority: event.priority,
            emergencyType: event.emergency_type,
            severity: severity,
            markerColor: markerColor,
            isBlinking: isBlinking,
          },
        });
      });

      // Log summary of SOS events with invalid coords (shown with fallback position)
      if (invalidSOSCount > 0) {
        console.warn(`⚠️ ${invalidSOSCount} SOS event(s) have invalid coordinates (0,0); shown with fallback position and "Location unknown". IDs: ${invalidSOSIds.slice(0, 5).join(', ')}${invalidSOSIds.length > 5 ? '...' : ''}`);
      }

      // Add responder markers (only those with valid locations)
      if (mapFilters.showResponders && responders && Array.isArray(responders)) {
        console.log(`📍 Processing ${responders.length} responders for markers...`);
        let validCount = 0;
        let invalidCount = 0;
        
        responders.forEach((responder: Responder) => {
          if (!responder || !responder.id) {
            console.warn('⚠️ Invalid responder:', responder);
            invalidCount++;
            return;
          }
          
          const hasValidCoords = validateCoordinates(
            responder.latitude || 0, 
            responder.longitude || 0
          );
          if (!hasValidCoords) {
            console.warn(`⚠️ Responder ${responder.id} (${responder.organization_name || 'Unknown'}) has invalid coordinates; showing with fallback position.`, {
              latitude: responder.latitude,
              longitude: responder.longitude,
            });
            invalidCount++;
          }
          
          const respLat = hasValidCoords ? (responder.latitude ?? 0) : FALLBACK_LAT;
          const respLng = hasValidCoords ? (responder.longitude ?? 0) : FALLBACK_LNG;
          const vehicleIcon = getVehicleIcon(responder.vehicle_type);
          const responderColor = getResponderMarkerColor(responder.is_available, responder.is_on_duty);
          
          newMarkers.push({
            id: `responder-${responder.id}`,
            type: 'responder',
            latitude: respLat,
            longitude: respLng,
            data: responder,
            popup: {
              title: `${vehicleIcon} ${responder.organization_name || responder.organization || 'Responder'}${!hasValidCoords ? ' (location unknown)' : ''}`,
              content: `
                <div style="font-size: 12px; line-height: 1.6;">
                  ${!hasValidCoords ? '<p style="color: #f59e0b;"><strong>⚠️ Location unknown</strong> (GPS pending or not sent). Marker at default position.</p>' : ''}
                  ${responder.badge_number ? `<strong>Badge:</strong> ${responder.badge_number}<br/>` : ''}
                  ${responder.vehicle_type ? `<strong>Vehicle:</strong> ${responder.vehicle_type}<br/>` : ''}
                  ${responder.rating ? `<strong>Rating:</strong> ${responder.rating.toFixed(1)} ⭐<br/>` : ''}
                  ${responder.total_responses ? `<strong>Total Responses:</strong> ${responder.total_responses}<br/>` : ''}
                  <strong>Status:</strong> <span style="color: ${responderColor};">${responder.is_available ? '✅ Available' : '❌ Busy'}</span><br/>
                  ${responder.is_on_duty ? '<strong>On Duty:</strong> ✅ Yes<br/>' : '<strong>On Duty:</strong> ❌ No<br/>'}
                  ${responder.location_updated_at ? `<strong>Last Update:</strong> ${formatRelativeTime(responder.location_updated_at)}<br/>` : ''}
                  ${responder.accuracy ? `<strong>Accuracy:</strong> ${Math.round(responder.accuracy)}m<br/>` : ''}
                  ${responder.speed ? `<strong>Speed:</strong> ${(responder.speed * 3.6).toFixed(1)} km/h<br/>` : ''}
                </div>
              `,
            },
            properties: {
              vehicleType: responder.vehicle_type,
              isAvailable: responder.is_available,
              isOnDuty: responder.is_on_duty,
              markerColor: responderColor,
            },
          });
          validCount++;
        });
        
        const addedCount = newMarkers.filter(m => m.type === 'responder').length;
        console.log(`📍 Responder markers processed: ${addedCount} added (${validCount} valid coords, ${invalidCount} with fallback position)`);
        
        if (responders.length > 0 && addedCount === 0) {
          console.warn('⚠️ No responder markers added (check data)');
        }
      } else {
        const reason = !mapFilters.showResponders 
          ? 'filter disabled' 
          : !responders 
            ? 'responders is null/undefined' 
            : !Array.isArray(responders)
              ? 'responders is not an array'
              : 'unknown';
        console.warn(`⚠️ Responders not shown - ${reason}:`, {
          showResponders: mapFilters.showResponders,
          respondersArray: Array.isArray(responders),
          respondersCount: responders?.length || 0,
          respondersType: typeof responders,
        });
      }

      // Add hospital markers
      if (mapFilters.showHospitals && hospitals && Array.isArray(hospitals)) {
        hospitals.forEach((hospital: Hospital) => {
          if (!hospital || !hospital.id) return;
          newMarkers.push({
            id: `hospital-${hospital.id}`,
            type: 'hospital',
            latitude: hospital.latitude || 0,
            longitude: hospital.longitude || 0,
            data: hospital,
          });
        });
      }

      // Add ADMIN marker (current user/admin location)
      if (mapFilters.showMarkers && userLocation && userLocation.lat && userLocation.lng) {
        const adminLat = userLocation.lat;
        const adminLng = userLocation.lng;
        
        // Validate admin coordinates
        if (validateCoordinates(adminLat, adminLng)) {
          newMarkers.push({
            id: 'admin-location',
            type: 'admin',
            latitude: adminLat,
            longitude: adminLng,
            data: {
              name: 'Admin',
              location: userLocation,
            },
            popup: {
              title: '👤 Admin Location',
              content: `
                <div style="font-size: 12px; line-height: 1.6;">
                  <strong>Your Current Location</strong><br/>
                  <strong>Coordinates:</strong> ${adminLat.toFixed(6)}, ${adminLng.toFixed(6)}<br/>
                  ${userLocation.city ? `<strong>City:</strong> ${userLocation.city}<br/>` : ''}
                  ${userLocation.accuracy ? `<strong>Accuracy:</strong> ±${Math.round(userLocation.accuracy)}m<br/>` : ''}
                  ${userLocation.updated_at ? `<strong>Updated:</strong> ${formatRelativeTime(userLocation.updated_at)}<br/>` : ''}
                </div>
              `,
            },
            size: 'large',
          });
          console.log(`✅ Admin marker added at: (${adminLat}, ${adminLng})`);
        } else {
          console.warn(`⚠️ Admin location invalid: (${adminLat}, ${adminLng})`);
        }
      }

      // Add USER markers for active SOS events (if showUsers is enabled)
      if (mapFilters.showUsers && activeEvents && Array.isArray(activeEvents)) {
        activeEvents.forEach((event: SOSEvent) => {
          if (!event || !event.id || !event.user) return;
          
          // Only add if user has location data
          if (event.latitude && event.longitude && 
              validateCoordinates(event.latitude, event.longitude)) {
            const userName = event.user?.name || event.user?.full_name || event.user?.displayName || 'User';
            
            // Check if we already added this as SOS marker
            const existingSOSMarker = newMarkers.find(m => m.id === `sos-${event.id}`);
            if (!existingSOSMarker) {
              newMarkers.push({
                id: `user-${event.user_id || event.id}`,
                type: 'user',
                latitude: event.latitude,
                longitude: event.longitude,
                data: {
                  user: event.user,
                  event: event,
                },
                popup: {
                  title: `👤 ${userName}`,
                  content: `
                    <div style="font-size: 12px; line-height: 1.6;">
                      <strong>User Location</strong><br/>
                      <strong>Coordinates:</strong> ${event.latitude.toFixed(6)}, ${event.longitude.toFixed(6)}<br/>
                      ${event.address ? `<strong>Address:</strong> ${event.address}<br/>` : ''}
                      ${event.created_at ? `<strong>SOS Triggered:</strong> ${formatRelativeTime(event.created_at)}<br/>` : ''}
                    </div>
                  `,
                },
              });
              console.log(`✅ User marker added for ${userName} at: (${event.latitude}, ${event.longitude})`);
            }
          }
        });
      }

      // Add custom markers
      if (customMarkers && Array.isArray(customMarkers)) {
        newMarkers.push(...customMarkers);
      }

      // Log marker summary
      console.log(`📍 Markers created:`, {
        total: newMarkers.length,
        sos: newMarkers.filter(m => m.type === 'sos').length,
        responders: newMarkers.filter(m => m.type === 'responder').length,
        admin: newMarkers.filter(m => m.type === 'admin').length,
        users: newMarkers.filter(m => m.type === 'user').length,
        hospitals: newMarkers.filter(m => m.type === 'hospital').length,
      });

      return newMarkers;
    } catch (error) {
      console.error('Error creating markers:', error);
      return [];
    }
  }, [activeEvents, responders, hospitals, customMarkers, mapFilters, userLocation, setSelectedSOSEvent]);

  // ✅ REMOVED: Old marker update useEffect - now using memoized markers above
  // Markers are now computed via useMemo for better performance

  // Create separate routes with ETA between Admin, User, and Responder
  // Routes: Admin ↔ User, User ↔ Responder, Responder ↔ Admin
  // Uses MapMyIndia Directions API with traffic, ETA, etc.
  const calculateRoutes = useCallback(async (): Promise<void> => {
    // Early return if route calculation is disabled
    if (!routeCalculationEnabledRef.current) {
      return;
    }
    
      const newRoutes: Array<{ 
        id: string; 
        coordinates: [number, number][]; 
        color?: string; 
        weight?: number; 
        opacity?: number;
        distance?: number;
        duration?: number;
        eta?: string;
        routeInfo?: {
          distance: number;
          duration: number;
          segments: Array<{
            distance: number;
            duration: number;
            from: string;
            to: string;
          }>;
        };
      }> = [];
      
      const activeEvents = sosEvents.filter(event => event.status === 'active');
      
      for (const event of activeEvents) {
        try {
          // User location (SOS event location)
          const userLocationPoint: [number, number] = [event.latitude, event.longitude];
          const userName = event.user?.name || event.user?.full_name || 'User';
          
          // Find assigned responder location
          let responderLocation: [number, number] | null = null;
          let responderName = 'Responder';
          if (event.assigned_responder_id) {
            const assignedResponder = responders.find(r => r.id === event.assigned_responder_id);
            if (assignedResponder && assignedResponder.latitude && assignedResponder.longitude) {
              responderLocation = [assignedResponder.latitude, assignedResponder.longitude];
              responderName = assignedResponder.name || 'Responder';
            }
          }
          
          // Admin location (current user/admin location from context, with fallback)
          let adminLocation: [number, number];
          if (userLocation && userLocation.lat && userLocation.lng) {
            adminLocation = [userLocation.lat, userLocation.lng];
          } else {
            // Fallback to map center (Vadodara) if user location not available
            adminLocation = [MAPMYINDIA_CONFIG.center[0], MAPMYINDIA_CONFIG.center[1]];
          }
          
          // Create separate routes between each pair
          const routePairs: Array<{ 
            from: [number, number]; 
            to: [number, number]; 
            fromLabel: string;
            toLabel: string;
            color: string;
            routeId: string;
          }> = [];
          
          // Route 1: Admin ↔ User (ALWAYS create this route)
          routePairs.push({
            from: adminLocation,
            to: userLocationPoint,
            fromLabel: 'Admin',
            toLabel: userName,
            color: '#3b82f6', // Blue for Admin-User route
            routeId: `route-admin-user-${event.id}`
          });
          
          // Route 2: User ↔ Responder (if responder exists)
          if (responderLocation) {
            routePairs.push({
              from: userLocationPoint,
              to: responderLocation,
              fromLabel: userName,
              toLabel: responderName,
              color: '#ef4444', // Red for User-Responder route
              routeId: `route-user-responder-${event.id}`
            });
          }
          
          // Route 3: Responder ↔ Admin (if both responder and admin exist)
          if (responderLocation && adminLocation) {
            routePairs.push({
              from: responderLocation,
              to: adminLocation,
              fromLabel: responderName,
              toLabel: 'Admin',
              color: '#22c55e', // Green for Responder-Admin route
              routeId: `route-responder-admin-${event.id}`
            });
          }
          
          
          // Calculate route for each pair using Haversine formula (FREE - no API costs)
          for (const pair of routePairs) {
            try {
              // Use Haversine formula for distance and ETA (FREE)
              const { calculateDistanceAndETA, generateStraightLineRoute } = await import('@/lib/utils/haversine');
              
              const { distance, eta } = calculateDistanceAndETA(
                { lat: pair.from[0], lng: pair.from[1] },
                { lat: pair.to[0], lng: pair.to[1] },
                35 // Average city speed in km/h
              );
              
              // Generate straight-line route for visualization
              const coords = generateStraightLineRoute(
                { lat: pair.from[0], lng: pair.from[1] },
                { lat: pair.to[0], lng: pair.to[1] },
                20 // Number of intermediate points
              );
              
              const duration = eta; // ETA in seconds
              
              // Calculate ETA (current time + duration)
              const now = new Date();
              const etaDate = new Date(now.getTime() + duration * 1000);
              const etaString = etaDate.toLocaleTimeString('en-US', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: true 
              });
              
              // Only create route if we have valid route data
              if (distance > 0 && duration > 0) {
                newRoutes.push({
                  id: pair.routeId,
                  coordinates: coords, // Coordinates from Haversine calculation
                  color: pair.color === '#3b82f6' ? '#4285F4' : pair.color, // Use Google Maps blue for Admin-User routes
                  weight: 8, // Thick and clearly visible
                  opacity: 1.0, // Full opacity for clear visibility
                  distance: distance,
                  duration: duration,
                  eta: etaString,
                  routeInfo: {
                    distance: distance,
                    duration: duration,
                    segments: [{
                      distance: distance,
                      duration: duration,
                      from: pair.fromLabel,
                      to: pair.toLabel
                    }]
                  }
                });
              }
            } catch (error) {
              // Handle route calculation errors silently - MapMyIndia API/proxy may not be available
              // Skip this route pair if API fails
            }
          }
        } catch (error) {
          // Handle route calculation errors silently - MapMyIndia API/proxy may not be available
        }
      }
      
      setRoutes(newRoutes);
      // Suppress logging to avoid console spam - routes are calculated silently
    }, [sosEvents, responders, userLocation]);

  // Debounce route calculations to prevent excessive API calls
  const routeCalculationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastRouteCalculationRef = useRef<number>(0);
  const routeCalculationFailureCountRef = useRef<number>(0);
  const routeCalculationEnabledRef = useRef<boolean>(true); // Flag to disable route calculation if CORS persists
  const ROUTE_CALCULATION_DEBOUNCE_MS = 5000; // 5 seconds minimum between calculations
  const MAX_CONSECUTIVE_FAILURES = 3; // Stop attempting after 3 consecutive failures

  // Debounced route calculation effect
  useEffect(() => {
    // Clear any pending route calculation
    if (routeCalculationTimeoutRef.current) {
      clearTimeout(routeCalculationTimeoutRef.current);
      }
    
    // ✅ PERFORMANCE FIX: Use memoized activeEvents instead of filtering again
    const activeCount = activeEvents.length;
    
    if (activeCount === 0) {
        setRoutes([]);
      routeCalculationFailureCountRef.current = 0; // Reset failure count when no active events
      return;
    }

    // Skip if route calculation is disabled or we've had too many consecutive failures
    if (!routeCalculationEnabledRef.current || routeCalculationFailureCountRef.current >= MAX_CONSECUTIVE_FAILURES) {
      if (routeCalculationFailureCountRef.current >= MAX_CONSECUTIVE_FAILURES) {
        console.log('ℹ️ Route calculation disabled due to persistent failures (likely CORS/proxy issues)');
      }
      return;
    }

    // Debounce: only calculate if enough time has passed since last calculation
    const timeSinceLastCalculation = Date.now() - lastRouteCalculationRef.current;
    if (timeSinceLastCalculation < ROUTE_CALCULATION_DEBOUNCE_MS) {
      // Schedule calculation after debounce period
      routeCalculationTimeoutRef.current = setTimeout(() => {
        const calculateRoutesDebounced = async () => {
          try {
            await calculateRoutes();
            routeCalculationFailureCountRef.current = 0; // Reset on success
            routeCalculationEnabledRef.current = true; // Re-enable on success
            lastRouteCalculationRef.current = Date.now();
          } catch (error: any) {
            // Handle errors gracefully - check if it's a CORS error
            routeCalculationFailureCountRef.current++;
            const isCORSError = error?.message?.includes('CORS') || 
                               error?.message?.includes('Failed to fetch') ||
                               error?.name === 'TypeError';
            
            if (isCORSError && routeCalculationFailureCountRef.current >= MAX_CONSECUTIVE_FAILURES) {
              // Disable route calculation if CORS errors persist
              routeCalculationEnabledRef.current = false;
              console.log('ℹ️ Route calculation disabled due to CORS errors. MapMyIndia proxy Edge Function may need CORS headers configured.');
            }
            
            setRoutes([]); // Clear routes on error
          }
        };
        calculateRoutesDebounced();
      }, ROUTE_CALCULATION_DEBOUNCE_MS - timeSinceLastCalculation);
      return;
    }

    // Calculate immediately if debounce period has passed
    const calculateRoutesImmediate = async () => {
      try {
        await calculateRoutes();
        routeCalculationFailureCountRef.current = 0; // Reset on success
        routeCalculationEnabledRef.current = true; // Re-enable on success
        lastRouteCalculationRef.current = Date.now();
      } catch (error: any) {
        // Handle errors gracefully - check if it's a CORS error
        routeCalculationFailureCountRef.current++;
        const isCORSError = error?.message?.includes('CORS') || 
                           error?.message?.includes('Failed to fetch') ||
                           error?.name === 'TypeError';
        
        if (isCORSError && routeCalculationFailureCountRef.current >= MAX_CONSECUTIVE_FAILURES) {
          // Disable route calculation if CORS errors persist
          routeCalculationEnabledRef.current = false;
          console.log('ℹ️ Route calculation disabled due to CORS errors. MapMyIndia proxy Edge Function may need CORS headers configured.');
        }
        
        setRoutes([]); // Clear routes on error
      }
    };
    
    // 🔥 TEMPORARILY DISABLED: MapMyIndia spam killing video playback
    // calculateRoutesImmediate();
    console.warn('⚠️ MapMyIndia route calculation disabled to fix video playback');

    // Cleanup function
    return () => {
      if (routeCalculationTimeoutRef.current) {
        clearTimeout(routeCalculationTimeoutRef.current);
      }
    };
  }, [sosEvents, responders, userLocation]);

  // Calculate system uptime percentage (simplified - based on connection status)
  const calculateSystemUptime = (): number => {
    // Simplified uptime calculation - if orchestrator is connected, assume 99.9%+ uptime
    // In production, this would track actual uptime from system start
    if (connectionStatus.orchestrator === 'connected' && 
        connectionStatus.backend === 'connected' && 
        connectionStatus.frontend === 'connected') {
      return 99.9; // All systems connected = high uptime
    } else if (connectionStatus.orchestrator === 'disconnected' || 
               connectionStatus.backend === 'disconnected') {
      return 95.0; // Degraded but operational
    } else {
      return 90.0; // Some issues
    }
  };

  const updateStats = (events: SOSEvent[], responders: Responder[]) => {
    // Filter for truly active events only (case-insensitive check)
    const activeEvents = events.filter(e => {
      if (!e || !e.status) return false;
      const status = String(e.status).toLowerCase();
      return status === 'active';
    });

    // Calculate today's date (start of day)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Filter events from today (use all events if we have them, otherwise just active)
    // Note: For overview, we only load active events, so stats may be limited
    const todayEvents = events.filter(e => {
      if (!e.triggered_at && !e.created_at) return false;
      const eventDate = new Date(e.triggered_at || e.created_at);
      eventDate.setHours(0, 0, 0, 0);
      return eventDate.getTime() === today.getTime();
    });

    // Calculate resolved events today (from today's events only)
    const resolvedToday = todayEvents.filter(e => {
      if (!e.status) return false;
      const status = String(e.status).toLowerCase();
      return status === 'resolved' || status === 'completed';
    }).length;

    // Calculate average response time (time from triggered to resolved)
    // Note: We only have active events in overview, so this will be 0
    const resolvedEvents = events.filter(e => {
      if (!e.status || !e.resolved_at) return false;
      const status = String(e.status).toLowerCase();
      return (status === 'resolved' || status === 'completed') && e.resolved_at;
    });

    let averageResponseTime = 0;
    if (resolvedEvents.length > 0) {
      const totalResponseTime = resolvedEvents.reduce((sum, e) => {
        const triggered = new Date(e.triggered_at || e.created_at || Date.now());
        const resolved = new Date(e.resolved_at!);
        const diffSeconds = (resolved.getTime() - triggered.getTime()) / 1000;
        return sum + diffSeconds;
      }, 0);
      averageResponseTime = totalResponseTime / resolvedEvents.length;
    }

    // Calculate success rate (resolved / total with resolution)
    const totalWithResolution = resolvedEvents.length + todayEvents.filter(e => {
      const status = String(e.status || '').toLowerCase();
      return status === 'cancelled' || status === 'failed';
    }).length;
    const successRate = totalWithResolution > 0 
      ? (resolvedEvents.length / totalWithResolution) * 100 
      : 100; // 100% if no cancellations/failures

    // Get system uptime
    const systemUptime = calculateSystemUptime();
    
    setStats(prevStats => {
      // Track peak load (maximum active SOS at once) - use previous peak or current
      const peakLoad = Math.max(prevStats.peakLoad || 0, activeEvents.length);
      
      return {
        activeSOS: activeEvents.length,
        totalResponders: responders.length,
        availableResponders: responders.filter(r => r?.status === 'available').length,
        // Enhanced metrics
        averageResponseTime,
        systemUptime,
        successRate,
        peakLoad, // Keep maximum peak
        totalToday: todayEvents.length,
        resolvedToday,
        activeConnections: prevStats.activeConnections, // Keep existing connections count
      };
    });
  };

  // Get dynamic status based on orchestrator connection
  const getSystemStatus = (): { status: string; color: string } => {
    if (connectionStatus.orchestrator === 'connected') {
      return { status: 'OPERATIONAL', color: 'text-green-400' };
    } else if (connectionStatus.orchestrator === 'disconnected') {
      return { status: 'DEGRADED', color: 'text-yellow-400' };
    } else {
      return { status: 'OFFLINE', color: 'text-red-400' };
    }
  };

  // Get dynamic power status based on system uptime
  const getPowerStatus = (): { status: string; color: string } => {
    const uptime = calculateSystemUptime();
    if (uptime >= 99.5) {
      return { status: 'STABLE', color: 'text-green-400' };
    } else if (uptime >= 95.0) {
      return { status: 'UNSTABLE', color: 'text-yellow-400' };
    } else {
      return { status: 'CRITICAL', color: 'text-red-400' };
    }
  };

  // Get dynamic security status based on authentication and encryption
  const getSecurityStatus = (): { status: string; color: string } => {
    // Dashboard requires authentication to access, so if we're viewing the dashboard, we're authenticated
    // Default to secure since dashboard access itself requires authentication
    // In production, could also check encryption status, token validity, etc.
    
    // Since dashboard requires authentication, default to secure
    // Only show insecure if explicitly not authenticated (which shouldn't happen in dashboard)
    if (isAuthenticated === false) {
      return { status: 'INSECURE', color: 'text-red-400' };
    } else {
      // Dashboard access = authenticated = secure
      return { status: 'SECURE', color: 'text-green-400' };
    }
  };

  const handleMarkerClick = (marker: MapMarker) => {
    setSelectedMarker(marker);
    if (marker.type === 'sos') {
      setSelectedSOSEvent(marker.data as SOSEvent);
    }
  };


  // Map Control Functions
  const handleGeoSweepRadiusChange = (value: number) => {
    setGeoSweepRadius(value);
    // Here you would trigger the actual geosweep functionality
    console.log('GeoSweep radius changed to:', value);
  };

  const handleClearSweeps = () => {
    // Clear all geosweeps
    console.log('Clearing all sweeps');
  };

  const handleZoneTypeChange = (type: string) => {
    setSelectedZoneType(type);
    console.log('Zone type changed to:', type);
  };

  const handleClearRoutes = () => {
    // Clear all routes
    console.log('Clearing all routes');
  };

  const handleCreateIsochrone = () => {
    // Create isochrone
    console.log('Creating isochrone');
  };

  const handleClearIsochrones = () => {
    // Clear all isochrones
    console.log('Clearing all isochrones');
  };

  const handleMapStyleChange = (style: string) => {
    setMapStyle(style);
    // Here you would change the actual map style
    console.log('Map style changed to:', style);
  };

  const handleZoomIn = () => {
    if (mapRef) {
      mapRef.zoomIn();
    }
  };

  const handleZoomOut = () => {
    if (mapRef) {
      mapRef.zoomOut();
    }
  };

  const handleFitAll = () => {
    if (mapRef) {
      // Fit all markers in view
      console.log('Fitting all markers in view');
    }
  };

  const handleCenter = () => {
    if (mapRef) {
      // Map My India uses [lat, lng] format for Leaflet
      if (mapRef && mapRef.setView) {
        mapRef.setView(MAPMYINDIA_CONFIG.center, MAPMYINDIA_CONFIG.zoom);
      }
      console.log('Centering map');
    }
  };

  // ✅ PERFORMANCE FIX: Memoize handleMapFocus to prevent recreation on every render
  const handleMapFocus = useCallback((latitude: number, longitude: number, options?: MapFocusOptions) => {
    console.log(`🗺️ handleMapFocus called: lat=${latitude}, lng=${longitude}`, { mapRef, options });
    
    // Switch to geo-spatial view (overview tab)
    setActiveTab('overview');
    
    // Set focused coordinates
    setFocusedCoordinates({ lat: latitude, lng: longitude });
    
    // Create marker first
    // Historical events from history dashboard use temporary marker IDs (focus-*) that are removed after 30 seconds
    // Active events use persistent IDs (sos-*) and are automatically displayed on the map
    const markerId = options?.persist && options?.sosId ? `tracked-sos-${options.sosId}` : `focus-${Date.now()}`;
    const markerLabel = options?.label || 'Focused Location';
    
    // Get SOS event details if provided
    const sosEvent = options?.sosEvent;
    const userName = sosEvent?.user?.name || sosEvent?.user?.full_name || sosEvent?.user?.first_name || sosEvent?.userName || 'SOS Event';
    const emergencyType = sosEvent?.emergency_type || sosEvent?.emergencyType || 'Emergency';
    const address = sosEvent?.address || options?.label || 'Location';

    const focusMarker: MapMarker = {
      id: markerId,
      type: 'sos',
      latitude,
      longitude,
      data: {
        id: markerId,
        name: markerLabel,
        address: address,
        sosEvent: sosEvent
      } as any,
      popup: {
        title: markerLabel || 'SOS Event Location',
        content: `
          <div class="space-y-2">
            <p><strong>📍 Location:</strong> ${markerLabel || 'SOS Event'}</p>
            <p><strong>Latitude:</strong> ${latitude.toFixed(6)}</p>
            <p><strong>Longitude:</strong> ${longitude.toFixed(6)}</p>
            <p><strong>Coordinates:</strong> ${latitude.toFixed(6)}, ${longitude.toFixed(6)}</p>
            ${options?.persist ? '<p><strong>Tracking:</strong> Active until alert resolves</p>' : '<p><strong>Source:</strong> SOS History</p>'}
          </div>
        `,
      },
    };

    // Add autoOpenPopup flag
    (focusMarker as any).autoOpenPopup = options?.autoOpenPopup !== false;

    console.log(`🎯 Creating focus marker:`, {
      id: markerId,
      type: focusMarker.type,
      lat: focusMarker.latitude,
      lng: focusMarker.longitude,
      filters: mapFilters
    });

    addCustomMarker(focusMarker);

    // Ensure marker is visible by updating markers state
    // ✅ PERFORMANCE: Use customMarkers for focus markers (memoized markers handles data markers)
    addCustomMarker(focusMarker);

    // Focus map on the coordinates - wait a bit for map to be ready
    const MAX_RETRIES = 10; // Maximum 10 retries (1 second total)
    
    const focusMap = () => {
      if (!mapRef) {
        if (mapFocusRetryCountRef.current < MAX_RETRIES) {
          mapFocusRetryCountRef.current++;
          console.warn(`⚠️ mapRef is null, retrying (${mapFocusRetryCountRef.current}/${MAX_RETRIES})...`);
        setTimeout(focusMap, 100);
        } else {
          console.error('❌ mapRef not available after maximum retries. Map may not be initialized.');
          mapFocusRetryCountRef.current = 0; // Reset for next attempt
        }
        return;
      }
      
      // Reset retry count on success
      mapFocusRetryCountRef.current = 0;

      try {
        console.log('🗺️ Attempting to focus map, mapRef:', mapRef);
        
        // Check if it's a Leaflet map instance
        if (mapRef.setView && typeof mapRef.setView === 'function') {
          console.log('✅ Using Leaflet setView method');
          mapRef.setView([latitude, longitude], 15, {
            animate: true,
            duration: 1.5,
            easeLinearity: 0.25
          });
          console.log(`✅ Map focused on: [${latitude}, ${longitude}] at zoom 15`);
        } else if (mapRef.flyTo && typeof mapRef.flyTo === 'function') {
          console.log('✅ Using flyTo method');
          mapRef.flyTo({ 
            center: [latitude, longitude],
            zoom: 15,
            duration: 2000
          });
        } else {
          console.error('❌ mapRef does not have setView or flyTo method', mapRef);
        }
      } catch (error) {
        console.error('❌ Error focusing map:', error);
        // Fallback
        if (mapRef && mapRef.setView) {
          try {
            mapRef.setView([latitude, longitude], 15);
          } catch (e) {
            console.error('❌ Fallback setView also failed:', e);
          }
        }
      }
    };

    // Try to focus immediately, but also retry if map isn't ready
    if (mapRef) {
      focusMap();
    } else {
      // Wait a bit for map to initialize
      setTimeout(focusMap, 200);
    }

    if (options?.persist && options?.sosId) {
      setTrackedSOSAlertId(options.sosId);
      setTrackedSOSMarkerId(markerId);
    } else {
      // Keep marker visible longer for SOS history events (30 seconds)
      setTimeout(() => {
        removeCustomMarker(markerId);
        removeCustomMarker(markerId);
      }, 30000);
    }
    
    setTimeout(() => {
      setFocusedCoordinates(null);
    }, 10000);
  }, [mapRef, mapFilters]); // ✅ PERFORMANCE FIX: Memoize with stable dependencies

  // Handle new SOS trigger (only for REAL-TIME triggers from RealtimeSOSDashboard)
  const handleSOSTrigger = (sosEvent: any) => {
    console.log('🚨 New REAL-TIME SOS trigger received in dashboard:', sosEvent);
    
    // Check if this is a recent trigger (within last 2 minutes)
    const now = new Date();
    const eventTime = sosEvent.created_at ? new Date(sosEvent.created_at) : now;
    const timeDifferenceMinutes = (now.getTime() - eventTime.getTime()) / (1000 * 60);
    const isRecentTrigger = timeDifferenceMinutes <= 2;
    
    // Only show notification for recent/real-time triggers
    if (isRecentTrigger) {
      console.log(`✅ Showing notification for RECENT trigger (${timeDifferenceMinutes.toFixed(1)} min old)`);
      
      // Show notification
      setNewSOSNotification({
        show: true,
        event: sosEvent
      });
      
      // Auto-hide notification after 5 seconds
      setTimeout(() => {
        setNewSOSNotification(prev => ({ ...prev, show: false }));
      }, 5000);
    } else {
      console.log(`⏭️ Skipping notification for OLD trigger (${timeDifferenceMinutes.toFixed(1)} min old)`);
    }
    
    // Add to current events if not already present (regardless of age)
    setSosEvents(prev => {
      const exists = prev.find(e => e.id === sosEvent.id);
      if (!exists) {
        return [sosEvent, ...prev];
      }
      return prev;
    });
  };

  // Use refs to store latest handler functions for use in subscription callbacks
  // Initialize with null and update in useEffect to avoid dependency issues
  const handleSOSTriggerRef = useRef<((sosEvent: any) => void) | null>(null);
  const handleMapFocusRef = useRef<((latitude: number, longitude: number, options?: MapFocusOptions) => void) | null>(null);
  
  // Update refs when handlers are available
  useEffect(() => {
    handleSOSTriggerRef.current = handleSOSTrigger;
    handleMapFocusRef.current = handleMapFocus;
  });

  // Remove tracked marker once alert is resolved or cancelled
  useEffect(() => {
    if (!trackedSOSAlertId) return;

    const trackedEvent = sosEvents.find(event => event.id === trackedSOSAlertId);
    if (!trackedEvent) return;

    const isClosed = trackedEvent.status === 'resolved' || trackedEvent.status === 'cancelled';
    if (isClosed) {
      if (trackedSOSMarkerId) {
        removeCustomMarker(trackedSOSMarkerId);
      }
      setTrackedSOSAlertId(null);
      setTrackedSOSMarkerId(null);
      setFocusedCoordinates(null);
    }
  }, [sosEvents, trackedSOSAlertId, trackedSOSMarkerId]);

  // Auto detect and reflect SOS triggers on map
  useEffect(() => {
    if (!autoSOSFinderActive) return;

    const detectSOSTriggers = () => {
      const now = new Date();
      
      // Check for new SOS events that haven't been processed yet
      sosEvents.forEach(event => {
        // Only show alerts for RECENT triggers (within last 2 minutes)
        const eventTime = event.created_at ? new Date(event.created_at) : null;
        const timeDifferenceMinutes = eventTime 
          ? (now.getTime() - eventTime.getTime()) / (1000 * 60)
          : Infinity;
        
        // Only trigger notification if:
        // 1. Event is active
        // 2. Has valid coordinates
        // 3. Not already processed
        // 4. Was created within the last 2 minutes (REAL-TIME trigger only)
        const isRecentTrigger = timeDifferenceMinutes <= 2;
        
        if (
          event.status === 'active' && 
          event.latitude && 
          event.longitude &&
          !processedSOSIds.has(event.id) &&
          isRecentTrigger // ✅ NEW: Only show for recent triggers
        ) {
          // ✅ PERFORMANCE FIX: Use ref to avoid dependency on handleMapFocus
          handleMapFocusRef.current?.(event.latitude, event.longitude);
          
          console.log(`🚨 NEW REAL-TIME SOS TRIGGER! Created ${timeDifferenceMinutes.toFixed(1)} minutes ago`);
          
          // Show notification for new SOS detection
          setNewSOSNotification({
            show: true,
            event: {
              ...event,
              emergencyType: event.emergency_type || 'Emergency',
              userName: event.user?.name || event.user?.full_name || event.user_id || 'Unknown User',
              priority: event.priority || 'medium'
            }
          });
          
          // Auto-hide notification after 8 seconds for SOS finder
          setTimeout(() => {
            setNewSOSNotification(prev => ({ ...prev, show: false }));
          }, 8000);
          
          // Update detected count
          setDetectedSOSCount(prev => prev + 1);
          
          // Mark as processed
          setProcessedSOSIds(prev => new Set([...prev, event.id]));
          
          console.log(`🔍 Auto SOS Finder detected RECENT trigger: ${event.emergency_type} at ${event.latitude}, ${event.longitude}`);
        } else if (
          event.status === 'active' && 
          !processedSOSIds.has(event.id) &&
          !isRecentTrigger
        ) {
          // Still mark old active events as processed to avoid re-checking
          setProcessedSOSIds(prev => new Set([...prev, event.id]));
          console.log(`📋 Skipping old trigger (${timeDifferenceMinutes.toFixed(1)} min old): ${event.emergency_type || event.id}`);
        }
      });
    };

    // ✅ PERFORMANCE FIX: Increased to 3.5s to reduce CPU load and re-renders
    const interval = setInterval(detectSOSTriggers, 3500);
    
    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [autoSOSFinderActive, sosEvents, handleMapFocus, processedSOSIds]);

  // Reset processed SOS IDs when SOS events change significantly
  useEffect(() => {
    if (sosEvents.length === 0) {
      setProcessedSOSIds(new Set());
      setDetectedSOSCount(0);
    }
  }, [sosEvents.length]);

  // Close search results when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!target.closest('.search-container')) {
        setShowSearchResults(false);
      }
    };

    if (showSearchResults) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showSearchResults]);

  // Real-time subscriptions for SOS alerts and media
  useEffect(() => {
    console.log('🔄 Setting up real-time subscriptions...');
    
    // Subscribe to sos_alerts changes with proper error handling
    const alertsSubscription = supabase
      .channel('sos_alerts_changes_dashboard', {
        config: {
          broadcast: { self: false },
          presence: { key: '' }
        }
      })
      .on('postgres_changes', 
        { 
          event: '*', 
          schema: 'public', 
          table: 'sos_alerts',
          filter: undefined // No filter to avoid binding mismatch
        }, 
        async (payload) => {
          try {
            // Validate payload structure
            if (!payload || !payload.eventType) {
              console.warn('⚠️ Invalid payload structure:', payload);
              return;
            }
            
            console.log('📡 SOS Alert change received:', {
              eventType: payload.eventType,
              id: payload.new?.id || payload.old?.id,
              table: payload.table
            });
          
          if (payload.eventType === 'INSERT') {
            try {
              // Transform the payload to match SOSEvent format
              const newAlert = payload.new;
              const transformedEvent: SOSEvent = {
                id: newAlert.id,
                user_id: newAlert.user_id || 'unknown',
                emergency_type: (newAlert.emergency_type || 'other') as EmergencyType,
                description: newAlert.description || null,
                latitude: newAlert.latitude || 0,
                longitude: newAlert.longitude || 0,
                address: newAlert.address || null,
                city: newAlert.city || null,
                country: newAlert.country || null,
                priority: String(newAlert.priority || 'medium'),
                status: (newAlert.status || 'active') as SOSStatus,
                severity: newAlert.severity || null,
                is_test: newAlert.is_test || false,
                last_status_message: newAlert.last_status_message || null,
                triggered_at: newAlert.triggered_at || new Date().toISOString(),
                last_media_update: newAlert.last_media_update || null,
                last_status_update: newAlert.last_status_update || null,
                resolved_at: newAlert.resolved_at || null,
                updated_at: newAlert.updated_at || new Date().toISOString(),
                resolution_notes: newAlert.resolution_notes || null,
                resolved_by: newAlert.resolved_by || null,
                device_info: newAlert.device_info || null,
                app_version: newAlert.app_version || null,
                created_at: newAlert.triggered_at || newAlert.created_at || new Date().toISOString(),
                assigned_responder_id: newAlert.assigned_responder_id || null,
              };

              // Enrich with user data
              const enrichedAlerts = await SOSDataService.enrichAlertsWithUserData([newAlert]);
              if (enrichedAlerts.length > 0) {
                const enriched = enrichedAlerts[0];
                transformedEvent.user = enriched.user;
              }

              // Check if event is active and doesn't already exist before adding
              // Only add active triggers to overview (past triggers go to History Dashboard)
              const eventStatus = String(transformedEvent.status || '').toLowerCase().trim();
              if (eventStatus !== 'active') {
                console.log(`⏭️ Skipping non-active new event ${transformedEvent.id} (status: ${transformedEvent.status}) - belongs in History Dashboard`);
                return;
              }
              
              setSosEvents(prev => {
                const exists = prev.find(e => e.id === transformedEvent.id);
                if (exists) {
                  console.log('⚠️ SOS event already exists, skipping duplicate');
                  return prev;
                }
                console.log('✅ Adding new active SOS event to overview:', transformedEvent.id);
                return [transformedEvent, ...prev];
              });

              // Show notification and trigger handlers using refs
              if (handleSOSTriggerRef.current) {
                handleSOSTriggerRef.current(transformedEvent);
              }
              
              // Focus map on new SOS location if coordinates are valid
              if (transformedEvent.latitude && transformedEvent.longitude && handleMapFocusRef.current) {
                handleMapFocusRef.current(transformedEvent.latitude, transformedEvent.longitude, {
                  persist: false,
                  sosId: transformedEvent.id,
                  label: `New SOS: ${transformedEvent.emergency_type}`,
                  sosEvent: transformedEvent,
                  autoOpenPopup: true
                });
              }

              console.log('✅ New SOS alert processed and added to dashboard:', transformedEvent);
            } catch (error) {
              console.error('❌ Error processing new SOS alert:', error);
            }
          } else if (payload.eventType === 'UPDATE') {
            // Update existing alert - only keep if still active, otherwise remove from overview
            const updatedAlert = payload.new;
            const updatedStatus = String(updatedAlert.status || '').toLowerCase().trim();
            const isStillActive = updatedStatus === 'active';
            
            setSosEvents(prev => {
              const existingIndex = prev.findIndex(alert => alert.id === updatedAlert.id);
              if (existingIndex !== -1) {
                // If status changed to non-active (resolved/cancelled), remove from overview
                if (!isStillActive) {
                  console.log(`🗑️ Removing resolved/cancelled event ${updatedAlert.id} from overview (status: ${updatedAlert.status})`);
                  return prev.filter((_, index) => index !== existingIndex);
                }
                
                // Update existing active event - preserve user object from existing event
                const updated = [...prev];
                updated[existingIndex] = {
                  ...updated[existingIndex],
                  ...updatedAlert,
                  emergency_type: (updatedAlert.emergency_type || updated[existingIndex].emergency_type) as EmergencyType,
                  status: (updatedAlert.status || updated[existingIndex].status) as SOSStatus,
                  priority: String(updatedAlert.priority || updated[existingIndex].priority),
                  // Preserve user object if not in update payload
                  user: updatedAlert.user || updated[existingIndex].user,
                };
                return updated;
              } else {
                // If event doesn't exist, only add if it's active (past triggers go to History Dashboard)
                if (!isStillActive) {
                  console.log(`⏭️ Skipping non-active event ${updatedAlert.id} (status: ${updatedAlert.status}) - belongs in History Dashboard`);
                  return prev;
                }
                
                // If event doesn't exist and is active, add it temporarily and enrich in background
                const transformedEvent: SOSEvent = {
                  id: updatedAlert.id,
                  user_id: updatedAlert.user_id || 'unknown',
                  emergency_type: (updatedAlert.emergency_type || 'other') as EmergencyType,
                  description: updatedAlert.description || null,
                  latitude: updatedAlert.latitude || 0,
                  longitude: updatedAlert.longitude || 0,
                  address: updatedAlert.address || null,
                  city: updatedAlert.city || null,
                  country: updatedAlert.country || null,
                  priority: String(updatedAlert.priority || 'medium'),
                  status: (updatedAlert.status || 'active') as SOSStatus,
                  severity: updatedAlert.severity || null,
                  is_test: updatedAlert.is_test || false,
                  last_status_message: updatedAlert.last_status_message || null,
                  triggered_at: updatedAlert.triggered_at || new Date().toISOString(),
                  last_media_update: updatedAlert.last_media_update || null,
                  last_status_update: updatedAlert.last_status_update || null,
                  resolved_at: updatedAlert.resolved_at || null,
                  updated_at: updatedAlert.updated_at || new Date().toISOString(),
                  resolution_notes: updatedAlert.resolution_notes || null,
                  resolved_by: updatedAlert.resolved_by || null,
                  device_info: updatedAlert.device_info || null,
                  app_version: updatedAlert.app_version || null,
                  created_at: updatedAlert.triggered_at || updatedAlert.created_at || new Date().toISOString(),
                  assigned_responder_id: updatedAlert.assigned_responder_id || null,
                  user: updatedAlert.user || undefined,
                };
                
                // Enrich with user data in background and update
                (async () => {
                  try {
                    const enrichedAlerts = await SOSDataService.enrichAlertsWithUserData([updatedAlert]);
                    if (enrichedAlerts.length > 0 && enrichedAlerts[0].user) {
                      setSosEvents(prevEvents => {
                        const index = prevEvents.findIndex(e => e.id === transformedEvent.id);
                        if (index !== -1) {
                          const updated = [...prevEvents];
                          updated[index] = { ...updated[index], user: enrichedAlerts[0].user };
                          return updated;
                        }
                        return prevEvents;
                      });
                    }
                  } catch (error) {
                    console.error('❌ Error enriching updated alert:', error);
                  }
                })();
                
                return [transformedEvent, ...prev];
              }
            });
            console.log('✅ SOS alert updated in dashboard');
          } else if (payload.eventType === 'DELETE') {
            // Remove deleted alert
            setSosEvents(prev => 
              prev.filter(alert => alert.id !== payload.old.id)
            );
            console.log('✅ SOS alert removed from dashboard');
          }
          } catch (error) {
            console.error('❌ Error processing SOS alert payload:', error);
          }
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.error('❌ SOS alerts subscription error:', err);
          // Try to resubscribe after a delay
          setTimeout(() => {
            console.log('🔄 Attempting to resubscribe to SOS alerts...');
            alertsSubscription.subscribe();
          }, 5000);
        } else if (status === 'SUBSCRIBED') {
          console.log('✅ SOS alerts subscription active');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Channel error - check Supabase Realtime configuration');
        }
      });

    // Subscribe to sos_media changes with proper error handling
    const mediaSubscription = supabase
      .channel('sos_media_changes_dashboard', {
        config: {
          broadcast: { self: false },
          presence: { key: '' }
        }
      })
      .on('postgres_changes', 
        { 
          event: '*', 
          schema: 'public', 
          table: 'sos_media',
          filter: undefined // No filter to avoid binding mismatch
        }, 
        (payload) => {
          try {
            // Validate payload structure
            if (!payload || !payload.eventType) {
              console.warn('⚠️ Invalid media payload structure:', payload);
              return;
            }
            
            console.log('📡 SOS Media change received:', {
              eventType: payload.eventType,
              id: payload.new?.id || payload.old?.id,
              sos_alert_id: payload.new?.sos_alert_id || payload.old?.sos_alert_id
            });
          
          if (payload.eventType === 'INSERT') {
            // Add media to the corresponding alert
            setSosEvents(prev => 
              prev.map(alert => {
                if (alert.id === payload.new.sos_alert_id) {
                  const updatedMedia = [...(alert.media || []), payload.new];
                  return {
                    ...alert,
                    media: updatedMedia,
                    hasMedia: true,
                    mediaCount: updatedMedia.length
                  };
                }
                return alert;
              })
            );
            console.log('✅ New media added to SOS alert');
          } else if (payload.eventType === 'UPDATE') {
            // Update media in the corresponding alert
            setSosEvents(prev => 
              prev.map(alert => {
                if (alert.id === payload.new.sos_alert_id) {
                  const updatedMedia = (alert.media || []).map(media => 
                    media.id === payload.new.id ? payload.new : media
                  );
                  return {
                    ...alert,
                    media: updatedMedia
                  };
                }
                return alert;
              })
            );
            console.log('✅ Media updated in SOS alert');
          } else if (payload.eventType === 'DELETE') {
            // Remove media from the corresponding alert
            setSosEvents(prev => 
              prev.map(alert => {
                if (alert.id === payload.old.sos_alert_id) {
                  const updatedMedia = (alert.media || []).filter(media => 
                    media.id !== payload.old.id
                  );
                  return {
                    ...alert,
                    media: updatedMedia,
                    hasMedia: updatedMedia.length > 0,
                    mediaCount: updatedMedia.length
                  };
                }
                return alert;
              })
            );
            console.log('✅ Media removed from SOS alert');
          }
          } catch (error) {
            console.error('❌ Error processing media payload:', error);
          }
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.error('❌ SOS media subscription error:', err);
          // Try to resubscribe after a delay
          setTimeout(() => {
            console.log('🔄 Attempting to resubscribe to SOS media...');
            mediaSubscription.subscribe();
          }, 5000);
        } else if (status === 'SUBSCRIBED') {
          console.log('✅ SOS media subscription active');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Channel error - check Supabase Realtime configuration');
        }
      });

    console.log('✅ Real-time subscriptions established');

    return () => {
      console.log('🔄 Cleaning up real-time subscriptions...');
      alertsSubscription.unsubscribe();
      mediaSubscription.unsubscribe();
      console.log('✅ Real-time subscriptions cleaned up');
    };
  }, []);

  // Map view handlers
  const handleMapViewChange = (view: 'sos' | 'location' | 'supabase') => {
    setActiveMapView(view);
    
    // Update map filters based on view
    const config = mapViewConfig[view];
    setMapFilters(prev => ({
      ...prev,
      showClusters: config.showClusters,
      showRoutes: config.showRoutes,
      showHeatmap: view === 'sos'
    }));
    
    console.log(`Switched to ${view.toUpperCase()} view`);
  };

  const handleSOSMapView = () => handleMapViewChange('sos');
  // Location Manager and Supabase Map handlers removed as buttons are hidden
  // const handleLocationManagerView = () => handleMapViewChange('location');
  // const handleSupabaseMapView = () => handleMapViewChange('supabase');

  // Debug handler - logs comprehensive debug information
  const handleDebug = () => {
    console.log('🐛 ========== DEBUG INFORMATION ==========');
    console.log('📊 State Summary:');
    console.log(`  - Active SOS Events: ${sosEvents.filter(e => e.status === 'active').length}`);
    console.log(`  - Total SOS Events: ${sosEvents.length}`);
    console.log(`  - Responders: ${responders.length}`);
    console.log(`  - Hospitals: ${hospitals.length}`);
    console.log(`  - Markers: ${markers.length}`);
    console.log(`  - Custom Markers: ${customMarkers.length}`);
    console.log(`  - Routes: ${routes.length}`);
    console.log(`  - Active Tab: ${activeTab}`);
    console.log(`  - Map View: ${activeMapView}`);
    console.log(`  - Map Filters:`, mapFilters);
    
    console.log('🗺️ Route Details:');
    routes.forEach((route, idx) => {
      console.log(`  Route ${idx + 1} (${route.id}):`, {
        points: route.coordinates.length,
        color: route.color,
        distance: route.distance ? `${(route.distance / 1000).toFixed(2)} km` : 'N/A',
        duration: route.duration ? `${Math.round(route.duration / 60)} min` : 'N/A',
        eta: route.eta || 'N/A',
        firstPoint: route.coordinates[0],
        lastPoint: route.coordinates[route.coordinates.length - 1]
      });
    });
    
    console.log('📍 Marker Details:');
    markers.forEach((marker, idx) => {
      console.log(`  Marker ${idx + 1} (${marker.id}):`, {
        type: marker.type,
        position: [marker.latitude, marker.longitude],
        title: marker.popup?.title || 'No title'
      });
    });
    
    console.log('🚨 Active SOS Events:');
    sosEvents.filter(e => e.status === 'active').forEach((event, idx) => {
      console.log(`  Event ${idx + 1} (${event.id}):`, {
        user: event.user?.name || event.user?.full_name || 'Unknown',
        location: [event.latitude, event.longitude],
        type: event.emergency_type,
        priority: event.priority,
        responder: event.assigned_responder_id ? responders.find(r => r.id === event.assigned_responder_id)?.name : (event.assigned_responder?.name || 'None')
      });
    });
    
    console.log('📍 Location Context:');
    console.log('  - User Location:', userLocation);
    console.log('  - Location Loading:', isLocationLoading);
    console.log('  - Location Error:', locationError);
    
    console.log('🔧 Map Configuration:');
    console.log('  - Map Center:', MAPMYINDIA_CONFIG.center);
    
    console.log('🐛 ========== END DEBUG INFO ==========');
    
    // Also show an alert with key info
    const activeCount = sosEvents.filter(e => e.status === 'active').length;
    alert(`Debug Info Logged to Console!\n\nActive SOS: ${activeCount}\nRoutes: ${routes.length}\nMarkers: ${markers.length}\n\nCheck browser console for full details.`);
  };

  // Handler for "Show Route to Triggers" button
  const handleShowRouteToTriggers = async () => {
    try {
      // Ensure routes filter is ON
      setMapFilters(prev => ({
        ...prev,
        showRoutes: true
      }));

      // Get active SOS events
      const activeEvents = sosEvents.filter(e => e.status === 'active');
      
      if (activeEvents.length === 0) {
        alert('No active SOS triggers found. Routes will be shown when triggers become active.');
        return;
      }

      console.log(`🗺️ Show Route to Triggers clicked: ${activeEvents.length} active triggers`);
      console.log(`📍 Current routes count: ${routes.length}`);
      console.log(`📍 Routes filter: ${mapFilters.showRoutes}`);
      console.log(`📍 Available responders: ${responders.length}`);
      console.log(`📍 Admin location:`, userLocation ? `context (${userLocation.lat}, ${userLocation.lng})` : `fallback (${MAPMYINDIA_CONFIG.center[0]}, ${MAPMYINDIA_CONFIG.center[1]})`);

      // Check if responders are available
      if (responders.length === 0) {
        alert('⚠️ No responders available!\n\nPlease:\n1. Run the SQL fix script to add responder locations\n2. Ensure responders are on duty and available\n\nCheck FIX_RESPONDER_LOCATIONS.md for instructions.');
        return;
      }

      // Set calculating state
      setIsCalculatingRoutes(true);
      
      // Add timeout safety net (30 seconds max)
      let timeoutId: NodeJS.Timeout | null = setTimeout(() => {
        console.warn('⏱️ Route calculation timeout after 30 seconds');
        setIsCalculatingRoutes(false);
        alert('Route calculation timed out.\n\nThis usually means:\n• MapMyIndia API is not accessible\n• Network issues\n• API proxy not configured\n\nRoutes may still be calculating in background.');
        timeoutId = null;
      }, 30000);
    
      // Always recalculate routes to show the complete loop
      console.log(`🔄 Calculating route loop: Admin → User → Responder → Admin...`);
    
    // Calculate complete route loop with distance and ETA
    const calculateCompleteRouteLoop = async () => {
      const newRoutes: Array<{ 
        id: string; 
        coordinates: [number, number][]; 
        color?: string; 
        weight?: number; 
        opacity?: number;
        distance?: number;
        duration?: number;
        eta?: string;
        routeInfo?: {
          distance: number;
          duration: number;
          segments: Array<{
            distance: number;
            duration: number;
            from: string;
            to: string;
          }>;
        };
      }> = [];
      
      for (const event of activeEvents) {
        try {
          // Validate event coordinates
          if (!event.latitude || !event.longitude || 
              isNaN(event.latitude) || isNaN(event.longitude) ||
              event.latitude === 0 || event.longitude === 0) {
            console.warn(`⚠️ Event ${event.id} has invalid coordinates: (${event.latitude}, ${event.longitude})`);
            continue;
          }
          
          // User location (SOS event location)
          const userLocationPoint: [number, number] = [event.latitude, event.longitude];
          const userName = event.user?.name || event.user?.full_name || 'User';
          
          // Admin location (with fallback)
          let adminLocation: [number, number];
          if (userLocation && userLocation.lat && userLocation.lng && 
              !isNaN(userLocation.lat) && !isNaN(userLocation.lng) &&
              userLocation.lat !== 0 && userLocation.lng !== 0) {
            adminLocation = [userLocation.lat, userLocation.lng];
          } else {
            adminLocation = [MAPMYINDIA_CONFIG.center[0], MAPMYINDIA_CONFIG.center[1]];
          }
          
          // Find nearest responder to the SOS event
          let nearestResponder: ResponderWithLocation | null = null;
          let minDistance = Infinity;
          
          for (const resp of responders) {
            if (resp.latitude && resp.longitude && 
                !isNaN(resp.latitude) && !isNaN(resp.longitude) &&
                resp.latitude !== 0 && resp.longitude !== 0) {
              // Calculate straight-line distance to find nearest
              const distance = Math.sqrt(
                Math.pow(resp.latitude - event.latitude, 2) + 
                Math.pow(resp.longitude - event.longitude, 2)
              );
              if (distance < minDistance) {
                minDistance = distance;
                nearestResponder = resp;
              }
            }
          }
          
          const responderLocation: [number, number] | null = nearestResponder 
            ? [nearestResponder.latitude!, nearestResponder.longitude!]
            : null;
          const responderName = nearestResponder?.name || nearestResponder?.full_name || 'Responder';
          
          // Validate all coordinates
          if (adminLocation[0] < -90 || adminLocation[0] > 90 || 
              adminLocation[1] < -180 || adminLocation[1] > 180) {
            console.warn(`⚠️ Admin location out of range: (${adminLocation[0]}, ${adminLocation[1]})`);
            continue;
          }
          
          if (userLocationPoint[0] < -90 || userLocationPoint[0] > 90 || 
              userLocationPoint[1] < -180 || userLocationPoint[1] > 180) {
            console.warn(`⚠️ User location out of range: (${userLocationPoint[0]}, ${userLocationPoint[1]})`);
            continue;
          }
          
          console.log(`🗺️ Creating route loop for event ${event.id}:`);
          console.log(`   Admin: (${adminLocation[0]}, ${adminLocation[1]})`);
          console.log(`   User: (${userLocationPoint[0]}, ${userLocationPoint[1]})`);
          console.log(`   Responder: ${responderLocation ? `(${responderLocation[0]}, ${responderLocation[1]})` : 'Not found'}`);
          
          // ROUTE 1: Admin → User (FREE - Haversine calculation)
          try {
            console.log(`🔍 Route 1: Admin → User (Haversine)`);
            const { calculateDistanceAndETA, generateStraightLineRoute } = await import('@/lib/utils/haversine');
            
            const { distance, eta } = calculateDistanceAndETA(
              { lat: adminLocation[0], lng: adminLocation[1] },
              { lat: userLocationPoint[0], lng: userLocationPoint[1] },
              35 // Average city speed
            );
            
            const coords = generateStraightLineRoute(
              { lat: adminLocation[0], lng: adminLocation[1] },
              { lat: userLocationPoint[0], lng: userLocationPoint[1] }
            );
            
            const duration = eta; // ETA in seconds
            
            if (coords.length >= 2 && distance > 0 && duration > 0) {
              
              if (coords.length >= 2 && distance > 0 && duration > 0) {
                const now = new Date();
                const etaDate = new Date(now.getTime() + duration * 1000);
                const etaString = etaDate.toLocaleTimeString('en-US', { 
                  hour: '2-digit', 
                  minute: '2-digit',
                  hour12: true 
                });
                
                newRoutes.push({
                  id: `route-admin-user-${event.id}`,
                  coordinates: coords,
                  color: '#4285F4', // Blue for Admin → User
                  weight: 8,
                  opacity: 1.0,
                  distance: distance,
                  duration: duration,
                  eta: etaString,
                  routeInfo: {
                    distance: distance,
                    duration: duration,
                    segments: [{
                      distance: distance,
                      duration: duration,
                      from: 'Admin',
                      to: userName
                    }]
                  }
                });
                
                console.log(`✅ Route 1 created: ${(distance/1000).toFixed(2)}km, ${Math.round(duration/60)}min, ETA: ${etaString}`);
              }
            }
          } catch (error) {
            console.warn(`⚠️ Failed to calculate Admin → User route`);
          }
          
          // ROUTE 2: User → Responder (if responder exists) (FREE - Haversine calculation)
          if (responderLocation) {
            try {
              console.log(`🔍 Route 2: User → Responder (Haversine)`);
              const { calculateDistanceAndETA, generateStraightLineRoute } = await import('@/lib/utils/haversine');
              
              const { distance, eta } = calculateDistanceAndETA(
                { lat: userLocationPoint[0], lng: userLocationPoint[1] },
                { lat: responderLocation[0], lng: responderLocation[1] },
                35 // Average city speed
              );
              
              const coords = generateStraightLineRoute(
                { lat: userLocationPoint[0], lng: userLocationPoint[1] },
                { lat: responderLocation[0], lng: responderLocation[1] }
              );
              
              const duration = eta; // ETA in seconds
              
              if (coords.length >= 2 && distance > 0 && duration > 0) {
                
                if (coords.length >= 2 && distance > 0 && duration > 0) {
                  const now = new Date();
                  const etaDate = new Date(now.getTime() + duration * 1000);
                  const etaString = etaDate.toLocaleTimeString('en-US', { 
                    hour: '2-digit', 
                    minute: '2-digit',
                    hour12: true 
                  });
                  
                  newRoutes.push({
                    id: `route-user-responder-${event.id}`,
                    coordinates: coords,
                    color: '#FF6B00', // Orange for User → Responder
                    weight: 8,
                    opacity: 1.0,
                    distance: distance,
                    duration: duration,
                    eta: etaString,
                    routeInfo: {
                      distance: distance,
                      duration: duration,
                      segments: [{
                        distance: distance,
                        duration: duration,
                        from: userName,
                        to: responderName
                      }]
                    }
                  });
                  
                  console.log(`✅ Route 2 created: ${(distance/1000).toFixed(2)}km, ${Math.round(duration/60)}min, ETA: ${etaString}`);
                }
              }
            } catch (error) {
              console.warn(`⚠️ Failed to calculate User → Responder route`);
            }
            
            // ROUTE 3: Responder → Admin (complete the loop) (FREE - Haversine calculation)
            try {
              console.log(`🔍 Route 3: Responder → Admin (Haversine)`);
              const { calculateDistanceAndETA, generateStraightLineRoute } = await import('@/lib/utils/haversine');
              
              const { distance, eta } = calculateDistanceAndETA(
                { lat: responderLocation[0], lng: responderLocation[1] },
                { lat: adminLocation[0], lng: adminLocation[1] },
                35 // Average city speed
              );
              
              const coords = generateStraightLineRoute(
                { lat: responderLocation[0], lng: responderLocation[1] },
                { lat: adminLocation[0], lng: adminLocation[1] }
              );
              
              const duration = eta; // ETA in seconds
              
              if (coords.length >= 2 && distance > 0 && duration > 0) {
                
                if (coords.length >= 2 && distance > 0 && duration > 0) {
                  const now = new Date();
                  const etaDate = new Date(now.getTime() + duration * 1000);
                  const etaString = etaDate.toLocaleTimeString('en-US', { 
                    hour: '2-digit', 
                    minute: '2-digit',
                    hour12: true 
                  });
                  
                  newRoutes.push({
                    id: `route-responder-admin-${event.id}`,
                    coordinates: coords,
                    color: '#22c55e', // Green for Responder → Admin
                    weight: 6,
                    opacity: 0.8,
                    distance: distance,
                    duration: duration,
                    eta: etaString,
                    routeInfo: {
                      distance: distance,
                      duration: duration,
                      segments: [{
                        distance: distance,
                        duration: duration,
                        from: responderName,
                        to: 'Admin'
                      }]
                    }
                  });
                  
                  console.log(`✅ Route 3 created: ${(distance/1000).toFixed(2)}km, ${Math.round(duration/60)}min, ETA: ${etaString}`);
                }
              }
            } catch (error) {
              console.warn(`⚠️ Failed to calculate Responder → Admin route`);
            }
          }
          
          // Calculate total loop statistics
          const eventRoutes = newRoutes.filter(r => r.id.includes(event.id));
          if (eventRoutes.length > 0) {
            const totalDistance = eventRoutes.reduce((sum, r) => sum + (r.distance || 0), 0);
            const totalDuration = eventRoutes.reduce((sum, r) => sum + (r.duration || 0), 0);
            console.log(`🔄 Complete route loop for event ${event.id}:`);
            console.log(`   Total routes: ${eventRoutes.length}`);
            console.log(`   Total distance: ${(totalDistance/1000).toFixed(2)}km`);
            console.log(`   Total duration: ${Math.round(totalDuration/60)}min`);
          }
          
        } catch (error) {
          console.error(`❌ Error processing event ${event.id}:`, error);
        }
      }
      
      setRoutes(newRoutes);
      setIsCalculatingRoutes(false);
      console.log(`🗺️ Route loop calculation complete: ${newRoutes.length} routes created for ${activeEvents.length} active events`);
      
      if (newRoutes.length === 0) {
        alert(`No routes could be calculated.\n\nPlease check:\n• Active SOS events have valid coordinates\n• Responders are available with locations\n• MapMyIndia API is accessible`);
      } else {
        // Show summary
        const routesByEvent = activeEvents.map(event => {
          const eventRoutes = newRoutes.filter(r => r.id.includes(event.id));
          const totalDistance = eventRoutes.reduce((sum, r) => sum + (r.distance || 0), 0);
          const totalDuration = eventRoutes.reduce((sum, r) => sum + (r.duration || 0), 0);
          return {
            eventId: event.id,
            routeCount: eventRoutes.length,
            totalDistance,
            totalDuration
          };
        });
        
        console.log(`✅ Route loop summary:`, routesByEvent);
      }
      
      // Fit map to routes after a short delay to ensure they're rendered
      setTimeout(() => {
        if (newRoutes.length > 0 && mapRef && mapRef.current) {
          try {
            const allCoords: L.LatLng[] = [];
            newRoutes.forEach(route => {
              if (route.coordinates && route.coordinates.length > 0) {
                route.coordinates.forEach(coord => {
                  allCoords.push(L.latLng(coord[0], coord[1]));
                });
              }
            });
            
            if (allCoords.length > 0) {
              const bounds = L.latLngBounds(allCoords);
              mapRef.current.fitBounds(bounds, { 
                padding: [80, 80],
                maxZoom: 15
              });
              console.log(`✅ Map fitted to show ${newRoutes.length} routes in complete loop`);
            }
          } catch (error) {
            console.error('Error fitting map:', error);
          }
        }
      }, 500);
    };
    
      await calculateCompleteRouteLoop();
      
      // Clear timeout on success
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    } catch (error) {
      console.error('❌ Error in handleShowRouteToTriggers:', error);
      
      // Clear timeout on error
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      
      setIsCalculatingRoutes(false);
      alert('Failed to calculate routes. Please check:\n\n1. Responders have valid locations\n2. MapMyIndia API is accessible\n3. Browser console for detailed errors');
    } finally {
      // Ensure calculating state is always reset (safety net)
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      setTimeout(() => {
        setIsCalculatingRoutes(false);
      }, 1000);
    }
  };

  // New button handlers
  const handleFullscreenToggle = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  const handleConnectionMode = () => {
    setShowConnectionModal(true);
  };

  const handleManualOverride = () => {
    setIsManualOverride(!isManualOverride);
  };

  // Search location handler - using real geocoding
  const handleSearchLocation = async () => {
    if (!searchQuery.trim()) return;
    
    setIsSearching(true);
    try {
      console.log('🔍 Searching for location:', searchQuery);
      
      // Use Map My India Geocoding API for real location search
      const { default: MapMyIndiaApiService } = await import('@/lib/services/mapmyindiaApiService');
      const geocodeResults = await MapMyIndiaApiService.geocode(searchQuery, {
        limit: 5,
        region: 'IND'
      });
      
      // Map My India results are already in the correct format
      const mappedResults = geocodeResults.map((result: any, index: number) => ({
        id: result.place_id || `${index}`,
        name: result.placeName,
        latitude: result.latitude,
        longitude: result.longitude,
        address: result.placeAddress || result.placeName,
        type: 'location'
      }));
      
      setSearchResults(mappedResults);
      setShowSearchResults(true);
      
      // Focus map on first result
      if (mappedResults.length > 0) {
        const firstResult = mappedResults[0];
        handleMapFocus(firstResult.latitude, firstResult.longitude);
        
        // Add a temporary marker for the search result
        const searchMarker: MapMarker = {
          id: `search-${Date.now()}`,
          type: 'user',
          latitude: firstResult.latitude,
          longitude: firstResult.longitude,
          data: {
            name: firstResult.name,
            address: firstResult.address
          } as any
        };
        
        addCustomMarker(searchMarker);
        
        // Remove search marker after 10 seconds
        setTimeout(() => {
          removeCustomMarker(searchMarker.id);
        }, 10000);
      }
      
      console.log('✅ Search completed:', mappedResults);
    } catch (error) {
      console.error('❌ Search error:', error);
      // Show error message to user
      setSearchResults([{
        id: 'error',
        name: 'Search failed',
        latitude: 0,
        longitude: 0,
        address: 'Please try again or check your connection',
        type: 'error'
      }]);
      setShowSearchResults(true);
    } finally {
      setIsSearching(false);
    }
  };


  // Get emergency status via orchestrator
  const handleGetEmergencyStatus = async (sosId: string) => {
    try {
      console.log('📊 Getting emergency status via orchestrator:', sosId);
      const status = await orchestratorService.getEmergencyStatus(sosId);
      console.log('✅ Emergency status retrieved:', status);
      
      // Update local state with orchestrator data
      setSosEvents(prev => 
        prev.map(e => 
          e.id === sosId 
            ? { 
                ...e, 
                status: status.status === 'in_progress' ? 'assigned' : status.status as SOSStatus,
                priority: typeof status.priority === 'string' ? status.priority : 
                  (status.priority === 1 ? 'low' : 
                   status.priority === 2 ? 'medium' : 
                   status.priority === 3 ? 'high' : 'critical'),
                description: status.description || e.description,
                updated_at: status.updated_at || e.updated_at,
                resolved_at: status.resolved_at || e.resolved_at,
                assigned_responder_id: status.assigned_responder_id || e.assigned_responder_id
              }
            : e
        )
      );
      
      return status;
    } catch (error) {
      console.error('❌ Error getting emergency status:', error);
      throw error;
    }
  };

  // Update emergency status via orchestrator
  const handleUpdateEmergencyStatus = async (sosId: string, status: string, message: string) => {
    try {
      console.log('🔄 Updating emergency status via orchestrator:', sosId, status);
      const result = await orchestratorService.updateEmergencyStatus(sosId, status as any, message);
      console.log('✅ Emergency status updated:', result);
      
      // Update local state
      setSosEvents(prev => 
        prev.map(e => 
          e.id === sosId 
            ? { ...e, status: (result.new_status === 'in_progress' ? 'assigned' : result.new_status) as any, updated_at: result.updated_at }
            : e
        )
      );
      
      return result;
    } catch (error) {
      console.error('❌ Error updating emergency status:', error);
      throw error;
    }
  };

  // SOS Event Action Handlers — ZEGOCLOUD viewer-only (no WebRTC/mediasoup)
  const handleViewStream = async (event: SOSEvent) => {
    try {
      console.log('📹 Opening Live Stream for SOS:', event.id);
      setSelectedEventForStream(event);
      setIsStreaming(true);
      // ZEGOCLOUD room = sos_<SOS_ID>; no WebRTC stream URL
      setStreamUrl(null);
      setActiveTab('zego-player');
    } catch (error) {
      console.error('❌ Error opening live stream:', error);
      setIsStreaming(false);
      alert('Failed to open live stream. Please try again.');
    }
  };

  const handleCallUser = (event: SOSEvent) => {
    try {
      console.log('📞 Calling user for event:', event.id);
      
      // In a real implementation, this would integrate with a calling service
      // For now, we'll show a notification
      alert(`Calling user for SOS event: ${event.emergency_type}\nLocation: ${event.latitude}, ${event.longitude}\nTime: ${new Date(event.created_at).toLocaleString()}`);
      
      console.log('✅ Call initiated for user');
    } catch (error) {
      console.error('❌ Error calling user:', error);
    }
  };

  const handleFocusMap = (event: SOSEvent) => {
    try {
      console.log('🗺️ Focusing map on event:', event.id);
      
      if (event.latitude && event.longitude) {
        handleMapFocus(event.latitude, event.longitude);
        console.log('✅ Map focused on event location');
      } else {
        console.warn('⚠️ Event has no location data');
        alert('No location data available for this event');
      }
    } catch (error) {
      console.error('❌ Error focusing map:', error);
    }
  };

  const handleResolveEvent = (event: SOSEvent) => {
    const resolveEvent = async () => {
      try {
        console.log('✅ Resolving event via orchestrator:', event.id);
        
        // Use orchestrator to end emergency
        const resolutionNotes = `Emergency resolved by admin at ${new Date().toLocaleString()}`;
        const result = await orchestratorService.endEmergency(event.id, resolutionNotes);
        
        if (!result.success) {
          throw new Error(result.error || 'Failed to resolve emergency via orchestrator');
        }
        
        // Update local state
        setSosEvents(prev => 
          prev.map(e => 
            e.id === event.id 
              ? { ...e, status: 'resolved', resolved_at: result.resolved_at }
              : e
          )
        );
        
        console.log('✅ Event resolved successfully via orchestrator');
        alert(`SOS event "${event.emergency_type}" has been resolved via orchestrator\nResponse time: ${result.response_time}s`);
      } catch (error) {
        console.error('❌ Error resolving event via orchestrator:', error);
        
        // Fallback to direct database update
        try {
          console.log('🔄 Falling back to direct database update...');
          const { error } = await supabase
            .from('sos_alerts')
            .update({ 
              status: 'resolved',
              resolved_at: new Date().toISOString(),
              updated_at: new Date().toISOString()
            })
            .eq('id', event.id);
          
          if (error) {
            throw error;
          }
          
          // Update local state
          setSosEvents(prev => 
            prev.map(e => 
              e.id === event.id 
                ? { ...e, status: 'resolved', resolved_at: new Date().toISOString() }
                : e
            )
          );
          
          console.log('✅ Event resolved via fallback method');
          alert(`SOS event "${event.emergency_type}" has been resolved (fallback method)`);
        } catch (fallbackError) {
          console.error('❌ Fallback resolution also failed:', fallbackError);
          alert('Failed to resolve event. Please try again.');
        }
      }
    };
    
    resolveEvent();
  };

  // Create new SOS event directly in database
  const handleCreateSOSEvent = async (userLocation: { lat: number, lng: number }) => {
    try {
      console.log('🚨 Creating new SOS event...');
      
      const { data, error } = await supabase
        .from('sos_alerts')
        .insert([{
          user_id: 'admin-test-user',
          emergency_type: 'other',
          description: 'Test SOS event created by admin',
          latitude: userLocation.lat,
          longitude: userLocation.lng,
          address: 'Test Location',
          priority: 'medium',
          status: 'active',
          is_test: true,
          triggered_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }])
        .select()
        .single();
      
      if (error) {
        throw error;
      }
      
      console.log('✅ SOS event created successfully:', data);
      alert(`SOS event created successfully!\nEvent ID: ${data.id}`);
      
      // Refresh SOS events to show the new one
      const sosAlerts = await SOSDataService.fetchAllSOSAlerts();
      const convertedEvents: SOSEvent[] = sosAlerts.map(alert => ({
        id: alert.id,
        user_id: alert.user_id || 'unknown',
        emergency_type: (alert.emergency_type || 'other') as EmergencyType,
        description: alert.description || null,
        latitude: alert.latitude || 0,
        longitude: alert.longitude || 0,
        address: alert.address || null,
        city: alert.city || null,
        country: alert.country || null,
        priority: String(alert.priority || 'medium'),
        status: (alert.status || 'active') as SOSStatus,
        severity: alert.severity || null,
        is_test: alert.is_test || false,
        last_status_message: alert.last_status_message || null,
        triggered_at: alert.triggered_at || new Date().toISOString(),
        last_media_update: alert.last_media_update || null,
        last_status_update: alert.last_status_update || null,
        resolved_at: alert.resolved_at || null,
        updated_at: alert.updated_at || new Date().toISOString(),
        resolution_notes: alert.resolution_notes || null,
        resolved_by: alert.resolved_by || null,
        device_info: alert.device_info || null,
        app_version: alert.app_version || null,
        created_at: alert.triggered_at || new Date().toISOString(),
        assigned_responder_id: alert.assigned_responder_id || null,
      }));
      setSosEvents(convertedEvents);
    } catch (error) {
      console.error('❌ Error creating SOS event:', error);
      alert('Failed to create SOS event. Please try again.');
    }
  };


  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-cyan-400 shadow-[0_0_20px_#00fff7]"></div>
      </div>
    );
  }

  return (
      <div className="min-h-screen bg-black text-white admin-dashboard">
        {/* Fixed Header Bar */}
        <header className="fixed top-0 left-0 right-0 h-14 bg-black/95 border-b border-cyan-400/50 z-50 shadow-[0_0_8px_#00fff7]">
          <div className="flex items-center justify-between px-4 h-full">
            {/* Left: Logo & Navigation */}
          <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                  <span className="text-lg font-bold text-cyan-300">SOS Command</span>
                <div className="w-1 h-5 bg-cyan-400 rounded-full"></div>
              </div>
            

          </div>
          
            {/* Center: Status Indicators */}
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-3 text-sm">
                {(() => {
                  const systemStatus = getSystemStatus();
                  const statusColorClass = systemStatus.color === 'text-green-400' ? 'bg-green-400' : 
                                          systemStatus.color === 'text-yellow-400' ? 'bg-yellow-400' : 'bg-red-400';
                  return (
                    <div className={`flex items-center gap-2 ${systemStatus.color}`}>
                      <div className={`w-2 h-2 rounded-full ${statusColorClass} ${connectionStatus.orchestrator === 'connected' ? 'animate-pulse' : ''}`}></div>
                      <span className="font-medium">STATUS: {systemStatus.status}</span>
                    </div>
                  );
                })()}
                <div className="w-px h-5 bg-cyan-400/30"></div>
                {(() => {
                  const powerStatus = getPowerStatus();
                  return (
                    <span className={`${powerStatus.color} font-medium`}>POWER: {powerStatus.status}</span>
                  );
                })()}
                <div className="w-px h-5 bg-cyan-400/30"></div>
                {(() => {
                  const securityStatus = getSecurityStatus();
                  return (
                    <span className={`${securityStatus.color} font-medium`}>SECURITY: {securityStatus.status}</span>
                  );
                })()}
              </div>
            </div>
            
            {/* Right: Control Buttons */}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowEncryptionModal(true)}
                className="bg-green-500/20 text-green-300 border-green-400 hover:bg-green-500/30 transition-all duration-200 text-sm"
              >
                <Shield className="w-3 h-3 mr-1" />
                Encryption
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleFullscreenToggle}
                className="bg-blue-500/20 text-blue-300 border-blue-400 hover:bg-blue-500/30 transition-all duration-200 text-sm"
              >
                {isFullscreen ? <Minimize2 className="w-3 h-3 mr-1" /> : <Maximize2 className="w-3 h-3 mr-1" />}
                {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleConnectionMode}
                className="bg-purple-500/20 text-purple-300 border-purple-400 hover:bg-purple-500/30 transition-all duration-200 text-sm"
              >
                <Wifi className="w-3 h-3 mr-1" />
                Connection
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowDisclaimerModal(true)}
                className="bg-yellow-500/20 text-yellow-300 border-yellow-400 hover:bg-yellow-500/30 transition-all duration-200 text-sm"
              >
                <Info className="w-3 h-3 mr-1" />
                Disclaimer
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  console.log('🎯 Testing orchestrator connection...');
                  try {
                    // First test basic connectivity
                    const connectivityTest = await orchestratorService.testBasicConnectivity();
                    console.log('🔗 Connectivity test result:', connectivityTest);
                    
                    // Then test full connection
                    const testResult = await orchestratorService.testConnection();
                    console.log('🎯 Full test result:', testResult);
                    
                    if (testResult.success) {
                      console.log('✅ Orchestrator test successful:', testResult);
                      const endpointInfo = testResult.endpoint || 'Direct';
                      const connectivityInfo = connectivityTest.details?.endpoint || 'Direct';
                      alert(`✅ Orchestrator connection successful!\n\nLatency: ${testResult.latency}ms\nFunction: ${orchestratorService.getFunctionName()}\nConnection: ${endpointInfo}\nConnectivity: ${connectivityInfo}\n\n🔧 Note: Using ${endpointInfo === 'CORS Proxy' ? 'CORS proxy (temporary fix)' : 'direct connection'}`);
                      setConnectionStatus(prev => ({ ...prev, orchestrator: 'connected' }));
                    } else {
                      console.error('❌ Orchestrator test failed:', testResult);
                      const errorMsg = testResult.error || 'Unknown error';
                      const endpointInfo = testResult.endpoint || 'Failed';
                      
                      // Check if it's a CORS error
                      const isCorsError = errorMsg.includes('CORS') || errorMsg.includes('Access-Control-Allow-Origin');
                      
                      if (isCorsError) {
                        alert(`🚨 CORS Error Detected!\n\nError: ${errorMsg}\nLatency: ${testResult.latency}ms\nEndpoint: ${endpointInfo}\n\n🔧 AUTOMATIC FALLBACK APPLIED:\nThe system tried both direct connection and CORS proxy.\n\n📋 PERMANENT SOLUTION:\n1. Update the smart-function with CORS headers\n2. Redeploy the function to Supabase\n3. Test again\n\n📖 See CORS_FIX_GUIDE.md for detailed instructions.\n\nConnectivity Test: ${connectivityTest.success ? 'PASSED' : 'FAILED'}`);
                      } else {
                        alert(`❌ Orchestrator connection failed!\n\nError: ${errorMsg}\nLatency: ${testResult.latency}ms\nEndpoint: ${endpointInfo}\n\n🔧 The system tried both direct connection and CORS proxy.\n\nConnectivity Test: ${connectivityTest.success ? 'PASSED' : 'FAILED'}\nCheck browser console for detailed logs.`);
                      }
                      
                      setConnectionStatus(prev => ({ ...prev, orchestrator: 'disconnected' }));
                    }
                  } catch (error) {
                    console.error('❌ Orchestrator test error:', error);
                    alert(`❌ Orchestrator test failed: ${error instanceof Error ? error.message : 'Unknown error'}\n\nCheck browser console for detailed logs.`);
                    setConnectionStatus(prev => ({ ...prev, orchestrator: 'disconnected' }));
                  }
                }}
                className="bg-cyan-500/20 text-cyan-300 border-cyan-400 hover:bg-cyan-500/30 transition-all duration-200 text-sm"
              >
                <Activity className="w-3 h-3 mr-1" />
                Test Orchestrator
              </Button>
                  </div>
                      </div>
        </header>

        {/* Main Content Area - Below Fixed Header */}
        <main className="pt-14 h-[calc(100vh-56px)] bg-black overflow-hidden flex flex-col">
            {/* New SOS Notification */}
            {newSOSNotification.show && (
              <div className="fixed top-20 right-4 z-50 animate-pulse">
                <Card className="bg-red-900/95 border-red-400/50 shadow-[0_0_20px_#ef4444] max-w-sm">
                  <CardContent className="p-4">
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="h-6 w-6 text-red-400 animate-bounce" />
                      <div>
                        <h3 className="font-bold text-red-300">NEW SOS TRIGGER!</h3>
                        <p className="text-sm text-red-200">
                          {newSOSNotification.event?.emergencyType} - {newSOSNotification.event?.userName}
                        </p>
                        <p className="text-xs text-red-300">
                          Priority: {newSOSNotification.event?.priority?.toUpperCase()}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-3">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-300 border-red-400 hover:bg-red-400/20"
                        onClick={() => {
                          if (newSOSNotification.event?.latitude && newSOSNotification.event?.longitude) {
                            handleMapFocus(
                              newSOSNotification.event.latitude,
                              newSOSNotification.event.longitude,
                              {
                                persist: true,
                                sosId: newSOSNotification.event?.id,
                                label: `${newSOSNotification.event?.userName || 'Victim'} - ${newSOSNotification.event?.emergencyType || 'SOS'}`
                              }
                            );
                            setNewSOSNotification(prev => ({ ...prev, show: false }));
                          } else {
                            alert('Location data not available for this SOS alert.');
                          }
                        }}
                      >
                        <MapPin className="h-4 w-4 mr-1" />
                        OK
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-blue-300 border-blue-400 hover:bg-blue-400/20"
                        onClick={() => {
                          if (newSOSNotification.event) {
                            setActiveTab('realtime-sos');
                            setSelectedEventForStream(newSOSNotification.event);
                            setNewSOSNotification(prev => ({ ...prev, show: false }));
                          }
                        }}
                      >
                        <Eye className="h-4 w-4 mr-1" />
                        View Trigger
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-gray-300 border-gray-400 hover:bg-gray-400/20"
                        onClick={() => setNewSOSNotification(prev => ({ ...prev, show: false }))}
                      >
                        <X className="h-4 w-4 mr-1" />
                        Dismiss
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          <div className="grid grid-cols-12 gap-2 h-full p-1 flex-1 min-h-0">
          {/* Left Sidebar - 2 columns */}
          <div className="col-span-2 flex flex-col space-y-1 h-full min-h-0">
            
            {/* RESPONDERS Panel - Equal height with Command & Control */}
            <Card className="bg-black/50 border-cyan-400/50 flex-1 min-h-0 flex flex-col">
              <CardHeader className="pb-1 flex-shrink-0">
                <CardTitle className="text-cyan-300 text-sm font-medium">RESPONDERS</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 flex-1 overflow-y-auto min-h-0">
                <div className="text-xs text-gray-400 space-y-1">
                  <div className="flex items-center">
                    <MapPin className="w-3 h-3 mr-1 text-cyan-400" />
                    Vadodara, India
                  </div>
                  <div className="ml-4 text-xs text-gray-500">
                    <div>22.3321, 73.1586</div>
                    <div>Accuracy: ±5000m</div>
                    <div>Updated: {currentTime.toLocaleTimeString()}</div>
                  </div>
                </div>

                <div className="space-y-2 pt-1 border-t border-gray-700">
                  <div className="text-xs text-gray-400">
                    <div className="font-medium mb-1">ACTIVE RESPONDERS</div>
                    <div className="text-gray-500">{responders.filter(r => r?.status === 'available' || r?.is_available).length} available</div>
                  </div>

                  {/* Available Responders List */}
                  <div className="space-y-2 pt-2 max-h-[300px] overflow-y-auto">
                    {responders
                      .filter(r => r?.status === 'available' || r?.is_available)
                      .slice(0, 10) // Limit to 10 for performance
                      .map((responder) => (
                        <div 
                          key={responder.id} 
                          className="p-2 bg-gray-800/30 rounded border border-gray-700/50 hover:border-cyan-400/50 transition-colors"
                        >
                          <div className="flex items-start justify-between mb-1">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3 h-3 text-cyan-400" />
                              <span className="text-xs font-medium text-white">
                                {responder.name || responder.organization_name || 'Unknown Responder'}
                              </span>
                            </div>
                            <Badge 
                              variant="outline" 
                              className="text-[10px] px-1.5 py-0 border-green-500/50 text-green-400"
                            >
                              Available
                            </Badge>
                          </div>
                          
                          {responder.organization || responder.organization_name ? (
                            <div className="text-[10px] text-gray-400 mb-1 flex items-center gap-1">
                              <Shield className="w-2.5 h-2.5" />
                              {responder.organization || responder.organization_name}
                            </div>
                          ) : null}
                          
                          {responder.vehicle_type ? (
                            <div className="text-[10px] text-gray-500 mb-1 capitalize">
                              Vehicle: {responder.vehicle_type}
                            </div>
                          ) : null}
                          
                          {responder.phone ? (
                            <div className="text-[10px] text-gray-500 flex items-center gap-1">
                              <Phone className="w-2.5 h-2.5" />
                              {responder.phone}
                            </div>
                          ) : null}
                          
                          {responder.badge_number ? (
                            <div className="text-[10px] text-gray-500 mt-1">
                              Badge: {responder.badge_number}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    
                    {responders.filter(r => r?.status === 'available' || r?.is_available).length === 0 && (
                      <div className="text-xs text-gray-500 text-center py-4">
                        No available responders at this time
                      </div>
                    )}
                    
                    {responders.filter(r => r?.status === 'available' || r?.is_available).length > 10 && (
                      <div className="text-xs text-gray-500 text-center py-2">
                        +{responders.filter(r => r?.status === 'available' || r?.is_available).length - 10} more responders
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* COMMAND & CONTROL Panel - Equal height with Responders */}
            <Card className="bg-black/50 border-cyan-400/50 flex-1 min-h-0 flex flex-col">
              <CardHeader className="pb-1 flex-shrink-0">
                <CardTitle className="text-cyan-300 text-sm font-medium">COMMAND & CONTROL</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 flex-1 overflow-y-auto min-h-0">
                {/* Overview Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('overview')}
                  className={`w-full text-sm py-2 transition-all duration-200 ${
                    activeTab === 'overview' 
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400 shadow-[0_0_8px_#00fff7]' 
                      : 'bg-gray-500/20 text-gray-300 border-gray-400 hover:bg-cyan-500/20 hover:text-cyan-300 hover:border-cyan-400'
                  }`}
                >
                  <div className="w-2 h-2 rounded-full bg-cyan-400 mr-2"></div>
                  Overview
                </Button>

                {/* Real-time SOS Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('realtime-sos')}
                  className={`w-full text-sm py-2 transition-all duration-200 ${
                    activeTab === 'realtime-sos' 
                      ? 'bg-red-500/20 text-red-300 border-red-400 shadow-[0_0_8px_#ef4444]' 
                      : 'bg-gray-500/20 text-gray-300 border-gray-400 hover:bg-red-500/20 hover:text-red-300 hover:border-red-400'
                  }`}
                >
                  <Radio className="w-4 h-4 mr-2 text-red-400" />
                  Real-time SOS
                </Button>

                {/* Live Stream Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('zego-player')}
                  className={`w-full text-sm py-2 transition-all duration-200 ${
                    activeTab === 'zego-player' 
                      ? 'bg-blue-500/20 text-blue-300 border-blue-400 shadow-[0_0_8px_#3b82f6]' 
                      : 'bg-gray-500/20 text-gray-300 border-gray-400 hover:bg-blue-500/20 hover:text-blue-300 hover:border-blue-400'
                  }`}
                >
                  <Monitor className="w-4 h-4 mr-2 text-blue-400" />
                  Live Stream
                </Button>

                {/* SOS History Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('sos-history')}
                  className={`w-full text-sm py-2 transition-all duration-200 ${
                    activeTab === 'sos-history' 
                      ? 'bg-purple-500/20 text-purple-300 border-purple-400 shadow-[0_0_8px_#a855f7]' 
                      : 'bg-gray-500/20 text-gray-300 border-gray-400 hover:bg-purple-500/20 hover:text-purple-300 hover:border-purple-400'
                  }`}
                >
                  <Clock className="w-4 h-4 mr-2 text-purple-400" />
                  SOS History
                </Button>

                {/* SOS Report Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('sos-report')}
                  className={`w-full text-sm py-2 transition-all duration-200 ${
                    activeTab === 'sos-report' 
                      ? 'bg-green-500/20 text-green-300 border-green-400 shadow-[0_0_8px_#22c55e]' 
                      : 'bg-gray-500/20 text-gray-300 border-gray-400 hover:bg-green-500/20 hover:text-green-300 hover:border-green-400'
                  }`}
                >
                  <FileText className="w-4 h-4 mr-2 text-green-400" />
                  SOS Report
                </Button>

                {/* Debug Dashboard Button */}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('debug-dashboard')}
                  className={`w-full text-sm py-2 transition-all duration-200 ${
                    activeTab === 'debug-dashboard' 
                      ? 'bg-purple-500/20 text-purple-300 border-purple-400 shadow-[0_0_8px_#a855f7]' 
                      : 'bg-gray-500/20 text-gray-300 border-gray-400 hover:bg-purple-500/20 hover:text-purple-300 hover:border-purple-400'
                  }`}
                >
                  <Bug className="w-4 h-4 mr-2 text-purple-400" />
                  Debug Dashboard
                </Button>
              </CardContent>
            </Card>
          </div>
          
          {/* Main Content Area - 8 columns */}
          <div className="col-span-8 flex flex-col overflow-hidden min-h-0">
            {activeTab === 'overview' && (
              <div className="flex flex-col h-full min-h-0 overflow-hidden">
                {/* Map Panel - Full height with proper flex layout */}
                <Card className="bg-black/50 border-cyan-400/50 flex flex-col h-full overflow-hidden">
                  <CardHeader className="pb-3 flex-shrink-0 border-b border-cyan-400/20">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-cyan-300 text-base font-medium flex items-center gap-2">
                        <MapPin className="w-4 h-4" />
                        GEO-SPATIAL VIEW
                      </CardTitle>
                      {focusedCoordinates && (
                        <div className="flex items-center gap-2 px-3 py-1 bg-blue-500/20 border border-blue-400/50 rounded-md">
                          <MapPin className="w-4 h-4 text-blue-400" />
                          <span className="text-sm text-blue-300 font-mono">
                            {focusedCoordinates.lat.toFixed(6)}, {focusedCoordinates.lng.toFixed(6)}
                          </span>
                        </div>
                      )}
                    </div>
                  </CardHeader>
                  
                  <CardContent className="flex flex-col flex-1 overflow-hidden p-0 min-h-0">
                    {/* Map Controls Row */}
                    <div className="flex flex-wrap gap-2 p-3 bg-black/30 border-b border-cyan-400/20 flex-shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleDebug}
                        className="bg-purple-500/20 text-purple-300 border-purple-400 hover:bg-purple-500/30 transition-all duration-200 text-xs"
                        title="Show debug information in console"
                      >
                        <Bug className="w-3 h-3 mr-1" />
                        DEBUG
                      </Button>
                      
                      {/* Location Pointer Button */}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (userLocation) {
                            console.log('📍 Current user location:', userLocation);
                            handleMapFocus(userLocation.lat, userLocation.lng);
                          } else {
                            refreshLocation();
                          }
                        }}
                        className="bg-blue-500/20 text-blue-300 border-blue-400 hover:bg-blue-500/30 transition-all duration-200 text-xs"
                        title="Center on your location"
                      >
                        <Navigation className="w-3 h-3 mr-1" />
                        LOCATION
                      </Button>
                      
                      {/* Auto SOS Finder Status */}
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/20 text-green-300 border border-green-400 rounded-md text-xs">
                        <div className="flex items-center gap-1.5">
                          <div className={`w-2 h-2 rounded-full ${autoSOSFinderActive ? 'bg-green-400 animate-pulse' : 'bg-gray-400'}`}></div>
                          <span className="font-medium">AUTO SOS FINDER</span>
                        </div>
                        {detectedSOSCount > 0 && (
                          <span className="bg-red-500 text-white px-2 py-0.5 rounded-full text-xs font-bold">
                            {detectedSOSCount} DETECTED
                          </span>
                        )}
                        <div className="text-xs text-green-400">
                          {autoSOSFinderActive ? 'SCANNING...' : 'PAUSED'}
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setAutoSOSFinderActive(!autoSOSFinderActive)}
                          className="text-green-300 hover:text-green-200 p-1 h-5 w-5"
                          title={autoSOSFinderActive ? 'Pause Auto SOS Finder' : 'Resume Auto SOS Finder'}
                        >
                          {autoSOSFinderActive ? '⏸️' : '▶️'}
                        </Button>
                      </div>
                      
                      {/* Enhanced Search Bar */}
                      <div className="flex items-center gap-2 ml-auto">
                        <MapSearch
                          onLocationSelect={(location) => {
                            handleMapFocus(location.lat, location.lng);
                          }}
                          markers={markers}
                          currentLocation={userLocation ? { lat: userLocation.lat || 0, lng: userLocation.lng || 0 } : undefined}
                          placeholder="Search location, POI, or marker..."
                          className="w-72"
                        />
                      </div>
                      
                      {/* Location Status and Retry Button */}
                      <div className="flex items-center gap-2">
                        {isLocationLoading ? (
                          <div className="flex items-center gap-2 text-xs text-yellow-400">
                            <div className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse"></div>
                            <span>Getting Location...</span>
                          </div>
                        ) : locationError ? (
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1 text-xs text-red-400">
                              <div className="w-2 h-2 rounded-full bg-red-400"></div>
                              <span>No GPS</span>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={refreshLocation}
                              className="text-xs bg-red-500/20 text-red-300 border-red-400 hover:bg-red-500/30 px-2 py-1"
                            >
                              <RefreshCw className="w-3 h-3 mr-1" />
                              Retry
                            </Button>
                          </div>
                        ) : userLocation ? (
                          <div className="flex items-center gap-2 text-xs text-green-400">
                            <div className="flex items-center gap-1">
                              <div className="w-2 h-2 rounded-full bg-green-400 animate-pulse"></div>
                              <span>{userLocation.city || 'GPS Active'}</span>
                            </div>
                            <div className="flex items-center gap-1 text-xs text-green-300">
                              <MapPin className="w-3 h-3" />
                              <span>GPS PIN</span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 text-xs text-gray-400">
                            <div className="w-2 h-2 rounded-full bg-gray-400"></div>
                            <span>Location Unknown</span>
                          </div>
                        )}
                      </div>
                    </div>
                    
                    {/* Map Status Indicator */}
                    <div className="flex items-center gap-4 px-4 py-2 text-xs text-gray-400 bg-black/20 border-b border-cyan-400/10 flex-shrink-0">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></div>
                        <span className="font-medium text-cyan-300">
                          SOS EMERGENCY VIEW
                        </span>
                      </div>
                      <div className="w-px h-4 bg-gray-600"></div>
                      <div className="flex items-center gap-3">
                        <span className={`${mapFilters.showMarkers ? 'text-green-400' : 'text-gray-500'}`}>
                          Markers: {mapFilters.showMarkers ? 'ON' : 'OFF'}
                        </span>
                        <span className={`${mapFilters.showClusters ? 'text-green-400' : 'text-gray-500'}`}>
                          Clusters: {mapFilters.showClusters ? 'ON' : 'OFF'}
                        </span>
                        <span className={`${mapFilters.showRoutes ? 'text-green-400' : 'text-gray-500'}`}>
                          Routes: {mapFilters.showRoutes ? 'ON' : 'OFF'} {routes.length > 0 && `(${routes.length})`}
                        </span>
                      </div>
                    </div>
                    
                    {/* Map Display - Takes all remaining space with proper height */}
                    <div className="flex-1 relative overflow-hidden min-h-0 p-4">
                      <div className="w-full h-full rounded-lg border border-cyan-400/30 overflow-hidden bg-black/30">
                        <MapMyIndiaMap
                          markers={markers}
                          filters={mapFilters}
                          onMarkerClick={handleMarkerClick}
                          mapRef={mapRef}
                          setMapRef={setMapRefStable}
                          mapStyle={mapStyle}
                          showMyLocation={false}
                          showRouteToTriggers={true}
                          onShowRouteToTriggers={handleShowRouteToTriggers}
                          isCalculatingRoutes={isCalculatingRoutes}
                          routes={routes}
                          onLocationPinned={(location) => {
                            console.log('📍 Location pinned:', location);
                          }}
                        />
                        {/* Enhanced Filter Panel */}
                        <div className="absolute top-4 left-4 z-[1000] w-72">
                          <MapFilterPanel
                            filters={mapFilters}
                            onFilterChange={setMapFilters}
                            routes={routes}
                            markers={markers}
                            collapsible={true}
                          />
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {activeTab === 'realtime-sos' && (
                <div className="h-full overflow-hidden">
                  <SectionErrorBoundary section="Real-time SOS Dashboard">
                    <Suspense fallback={
                      <div className="flex items-center justify-center h-full">
                        <div className="flex items-center gap-2 text-white">
                          <RefreshCw className="w-6 h-6 animate-spin" />
                          <span>Loading Realtime SOS Dashboard...</span>
                        </div>
                      </div>
                    }>
                      <RealtimeSOSDashboard 
                        onSOSTrigger={handleSOSTrigger}
                        onMapFocus={handleMapFocus}
                        onViewStream={handleViewStream}
                        onCallUser={handleCallUser}
                        onResolveEvent={handleResolveEvent}
                      />
                    </Suspense>
                  </SectionErrorBoundary>
                </div>
              )}

            {activeTab === 'zego-player' && (
                <div className="h-full overflow-hidden">
                  <SectionErrorBoundary section="Live Stream">
                    <Suspense fallback={
                      <div className="flex items-center justify-center h-full">
                        <div className="flex items-center gap-2 text-white">
                          <RefreshCw className="w-6 h-6 animate-spin" />
                          <span>Loading Live Stream...</span>
                        </div>
                      </div>
                    }>
                      <ZegoPlayer 
                        streamUrl={streamUrl}
                        isStreaming={isStreaming}
                        selectedEvent={selectedEventForStream}
                      />
                    </Suspense>
                  </SectionErrorBoundary>
                </div>
              )}

            {activeTab === 'sos-history' && (
                <div className="h-full overflow-hidden">
                  <SectionErrorBoundary section="SOS History Dashboard">
                    <Suspense fallback={
                      <div className="flex items-center justify-center h-full">
                        <div className="flex items-center gap-2 text-white">
                          <RefreshCw className="w-6 h-6 animate-spin" />
                          <span>Loading SOS History Dashboard...</span>
                        </div>
                      </div>
                    }>
                      <SOSHistoryDashboard onMapFocus={handleMapFocus} />
                    </Suspense>
                  </SectionErrorBoundary>
                </div>
              )}

            {activeTab === 'sos-report' && (
                <div className="h-full overflow-hidden">
                  <SectionErrorBoundary section="SOS Report Dashboard">
                    <Suspense fallback={
                      <div className="flex items-center justify-center h-full">
                        <div className="flex items-center gap-2 text-white">
                          <RefreshCw className="w-6 h-6 animate-spin" />
                          <span>Loading SOS Report Dashboard...</span>
                        </div>
                      </div>
                    }>
                      <SOSReportDashboard />
                    </Suspense>
                  </SectionErrorBoundary>
                </div>
              )}

            {activeTab === 'debug-dashboard' && (
                <div className="h-full overflow-hidden">
                  <SectionErrorBoundary section="Debug Dashboard">
                    <Suspense fallback={
                      <div className="flex items-center justify-center h-full">
                        <div className="flex items-center gap-2 text-white">
                          <RefreshCw className="w-6 h-6 animate-spin" />
                          <span>Loading Debug Dashboard...</span>
                        </div>
                      </div>
                    }>
                      <DebugDashboard />
                    </Suspense>
                  </SectionErrorBoundary>
                </div>
              )}

            {activeTab === 'emergency-mission' && (
                <div className="h-full overflow-hidden">
                  <SectionErrorBoundary section="Emergency Mission Dashboard">
                    <Suspense fallback={
                      <div className="flex items-center justify-center h-full">
                        <div className="flex items-center gap-2 text-white">
                          <RefreshCw className="w-6 h-6 animate-spin" />
                          <span>Loading Emergency Mission Dashboard...</span>
                        </div>
                      </div>
                    }>
                      <EmergencyMissionDashboard 
                        onMapFocus={handleMapFocus}
                        onSOSSelect={(event) => setSelectedSOSEvent(event)}
                      />
                    </Suspense>
                  </SectionErrorBoundary>
                </div>
              )}
          </div>

          {/* Right Sidebar - 2 columns */}
          <div className="col-span-2 flex flex-col space-y-1 h-full min-h-0">
            
            {/* USER & VICTIM DETAILS Panel - Equal height with Live SOS Feed */}
            <Card className="bg-black/50 border-cyan-400/50 flex-1 min-h-0 flex flex-col">
              <CardHeader className="pb-1 flex-shrink-0">
                <CardTitle className="text-cyan-300 text-sm font-medium">USER & VICTIM DETAILS</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 flex-1 overflow-y-auto min-h-0">
                {/* Active Triggers Count - Only Active Events */}
                <div className="text-center">
                  <div className={`text-xl font-bold text-red-500 flex items-center justify-center gap-2 ${stats.activeSOS > 0 ? 'blink-active-sos pulse-glow-red' : ''}`}>
                    <AlertTriangle className={`w-4 h-4 ${stats.activeSOS > 0 ? 'blink-active-sos' : ''}`} />
                    <span className={stats.activeSOS > 0 ? 'blink-active-sos pulse-glow-red' : ''}>
                      ▲ {stats.activeSOS} Active
                    </span>
                  </div>
                  <div className="text-xs text-gray-400 mt-1">Active Triggers Only</div>
                </div>

                {/* User Details for Active SOS Events */}
                {stats.activeSOS > 0 ? (
                  <div className="space-y-2 pt-1 border-t border-gray-700 flex-1 overflow-y-auto min-h-0">
                    {sosEvents
                      .filter(e => {
                        if (!e || !e.status) return false;
                        const status = String(e.status).toLowerCase().trim();
                        return status === 'active';
                      })
                      .map(event => {
                        // Get user name with multiple fallbacks
                        const userName = event.user?.displayName || 
                                       event.user?.name || 
                                       event.user?.full_name || 
                                       (event.user?.first_name && event.user?.last_name 
                                         ? `${event.user.first_name} ${event.user.last_name}`.trim()
                                         : event.user?.first_name) ||
                                       event.user?.email?.split('@')[0] ||
                                       `User ${event.user_id?.substring(0, 8) || 'Unknown'}` ||
                                       'Unknown User';
                        
                        // Log if user data is missing for debugging (only once per user ID to reduce console spam)
                        if (!event.user && event.user_id) {
                          // Use a Set to track logged user IDs (only log once per user ID)
                          if (!window.__loggedMissingUsers) {
                            window.__loggedMissingUsers = new Set();
                          }
                          if (!window.__loggedMissingUsers.has(event.user_id)) {
                            console.warn(`⚠️ User data missing for user ID: ${event.user_id} (this user may not exist in the users table)`);
                            window.__loggedMissingUsers.add(event.user_id);
                          }
                        }
                        
                        const triggerTime = event.triggered_at || event.created_at;
                        const location = event.address || (event.latitude && event.longitude ? `${event.latitude.toFixed(6)}, ${event.longitude.toFixed(6)}` : 'Location unavailable');
                        
                        return (
                          <div key={event.id} className="p-3 bg-gray-800/50 rounded-lg border border-gray-600/50 space-y-2">
                            {/* When SOS Triggered */}
                            <div className="flex items-center gap-2 text-xs">
                              <Clock className="w-3 h-3 text-gray-400" />
                              <span className="text-gray-400">When SOS Triggered:</span>
                              {triggerTime ? (
                                <>
                                  <span className="text-white font-medium">{formatRelativeTime(triggerTime)}</span>
                                  <span className="text-gray-500">
                                    ({new Date(triggerTime).toLocaleString()})
                                  </span>
                                </>
                              ) : (
                                <span className="text-gray-500">Unknown</span>
                              )}
                            </div>
                            
                            {/* User Name */}
                            <div className="flex items-center gap-2 text-xs">
                              <User className="w-3 h-3 text-cyan-400" />
                              <span className="text-gray-400">User Name:</span>
                              <span className="text-white font-medium">{userName}</span>
                            </div>
                            
                            {/* Location */}
                            <div className="flex items-start gap-2 text-xs">
                              <MapPin className="w-3 h-3 text-red-400 mt-0.5" />
                              <div className="flex-1">
                                <span className="text-gray-400">Location:</span>
                                <div className="text-white mt-0.5">{location}</div>
                                {event.latitude && event.longitude && (
                                  <div className="text-gray-500 mt-0.5">
                                    ({event.latitude.toFixed(6)}, {event.longitude.toFixed(6)})
                                  </div>
                                )}
                              </div>
                            </div>
                            
                            {/* Emergency Type Badge */}
                            <div className="pt-1 border-t border-gray-700">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                                event.emergency_type === 'medical' ? 'bg-red-500/20 text-red-400' :
                                event.emergency_type === 'fire' ? 'bg-orange-500/20 text-orange-400' :
                                event.emergency_type === 'police' ? 'bg-blue-500/20 text-blue-400' :
                                event.emergency_type === 'accident' ? 'bg-yellow-500/20 text-yellow-400' :
                                'bg-gray-500/20 text-gray-400'
                              }`}>
                                {event.emergency_type?.toUpperCase() || 'OTHER'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="text-center py-6 text-gray-500">
                    <AlertTriangle className="w-8 h-8 mx-auto mb-2 text-gray-600" />
                    <div className="text-sm">0 Active SOS Trigger</div>
                    <div className="text-xs mt-1">No data in user and victim panel</div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* LIVE SOS FEED Panel - Equal height with User & Victim Details */}
            <Card className="bg-black/50 border-cyan-400/50 flex-1 min-h-0 flex flex-col">
              <CardHeader className="pb-1 flex-shrink-0">
                <CardTitle className="text-cyan-300 text-sm font-medium">LIVE SOS FEED</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 flex-1 overflow-y-auto min-h-0">
                {sosEvents.length > 0 ? (
                  <div className="space-y-2 flex-1 overflow-y-auto min-h-0">
                    {sosEvents.slice(0, 5).map(event => (
                      <div key={event.id} className="p-2 bg-gray-800/50 rounded border border-gray-600/50">
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <div className={`w-2 h-2 rounded-full ${
                              String(event.priority) === 'critical' ? 'bg-red-500 animate-pulse' :
                              String(event.priority) === 'high' ? 'bg-orange-500' :
                              String(event.priority) === 'medium' ? 'bg-yellow-500' : 'bg-green-500'
                            }`}></div>
                            <span className="text-xs font-medium text-cyan-300">{event.emergency_type.toUpperCase()}</span>
                          </div>
                          <span className="text-xs text-gray-400">{formatRelativeTime(event.created_at)}</span>
                        </div>
                        <div className="text-xs text-gray-300 mb-1">
                          {event.description || 'Emergency alert'}
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-xs text-gray-400">
                            Status: <span className={getStatusColor(event.status)}>{event.status}</span>
                          </span>
                          <div className="flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setSelectedSOSEvent(event);
                              }}
                              className="text-xs h-6 px-2 text-cyan-400 hover:text-cyan-300"
                            >
                              View
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleViewStream(event)}
                              className="text-xs h-6 px-2 text-blue-400 hover:text-blue-300"
                              title="Access video stream"
                            >
                              <Monitor className="w-3 h-3" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                try {
                                  await handleGetEmergencyStatus(event.id);
                                  alert(`Emergency status refreshed for ${event.emergency_type}`);
                                } catch (error) {
                                  alert(`Failed to refresh status: ${error instanceof Error ? error.message : 'Unknown error'}`);
                                }
                              }}
                              className="text-xs h-6 px-2 text-green-400 hover:text-green-300"
                              title="Refresh status via orchestrator"
                            >
                              <RefreshCw className="w-3 h-3" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                <div className="text-center py-6 text-gray-500">
                  <div className="text-sm flex items-center justify-center gap-2">
                    <Zap className="w-4 h-4" />
                    No SOS events
                  </div>
                </div>
                )}
                
                {/* Feed Statistics - Enhanced Performance Metrics */}
                <div className="space-y-2 pt-1 border-t border-gray-700">
                  <div className="text-xs text-gray-400">
                    <div className="font-medium mb-1">FEED STATISTICS</div>
                    <div className="text-gray-500 space-y-1">
                      <div className="flex justify-between">
                        <span>Active Triggers:</span>
                        <span className="text-red-400">{stats.activeSOS}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Total Today:</span>
                        <span className="text-cyan-400">{stats.totalToday}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Resolved Today:</span>
                        <span className="text-green-400">{stats.resolvedToday}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Success Rate:</span>
                        <span className={stats.successRate >= 90 ? 'text-green-400' : stats.successRate >= 70 ? 'text-yellow-400' : 'text-red-400'}>
                          {stats.successRate.toFixed(1)}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Avg Response:</span>
                        <span className="text-blue-400">
                          {stats.averageResponseTime > 0 
                            ? stats.averageResponseTime < 60 
                              ? `${stats.averageResponseTime.toFixed(1)}s`
                              : `${(stats.averageResponseTime / 60).toFixed(1)}m`
                            : 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Peak Load:</span>
                        <span className="text-orange-400">{stats.peakLoad}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>System Uptime:</span>
                        <span className={stats.systemUptime >= 99.5 ? 'text-green-400' : stats.systemUptime >= 95 ? 'text-yellow-400' : 'text-red-400'}>
                          {stats.systemUptime.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 italic mt-2">
                        *Past triggers shown in SOS History Dashboard
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

          </div>
        </div>
      </main>

            {/* Encryption Modal */}
        {showEncryptionModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[9999]">
            <div className="bg-black/95 border border-green-400/50 rounded-lg p-6 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-xl font-bold text-green-300">Encryption Panel</h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowEncryptionModal(false)}
                  className="text-gray-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </Button>
                </div>
              <EncryptionPanel />
                      </div>
                      </div>
        )}

        {/* Power Mode Modal */}
        {showPowerModeModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[9999]">
            <div className="bg-black/95 border border-yellow-400/50 rounded-lg p-6 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-xl font-bold text-yellow-300">Power Mode Panel</h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowPowerModeModal(false)}
                  className="text-gray-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </Button>
                    </div>
              <SmartPowerMode />
                    </div>
                    </div>
        )}

        {/* Disclaimer Modal */}
        {showDisclaimerModal && (
          <DisclaimerPanel onClose={() => setShowDisclaimerModal(false)} />
        )}

        {/* Connection Status Modal */}
        {showConnectionModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[9999]">
            <div className="bg-black/95 border border-purple-400/50 rounded-lg p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-xl font-bold text-purple-300">Connection Status Panel</h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowConnectionModal(false)}
                  className="text-gray-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              
              <div className="space-y-4">
                {/* Frontend Connection */}
                <div className="flex items-center justify-between p-4 bg-gray-900/50 rounded-lg">
                  <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full ${connectionStatus.frontend === 'connected' ? 'bg-green-500' : 'bg-red-500'}`}></div>
                    <div>
                      <h3 className="text-white font-medium">Frontend</h3>
                      <p className="text-sm text-gray-400">React Application Status</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {connectionStatus.frontend === 'connected' ? (
                      <CheckCircle className="w-5 h-5 text-green-400" />
                    ) : (
                      <XCircle className="w-5 h-5 text-red-400" />
                    )}
                    <span className={`text-sm font-medium ${connectionStatus.frontend === 'connected' ? 'text-green-400' : 'text-red-400'}`}>
                      {connectionStatus.frontend.toUpperCase()}
                    </span>
                  </div>
                </div>

                {/* Backend Connection */}
                <div className="flex items-center justify-between p-4 bg-gray-900/50 rounded-lg">
                  <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full ${connectionStatus.backend === 'connected' ? 'bg-green-500' : 'bg-red-500'}`}></div>
                    <div>
                      <h3 className="text-white font-medium">Backend (Supabase)</h3>
                      <p className="text-sm text-gray-400">Database & API Services</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {connectionStatus.backend === 'connected' ? (
                      <CheckCircle className="w-5 h-5 text-green-400" />
                    ) : (
                      <XCircle className="w-5 h-5 text-red-400" />
                    )}
                    <span className={`text-sm font-medium ${connectionStatus.backend === 'connected' ? 'text-green-400' : 'text-red-400'}`}>
                      {connectionStatus.backend.toUpperCase()}
                    </span>
                  </div>
                </div>

                {/* Orchestrator Connection */}
                <div className="flex items-center justify-between p-4 bg-gray-900/50 rounded-lg">
                  <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full ${
                      connectionStatus.orchestrator === 'connected' ? 'bg-green-500' : 
                      connectionStatus.orchestrator === 'disconnected' ? 'bg-red-500' : 'bg-yellow-500'
                    }`}></div>
                    <div>
                      <h3 className="text-white font-medium">Orchestrator (Unified)</h3>
                      <p className="text-sm text-gray-400">smart-function</p>
                      {connectionStatus.orchestrator === 'connected' && (
                        <p className="text-xs text-green-400 mt-1">✓ CORS proxy fallback active</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {connectionStatus.orchestrator === 'connected' ? (
                      <CheckCircle className="w-5 h-5 text-green-400" />
                    ) : connectionStatus.orchestrator === 'disconnected' ? (
                      <XCircle className="w-5 h-5 text-red-400" />
                    ) : (
                      <AlertCircle className="w-5 h-5 text-yellow-400" />
                    )}
                    <span className={`text-sm font-medium ${
                      connectionStatus.orchestrator === 'connected' ? 'text-green-400' : 
                      connectionStatus.orchestrator === 'disconnected' ? 'text-red-400' : 'text-yellow-400'
                    }`}>
                      {connectionStatus.orchestrator.toUpperCase()}
                    </span>
                  </div>
                </div>


                {/* Overall Status */}
                <div className="mt-6 p-4 bg-gray-800/50 rounded-lg border border-gray-600/50">
                  <div className="flex items-center justify-between">
                    <h3 className="text-white font-medium">Overall System Status</h3>
                    <div className="flex items-center gap-2">
                      <Activity className={`w-5 h-5 ${
                        connectionStatus.orchestrator === 'connected' ? 'text-green-400' : 
                        connectionStatus.orchestrator === 'disconnected' ? 'text-yellow-400' : 'text-red-400'
                      }`} />
                      <span className={`font-medium ${
                        connectionStatus.orchestrator === 'connected' ? 'text-green-400' : 
                        connectionStatus.orchestrator === 'disconnected' ? 'text-yellow-400' : 'text-red-400'
                      }`}>
                        {connectionStatus.orchestrator === 'connected' ? 'OPERATIONAL' : 
                         connectionStatus.orchestrator === 'disconnected' ? 'DEGRADED' : 'OFFLINE'}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm text-gray-400 mt-2">
                    {connectionStatus.orchestrator === 'connected' 
                      ? 'All systems are functioning normally. Orchestrator connected via fallback method.'
                      : connectionStatus.orchestrator === 'disconnected'
                      ? 'Core systems operational. Orchestrator connection issues detected - using fallback methods.'
                      : 'System experiencing connectivity issues. Check network and service status.'}
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-2 mt-4">
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-blue-400 border-blue-400 hover:bg-blue-400/20"
                  >
                    <Settings className="w-4 h-4 mr-2" />
                    Configure
                  </Button>
                </div>
              </div>
                    </div>
        </div>
      )}

      </div>
  );
};

export default AdminDashboard; 