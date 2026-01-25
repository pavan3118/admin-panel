/**
 * Enhanced Map Filter Panel Component
 * Provides advanced filtering including ETA-based filters and POI filters
 */

import React, { useState, useEffect } from 'react';
import { Filter, X, SlidersHorizontal, Clock, MapPin, ChevronDown, ChevronUp } from 'lucide-react';
import { MapFilters } from '@/types/map';
import { MapMarker } from '@/types/sos';

interface Route {
  id: string;
  distance?: number; // in meters
  duration?: number; // in seconds
  eta?: string;
}

interface ExtendedMapFilters extends MapFilters {
  etaRange?: { min: number; max: number }; // in minutes
  poiCategories?: string[]; // POI categories to show
  distanceRange?: { min: number; max: number }; // in km
  priorityFilter?: string[]; // priority levels to show
  statusFilter?: string[]; // statuses to show
}

interface MapFilterPanelProps {
  filters: MapFilters;
  onFilterChange: (filters: MapFilters) => void;
  routes?: Route[];
  markers?: MapMarker[];
  collapsible?: boolean;
  className?: string;
}

export const MapFilterPanel: React.FC<MapFilterPanelProps> = ({
  filters,
  onFilterChange,
  routes = [],
  markers = [],
  collapsible = true,
  className = ""
}) => {
  const [isOpen, setIsOpen] = useState(!collapsible);
  const [localFilters, setLocalFilters] = useState<ExtendedMapFilters>({
    ...filters,
    etaRange: { min: 0, max: 120 }, // 0-120 minutes
    poiCategories: ['hospital', 'police', 'fire_station', 'pharmacy', 'clinic'],
    distanceRange: { min: 0, max: 50 }, // 0-50 km
    priorityFilter: ['critical', 'high', 'medium', 'low'],
    statusFilter: ['active', 'assigned', 'resolved']
  });

  // POI categories
  const poiCategoryOptions = [
    { id: 'hospital', label: '🏥 Hospital', color: '#ef4444' },
    { id: 'police', label: '🚔 Police', color: '#3b82f6' },
    { id: 'fire_station', label: '🚒 Fire Station', color: '#f59e0b' },
    { id: 'pharmacy', label: '💊 Pharmacy', color: '#10b981' },
    { id: 'clinic', label: '🏥 Clinic', color: '#8b5cf6' },
  ];

  // Priority options
  const priorityOptions = [
    { id: 'critical', label: 'Critical', color: '#dc2626' },
    { id: 'high', label: 'High', color: '#ea580c' },
    { id: 'medium', label: 'Medium', color: '#ca8a04' },
    { id: 'low', label: 'Low', color: '#16a34a' },
  ];

  // Update local filters when props change
  useEffect(() => {
    setLocalFilters(prev => ({ ...prev, ...filters }));
  }, [filters]);

  // Handle filter toggle
  const handleToggle = (key: keyof MapFilters) => {
    const newFilters = { ...localFilters, [key]: !localFilters[key] };
    setLocalFilters(newFilters);
    onFilterChange({
      showSOS: newFilters.showSOS,
      showHelpers: newFilters.showHelpers,
      showResponders: newFilters.showResponders,
      showHospitals: newFilters.showHospitals,
      showUsers: newFilters.showUsers,
      showRoutes: newFilters.showRoutes,
      showClusters: newFilters.showClusters,
      showHeatmap: newFilters.showHeatmap,
      showMarkers: newFilters.showMarkers,
    });
  };

  // Handle ETA range change
  const handleETARangeChange = (min: number, max: number) => {
    setLocalFilters(prev => ({ ...prev, etaRange: { min, max } }));
    // Auto-apply ETA filter
    // Note: This would need to be implemented in the parent component
    // to actually filter routes based on ETA
  };

  // Handle POI category toggle
  const handlePOICategoryToggle = (categoryId: string) => {
    setLocalFilters(prev => {
      const categories = prev.poiCategories || [];
      const newCategories = categories.includes(categoryId)
        ? categories.filter(c => c !== categoryId)
        : [...categories, categoryId];
      return { ...prev, poiCategories: newCategories };
    });
    // Auto-apply POI filter
    // Note: This would need to be implemented in the parent component
  };

  // Handle priority toggle
  const handlePriorityToggle = (priorityId: string) => {
    setLocalFilters(prev => {
      const priorities = prev.priorityFilter || [];
      const newPriorities = priorities.includes(priorityId)
        ? priorities.filter(p => p !== priorityId)
        : [...priorities, priorityId];
      return { ...prev, priorityFilter: newPriorities };
    });
  };

  // Handle reset
  const handleReset = () => {
    const defaultFilters: ExtendedMapFilters = {
      showSOS: true,
      showHelpers: true,
      showResponders: true,
      showHospitals: true,
      showUsers: false,
      showRoutes: true,
      showClusters: true,
      showHeatmap: false,
      showMarkers: true,
      etaRange: { min: 0, max: 120 },
      poiCategories: ['hospital', 'police', 'fire_station', 'pharmacy', 'clinic'],
      distanceRange: { min: 0, max: 50 },
      priorityFilter: ['critical', 'high', 'medium', 'low'],
      statusFilter: ['active', 'assigned', 'resolved']
    };
    setLocalFilters(defaultFilters);
    onFilterChange({
      showSOS: defaultFilters.showSOS,
      showHelpers: defaultFilters.showHelpers,
      showResponders: defaultFilters.showResponders,
      showHospitals: defaultFilters.showHospitals,
      showUsers: defaultFilters.showUsers,
      showRoutes: defaultFilters.showRoutes,
      showClusters: defaultFilters.showClusters,
      showHeatmap: defaultFilters.showHeatmap,
      showMarkers: defaultFilters.showMarkers,
    });
  };

  // Calculate route statistics for ETA filter
  const routeStats = routes.length > 0 ? {
    minETA: Math.min(...routes.map(r => r.duration ? Math.round(r.duration / 60) : 0)),
    maxETA: Math.max(...routes.map(r => r.duration ? Math.round(r.duration / 60) : 120)),
    avgETA: Math.round(routes.reduce((sum, r) => sum + (r.duration ? Math.round(r.duration / 60) : 0), 0) / routes.length)
  } : null;

  return (
    <div className={`bg-black/90 border border-cyan-400/50 rounded-lg shadow-xl ${className}`}>
      {/* Header */}
      <div
        className={`flex items-center justify-between p-4 cursor-pointer ${collapsible ? 'hover:bg-cyan-500/10' : ''}`}
        onClick={() => collapsible && setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-2">
          <Filter className="w-5 h-5 text-cyan-400" />
          <h3 className="text-lg font-semibold text-cyan-300">Filters</h3>
        </div>
        {collapsible && (
          <div className="text-cyan-400">
            {isOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        )}
      </div>

      {/* Content */}
      {isOpen && (
        <div className="p-4 space-y-6 border-t border-cyan-400/20 max-h-[600px] overflow-y-auto">
          {/* Basic Filters */}
          <div>
            <h4 className="text-sm font-semibold text-cyan-300 mb-3 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" />
              Marker Types
            </h4>
            <div className="space-y-2">
              {[
                { key: 'showSOS', label: '🚨 SOS Events', icon: '🚨' },
                { key: 'showHelpers', label: '🆘 Helpers', icon: '🆘' },
                { key: 'showResponders', label: '🚑 Responders', icon: '🚑' },
                { key: 'showHospitals', label: '🏥 Hospitals', icon: '🏥' },
                { key: 'showUsers', label: '👤 Users', icon: '👤' },
              ].map(({ key, label }) => (
                <label
                  key={key}
                  className="flex items-center gap-2 cursor-pointer hover:bg-cyan-500/10 p-2 rounded transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={localFilters[key as keyof MapFilters] as boolean}
                    onChange={() => handleToggle(key as keyof MapFilters)}
                    className="w-4 h-4 rounded border-cyan-400/50 bg-black/50 text-cyan-500 focus:ring-cyan-500 focus:ring-offset-0"
                  />
                  <span className="text-sm text-gray-300">{label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Route Filters */}
          <div>
            <h4 className="text-sm font-semibold text-cyan-300 mb-3 flex items-center gap-2">
              <MapPin className="w-4 h-4" />
              Routes
            </h4>
            <div className="space-y-2">
              <label className="flex items-center gap-2 cursor-pointer hover:bg-cyan-500/10 p-2 rounded transition-colors">
                <input
                  type="checkbox"
                  checked={localFilters.showRoutes}
                  onChange={() => handleToggle('showRoutes')}
                  className="w-4 h-4 rounded border-cyan-400/50 bg-black/50 text-cyan-500 focus:ring-cyan-500 focus:ring-offset-0"
                />
                <span className="text-sm text-gray-300">Show Routes</span>
              </label>
              
              {/* ETA Filter */}
              {routes.length > 0 && routeStats && (
                <div className="ml-6 mt-2 p-3 bg-black/30 rounded border border-cyan-400/20">
                  <div className="flex items-center gap-2 mb-2">
                    <Clock className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-medium text-cyan-300">ETA Range (minutes)</span>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-gray-400">
                      <span>Min: {localFilters.etaRange?.min || 0} min</span>
                      <span className="mx-2">-</span>
                      <span>Max: {localFilters.etaRange?.max || 120} min</span>
                    </div>
                    <div className="text-xs text-gray-500">
                      Avg: {routeStats.avgETA} min | Range: {routeStats.minETA}-{routeStats.maxETA} min
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      step={5}
                      value={localFilters.etaRange?.max || 120}
                      onChange={(e) => handleETARangeChange(localFilters.etaRange?.min || 0, parseInt(e.target.value))}
                      className="w-full h-2 bg-cyan-400/20 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* POI Filters */}
          <div>
            <h4 className="text-sm font-semibold text-cyan-300 mb-3 flex items-center gap-2">
              <MapPin className="w-4 h-4" />
              POI Categories
            </h4>
            <div className="grid grid-cols-2 gap-2">
              {poiCategoryOptions.map(category => (
                <label
                  key={category.id}
                  className="flex items-center gap-2 cursor-pointer hover:bg-cyan-500/10 p-2 rounded transition-colors border border-cyan-400/20"
                >
                  <input
                    type="checkbox"
                    checked={localFilters.poiCategories?.includes(category.id) || false}
                    onChange={() => handlePOICategoryToggle(category.id)}
                    className="w-4 h-4 rounded border-cyan-400/50 bg-black/50 text-cyan-500 focus:ring-cyan-500 focus:ring-offset-0"
                  />
                  <span className="text-xs text-gray-300">{category.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Priority Filters */}
          <div>
            <h4 className="text-sm font-semibold text-cyan-300 mb-3">Priority</h4>
            <div className="grid grid-cols-2 gap-2">
              {priorityOptions.map(priority => (
                <label
                  key={priority.id}
                  className="flex items-center gap-2 cursor-pointer hover:bg-cyan-500/10 p-2 rounded transition-colors border border-cyan-400/20"
                >
                  <input
                    type="checkbox"
                    checked={localFilters.priorityFilter?.includes(priority.id) || false}
                    onChange={() => handlePriorityToggle(priority.id)}
                    className="w-4 h-4 rounded border-cyan-400/50 bg-black/50 text-cyan-500 focus:ring-cyan-500 focus:ring-offset-0"
                  />
                  <span className="text-xs text-gray-300" style={{ color: priority.color }}>
                    {priority.label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Advanced Options */}
          <div>
            <h4 className="text-sm font-semibold text-cyan-300 mb-3">Advanced</h4>
            <div className="space-y-2">
              <label className="flex items-center gap-2 cursor-pointer hover:bg-cyan-500/10 p-2 rounded transition-colors">
                <input
                  type="checkbox"
                  checked={localFilters.showClusters}
                  onChange={() => handleToggle('showClusters')}
                  className="w-4 h-4 rounded border-cyan-400/50 bg-black/50 text-cyan-500 focus:ring-cyan-500 focus:ring-offset-0"
                />
                <span className="text-sm text-gray-300">Show Clusters</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer hover:bg-cyan-500/10 p-2 rounded transition-colors">
                <input
                  type="checkbox"
                  checked={localFilters.showHeatmap}
                  onChange={() => handleToggle('showHeatmap')}
                  className="w-4 h-4 rounded border-cyan-400/50 bg-black/50 text-cyan-500 focus:ring-cyan-500 focus:ring-offset-0"
                />
                <span className="text-sm text-gray-300">Show Heatmap</span>
              </label>
            </div>
          </div>

          {/* Reset Button */}
          <div className="pt-4 border-t border-cyan-400/20">
            <button
              onClick={handleReset}
              className="w-full px-4 py-2 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 rounded-md text-cyan-300 text-sm font-medium transition-colors"
            >
              Reset Filters
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
