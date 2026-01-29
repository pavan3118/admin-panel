/**
 * API Settings Dashboard
 * 
 * Allows admins to manage orchestrator API configurations:
 * - View all API configurations
 * - Add new API configurations
 * - Update existing configurations
 * - Delete configurations
 * - Change API URL and keys
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Settings,
  Plus,
  Edit,
  Trash2,
  Key,
  Globe,
  CheckCircle,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Copy,
  Eye,
  EyeOff,
  MapPin,
  Video,
} from 'lucide-react';
import { orchestratorAPI } from '@/lib/services/orchestratorAPI';
import { checkLastTriggeredStreaming, type StreamingStatus } from '@/lib/services/mediasoupStreamChecker';
import { supabase } from '@/lib/supabase';

export interface APIConfig {
  id: string;
  name: string;
  url: string;
  apiKey: string;
  isActive: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

interface APISettingsDashboardProps {
  onConfigChange?: (config: APIConfig) => void;
}

export default function APISettingsDashboard({ onConfigChange }: APISettingsDashboardProps) {
  const [configs, setConfigs] = useState<APIConfig[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingConfig, setEditingConfig] = useState<APIConfig | null>(null);
  const [deletingConfig, setDeletingConfig] = useState<APIConfig | null>(null);
  const [showApiKey, setShowApiKey] = useState<{ [key: string]: boolean }>({});
  const [testResults, setTestResults] = useState<{ [key: string]: { success: boolean; message: string } }>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  // Map API Key state
  const [mapApiKey, setMapApiKey] = useState<string>('');
  const [showMapApiKey, setShowMapApiKey] = useState(false);
  const [isEditingMapKey, setIsEditingMapKey] = useState(false);
  const [mapApiKeyProvider, setMapApiKeyProvider] = useState<string>('Google Maps');
  const [editingMapKey, setEditingMapKey] = useState<string>('');
  const [editingMapProvider, setEditingMapProvider] = useState<string>('Google Maps');
  
  // Streaming status state
  const [streamingStatus, setStreamingStatus] = useState<StreamingStatus | null>(null);
  const [isCheckingStream, setIsCheckingStream] = useState(false);
  const [adminId, setAdminId] = useState<string | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    name: '',
    url: '',
    apiKey: '',
    description: '',
    isActive: false,
  });

  // Load configurations on mount
  useEffect(() => {
    loadConfigs();
    loadMapApiKey();
    loadAdminId();
  }, []);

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
    }
  };

  /**
   * Check streaming status for last triggered SOS event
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
   * Load Map API Key from localStorage
   */
  const loadMapApiKey = () => {
    try {
      const stored = localStorage.getItem('map_api_key');
      const storedProvider = localStorage.getItem('map_api_provider');
      if (stored) {
        setMapApiKey(stored);
      }
      if (storedProvider) {
        setMapApiKeyProvider(storedProvider);
      }
    } catch (error) {
      console.error('❌ Error loading map API key:', error);
    }
  };

  /**
   * Save Map API Key to localStorage
   */
  const saveMapApiKey = (key: string, provider: string) => {
    try {
      localStorage.setItem('map_api_key', key);
      localStorage.setItem('map_api_provider', provider);
      setMapApiKey(key);
      setMapApiKeyProvider(provider);
      setSuccess('Map API key saved successfully');
      setTimeout(() => setSuccess(null), 3000);
    } catch (error) {
      console.error('❌ Error saving map API key:', error);
      setError('Failed to save map API key');
    }
  };

  /**
   * Load API configurations from localStorage
   */
  const loadConfigs = () => {
    try {
      const stored = localStorage.getItem('api_configurations');
      if (stored) {
        const parsed = JSON.parse(stored) as APIConfig[];
        setConfigs(parsed);
        
        // Set active config if exists
        const activeConfig = parsed.find(c => c.isActive);
        if (activeConfig) {
          updateOrchestratorConfig(activeConfig);
        }
      } else {
        // Initialize with default config
        const defaultConfig: APIConfig = {
          id: 'default',
          name: 'Default Orchestrator',
          url: 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/orchestrator-new',
          apiKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTIyNTI2MzIsImV4cCI6MjA2NzgyODYzMn0.xHYXF_zuh_YpASkEfd55AtV_hjoEnh0j8RRiNaVL29k',
          isActive: true,
          description: 'Default orchestrator-new Edge Function',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setConfigs([defaultConfig]);
        saveConfigs([defaultConfig]);
        updateOrchestratorConfig(defaultConfig);
      }
    } catch (error) {
      console.error('❌ Error loading configs:', error);
      setError('Failed to load API configurations');
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Save configurations to localStorage
   */
  const saveConfigs = (newConfigs: APIConfig[]) => {
    try {
      localStorage.setItem('api_configurations', JSON.stringify(newConfigs));
      setConfigs(newConfigs);
    } catch (error) {
      console.error('❌ Error saving configs:', error);
      setError('Failed to save API configurations');
    }
  };

  /**
   * Update orchestrator API service with new config
   */
  const updateOrchestratorConfig = (config: APIConfig) => {
    try {
      orchestratorAPI.setURL(config.url);
      orchestratorAPI.setAPIKey(config.apiKey);
      onConfigChange?.(config);
    } catch (error) {
      console.error('❌ Error updating orchestrator config:', error);
    }
  };

  /**
   * Open dialog for new config
   */
  const handleNewConfig = () => {
    setEditingConfig(null);
    setFormData({
      name: '',
      url: 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/orchestrator-new',
      apiKey: '',
      description: '',
      isActive: false,
    });
    setIsDialogOpen(true);
  };

  /**
   * Open dialog for editing config
   */
  const handleEditConfig = (config: APIConfig) => {
    setEditingConfig(config);
    setFormData({
      name: config.name,
      url: config.url,
      apiKey: config.apiKey,
      description: config.description || '',
      isActive: config.isActive,
    });
    setIsDialogOpen(true);
  };

  /**
   * Handle delete confirmation
   */
  const handleDeleteClick = (config: APIConfig) => {
    setDeletingConfig(config);
    setIsDeleteDialogOpen(true);
  };

  /**
   * Save configuration (create or update)
   */
  const handleSaveConfig = useCallback(() => {
    try {
      if (!formData.name || !formData.url) {
        setError('Name and URL are required');
        return;
      }

      const now = new Date().toISOString();
      let newConfigs: APIConfig[];

      if (editingConfig) {
        // Update existing
        newConfigs = configs.map(c =>
          c.id === editingConfig.id
            ? {
                ...c,
                ...formData,
                updatedAt: now,
              }
            : c
        );
        setSuccess('Configuration updated successfully');
      } else {
        // Create new
        const newConfig: APIConfig = {
          id: `config-${Date.now()}`,
          ...formData,
          createdAt: now,
          updatedAt: now,
        };
        newConfigs = [...configs, newConfig];
        setSuccess('Configuration created successfully');
      }

      // If setting as active, deactivate others
      if (formData.isActive) {
        newConfigs = newConfigs.map(c => ({
          ...c,
          isActive: c.id === (editingConfig?.id || newConfigs[newConfigs.length - 1]?.id),
        }));
      }

      saveConfigs(newConfigs);

      // Update orchestrator if this is the active config
      const activeConfig = newConfigs.find(c => c.isActive);
      if (activeConfig && formData.isActive) {
        updateOrchestratorConfig(activeConfig);
      }

      setIsDialogOpen(false);
      setEditingConfig(null);
      setFormData({
        name: '',
        url: '',
        apiKey: '',
        description: '',
        isActive: false,
      });

      setTimeout(() => setSuccess(null), 3000);
    } catch (error) {
      console.error('❌ Error saving config:', error);
      setError('Failed to save configuration');
    }
  }, [formData, editingConfig, configs]);

  /**
   * Delete configuration
   */
  const handleDeleteConfig = useCallback(() => {
    if (!deletingConfig) return;

    try {
      // Don't allow deleting if it's the only config
      if (configs.length === 1) {
        setError('Cannot delete the last configuration');
        setIsDeleteDialogOpen(false);
        return;
      }

      const newConfigs = configs.filter(c => c.id !== deletingConfig.id);

      // If deleted config was active, activate the first remaining config
      if (deletingConfig.isActive && newConfigs.length > 0) {
        newConfigs[0].isActive = true;
        updateOrchestratorConfig(newConfigs[0]);
      }

      saveConfigs(newConfigs);
      setSuccess('Configuration deleted successfully');
      setIsDeleteDialogOpen(false);
      setDeletingConfig(null);

      setTimeout(() => setSuccess(null), 3000);
    } catch (error) {
      console.error('❌ Error deleting config:', error);
      setError('Failed to delete configuration');
    }
  }, [deletingConfig, configs]);

  /**
   * Test API connection
   */
  const handleTestConnection = useCallback(async (config: APIConfig) => {
    try {
      setTestResults(prev => ({
        ...prev,
        [config.id]: { success: false, message: 'Testing...' },
      }));

      // Temporarily update orchestrator config
      const originalUrl = orchestratorAPI.getConfig().url;
      const originalKey = orchestratorAPI.getConfig().apiKey;

      orchestratorAPI.setURL(config.url);
      orchestratorAPI.setAPIKey(config.apiKey);

      // Test with health check (if available) or simple request
      const testUrl = config.url;
      const response = await fetch(testUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          path: '/health_check',
          data: {},
        }),
      });

      // Restore original config
      orchestratorAPI.setURL(originalUrl);
      orchestratorAPI.setAPIKey(originalKey);

      if (response.ok) {
        setTestResults(prev => ({
          ...prev,
          [config.id]: { success: true, message: 'Connection successful' },
        }));
      } else {
        setTestResults(prev => ({
          ...prev,
          [config.id]: { success: false, message: `HTTP ${response.status}: ${response.statusText}` },
        }));
      }
    } catch (error: any) {
      setTestResults(prev => ({
        ...prev,
        [config.id]: { success: false, message: error.message || 'Connection failed' },
      }));
    }
  }, []);

  /**
   * Set active configuration
   */
  const handleSetActive = useCallback((config: APIConfig) => {
    const newConfigs = configs.map(c => ({
      ...c,
      isActive: c.id === config.id,
    }));
    saveConfigs(newConfigs);
    updateOrchestratorConfig(config);
    setSuccess('Active configuration updated');
    setTimeout(() => setSuccess(null), 3000);
  }, [configs]);

  /**
   * Copy API key to clipboard
   */
  const handleCopyApiKey = useCallback((apiKey: string) => {
    navigator.clipboard.writeText(apiKey);
    setSuccess('API key copied to clipboard');
    setTimeout(() => setSuccess(null), 2000);
  }, []);

  /**
   * Toggle API key visibility
   */
  const toggleApiKeyVisibility = (configId: string) => {
    setShowApiKey(prev => ({
      ...prev,
      [configId]: !prev[configId],
    }));
  };

  /**
   * Handle Map API Key save
   */
  const handleSaveMapApiKey = useCallback(() => {
    if (!editingMapKey.trim()) {
      setError('Map API key is required');
      return;
    }
    saveMapApiKey(editingMapKey, editingMapProvider);
    setIsEditingMapKey(false);
    setEditingMapKey('');
  }, [editingMapKey, editingMapProvider]);

  /**
   * Handle start editing map key
   */
  const handleStartEditMapKey = useCallback(() => {
    setEditingMapKey(mapApiKey);
    setEditingMapProvider(mapApiKeyProvider);
    setIsEditingMapKey(true);
  }, [mapApiKey, mapApiKeyProvider]);

  /**
   * Handle cancel editing map key
   */
  const handleCancelEditMapKey = useCallback(() => {
    setIsEditingMapKey(false);
    setShowMapApiKey(false);
    setEditingMapKey('');
    setEditingMapProvider(mapApiKeyProvider);
  }, [mapApiKeyProvider]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <RefreshCw className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4 p-4">
      {/* Header */}
      <Card className="bg-black/50 border-cyan-400/50">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-cyan-300 flex items-center gap-2">
                <Settings className="w-5 h-5" />
                API Settings
              </CardTitle>
              <CardDescription className="text-gray-400">
                Manage orchestrator API configurations
              </CardDescription>
            </div>
            <Button
              onClick={handleNewConfig}
              className="bg-cyan-500 hover:bg-cyan-600 text-white"
            >
              <Plus className="w-4 h-4 mr-2" />
              Add Configuration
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

      {/* Map API Key Panel */}
      <Card className="bg-black/50 border-purple-400/50">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-purple-300 flex items-center gap-2">
                <MapPin className="w-5 h-5" />
                Map API Key
              </CardTitle>
              <CardDescription className="text-gray-400">
                Configure map service API key (Google Maps, Mapbox, etc.)
              </CardDescription>
            </div>
            {!isEditingMapKey && (
              <Button
                onClick={handleStartEditMapKey}
                className="bg-purple-500 hover:bg-purple-600 text-white"
              >
                <Edit className="w-4 h-4 mr-2" />
                {mapApiKey ? 'Edit' : 'Add'} Map Key
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isEditingMapKey ? (
            <div className="space-y-4">
              <div>
                <Label className="text-gray-300">Map Provider</Label>
                <select
                  value={editingMapProvider}
                  onChange={handleMapProviderChange}
                  className="w-full mt-1 px-3 py-2 bg-gray-800 border border-gray-600 rounded-md text-white text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                  <option value="Google Maps">Google Maps</option>
                  <option value="Mapbox">Mapbox</option>
                  <option value="OpenStreetMap">OpenStreetMap</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <Label className="text-gray-300">API Key</Label>
                <div className="flex items-center gap-2 mt-1">
                  <Key className="w-4 h-4 text-gray-500" />
                  <Input
                    type={showMapApiKey ? 'text' : 'password'}
                    value={editingMapKey}
                    onChange={handleMapKeyChange}
                    placeholder="Enter map API key"
                    className="bg-gray-800 text-gray-300 text-sm border-gray-600 font-mono"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleToggleMapApiKeyClick}
                    className="h-8 w-8 p-0"
                  >
                    {showMapApiKey ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </Button>
                  {editingMapKey && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={handleCopyEditingMapKey}
                      className="h-8 w-8 p-0"
                    >
                      <Copy className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={handleSaveMapApiKey}
                  className="bg-purple-500 hover:bg-purple-600 text-white flex-1"
                >
                  Save
                </Button>
                <Button
                  onClick={handleCancelEditMapKey}
                  variant="outline"
                  className="border-gray-600 text-gray-300 flex-1"
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <Label className="text-gray-400 text-xs">Provider</Label>
                <div className="flex items-center gap-2 mt-1">
                  <MapPin className="w-4 h-4 text-gray-500" />
                  <Input
                    value={mapApiKeyProvider || 'Not configured'}
                    readOnly
                    className="bg-gray-800 text-gray-300 text-xs border-gray-600"
                  />
                </div>
              </div>
              <div>
                <Label className="text-gray-400 text-xs">API Key</Label>
                <div className="flex items-center gap-2 mt-1">
                  <Key className="w-4 h-4 text-gray-500" />
                  <Input
                    type={showMapApiKey ? 'text' : 'password'}
                    value={mapApiKey || 'Not configured'}
                    readOnly
                    className="bg-gray-800 text-gray-300 text-xs border-gray-600 font-mono"
                  />
                  {mapApiKey && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleToggleMapApiKeyClick}
                        className="h-8 w-8 p-0"
                      >
                        {showMapApiKey ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={handleCopyCurrentMapKey}
                        className="h-8 w-8 p-0"
                      >
                        <Copy className="w-4 h-4" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {mapApiKey && (
                <div className="text-xs text-gray-500 pt-2 border-t border-gray-700">
                  Status: <span className="text-green-400">Configured</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* MediaSoup Streaming Status Checker */}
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
                    <Label className="text-gray-400 text-xs">Streaming Active</Label>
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
                    <Label className="text-gray-400 text-xs">Active Session</Label>
                  </div>
                  <div className={`text-sm font-semibold ${streamingStatus.hasActiveSession ? 'text-green-400' : 'text-red-400'}`}>
                    {streamingStatus.hasActiveSession ? 'Yes' : 'No'}
                  </div>
                </div>

                <div className="p-3 bg-gray-800 rounded-md">
                  <div className="flex items-center gap-2 mb-1">
                    {streamingStatus.canConnect ? (
                      <CheckCircle className="w-4 h-4 text-green-400" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-400" />
                    )}
                    <Label className="text-gray-400 text-xs">Can Connect</Label>
                  </div>
                  <div className={`text-sm font-semibold ${streamingStatus.canConnect ? 'text-green-400' : 'text-red-400'}`}>
                    {streamingStatus.canConnect ? 'Yes' : 'No'}
                  </div>
                </div>

                {streamingStatus.connectionState && (
                  <div className="p-3 bg-gray-800 rounded-md">
                    <Label className="text-gray-400 text-xs mb-1 block">Connection State</Label>
                    <Badge className={`text-xs ${
                      streamingStatus.connectionState === 'connected' 
                        ? 'bg-green-500' 
                        : streamingStatus.connectionState === 'connecting'
                        ? 'bg-yellow-500'
                        : 'bg-red-500'
                    }`}>
                      {streamingStatus.connectionState}
                    </Badge>
                  </div>
                )}
              </div>

              {streamingStatus.sessionInfo && (
                <div className="p-3 bg-gray-800 rounded-md space-y-2">
                  <Label className="text-gray-400 text-xs">Session Information</Label>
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
                    {streamingStatus.sessionInfo.lastHeartbeat && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Last Heartbeat:</span>
                        <span className="text-white">{new Date(streamingStatus.sessionInfo.lastHeartbeat).toLocaleString()}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {streamingStatus.error && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">{streamingStatus.error}</AlertDescription>
                </Alert>
              )}
            </div>
          ) : (
            <div className="text-center py-4 text-gray-500 text-sm">
              Click "Check Status" to verify mediasoup streaming for the last triggered SOS event
            </div>
          )}
        </CardContent>
      </Card>

      {/* Configurations List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {configs.map(config => (
          <Card
            key={config.id}
            className={`bg-black/50 border-2 ${
              config.isActive
                ? 'border-cyan-400 shadow-[0_0_12px_#00fff7]'
                : 'border-gray-600'
            }`}
          >
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-white text-sm">{config.name}</CardTitle>
                {config.isActive && (
                  <Badge className="bg-cyan-500 text-white">Active</Badge>
                )}
              </div>
              {config.description && (
                <CardDescription className="text-gray-400 text-xs">
                  {config.description}
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {/* URL */}
              <div>
                <Label className="text-gray-400 text-xs">URL</Label>
                <div className="flex items-center gap-2 mt-1">
                  <Globe className="w-4 h-4 text-gray-500" />
                  <Input
                    value={config.url}
                    readOnly
                    className="bg-gray-800 text-gray-300 text-xs border-gray-600"
                  />
                </div>
              </div>

              {/* API Key */}
              <div>
                <Label className="text-gray-400 text-xs">API Key</Label>
                <div className="flex items-center gap-2 mt-1">
                  <Key className="w-4 h-4 text-gray-500" />
                  <Input
                    type={showApiKey[config.id] ? 'text' : 'password'}
                    value={config.apiKey}
                    readOnly
                    className="bg-gray-800 text-gray-300 text-xs border-gray-600 font-mono"
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    data-config-id={config.id}
                    onClick={(e) => {
                      const configId = (e.currentTarget as HTMLElement).dataset.configId;
                      if (configId) toggleApiKeyVisibility(configId);
                    }}
                    className="h-8 w-8 p-0"
                  >
                    {showApiKey[config.id] ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-api-key={config.apiKey}
                    onClick={(e) => {
                      const apiKey = (e.currentTarget as HTMLElement).dataset.apiKey;
                      if (apiKey) handleCopyApiKey(apiKey);
                    }}
                    className="h-8 w-8 p-0"
                  >
                    <Copy className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {/* Test Result */}
              {testResults[config.id] && (
                <div
                  className={`text-xs p-2 rounded ${
                    testResults[config.id].success
                      ? 'bg-green-500/20 text-green-300'
                      : 'bg-red-500/20 text-red-300'
                  }`}
                >
                  {testResults[config.id].success ? (
                    <CheckCircle className="w-3 h-3 inline mr-1" />
                  ) : (
                    <XCircle className="w-3 h-3 inline mr-1" />
                  )}
                  {testResults[config.id].message}
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-2 pt-2">
                {!config.isActive && (
                  <Button
                    size="sm"
                    variant="outline"
                    data-config-id={config.id}
                    onClick={(e) => {
                      const configId = (e.currentTarget as HTMLElement).dataset.configId;
                      const config = configs.find(c => c.id === configId);
                      if (config) handleSetActive(config);
                    }}
                    className="flex-1 text-xs border-cyan-400 text-cyan-300 hover:bg-cyan-500/20"
                  >
                    Set Active
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  data-config-id={config.id}
                  onClick={(e) => {
                    const configId = (e.currentTarget as HTMLElement).dataset.configId;
                    const config = configs.find(c => c.id === configId);
                    if (config) handleTestConnection(config);
                  }}
                  className="flex-1 text-xs border-blue-400 text-blue-300 hover:bg-blue-500/20"
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Test
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-config-id={config.id}
                  onClick={(e) => {
                    const configId = (e.currentTarget as HTMLElement).dataset.configId;
                    const config = configs.find(c => c.id === configId);
                    if (config) handleEditConfig(config);
                  }}
                  className="text-xs border-yellow-400 text-yellow-300 hover:bg-yellow-500/20"
                >
                  <Edit className="w-3 h-3" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-config-id={config.id}
                  onClick={(e) => {
                    const configId = (e.currentTarget as HTMLElement).dataset.configId;
                    const config = configs.find(c => c.id === configId);
                    if (config) handleDeleteClick(config);
                  }}
                  className="text-xs border-red-400 text-red-300 hover:bg-red-500/20"
                  disabled={configs.length === 1}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>

              {/* Metadata */}
              <div className="text-xs text-gray-500 pt-2 border-t border-gray-700">
                Updated: {new Date(config.updatedAt).toLocaleString()}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Add/Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-gray-900 border-gray-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-cyan-300">
              {editingConfig ? 'Edit Configuration' : 'New Configuration'}
            </DialogTitle>
            <DialogDescription className="text-gray-400">
              {editingConfig
                ? 'Update the API configuration settings'
                : 'Create a new API configuration'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label className="text-gray-300">Name *</Label>
              <Input
                value={formData.name}
                onChange={handleFormNameChange}
                placeholder="Configuration name"
                className="bg-gray-800 border-gray-600 text-white mt-1"
              />
            </div>
            <div>
              <Label className="text-gray-300">URL *</Label>
              <Input
                value={formData.url}
                onChange={handleFormUrlChange}
                placeholder="https://your-orchestrator-url.com"
                className="bg-gray-800 border-gray-600 text-white mt-1"
              />
            </div>
            <div>
              <Label className="text-gray-300">API Key *</Label>
              <Input
                type="password"
                value={formData.apiKey}
                onChange={handleFormApiKeyChange}
                placeholder="Enter API key"
                className="bg-gray-800 border-gray-600 text-white mt-1 font-mono"
              />
            </div>
            <div>
              <Label className="text-gray-300">Description</Label>
              <Input
                value={formData.description}
                onChange={handleFormDescriptionChange}
                placeholder="Optional description"
                className="bg-gray-800 border-gray-600 text-white mt-1"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="isActive"
                checked={formData.isActive}
                onChange={handleFormIsActiveChange}
                className="w-4 h-4"
              />
              <Label htmlFor="isActive" className="text-gray-300 cursor-pointer">
                Set as active configuration
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={handleCloseDialog}
              className="border-gray-600 text-gray-300"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveConfig}
              className="bg-cyan-500 hover:bg-cyan-600 text-white"
            >
              {editingConfig ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent className="bg-gray-900 border-gray-700 text-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-300">Delete Configuration?</AlertDialogTitle>
            <AlertDialogDescription className="text-gray-400">
              Are you sure you want to delete "{deletingConfig?.name}"? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-gray-600 text-gray-300">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfig}
              className="bg-red-500 hover:bg-red-600 text-white"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

