import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { SOSEvent } from '@/types/sos';
import { 
  Target, 
  AlertTriangle, 
  Clock, 
  MapPin, 
  Users, 
  Phone, 
  CheckCircle,
  XCircle,
  Loader2,
  RefreshCw,
  Plus,
  Edit,
  Trash2,
  Send,
  UserPlus,
  Navigation,
  FileText,
  Calendar,
  Activity,
  Zap,
  Shield,
  Radio
} from 'lucide-react';
import { formatRelativeTime, formatTimeUTC } from '@/lib/utils';

interface EmergencyMission {
  id: string;
  name: string;
  description: string;
  emergency_type: string;
  priority: string;
  status: 'planning' | 'active' | 'in_progress' | 'completed' | 'cancelled';
  created_at: string;
  updated_at: string;
  assigned_helpers: string[];
  assigned_responders: string[];
  sos_events: string[];
  location: {
    latitude: number;
    longitude: number;
    address: string;
  };
  progress: number;
  estimated_completion: string | null;
  actual_completion: string | null;
  notes: string[];
  coordinator: string;
}

interface MissionMetrics {
  activeMissions: number;
  totalMissions: number;
  completedToday: number;
  averageCompletionTime: number;
  activePersonnel: number;
}

interface EmergencyMissionDashboardProps {
  onMapFocus?: (latitude: number, longitude: number) => void;
  onSOSSelect?: (sosEvent: SOSEvent) => void;
}

export default function EmergencyMissionDashboard({ 
  onMapFocus, 
  onSOSSelect 
}: EmergencyMissionDashboardProps = {}) {
  const [missions, setMissions] = useState<EmergencyMission[]>([]);
  const [metrics, setMetrics] = useState<MissionMetrics>({
    activeMissions: 0,
    totalMissions: 0,
    completedToday: 0,
    averageCompletionTime: 0,
    activePersonnel: 0
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedMission, setSelectedMission] = useState<EmergencyMission | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeTab, setActiveTab] = useState<'missions' | 'details'>('missions');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Load real missions from database
  useEffect(() => {
    const loadMissions = async () => {
      try {
        setIsLoading(true);
        
        // Fetch active and in-progress SOS events from database
        const { SOSDataService } = await import('@/lib/services/sosDataService');
        const activeEvents = await SOSDataService.getActiveSOSEvents();
        
        // Convert SOS events to missions
        const missions: EmergencyMission[] = activeEvents.map((event) => ({
          id: event.id,
          name: `${event.emergency_type || 'Emergency'} - ${event.user?.name || event.user?.full_name || 'User'}`,
          description: event.description || event.emergency_type || 'Emergency situation',
          emergency_type: event.emergency_type || 'other',
          priority: event.priority || 'medium',
          status: event.status === 'active' ? 'active' : event.status === 'resolved' ? 'completed' : 'in_progress',
          created_at: event.created_at || new Date().toISOString(),
          updated_at: event.updated_at || event.created_at || new Date().toISOString(),
          assigned_helpers: event.assigned_helper_id ? [event.assigned_helper_id] : [],
          assigned_responders: event.assigned_responder_id ? [event.assigned_responder_id] : [],
          sos_events: [event.id],
          location: {
            latitude: event.latitude || 0,
            longitude: event.longitude || 0,
            address: event.address || `${event.latitude}, ${event.longitude}`
          },
          progress: event.status === 'resolved' ? 100 : event.status === 'active' ? 50 : 25,
          estimated_completion: null,
          actual_completion: event.status === 'resolved' ? event.updated_at : null,
          notes: [],
          coordinator: 'System'
        }));
        
        setMissions(missions);
        
        // Calculate metrics from real data
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const completedToday = missions.filter(m => 
          m.status === 'completed' && 
          m.actual_completion && 
          new Date(m.actual_completion) >= today
        ).length;
        
        setMetrics({
          activeMissions: missions.filter(m => m.status === 'active' || m.status === 'in_progress').length,
          totalMissions: missions.length,
          completedToday,
          averageCompletionTime: 0, // Calculate from actual completion times if available
          activePersonnel: new Set([
            ...missions.flatMap(m => m.assigned_helpers),
            ...missions.flatMap(m => m.assigned_responders)
          ]).size
        });
      } catch (error) {
        console.error('Error loading missions:', error);
        setMissions([]);
      } finally {
        setIsLoading(false);
      }
    };

    loadMissions();
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      // Reload missions from database
      const { SOSDataService } = await import('@/lib/services/sosDataService');
      const activeEvents = await SOSDataService.getActiveSOSEvents();
      
      const missions: EmergencyMission[] = activeEvents.map((event) => ({
        id: event.id,
        name: `${event.emergency_type || 'Emergency'} - ${event.user?.name || event.user?.full_name || 'User'}`,
        description: event.description || event.emergency_type || 'Emergency situation',
        emergency_type: event.emergency_type || 'other',
        priority: event.priority || 'medium',
        status: event.status === 'active' ? 'active' : event.status === 'resolved' ? 'completed' : 'in_progress',
        created_at: event.created_at || new Date().toISOString(),
        updated_at: event.updated_at || event.created_at || new Date().toISOString(),
        assigned_helpers: event.assigned_helper_id ? [event.assigned_helper_id] : [],
        assigned_responders: event.assigned_responder_id ? [event.assigned_responder_id] : [],
        sos_events: [event.id],
        location: {
          latitude: event.latitude || 0,
          longitude: event.longitude || 0,
          address: event.address || `${event.latitude}, ${event.longitude}`
        },
        progress: event.status === 'resolved' ? 100 : event.status === 'active' ? 50 : 25,
        estimated_completion: null,
        actual_completion: event.status === 'resolved' ? event.updated_at : null,
        notes: [],
        coordinator: 'System'
      }));
      
      setMissions(missions);
      
      // Recalculate metrics
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const completedToday = missions.filter(m => 
        m.status === 'completed' && 
        m.actual_completion && 
        new Date(m.actual_completion) >= today
      ).length;
      
      setMetrics({
        activeMissions: missions.filter(m => m.status === 'active' || m.status === 'in_progress').length,
        totalMissions: missions.length,
        completedToday,
        averageCompletionTime: 0,
        activePersonnel: new Set([
          ...missions.flatMap(m => m.assigned_helpers),
          ...missions.flatMap(m => m.assigned_responders)
        ]).size
      });
    } catch (error) {
      console.error('Error refreshing missions:', error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCreateMission = () => {
    setShowCreateModal(true);
  };

  const handleMissionClick = (mission: EmergencyMission) => {
    setSelectedMission(mission);
    setActiveTab('details');
  };

  const handleStatusChange = (missionId: string, newStatus: EmergencyMission['status']) => {
    setMissions(prev => 
      prev.map(m => 
        m.id === missionId 
          ? { ...m, status: newStatus, updated_at: new Date().toISOString() }
          : m
      )
    );
    
    if (selectedMission?.id === missionId) {
      setSelectedMission(prev => prev ? { ...prev, status: newStatus, updated_at: new Date().toISOString() } : null);
    }
  };

  const handleCompleteMission = (missionId: string) => {
    setMissions(prev => 
      prev.map(m => 
        m.id === missionId 
          ? { 
              ...m, 
              status: 'completed', 
              progress: 100,
              actual_completion: new Date().toISOString(),
              updated_at: new Date().toISOString() 
            }
          : m
      )
    );
    
    if (selectedMission?.id === missionId) {
      setSelectedMission(prev => prev ? { 
        ...prev, 
        status: 'completed', 
        progress: 100,
        actual_completion: new Date().toISOString(),
        updated_at: new Date().toISOString() 
      } : null);
    }
  };

  const filteredMissions = missions.filter(mission => {
    const matchesStatus = filterStatus === 'all' || mission.status === filterStatus;
    const matchesSearch = searchQuery === '' || 
      mission.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      mission.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const getStatusColor = (status: EmergencyMission['status']) => {
    switch (status) {
      case 'planning':
        return 'bg-yellow-500/20 text-yellow-300 border-yellow-400';
      case 'active':
        return 'bg-blue-500/20 text-blue-300 border-blue-400';
      case 'in_progress':
        return 'bg-cyan-500/20 text-cyan-300 border-cyan-400';
      case 'completed':
        return 'bg-green-500/20 text-green-300 border-green-400';
      case 'cancelled':
        return 'bg-red-500/20 text-red-300 border-red-400';
      default:
        return 'bg-gray-500/20 text-gray-300 border-gray-400';
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case 'critical':
        return 'bg-red-500 text-white';
      case 'high':
        return 'bg-orange-500 text-white';
      case 'medium':
        return 'bg-yellow-500 text-white';
      case 'low':
        return 'bg-green-500 text-white';
      default:
        return 'bg-gray-500 text-white';
    }
  };

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-black">
        <div className="text-center">
          <Loader2 className="h-12 w-12 animate-spin text-cyan-400 mx-auto mb-4" />
          <p className="text-gray-400">Loading emergency missions...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full bg-black text-white p-6 overflow-y-auto">
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <Target className="h-8 w-8 text-orange-400" />
            <h1 className="text-2xl font-bold text-orange-400">Emergency Mission Control</h1>
          </div>
          <div className="flex items-center gap-2">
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
            <Button
              size="sm"
              variant="outline"
              onClick={handleCreateMission}
              className="bg-orange-500/20 text-orange-300 border-orange-400 hover:bg-orange-500/30 transition-all duration-200"
            >
              <Plus className="w-4 h-4 mr-2" />
              New Mission
            </Button>
          </div>
        </div>
        <p className="text-gray-400">Coordinate and manage emergency response missions</p>
      </div>

      {/* Metrics Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <Card className="bg-black/50 border-orange-400/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-400 mb-1">Active Missions</p>
                <p className="text-2xl font-bold text-orange-400">{metrics.activeMissions}</p>
              </div>
              <Activity className="h-8 w-8 text-orange-400/50" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-blue-400/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-400 mb-1">Total Missions</p>
                <p className="text-2xl font-bold text-blue-400">{metrics.totalMissions}</p>
              </div>
              <Target className="h-8 w-8 text-blue-400/50" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-green-400/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-400 mb-1">Completed Today</p>
                <p className="text-2xl font-bold text-green-400">{metrics.completedToday}</p>
              </div>
              <CheckCircle className="h-8 w-8 text-green-400/50" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-cyan-400/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-400 mb-1">Avg. Completion</p>
                <p className="text-2xl font-bold text-cyan-400">{metrics.averageCompletionTime}m</p>
              </div>
              <Clock className="h-8 w-8 text-cyan-400/50" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-black/50 border-purple-400/50">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-400 mb-1">Active Personnel</p>
                <p className="text-2xl font-bold text-purple-400">{metrics.activePersonnel}</p>
              </div>
              <Users className="h-8 w-8 text-purple-400/50" />
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'missions' | 'details')}>
        <TabsList className="grid w-full grid-cols-2 mb-6 bg-black/50 border border-gray-700">
          <TabsTrigger 
            value="missions" 
            className="data-[state=active]:bg-orange-500/20 data-[state=active]:text-orange-300"
          >
            <Target className="w-4 h-4 mr-2" />
            All Missions
          </TabsTrigger>
          <TabsTrigger 
            value="details" 
            className="data-[state=active]:bg-orange-500/20 data-[state=active]:text-orange-300"
            disabled={!selectedMission}
          >
            <FileText className="w-4 h-4 mr-2" />
            Mission Details
          </TabsTrigger>
        </TabsList>

        <TabsContent value="missions" className="space-y-4">
          {/* Filters and Search */}
          <div className="flex items-center gap-4 mb-4">
            <div className="flex-1">
              <input
                type="text"
                placeholder="Search missions..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-4 py-2 bg-black/50 border border-gray-700 rounded-md text-white placeholder-gray-400 focus:outline-none focus:border-orange-400"
              />
            </div>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-4 py-2 bg-black/50 border border-gray-700 rounded-md text-white focus:outline-none focus:border-orange-400"
            >
              <option value="all">All Status</option>
              <option value="planning">Planning</option>
              <option value="active">Active</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {/* Missions List */}
          <div className="space-y-4">
            {filteredMissions.length === 0 ? (
              <Card className="bg-black/50 border-gray-700">
                <CardContent className="p-8 text-center">
                  <Target className="h-12 w-12 text-gray-600 mx-auto mb-4" />
                  <p className="text-gray-400">No missions found</p>
                </CardContent>
              </Card>
            ) : (
              filteredMissions.map(mission => (
                <Card 
                  key={mission.id} 
                  className="bg-black/50 border-orange-400/50 hover:border-orange-400 transition-all cursor-pointer"
                  onClick={() => handleMissionClick(mission)}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-2">
                          <h3 className="text-lg font-bold text-orange-300">{mission.name}</h3>
                          <Badge className={getStatusColor(mission.status)}>
                            {mission.status.replace('_', ' ').toUpperCase()}
                          </Badge>
                          <Badge className={getPriorityColor(mission.priority)}>
                            {mission.priority.toUpperCase()}
                          </Badge>
                        </div>
                        <p className="text-sm text-gray-400 mb-3">{mission.description}</p>
                        
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-3">
                          <div className="flex items-center gap-2 text-sm">
                            <MapPin className="w-4 h-4 text-cyan-400" />
                            <span className="text-gray-300">{mission.location.address}</span>
                          </div>
                          <div className="flex items-center gap-2 text-sm">
                            <Users className="w-4 h-4 text-blue-400" />
                            <span className="text-gray-300">
                              {mission.assigned_helpers.length + mission.assigned_responders.length} Personnel
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-sm">
                            <Radio className="w-4 h-4 text-red-400" />
                            <span className="text-gray-300">{mission.sos_events.length} SOS Events</span>
                          </div>
                          <div className="flex items-center gap-2 text-sm">
                            <Clock className="w-4 h-4 text-yellow-400" />
                            <span className="text-gray-300">{formatRelativeTime(mission.created_at)}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs text-gray-400">Progress</span>
                              <span className="text-xs text-gray-400">{mission.progress}%</span>
                            </div>
                            <Progress value={mission.progress} className="h-2" />
                          </div>
                          {mission.estimated_completion && (
                            <div className="text-xs text-gray-400">
                              ETA: {formatRelativeTime(mission.estimated_completion)}
                            </div>
                          )}
                        </div>
                      </div>
                      
                      <div className="flex flex-col gap-2 ml-4">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onMapFocus) {
                              onMapFocus(mission.location.latitude, mission.location.longitude);
                            }
                          }}
                          className="bg-cyan-500/20 text-cyan-300 border-cyan-400 hover:bg-cyan-500/30"
                        >
                          <Navigation className="w-4 h-4" />
                        </Button>
                        {mission.status !== 'completed' && mission.status !== 'cancelled' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCompleteMission(mission.id);
                            }}
                            className="bg-green-500/20 text-green-300 border-green-400 hover:bg-green-500/30"
                          >
                            <CheckCircle className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="details" className="space-y-4">
          {selectedMission ? (
            <>
              <Card className="bg-black/50 border-orange-400/50">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-orange-300 text-xl mb-2">{selectedMission.name}</CardTitle>
                      <div className="flex items-center gap-3">
                        <Badge className={getStatusColor(selectedMission.status)}>
                          {selectedMission.status.replace('_', ' ').toUpperCase()}
                        </Badge>
                        <Badge className={getPriorityColor(selectedMission.priority)}>
                          {selectedMission.priority.toUpperCase()}
                        </Badge>
                        <span className="text-sm text-gray-400">
                          Created {formatRelativeTime(selectedMission.created_at)}
                        </span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveTab('missions')}
                      className="bg-gray-500/20 text-gray-300 border-gray-400"
                    >
                      Back to Missions
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-gray-300 mb-2">Description</h4>
                    <p className="text-gray-400">{selectedMission.description}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <h4 className="text-sm font-medium text-gray-300 mb-2">Location</h4>
                      <div className="flex items-center gap-2 text-gray-400">
                        <MapPin className="w-4 h-4" />
                        <span>{selectedMission.location.address}</span>
                      </div>
                      <div className="text-xs text-gray-500 mt-1">
                        {selectedMission.location.latitude.toFixed(6)}, {selectedMission.location.longitude.toFixed(6)}
                      </div>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-300 mb-2">Coordinator</h4>
                      <p className="text-gray-400">{selectedMission.coordinator}</p>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-sm font-medium text-gray-300 mb-2">Progress</h4>
                    <div className="flex items-center gap-4 mb-2">
                      <Progress value={selectedMission.progress} className="flex-1 h-3" />
                      <span className="text-sm font-bold text-orange-400">{selectedMission.progress}%</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <h4 className="text-sm font-medium text-gray-300 mb-2">Assigned Personnel</h4>
                      <div className="space-y-2">
                        <div>
                          <p className="text-xs text-gray-400 mb-1">Helpers ({selectedMission.assigned_helpers.length})</p>
                          <div className="flex flex-wrap gap-2">
                            {selectedMission.assigned_helpers.length > 0 ? (
                              selectedMission.assigned_helpers.map((id, idx) => (
                                <Badge key={idx} className="bg-blue-500/20 text-blue-300 border-blue-400">
                                  Helper {idx + 1}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-xs text-gray-500">No helpers assigned</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <p className="text-xs text-gray-400 mb-1">Responders ({selectedMission.assigned_responders.length})</p>
                          <div className="flex flex-wrap gap-2">
                            {selectedMission.assigned_responders.length > 0 ? (
                              selectedMission.assigned_responders.map((id, idx) => (
                                <Badge key={idx} className="bg-purple-500/20 text-purple-300 border-purple-400">
                                  Responder {idx + 1}
                                </Badge>
                              ))
                            ) : (
                              <span className="text-xs text-gray-500">No responders assigned</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-300 mb-2">Related SOS Events</h4>
                      <div className="space-y-2">
                        {selectedMission.sos_events.length > 0 ? (
                          selectedMission.sos_events.map((id, idx) => (
                            <div key={idx} className="flex items-center gap-2 p-2 bg-gray-800/50 rounded">
                              <Radio className="w-4 h-4 text-red-400" />
                              <span className="text-sm text-gray-300">SOS Event {idx + 1}</span>
                            </div>
                          ))
                        ) : (
                          <span className="text-xs text-gray-500">No SOS events linked</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-sm font-medium text-gray-300 mb-2">Mission Notes</h4>
                    <div className="space-y-2">
                      {selectedMission.notes.length > 0 ? (
                        selectedMission.notes.map((note, idx) => (
                          <div key={idx} className="p-2 bg-gray-800/50 rounded text-sm text-gray-300">
                            {note}
                          </div>
                        ))
                      ) : (
                        <span className="text-xs text-gray-500">No notes available</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-4 border-t border-gray-700">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (onMapFocus) {
                          onMapFocus(selectedMission.location.latitude, selectedMission.location.longitude);
                        }
                      }}
                      className="bg-cyan-500/20 text-cyan-300 border-cyan-400 hover:bg-cyan-500/30"
                    >
                      <Navigation className="w-4 h-4 mr-2" />
                      View on Map
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="bg-blue-500/20 text-blue-300 border-blue-400 hover:bg-blue-500/30"
                    >
                      <UserPlus className="w-4 h-4 mr-2" />
                      Assign Personnel
                    </Button>
                    {selectedMission.status !== 'completed' && selectedMission.status !== 'cancelled' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCompleteMission(selectedMission.id)}
                        className="bg-green-500/20 text-green-300 border-green-400 hover:bg-green-500/30"
                      >
                        <CheckCircle className="w-4 h-4 mr-2" />
                        Complete Mission
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <Card className="bg-black/50 border-gray-700">
              <CardContent className="p-8 text-center">
                <Target className="h-12 w-12 text-gray-600 mx-auto mb-4" />
                <p className="text-gray-400">Select a mission to view details</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* Create Mission Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
          <Card className="bg-black/95 border-orange-400/50 w-full max-w-2xl">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-orange-300">Create New Emergency Mission</CardTitle>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreateModal(false)}
                  className="text-gray-400 hover:text-white"
                >
                  <XCircle className="w-4 h-4" />
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Alert className="bg-yellow-500/20 border-yellow-400/50 mb-4">
                <AlertDescription className="text-yellow-300">
                  Mission creation feature coming soon. This will allow you to create coordinated emergency response missions.
                </AlertDescription>
              </Alert>
              <Button
                onClick={() => setShowCreateModal(false)}
                className="w-full bg-orange-500/20 text-orange-300 border-orange-400 hover:bg-orange-500/30"
              >
                Close
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
