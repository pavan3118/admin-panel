/**
 * Debug Dashboard
 * 
 * Comprehensive debug dashboard showing:
 * - All available dashboards
 * - All features and components
 * - System status and diagnostics
 * - API configurations
 * - Service health checks
 */

import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Bug,
  CheckCircle,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Settings,
  Database,
  Activity,
  Server,
  Globe,
  Key,
  Video,
  MapPin,
  Radio,
  Clock,
  FileText,
  Monitor,
  Shield,
  BarChart3,
  Users,
  User,
  Phone,
  MessageSquare,
  Camera,
  Lock,
  Zap,
  Eye,
  Search,
  Layers,
  Navigation,
  Target,
  Info,
  HelpCircle,
  Wifi,
  WifiOff,
  TrendingUp,
  AlertCircle,
  Bell,
  Battery,
  Globe2,
  Map,
  Code,
  TestTube,
  Cpu,
  HardDrive,
  Network,
  Cloud,
  CloudOff,
} from 'lucide-react';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';
import { checkLastTriggeredStreaming, type StreamingStatus } from '@/lib/services/mediasoupStreamChecker';
import { supabase } from '@/lib/supabase';
import { RealtimeService } from '@/lib/services/realtime';
import { SOSDataService } from '@/lib/services/sosDataService';

interface DashboardInfo {
  name: string;
  description: string;
  icon: React.ReactNode;
  status: 'available' | 'unavailable' | 'unknown';
  path?: string;
  component?: string;
}

interface FeatureInfo {
  name: string;
  description: string;
  icon: React.ReactNode;
  category: string;
  status: 'available' | 'unavailable' | 'unknown';
  component?: string;
}

interface ServiceStatus {
  name: string;
  status: 'online' | 'offline' | 'error' | 'checking';
  message?: string;
  lastChecked?: Date;
}

export default function DebugDashboard() {
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [streamingStatus, setStreamingStatus] = useState<StreamingStatus | null>(null);
  const [isCheckingStream, setIsCheckingStream] = useState(false);
  const [adminId, setAdminId] = useState<string | null>(null);
  const [serviceStatuses, setServiceStatuses] = useState<ServiceStatus[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  // All available dashboards
  const dashboards: DashboardInfo[] = [
    {
      name: 'Overview',
      description: 'Main dashboard with map view and real-time data',
      icon: <Activity className="w-5 h-5" />,
      status: 'available',
      path: '/admin/dashboard',
      component: 'AdminDashboard (Overview Tab)',
    },
    {
      name: 'Real-time SOS',
      description: 'Monitor and manage active SOS events in real-time',
      icon: <Radio className="w-5 h-5" />,
      status: 'available',
      component: 'RealtimeSOSDashboard',
    },
    {
      name: 'WebRTC Player',
      description: 'View live video streams from SOS events',
      icon: <Monitor className="w-5 h-5" />,
      status: 'available',
      component: 'WebRTCPlayerDashboard',
    },
    {
      name: 'SOS History',
      description: 'View historical SOS events and analytics',
      icon: <Clock className="w-5 h-5" />,
      status: 'available',
      component: 'SOSHistoryDashboard',
    },
    {
      name: 'SOS Report',
      description: 'Generate and view detailed SOS reports',
      icon: <FileText className="w-5 h-5" />,
      status: 'available',
      component: 'SOSReportDashboard',
    },
    {
      name: 'Emergency Mission',
      description: 'Manage emergency missions and responder assignments',
      icon: <Target className="w-5 h-5" />,
      status: 'available',
      component: 'EmergencyMissionDashboard',
    },
    {
      name: 'Analytics',
      description: 'System analytics and performance metrics',
      icon: <BarChart3 className="w-5 h-5" />,
      status: 'available',
      component: 'AnalyticsDashboard',
    },
    {
      name: 'Security',
      description: 'Security dashboard and threat detection',
      icon: <Shield className="w-5 h-5" />,
      status: 'available',
      component: 'SecurityDashboard',
    },
    {
      name: 'Database Tables',
      description: 'Database tables status and diagnostics',
      icon: <Database className="w-5 h-5" />,
      status: 'available',
      component: 'DatabaseTablesStatus',
    },
    {
      name: 'System Status',
      description: 'System health and status monitoring',
      icon: <Server className="w-5 h-5" />,
      status: 'available',
      component: 'SystemStatusPanel',
    },
  ];

  // All available features
  const features: FeatureInfo[] = [
    // Map Features
    {
      name: 'MapMyIndia Map',
      description: 'Interactive map with markers, routes, and clusters',
      icon: <Map className="w-4 h-4" />,
      category: 'Map',
      status: 'available',
      component: 'MapMyIndiaMap',
    },
    {
      name: 'Map Search',
      description: 'Search locations, POIs, and markers on the map',
      icon: <Search className="w-4 h-4" />,
      category: 'Map',
      status: 'available',
      component: 'MapSearch',
    },
    {
      name: 'Map Filter Panel',
      description: 'Filter map markers and layers',
      icon: <Layers className="w-4 h-4" />,
      category: 'Map',
      status: 'available',
      component: 'MapFilterPanel',
    },
    {
      name: 'Enhanced Globe View',
      description: '3D globe view of SOS events',
      icon: <Globe2 className="w-4 h-4" />,
      category: 'Map',
      status: 'available',
      component: 'EnhancedGlobeView',
    },
    {
      name: 'Simple Globe View',
      description: 'Simplified globe view',
      icon: <Globe className="w-4 h-4" />,
      category: 'Map',
      status: 'available',
      component: 'SimpleGlobeView',
    },
    // Communication Features
    {
      name: 'Live Stream Consumer',
      description: 'Consume live video streams from MediaSoup',
      icon: <Video className="w-4 h-4" />,
      category: 'Communication',
      status: 'available',
      component: 'LiveStreamConsumer',
    },
    {
      name: 'WebRTC Player',
      description: 'WebRTC video player for live streams',
      icon: <Monitor className="w-4 h-4" />,
      category: 'Communication',
      status: 'available',
      component: 'WebRTCPlayerDashboard',
    },
    {
      name: 'MediaSoup Diagnostics',
      description: 'Diagnostics for MediaSoup streaming',
      icon: <TestTube className="w-4 h-4" />,
      category: 'Communication',
      status: 'available',
      component: 'MediaSoupDiagnostics',
    },
    {
      name: 'Stable Video',
      description: 'Stable video playback component',
      icon: <Camera className="w-4 h-4" />,
      category: 'Communication',
      status: 'available',
      component: 'StableVideo',
    },
    // Security Features
    {
      name: 'Encryption Panel',
      description: 'Manage encryption settings and keys',
      icon: <Lock className="w-4 h-4" />,
      category: 'Security',
      status: 'available',
      component: 'EncryptionPanel',
    },
    {
      name: 'Security Dashboard',
      description: 'Security monitoring and threat detection',
      icon: <Shield className="w-4 h-4" />,
      category: 'Security',
      status: 'available',
      component: 'SecurityDashboard',
    },
    {
      name: 'Admin Security Panel',
      description: 'Admin security controls',
      icon: <Shield className="w-4 h-4" />,
      category: 'Security',
      status: 'available',
      component: 'AdminSecurityPanel',
    },
    {
      name: 'Threat Detection Panel',
      description: 'Real-time threat detection',
      icon: <AlertTriangle className="w-4 h-4" />,
      category: 'Security',
      status: 'available',
      component: 'ThreatDetectionPanel',
    },
    // AI & Intelligence
    {
      name: 'AI Command Center',
      description: 'AI-powered command and control',
      icon: <Zap className="w-4 h-4" />,
      category: 'AI & Intelligence',
      status: 'available',
      component: 'AICommandCenter',
    },
    {
      name: 'AI Copilot Panel',
      description: 'AI assistant for admin operations',
      icon: <HelpCircle className="w-4 h-4" />,
      category: 'AI & Intelligence',
      status: 'available',
      component: 'AICopilotPanel',
    },
    // Power & Performance
    {
      name: 'Smart Power Mode',
      description: 'Optimize system power consumption',
      icon: <Battery className="w-4 h-4" />,
      category: 'Performance',
      status: 'available',
      component: 'SmartPowerMode',
    },
    {
      name: 'Global Ops Mode',
      description: 'Global operations mode',
      icon: <Globe className="w-4 h-4" />,
      category: 'Performance',
      status: 'available',
      component: 'GlobalOpsMode',
    },
    // Monitoring & Analytics
    {
      name: 'Live Statistics Panel',
      description: 'Real-time system statistics',
      icon: <TrendingUp className="w-4 h-4" />,
      category: 'Monitoring',
      status: 'available',
      component: 'LiveStatisticsPanel',
    },
    {
      name: 'Live Media Monitoring',
      description: 'Monitor media streams and connections',
      icon: <Eye className="w-4 h-4" />,
      category: 'Monitoring',
      status: 'available',
      component: 'LiveMediaMonitoringPanel',
    },
    {
      name: 'Live SOS Event Feed',
      description: 'Real-time feed of SOS events',
      icon: <Radio className="w-4 h-4" />,
      category: 'Monitoring',
      status: 'available',
      component: 'LiveSOSEventFeed',
    },
    // User Management
    {
      name: 'Admin Helpers Panel',
      description: 'Manage helpers and volunteers',
      icon: <Users className="w-4 h-4" />,
      category: 'User Management',
      status: 'available',
      component: 'AdminHelpersPanel',
    },
    {
      name: 'Helpers & Responders Panel',
      description: 'Combined helpers and responders management',
      icon: <Users className="w-4 h-4" />,
      category: 'User Management',
      status: 'available',
      component: 'HelpersRespondersPanel',
    },
    {
      name: 'Person Detail Panel',
      description: 'View detailed person information',
      icon: <User className="w-4 h-4" />,
      category: 'User Management',
      status: 'available',
      component: 'PersonDetailPanel',
    },
    {
      name: 'Victims Details Panel',
      description: 'View victim information',
      icon: <User className="w-4 h-4" />,
      category: 'User Management',
      status: 'available',
      component: 'VictimsDetailsPanel',
    },
    // Zones & Areas
    {
      name: 'Zone Management Panel',
      description: 'Manage emergency zones',
      icon: <MapPin className="w-4 h-4" />,
      category: 'Zones',
      status: 'available',
      component: 'ZoneManagementPanel',
    },
    {
      name: 'Emergency Zone Stats',
      description: 'Statistics for emergency zones',
      icon: <BarChart3 className="w-4 h-4" />,
      category: 'Zones',
      status: 'available',
      component: 'EmergencyZoneStatsPanel',
    },
    // Other Features
    {
      name: 'Disclaimer Panel',
      description: 'System disclaimers and terms',
      icon: <Info className="w-4 h-4" />,
      category: 'Other',
      status: 'available',
      component: 'DisclaimerPanel',
    },
    {
      name: 'SOS Timeline Viewer',
      description: 'View SOS event timeline',
      icon: <Clock className="w-4 h-4" />,
      category: 'Other',
      status: 'available',
      component: 'SOSTimelineViewer',
    },
    {
      name: 'Geo Path Tracker',
      description: 'Track geographic paths',
      icon: <Navigation className="w-4 h-4" />,
      category: 'Other',
      status: 'available',
      component: 'GeoPathTracker',
    },
    {
      name: 'Radar Scan',
      description: 'Radar scanning visualization',
      icon: <Target className="w-4 h-4" />,
      category: 'Other',
      status: 'available',
      component: 'RadarScan',
    },
  ];

  // Load admin ID on mount
  useEffect(() => {
    loadAdminId();
    checkAllServices();
  }, [refreshKey]);

  /**
   * Load admin ID from session
   */
  const loadAdminId = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setAdminId(user.id);
      }
    } catch (error) {
      console.error('❌ Error loading admin ID:', error);
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Check all services status
   */
  const checkAllServices = async () => {
    const services: ServiceStatus[] = [];

    // Check Supabase
    try {
      const { data, error } = await supabase.from('sos_alerts').select('id').limit(1);
      services.push({
        name: 'Supabase Database',
        status: error ? 'error' : 'online',
        message: error ? error.message : 'Connected',
        lastChecked: new Date(),
      });
    } catch (error: any) {
      services.push({
        name: 'Supabase Database',
        status: 'error',
        message: error.message,
        lastChecked: new Date(),
      });
    }

    // Check Realtime Service
    try {
      const realtimeService = RealtimeService.getInstance();
      services.push({
        name: 'Realtime Service',
        status: realtimeService ? 'online' : 'offline',
        message: realtimeService ? 'Active' : 'Not initialized',
        lastChecked: new Date(),
      });
    } catch (error: any) {
      services.push({
        name: 'Realtime Service',
        status: 'error',
        message: error.message,
        lastChecked: new Date(),
      });
    }

    // Check SOS Data Service
    try {
      const sosService = SOSDataService.getInstance();
      services.push({
        name: 'SOS Data Service',
        status: sosService ? 'online' : 'offline',
        message: sosService ? 'Active' : 'Not initialized',
        lastChecked: new Date(),
      });
    } catch (error: any) {
      services.push({
        name: 'SOS Data Service',
        status: 'error',
        message: error.message,
        lastChecked: new Date(),
      });
    }

    // Check Orchestrator API
    try {
      const config = orchestratorAPI.getConfig();
      services.push({
        name: 'Orchestrator API',
        status: config.url ? 'online' : 'offline',
        message: config.url ? `Configured: ${config.url.substring(0, 50)}...` : 'Not configured',
        lastChecked: new Date(),
      });
    } catch (error: any) {
      services.push({
        name: 'Orchestrator API',
        status: 'error',
        message: error.message,
        lastChecked: new Date(),
      });
    }

    setServiceStatuses(services);
  };

  /**
   * Check streaming status
   */
  const handleCheckStreaming = async () => {
    setIsCheckingStream(true);
    setStreamingStatus(null);
    setError(null);

    try {
      const status = await checkLastTriggeredStreaming(adminId || undefined);
      setStreamingStatus(status);
      
      if (status) {
        if (status.isStreaming) {
          setSuccess('✅ Streaming is active for last SOS event');
        } else if (status.hasActiveSession) {
          setSuccess('⚠️ Session exists but not streaming');
        } else {
          setError('❌ No active streaming session found');
        }
      } else {
        setError('No SOS events found');
      }
    } catch (error: any) {
      console.error('❌ Error checking streaming:', error);
      setError(error.message || 'Failed to check streaming status');
    } finally {
      setIsCheckingStream(false);
      setTimeout(() => {
        setSuccess(null);
        setError(null);
      }, 5000);
    }
  };

  /**
   * Refresh all checks
   */
  const handleRefresh = () => {
    setRefreshKey(prev => prev + 1);
    checkAllServices();
    setSuccess('Refreshed all checks');
    setTimeout(() => setSuccess(null), 3000);
  };

  // Group features by category
  const featuresByCategory = features.reduce((acc, feature) => {
    if (!acc[feature.category]) {
      acc[feature.category] = [];
    }
    acc[feature.category].push(feature);
    return acc;
  }, {} as Record<string, FeatureInfo[]>);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <RefreshCw className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4 overflow-y-auto h-full">
      {/* Header */}
      <Card className="bg-black/50 border-cyan-400/50">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-cyan-300 flex items-center gap-2">
                <Bug className="w-5 h-5" />
                Debug Dashboard
              </CardTitle>
              <CardDescription className="text-gray-400">
                Comprehensive overview of all dashboards, features, and system status
              </CardDescription>
            </div>
            <Button
              onClick={handleRefresh}
              className="bg-cyan-500 hover:bg-cyan-600 text-white"
            >
              <RefreshCw className="w-4 h-4 mr-2" />
              Refresh All
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Alerts */}
      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert className="bg-green-500/20 border-green-500/50">
          <CheckCircle className="h-4 w-4 text-green-400" />
          <AlertDescription className="text-green-300">{success}</AlertDescription>
        </Alert>
      )}

      {/* System Status Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-black/50 border-green-400/50">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Dashboards</p>
                <p className="text-2xl font-bold text-green-400">{dashboards.length}</p>
              </div>
              <Activity className="w-8 h-8 text-green-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-blue-400/50">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Features</p>
                <p className="text-2xl font-bold text-blue-400">{features.length}</p>
              </div>
              <Zap className="w-8 h-8 text-blue-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-purple-400/50">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Services</p>
                <p className="text-2xl font-bold text-purple-400">{serviceStatuses.length}</p>
              </div>
              <Server className="w-8 h-8 text-purple-400" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-yellow-400/50">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Categories</p>
                <p className="text-2xl font-bold text-yellow-400">{Object.keys(featuresByCategory).length}</p>
              </div>
              <Layers className="w-8 h-8 text-yellow-400" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Service Status */}
      <Card className="bg-black/50 border-cyan-400/50">
        <CardHeader>
          <CardTitle className="text-cyan-300 flex items-center gap-2">
            <Server className="w-5 h-5" />
            Service Status
          </CardTitle>
          <CardDescription className="text-gray-400">
            Real-time status of all system services
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {serviceStatuses.map((service, index) => (
              <div
                key={index}
                className={`p-3 rounded-md border ${
                  service.status === 'online'
                    ? 'bg-green-500/20 border-green-400/50'
                    : service.status === 'error'
                    ? 'bg-red-500/20 border-red-400/50'
                    : 'bg-gray-500/20 border-gray-400/50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-white">{service.name}</span>
                  {service.status === 'online' ? (
                    <CheckCircle className="w-4 h-4 text-green-400" />
                  ) : service.status === 'error' ? (
                    <XCircle className="w-4 h-4 text-red-400" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-yellow-400" />
                  )}
                </div>
                <p className="text-xs text-gray-400">{service.message}</p>
                {service.lastChecked && (
                  <p className="text-xs text-gray-500 mt-1">
                    {service.lastChecked.toLocaleTimeString()}
                  </p>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* All Dashboards */}
      <Card className="bg-black/50 border-cyan-400/50">
        <CardHeader>
          <CardTitle className="text-cyan-300 flex items-center gap-2">
            <Activity className="w-5 h-5" />
            All Dashboards ({dashboards.length})
          </CardTitle>
          <CardDescription className="text-gray-400">
            Complete list of all available dashboards in the system
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {dashboards.map((dashboard, index) => (
              <div
                key={index}
                className="p-4 bg-gray-800/50 rounded-lg border border-gray-700 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <div className="text-cyan-400">{dashboard.icon}</div>
                  <h3 className="font-semibold text-white">{dashboard.name}</h3>
                  <Badge
                    className={
                      dashboard.status === 'available'
                        ? 'bg-green-500'
                        : dashboard.status === 'unavailable'
                        ? 'bg-red-500'
                        : 'bg-yellow-500'
                    }
                  >
                    {dashboard.status}
                  </Badge>
                </div>
                <p className="text-sm text-gray-400">{dashboard.description}</p>
                {dashboard.component && (
                  <p className="text-xs text-gray-500 font-mono">{dashboard.component}</p>
                )}
                {dashboard.path && (
                  <p className="text-xs text-cyan-400 font-mono">{dashboard.path}</p>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* All Features by Category */}
      {Object.entries(featuresByCategory).map(([category, categoryFeatures]) => (
        <Card key={category} className="bg-black/50 border-cyan-400/50">
          <CardHeader>
            <CardTitle className="text-cyan-300 flex items-center gap-2">
              <Layers className="w-5 h-5" />
              {category} ({categoryFeatures.length})
            </CardTitle>
            <CardDescription className="text-gray-400">
              Features in the {category} category
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {categoryFeatures.map((feature, index) => (
                <div
                  key={index}
                  className="p-3 bg-gray-800/50 rounded-lg border border-gray-700 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <div className="text-cyan-400">{feature.icon}</div>
                    <h4 className="font-medium text-white text-sm">{feature.name}</h4>
                    <Badge
                      className={
                        feature.status === 'available'
                          ? 'bg-green-500'
                          : feature.status === 'unavailable'
                          ? 'bg-red-500'
                          : 'bg-yellow-500'
                      }
                    >
                      {feature.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-400">{feature.description}</p>
                  {feature.component && (
                    <p className="text-xs text-gray-500 font-mono">{feature.component}</p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}

      {/* MediaSoup Streaming Status */}
      <Card className="bg-black/50 border-cyan-400/50">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-cyan-300 flex items-center gap-2">
                <Video className="w-5 h-5" />
                MediaSoup Streaming Status
              </CardTitle>
              <CardDescription className="text-gray-400">
                Check if mediasoup streaming is active for the last triggered SOS event
              </CardDescription>
            </div>
            <Button
              onClick={handleCheckStreaming}
              disabled={isCheckingStream}
              className="bg-cyan-500 hover:bg-cyan-600 text-white"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${isCheckingStream ? 'animate-spin' : ''}`} />
              Check Status
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isCheckingStream ? (
            <div className="flex items-center justify-center py-4">
              <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="ml-2 text-gray-400">Checking streaming status...</span>
            </div>
          ) : streamingStatus ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 bg-gray-800 rounded-md">
                <span className="text-gray-400 text-sm">SOS Event ID:</span>
                <span className="text-white font-mono text-sm">{streamingStatus.sosId}</span>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-gray-800 rounded-md">
                  <div className="flex items-center gap-2 mb-1">
                    {streamingStatus.isStreaming ? (
                      <CheckCircle className="w-4 h-4 text-green-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400" />
                    )}
                    <span className="text-gray-400 text-xs">Streaming Active</span>
                  </div>
                  <div className={`text-sm font-semibold ${streamingStatus.isStreaming ? 'text-green-400' : 'text-red-400'}`}>
                    {streamingStatus.isStreaming ? 'Yes' : 'No'}
                  </div>
                </div>

                <div className="p-3 bg-gray-800 rounded-md">
                  <div className="flex items-center gap-2 mb-1">
                    {streamingStatus.hasActiveSession ? (
                      <CheckCircle className="w-4 h-4 text-green-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400" />
                    )}
                    <span className="text-gray-400 text-xs">Active Session</span>
                  </div>
                  <div className={`text-sm font-semibold ${streamingStatus.hasActiveSession ? 'text-green-400' : 'text-red-400'}`}>
                    {streamingStatus.hasActiveSession ? 'Yes' : 'No'}
                  </div>
                </div>
              </div>

              {streamingStatus.sessionInfo && (
                <div className="p-3 bg-gray-800 rounded-md space-y-2">
                  <span className="text-gray-400 text-xs">Session Information</span>
                  <div className="space-y-1 text-xs">
                    {streamingStatus.sessionInfo.roomId && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Room ID:</span>
                        <span className="text-white font-mono">{streamingStatus.sessionInfo.roomId}</span>
                      </div>
                    )}
                    {streamingStatus.sessionInfo.status && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Status:</span>
                        <Badge className="bg-cyan-500 text-xs">{streamingStatus.sessionInfo.status}</Badge>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-4 text-gray-500 text-sm">
              Click "Check Status" to verify mediasoup streaming for the last triggered SOS event
            </div>
          )}
        </CardContent>
      </Card>

      {/* API Configuration Info */}
      <Card className="bg-black/50 border-cyan-400/50">
        <CardHeader>
          <CardTitle className="text-cyan-300 flex items-center gap-2">
            <Key className="w-5 h-5" />
            API Configuration
          </CardTitle>
          <CardDescription className="text-gray-400">
            Current API configuration status
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="p-3 bg-gray-800 rounded-md">
              <div className="flex items-center gap-2 mb-2">
                <Globe className="w-4 h-4 text-cyan-400" />
                <span className="text-sm font-medium text-white">Orchestrator API</span>
              </div>
              <div className="text-xs text-gray-400 space-y-1">
                <p className="font-mono text-cyan-300">
                  {orchestratorAPI.getConfig().url || 'Not configured'}
                </p>
                <p className="text-gray-500">
                  API Key: {orchestratorAPI.getConfig().apiKey ? '***configured***' : 'Not set'}
                </p>
              </div>
            </div>
            
            <div className="p-3 bg-gray-800 rounded-md">
              <div className="flex items-center gap-2 mb-2">
                <MapPin className="w-4 h-4 text-purple-400" />
                <span className="text-sm font-medium text-white">Map API</span>
              </div>
              <div className="text-xs text-gray-400">
                <p className="text-gray-500">
                  Provider: {localStorage.getItem('map_api_provider') || 'Not configured'}
                </p>
                <p className="text-gray-500">
                  API Key: {localStorage.getItem('map_api_key') ? '***configured***' : 'Not set'}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
