/**
 * Map My India Map Component
 * Uses Leaflet.js for rendering Map My India maps
 * Replaces Mapbox GL JS implementation
 */

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MAPMYINDIA_CONFIG } from '@/lib/mapmyindia';
import { MapMarker } from '@/types/sos';
import { MapFilters } from '@/types/map';
import { debounce } from '@/lib/utils';
import { OverpassProxyService } from '@/lib/services/overpassProxyService';

// Fix for default marker icons in Leaflet
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

const DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

interface Route {
  id: string;
  coordinates: [number, number][]; // [lat, lng] format for Leaflet
  color?: string;
  weight?: number;
  opacity?: number;
  distance?: number; // Total distance in meters
  duration?: number; // Total duration in seconds
  eta?: string; // Estimated time of arrival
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
}

interface MapMyIndiaMapProps {
  markers: MapMarker[];
  filters: MapFilters;
  onMarkerClick?: (marker: MapMarker) => void;
  mapRef?: any;
  setMapRef?: (ref: any) => void;
  mapStyle?: string;
  showClustering?: boolean;
  enableAnimations?: boolean;
  showMyLocation?: boolean; // Show "Get My Location" button (deprecated - use showRouteToTriggers)
  onLocationPinned?: (location: { lat: number; lng: number; accuracy?: number }) => void;
  routes?: Route[]; // Routes/polylines to display
  showRouteToTriggers?: boolean; // Show "Show Route to Triggers" button
  onShowRouteToTriggers?: () => void; // Callback when button is clicked
  isCalculatingRoutes?: boolean; // Loading state for route calculation
  showMarkerInfoCards?: boolean; // Show hover info cards for markers
  infoCardStyle?: 'hover' | 'floating' | 'inline'; // Style of info cards
}

export const MapMyIndiaMap: React.FC<MapMyIndiaMapProps> = ({
  markers,
  filters,
  onMarkerClick,
  mapRef,
  setMapRef,
  mapStyle = 'standard',
  showClustering = true,
  enableAnimations = true,
  showMyLocation = true,
  onLocationPinned,
  routes = [],
  showRouteToTriggers = true,
  onShowRouteToTriggers,
  isCalculatingRoutes = false,
  showMarkerInfoCards = true,
  infoCardStyle = 'hover'
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markersRef = useRef<{ [key: string]: L.Marker }>({});
  const routesRef = useRef<{ [key: string]: L.Polyline }>({});
  const routeLabelsRef = useRef<{ [key: string]: L.Marker }>({});
  const routeDotsRef = useRef<{ [key: string]: any[] }>({}); // Store animated dots for each route
  const myLocationMarkerRef = useRef<L.Marker | null>(null);
  const currentTileLayerRef = useRef<L.TileLayer | null>(null);
  const poiMarkersRef = useRef<{ [key: string]: L.Marker }>({});
  const infoCardTooltipsRef = useRef<{ [key: string]: L.Tooltip }>({});
  const hoverTimeoutRef = useRef<{ [key: string]: NodeJS.Timeout }>({});
  const lastMarkerSignatureRef = useRef<string | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [isGettingLocation, setIsGettingLocation] = useState(false);
  const [mapViewType, setMapViewType] = useState<'default' | 'satellite' | 'dark'>('default');
  const [poisLoaded, setPoisLoaded] = useState(false);

  // Add custom CSS for route popups, ETA labels, and marker animations
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `
      /* Prevent popup blinking/flickering */
      .leaflet-popup {
        transition: opacity 0.2s ease-in-out;
      }
      
      .leaflet-popup-content-wrapper {
        transition: none !important;
        animation: none !important;
      }
      
      .route-popup .leaflet-popup-content-wrapper {
        background: white;
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
        border: 2px solid #e5e7eb;
      }
      .route-popup .leaflet-popup-tip {
        background: white;
        border: 2px solid #e5e7eb;
        border-top: none;
        border-left: none;
      }
      .route-popup .leaflet-popup-close-button {
        font-size: 20px;
        color: #6b7280;
        padding: 4px 8px;
      }
      .route-popup .leaflet-popup-close-button:hover {
        color: #1f2937;
      }
      .route-eta-label,
      .route-eta-callout {
        pointer-events: none;
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
      }
      .route-eta-label .leaflet-marker-icon,
      .route-eta-callout .leaflet-marker-icon {
        background: transparent !important;
        border: none !important;
        box-shadow: none !important;
      }
      .route-eta-callout {
        z-index: 2000 !important;
      }
      
      /* Marker Animations */
      @keyframes pulseSOS {
        0%, 100% {
          transform: rotate(-45deg) scale(1);
          opacity: 1;
          box-shadow: 0 2px 4px rgba(0,0,0,0.3), 0 0 0 0 rgba(239, 68, 68, 0.7);
        }
        50% {
          transform: rotate(-45deg) scale(1.1);
          opacity: 0.9;
          box-shadow: 0 2px 4px rgba(0,0,0,0.3), 0 0 0 10px rgba(239, 68, 68, 0);
        }
      }
      
      @keyframes fadeIn {
        from {
          opacity: 0;
          transform: scale(0.8);
        }
        to {
          opacity: 1;
          transform: scale(1);
        }
      }
      
      /* Active SOS marker pulse animation */
      .marker-sos.pulse-active {
        animation: pulseSOS 2s ease-in-out infinite;
      }
      
      /* Marker fade-in animation */
      .custom-marker {
        animation: fadeIn 0.3s ease-out;
      }
      
      /* Route animation for moving dots */
      @keyframes routeFlow {
        0% {
          offset-distance: 0%;
        }
        100% {
          offset-distance: 100%;
        }
      }
      
      .route-dot {
        animation: routeFlow 3s linear infinite;
        offset-path: path('M 0,0');
      }
      
      /* Moving dot pulse animation */
      @keyframes pulseDot {
        0%, 100% {
          transform: scale(1);
          opacity: 1;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3), 0 0 0 0 rgba(66, 133, 244, 0.7);
        }
        50% {
          transform: scale(1.2);
          opacity: 0.9;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3), 0 0 0 8px rgba(66, 133, 244, 0);
        }
      }
      
      .route-moving-dot {
        pointer-events: none;
      }
      
      /* Marker Info Card Styles */
      .marker-info-card {
        background: rgba(0, 0, 0, 0.95) !important;
        border: 1px solid rgba(0, 255, 247, 0.5) !important;
        border-radius: 8px !important;
        padding: 8px 12px !important;
        color: white !important;
        font-size: 12px !important;
        font-family: 'Courier New', monospace !important;
        max-width: 200px !important;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5), 0 0 8px rgba(0, 255, 247, 0.3) !important;
        pointer-events: none !important;
        z-index: 1000 !important;
      }
      
      .marker-info-card-title {
        font-weight: bold;
        color: #00fff7;
        margin-bottom: 4px;
        font-size: 13px;
      }
      
      .marker-info-card-content {
        color: #cccccc;
        line-height: 1.4;
      }
      
      .marker-info-card-hover {
        opacity: 0;
        transition: opacity 0.2s ease-in-out;
      }
      
      .marker-info-card-hover.visible {
        opacity: 1;
      }
    `;
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, []);

  // Initialize Map My India map with Leaflet
  useEffect(() => {
    if (!mapContainer.current || map.current) return;

    // Initialize map first (without tiles, we'll add them after)
    map.current = L.map(mapContainer.current, {
      center: MAPMYINDIA_CONFIG.center,
      zoom: MAPMYINDIA_CONFIG.zoom,
      zoomControl: false,
    });

    // Initialize tiles - Use OpenStreetMap for default view
    const osmTileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors | Map data: Map My India APIs',
      maxZoom: 19,
      minZoom: MAPMYINDIA_CONFIG.minZoom,
      subdomains: ['a', 'b', 'c'],
    });

    osmTileLayer.addTo(map.current!);
    currentTileLayerRef.current = osmTileLayer;
    
    // Add tile loading error handling
    osmTileLayer.on('tileerror', (error, tile) => {
      console.error('❌ Tile loading error:', error);
      console.warn('⚠️ Failed to load tile:', tile.url);
      // Could add error indicator or fallback tiles here
    });
    
    console.log('✅ OpenStreetMap tiles loaded (Map My India tiles will be added once OAuth is configured)');

    // Add zoom control
    L.control.zoom({
      position: 'bottomright'
    }).addTo(map.current);

    // Add scale control - positioned to avoid attribution overlap
    const scaleControl = L.control.scale({
      position: 'bottomleft',
      metric: true,
      imperial: false
    });
    scaleControl.addTo(map.current);

    // Adjust attribution control to prevent text truncation
    if (map.current.attributionControl) {
      map.current.attributionControl.setPrefix('');
      // Set custom options for attribution
      const attributionEl = map.current.attributionControl.getContainer();
      if (attributionEl) {
        attributionEl.style.maxWidth = 'calc(100% - 50px)';
        attributionEl.style.whiteSpace = 'normal';
        attributionEl.style.wordWrap = 'break-word';
        attributionEl.style.fontSize = '10px';
        attributionEl.style.lineHeight = '1.2';
        attributionEl.style.padding = '2px 4px';
      }
    }

    // Map load event
    map.current.whenReady(() => {
      setMapLoaded(true);
      console.log('✅ Leaflet map initialized successfully');
      console.log('✅ Map tiles should now be visible');
      console.log('Note: Using OpenStreetMap tiles. Map My India tiles require OAuth token configuration.');
      
      // Force map to resize to fill container
      setTimeout(() => {
        if (map.current) {
          map.current.invalidateSize();
        }
      }, 100);
    });

    // Handle window resize to ensure map fills container - debounced to prevent multiple rapid calls
    const debouncedInvalidateSize = debounce(() => {
      if (map.current) {
        map.current.invalidateSize();
      }
    }, 250);

    const handleResize = () => {
      debouncedInvalidateSize();
    };

    window.addEventListener('resize', handleResize);

    // Handle map errors
    map.current.on('error', (e) => {
      console.error('Map error:', e);
    });

    // Set map reference - Leaflet map already has setView method, don't overwrite it!
    if (setMapRef && map.current) {
      // Add flyTo helper method for compatibility (Leaflet doesn't have native flyTo)
      // But DON'T overwrite setView - it already exists!
      const mapInstance: any = map.current;
      
      // Only add flyTo if it doesn't exist or we need to override it
      if (!mapInstance.flyTo) {
        mapInstance.flyTo = (options: { center: [number, number]; zoom: number; duration?: number }) => {
          if (map.current) {
            // Leaflet uses setView with animate option instead of flyTo
            // Convert duration from milliseconds to seconds (Leaflet uses seconds)
            const duration = (options.duration || 2000) / 1000;
            map.current.setView(options.center, options.zoom, {
              animate: true,
              duration: duration,
              easeLinearity: 0.25
            });
          }
        };
      }
      
      setMapRef(mapInstance);
    }

    // Cleanup
    return () => {
      window.removeEventListener('resize', handleResize);
      // Clean up POI markers
      Object.values(poiMarkersRef.current).forEach(marker => {
        map.current?.removeLayer(marker);
      });
      poiMarkersRef.current = {};
      infoCardTooltipsRef.current = {};
      // Clean up route animations
      Object.values(routeDotsRef.current).forEach(dots => {
        cleanupRouteAnimation(dots);
      });
      routeDotsRef.current = {};
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    };
  }, [setMapRef]);

  // Invalidate map size when container size changes or map loads
  useEffect(() => {
    if (map.current && mapLoaded) {
      // Small delay to ensure DOM is updated
      const timeoutId = setTimeout(() => {
        map.current?.invalidateSize();
      }, 100);
      return () => clearTimeout(timeoutId);
    }
  }, [mapLoaded]);

  // Create marker element with animations
  const createMarkerIcon = useCallback((type: string, color: string = '#3b82f6', isActive: boolean = false) => {
    // Add pulse animation class for active SOS markers
    const animationClass = type === 'sos' && isActive ? 'pulse-active' : '';
    
    const markerHtmlStyles = `
      background-color: ${color};
      width: 30px;
      height: 30px;
      display: block;
      left: -15px;
      top: -15px;
      position: relative;
      border-radius: 50% 50% 50% 0;
      border: 3px solid #ffffff;
      transform: rotate(-45deg);
      box-shadow: 0 2px 4px rgba(0,0,0,0.3);
    `;

    const icon = L.divIcon({
      className: `custom-marker marker-${type} ${animationClass}`,
      html: `<span style="${markerHtmlStyles}"></span>`,
      iconSize: [30, 30],
      iconAnchor: [15, 30],
      popupAnchor: [0, -30]
    });

    return icon;
  }, []);

  // Memoize filtered markers to prevent unnecessary updates
  const filteredMarkers = useMemo(() => {
    // Map marker types to filter keys correctly
    const getFilterKey = (type: string): keyof MapFilters => {
      const typeToFilterMap: Record<string, keyof MapFilters> = {
        'sos': 'showSOS',
        'helper': 'showHelpers',
        'responder': 'showResponders',
        'hospital': 'showHospitals',
        'user': 'showUsers',
      };
      return typeToFilterMap[type] || 'showMarkers';
    };

    // First check if markers are globally enabled
    if (!filters.showMarkers) {
      console.log('🚫 Markers globally disabled');
      return [];
    }

    // Filter markers based on filter settings
    return markers.filter(marker => {
      // Then check type-specific filter
      const filterKey = getFilterKey(marker.type);
      const isEnabled = filters[filterKey] !== false;
      
      if (!isEnabled) {
        console.log(`🚫 Marker type "${marker.type}" filtered out (filter key: ${filterKey}, value: ${filters[filterKey]})`);
      }
      
      return isEnabled;
    });
  }, [markers, filters]);

  // Update markers (only when the set of marker ids changes to avoid redundant re-renders)
  useEffect(() => {
    if (!map.current || !mapLoaded) return;

    const signature = filteredMarkers.map(m => m.id).sort().join(',');
    if (lastMarkerSignatureRef.current === signature && Object.keys(markersRef.current).length === filteredMarkers.length) {
      return;
    }
    lastMarkerSignatureRef.current = signature;

    // Track which popups are currently open before clearing markers
    const openPopupMarkerIds = new Set<string>();
    Object.entries(markersRef.current).forEach(([id, marker]) => {
      if (marker.isPopupOpen()) {
        openPopupMarkerIds.add(id);
      }
    });

    // Clear existing markers and tooltips
    Object.values(markersRef.current).forEach(marker => {
      map.current?.removeLayer(marker);
      // Tooltips are automatically removed when marker is removed
    });
    Object.values(hoverTimeoutRef.current).forEach(timeout => {
      clearTimeout(timeout);
    });
    markersRef.current = {};
    infoCardTooltipsRef.current = {};
    hoverTimeoutRef.current = {};

    console.log(`📍 Total markers: ${markers.length}, Filtered markers: ${filteredMarkers.length}`);

    // Add markers to map - use memoized filteredMarkers
    filteredMarkers.forEach(marker => {
        console.log(`📍 Adding marker: ${marker.id}, type: ${marker.type}, lat: ${marker.latitude}, lng: ${marker.longitude}`);
        
        // Determine marker color based on type
        let markerColor = '#3b82f6';
        if (marker.type === 'sos') markerColor = '#ef4444';
        else if (marker.type === 'helper') markerColor = '#22c55e';
        else if (marker.type === 'responder') markerColor = '#3b82f6';
        else if (marker.type === 'hospital') markerColor = '#8b5cf6';

        // Check if SOS marker is active (for pulse animation)
        const isActive = marker.type === 'sos' && (
          (marker as any).status === 'active' || 
          (marker as any).properties?.status === 'active' ||
          !(marker as any).status || // Default to active if no status
          (marker as any).properties?.emergency_status === 'active'
        );

        const markerIcon = createMarkerIcon(marker.type, markerColor, isActive);
        
        // Leaflet uses [lat, lng] format
        const leafletMarker = L.marker(
          [marker.latitude, marker.longitude],
          { icon: markerIcon }
        ).addTo(map.current!);

        console.log(`✅ Marker added to map: ${marker.id} at [${marker.latitude}, ${marker.longitude}]`);

        // Add info card (hover tooltip) if enabled
        if (showMarkerInfoCards && marker.popup) {
          // Extract text content from HTML
          const textContent = marker.popup.content.replace(/<[^>]*>/g, '').trim();
          const truncatedContent = textContent.length > 100 ? textContent.substring(0, 100) + '...' : textContent;
          
          const infoCardContent = `
            <div class="marker-info-card">
              <div class="marker-info-card-title">${marker.popup.title}</div>
              <div class="marker-info-card-content">${truncatedContent}</div>
            </div>
          `;
          
          if (infoCardStyle === 'hover') {
            // Hover-based tooltip (default Leaflet behavior)
            leafletMarker.bindTooltip(infoCardContent, {
              permanent: false,
              direction: 'top',
              className: 'marker-info-card',
              offset: [0, -35]
            });
          } else if (infoCardStyle === 'floating') {
            // Permanent floating tooltip
            const tooltip = leafletMarker.bindTooltip(infoCardContent, {
              permanent: true,
              direction: 'top',
              className: 'marker-info-card',
              offset: [0, -35]
            });
            tooltip.openTooltip();
            infoCardTooltipsRef.current[marker.id] = tooltip;
          } else {
            // Inline tooltip (always visible, similar to floating)
            const tooltip = leafletMarker.bindTooltip(infoCardContent, {
              permanent: true,
              direction: 'top',
              className: 'marker-info-card',
              offset: [0, -35]
            });
            tooltip.openTooltip();
            infoCardTooltipsRef.current[marker.id] = tooltip;
          }
        }

        // Add popup if marker has popup data
        if (marker.popup) {
          const popupContent = `
          <div style="padding: 8px; min-width: 200px;">
            <h3 style="margin: 0 0 8px 0; font-weight: bold; color: #333;">
              ${marker.popup.title}
            </h3>
            <div style="color: #666; font-size: 14px;">
              ${marker.popup.content}
            </div>
            ${marker.popup.actions && marker.popup.actions.length > 0 ? `
            <div style="margin-top: 8px; display: flex; gap: 4px;">
              ${marker.popup.actions.map((action: any) => `
                <button onclick="window.handleMarkerAction && window.handleMarkerAction('${action.id || ''}')" 
                        style="padding: 4px 8px; background: #3b82f6; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px;">
                  ${action.label || 'Action'}
                </button>
              `).join('')}
            </div>
            ` : ''}
          </div>
        `;
          leafletMarker.bindPopup(popupContent, {
            autoClose: true,
            closeOnClick: false,
            autoPan: true
          });
          
          // Only auto-open popup if:
          // 1. Marker has autoOpenPopup flag AND popup wasn't previously open, OR
          // 2. Popup was previously open (preserve state)
          const shouldOpenPopup = (marker as any).autoOpenPopup && !openPopupMarkerIds.has(marker.id);
          const wasPreviouslyOpen = openPopupMarkerIds.has(marker.id);
          
          if (shouldOpenPopup || wasPreviouslyOpen) {
            setTimeout(() => {
              if (leafletMarker && map.current) {
                leafletMarker.openPopup();
                console.log(`📌 Popup opened for marker: ${marker.id} (${wasPreviouslyOpen ? 'restored' : 'auto'})`);
              }
            }, wasPreviouslyOpen ? 100 : 800); // Faster restore for previously open popups
          }
        }

        // Add click event
        leafletMarker.on('click', () => {
          onMarkerClick?.(marker);
        });

        markersRef.current[marker.id] = leafletMarker;
      });
  }, [filteredMarkers, mapLoaded, onMarkerClick, createMarkerIcon]);

  // Update routes/polylines
  useEffect(() => {
    console.log(`🗺️ Route rendering effect triggered:`, {
      mapExists: !!map.current,
      mapLoaded,
      showRoutes: filters.showRoutes,
      routesCount: routes.length,
      routes: routes.map(r => ({ id: r.id, coordsCount: r.coordinates?.length || 0 }))
    });

    if (!map.current) {
      console.warn('⚠️ Map not initialized yet');
      return;
    }
    
    if (!mapLoaded) {
      console.warn('⚠️ Map not loaded yet');
      return;
    }
    
    if (!filters.showRoutes) {
      console.warn('⚠️ Routes filter is OFF');
      return;
    }

    // Remove existing routes, labels, and animated dots
    Object.values(routesRef.current).forEach(route => {
      map.current?.removeLayer(route);
    });
    Object.values(routeLabelsRef.current).forEach(label => {
      map.current?.removeLayer(label);
    });
    // Clean up animated dots
    Object.values(routeDotsRef.current).forEach(dots => {
      cleanupRouteAnimation(dots);
    });
    routesRef.current = {};
    routeLabelsRef.current = {};
    routeDotsRef.current = {};

    console.log(`🗺️ Rendering ${routes.length} routes on map`);

    // Add new routes with highlighted styling
    routes.forEach((route, index) => {
      if (!route.coordinates || route.coordinates.length < 2) {
        console.warn(`⚠️ Route ${route.id} has invalid coordinates:`, route.coordinates?.length || 0);
        return;
      }

      console.log(`🗺️ Rendering route ${route.id}: ${route.coordinates.length} road-following points, color: ${route.color}`);

      // Routes use coordinates from MapMyIndia Directions API which follow actual roads
      // Determine if this is the primary route (first route or Admin->User route)
      const isPrimaryRoute = index === 0 || route.id.includes('admin-user');
      
      // Use bright blue color for all routes (like Google Maps)
      // Primary routes get brighter blue, alternatives get slightly darker
      const routeColor = route.color || (isPrimaryRoute ? '#4285F4' : '#60A5FA'); // Google Maps blue (#4285F4) or lighter blue
      const routeWeight = isPrimaryRoute ? 8 : 6; // Thick enough to be clearly visible
      
      // Create highlighted route with shadow/outline effect (like Google Maps)
      // First add a white/light shadow line (wider, behind) for better visibility on any map background
      const shadowPolyline = L.polyline(route.coordinates, {
        color: '#ffffff',
        weight: routeWeight + 4, // White shadow outline
        opacity: 0.8,
        lineJoin: 'round',
        lineCap: 'round'
      }).addTo(map.current!);

      // Then add the main bright blue route (on top) - follows roads from Directions API
      const polyline = L.polyline(route.coordinates, {
        color: routeColor, // Bright blue like Google Maps
        weight: routeWeight, // Thick and visible
        opacity: 1.0, // Full opacity for clear visibility
        lineJoin: 'round',
        lineCap: 'round',
        dashArray: route.color === '#22c55e' ? '10, 5' : undefined // Dashed only for responder-admin route
      }).addTo(map.current!);

      // Add route drawing animation if enabled
      if (enableAnimations) {
        createRouteDrawingAnimation(route, polyline, {
          drawingDuration: 1500 // 1.5 seconds
        });
      }

      // Add moving dots animation if enabled
      if (enableAnimations && map.current) {
        try {
          const dots = createMovingDot(route, map.current, {
            speed: 15, // 15 seconds for one complete cycle
            dotSize: 10,
            dotColor: routeColor,
            dotCount: 1 // One dot per route (can be increased)
          });
          routeDotsRef.current[route.id] = dots;
          console.log(`✅ Added ${dots.length} animated dot(s) to route ${route.id}`);
        } catch (error) {
          console.warn('⚠️ Failed to create route animation:', error);
        }
      }

      // Add subtle outer glow for better visibility (like the image)
      if (isPrimaryRoute) {
        const glowPolyline = L.polyline(route.coordinates, {
          color: routeColor,
          weight: routeWeight + 3,
          opacity: 0.15,
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(map.current!);
        routesRef.current[`${route.id}-glow`] = glowPolyline;
      }

      // Add popup with route info and ETA
      if (route.distance && route.duration) {
        const distanceKm = (route.distance / 1000).toFixed(2);
        const durationMin = Math.round(route.duration / 60);
        const durationSec = route.duration % 60;
        const etaText = route.eta || `${durationMin} min ${durationSec > 0 ? durationSec + ' sec' : ''}`;
        
        // Get route label from segments
        const routeLabel = route.routeInfo?.segments?.[0] 
          ? `${route.routeInfo.segments[0].from} → ${route.routeInfo.segments[0].to}`
          : 'Route';
        
        const popupContent = `
          <div style="padding: 12px; min-width: 280px; font-family: system-ui, sans-serif; background: white; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
            <h3 style="margin: 0 0 12px 0; font-weight: 700; color: #1f2937; font-size: 16px; border-bottom: 3px solid ${route.color || '#3b82f6'}; padding-bottom: 8px; display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 20px;">🗺️</span>
              <span>${routeLabel}</span>
            </h3>
            <div style="color: #4b5563; font-size: 14px; line-height: 1.8;">
              <div style="margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center;">
                <strong style="color: #374151; font-size: 13px;">Distance:</strong>
                <span style="font-weight: 600; color: #1f2937; font-size: 15px;">${distanceKm} km</span>
              </div>
              <div style="margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center;">
                <strong style="color: #374151; font-size: 13px;">Duration:</strong>
                <span style="font-weight: 600; color: #1f2937; font-size: 15px;">${durationMin} min ${durationSec > 0 ? durationSec + ' sec' : ''}</span>
              </div>
              <div style="margin-bottom: 12px; padding: 10px; background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border-radius: 6px; border: 2px solid #22c55e;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <strong style="color: #166534; font-size: 14px; display: flex; align-items: center; gap: 6px;">
                    <span style="font-size: 18px;">⏱️</span>
                    <span>Estimated Arrival:</span>
                  </strong>
                  <span style="color: #059669; font-weight: 700; font-size: 18px; text-shadow: 0 1px 2px rgba(0,0,0,0.1);">${etaText}</span>
                </div>
              </div>
              ${route.routeInfo && route.routeInfo.segments ? `
              <div style="margin-top: 12px; padding-top: 12px; border-top: 2px solid #e5e7eb;">
                <strong style="color: #374151; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Route Details:</strong>
                <div style="margin-top: 8px; font-size: 12px; color: #6b7280;">
                  ${route.routeInfo.segments.map((seg, idx) => `
                    <div style="margin: 6px 0; padding: 6px; background: #f9fafb; border-radius: 4px; border-left: 3px solid ${route.color || '#3b82f6'};">
                      <div style="font-weight: 600; color: #374151;">${seg.from} → ${seg.to}</div>
                      <div style="margin-top: 2px; color: #9ca3af; font-size: 11px;">${(seg.distance / 1000).toFixed(2)} km • ${Math.round(seg.duration / 60)} min</div>
                    </div>
                  `).join('')}
                </div>
              </div>
              ` : ''}
            </div>
          </div>
        `;
        
        polyline.bindPopup(popupContent, {
          className: 'route-popup',
          maxWidth: 300,
          closeButton: true,
          autoPan: true,
          offset: [0, -10]
        });

        // Auto-open popup for first route, or open all after a delay
        setTimeout(() => {
          if (index === 0) {
            // Open first route popup immediately
            polyline.openPopup();
          } else {
            // Open other route popups with slight delay
            setTimeout(() => {
              polyline.openPopup();
            }, index * 500);
          }
        }, 1000 + (index * 300));

        // Add ETA label callout directly on the route (like the image)
        if (route.distance && route.duration && route.coordinates.length > 0) {
          // Calculate midpoint of route for label placement
          const midpointIndex = Math.floor(route.coordinates.length / 2);
          const midpoint = route.coordinates[midpointIndex];
          
          const durationMin = Math.round(route.duration / 60);
          const durationSec = route.duration % 60;
          const etaText = route.eta || `${durationMin} min`;
          const distanceKm = (route.distance / 1000).toFixed(1);
          
          // Get route label from segments
          const routeLabel = route.routeInfo?.segments?.[0] 
            ? `${route.routeInfo.segments[0].from} → ${route.routeInfo.segments[0].to}`
            : 'Route';
          
          // Format ETA like the image (e.g., "2 hr 12 min")
          const hours = Math.floor(durationMin / 60);
          const minutes = durationMin % 60;
          const formattedETA = hours > 0 
            ? `${hours} hr ${minutes} min` 
            : `${minutes} min`;
          
          // Determine label style based on route type (primary = blue, alternative = white)
          const isPrimaryRoute = index === 0 || route.id.includes('admin-user');
          const labelBgColor = isPrimaryRoute ? '#3b82f6' : '#ffffff';
          const labelTextColor = isPrimaryRoute ? '#ffffff' : '#1f2937';
          const labelBorderColor = isPrimaryRoute ? '#ffffff' : '#e5e7eb';
          
          // Create ETA callout label (styled exactly like the image - bubble callout)
          const etaLabelHtml = `
            <div style="
              background: ${labelBgColor};
              color: ${labelTextColor};
              padding: 10px 14px;
              border-radius: 12px;
              font-weight: 600;
              font-size: 13px;
              white-space: nowrap;
              box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25), 0 2px 8px rgba(0, 0, 0, 0.15);
              border: 2px solid ${labelBorderColor};
              font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
              text-align: center;
              line-height: 1.3;
              min-width: 100px;
              position: relative;
            ">
              <div style="font-size: 15px; font-weight: 700; margin-bottom: 4px; letter-spacing: -0.3px;">
                ${formattedETA}
              </div>
              <div style="font-size: 11px; opacity: ${isPrimaryRoute ? '0.9' : '0.7'}; font-weight: 500; margin-top: 2px;">
                ${distanceKm} km
              </div>
            </div>
          `;
          
          const etaLabelIcon = L.divIcon({
            className: 'route-eta-callout',
            html: etaLabelHtml,
            iconSize: [140, 'auto'],
            iconAnchor: [70, 25],
            popupAnchor: [0, -25]
          });
          
          const etaLabelMarker = L.marker(midpoint, {
            icon: etaLabelIcon,
            interactive: false, // Don't interfere with route clicks
            zIndexOffset: 2000, // Ensure labels appear well above routes
            keyboard: false,
            riseOnHover: false
          }).addTo(map.current!);
          
          routeLabelsRef.current[`${route.id}-label`] = etaLabelMarker;
          
          console.log(`✅ ETA label added on route ${route.id}: ${etaText} at midpoint`);
        }
      }

      // Store all polylines (shadow, main, glow) for cleanup
      routesRef.current[route.id] = polyline;
      routesRef.current[`${route.id}-shadow`] = shadowPolyline;
      if (routesRef.current[`${route.id}-glow`]) {
        // Glow already stored above
      }
      
      console.log(`✅ Highlighted route added to map: ${route.id}`, {
        points: route.coordinates.length,
        color: route.color,
        weight: route.weight,
        eta: route.eta,
        distance: route.distance ? `${(route.distance / 1000).toFixed(2)} km` : 'N/A',
        duration: route.duration ? `${Math.round(route.duration / 60)} min` : 'N/A'
      });
    });
    
    console.log(`🗺️ Route rendering complete: ${routes.length} routes rendered, ${Object.keys(routesRef.current).length} polylines on map`);
  }, [routes, filters.showRoutes, mapLoaded]);

  // Switch between default, satellite, and dark view
  const switchMapView = useCallback(() => {
    if (!map.current || !mapLoaded) return;

    // Cycle through: default -> satellite -> dark -> default
    let newViewType: 'default' | 'satellite' | 'dark';
    if (mapViewType === 'default') {
      newViewType = 'satellite';
    } else if (mapViewType === 'satellite') {
      newViewType = 'dark';
    } else {
      newViewType = 'default';
    }
    
    setMapViewType(newViewType);

    // Remove current tile layer
    if (currentTileLayerRef.current) {
      map.current.removeLayer(currentTileLayerRef.current);
    }

    // Add new tile layer based on view type
    let newTileLayer: L.TileLayer;
    
    if (newViewType === 'satellite') {
      // Use Esri World Imagery for satellite view
      newTileLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: '© Esri, Maxar, GeoEye, Earthstar Geographics, CNES/Airbus DS, USDA, USGS, AeroGRID, IGN, IGP, and the GIS User Community',
        maxZoom: 19,
        minZoom: MAPMYINDIA_CONFIG.minZoom,
      });
      console.log('✅ Switched to Satellite view');
    } else if (newViewType === 'dark') {
      // Use Stadia Maps Alidade Smooth Dark for dark mode
      newTileLayer = L.tileLayer('https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png', {
        attribution: '© <a href="https://stadiamaps.com/">Stadia Maps</a>, © <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="http://openstreetmap.org">OpenStreetMap</a> contributors',
        maxZoom: 19,
        minZoom: MAPMYINDIA_CONFIG.minZoom,
        subdomains: ['a', 'b', 'c'],
      });
      console.log('✅ Switched to Dark Mode view');
    } else {
      // Default OpenStreetMap view
      newTileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors | Map data: Map My India APIs',
        maxZoom: 19,
        minZoom: MAPMYINDIA_CONFIG.minZoom,
        subdomains: ['a', 'b', 'c'],
      });
      console.log('✅ Switched to Default view');
    }

    newTileLayer.addTo(map.current!);
    currentTileLayerRef.current = newTileLayer;
  }, [map, mapLoaded, mapViewType]);

  // Handle map style changes (currently using OpenStreetMap)
  useEffect(() => {
    if (!map.current || !mapLoaded) return;
    console.log('Map style changed to:', mapStyle);
  }, [mapStyle, mapLoaded]);

  // Fetch and display POIs (Points of Interest) - works in all modes including dark mode
  useEffect(() => {
    if (!map.current || !mapLoaded || poisLoaded) return;

    const fetchPOIs = async () => {
      try {
        // Get map bounds
        const bounds = map.current!.getBounds();
        const south = bounds.getSouth();
        const west = bounds.getWest();
        const north = bounds.getNorth();
        const east = bounds.getEast();

        // Overpass API query to fetch hospitals, police stations, and fire stations
        const overpassQuery = `
          [out:json][timeout:25];
          (
            node["amenity"="hospital"](${south},${west},${north},${east});
            node["amenity"="police"](${south},${west},${north},${east});
            node["amenity"="fire_station"](${south},${west},${north},${east});
            node["amenity"="pharmacy"](${south},${west},${north},${east});
            node["amenity"="clinic"](${south},${west},${north},${east});
            way["amenity"="hospital"](${south},${west},${north},${east});
            way["amenity"="police"](${south},${west},${north},${east});
            way["amenity"="fire_station"](${south},${west},${north},${east});
          );
          out center;
        `;

        // Use Overpass proxy to avoid CORS issues
        const data = await OverpassProxyService.executeQuery(overpassQuery);
        
        // Process POIs and add markers
        data.elements?.forEach((element: any) => {
          let lat: number, lng: number;
          
          if (element.type === 'node') {
            lat = element.lat;
            lng = element.lon;
          } else if (element.type === 'way' && element.center) {
            lat = element.center.lat;
            lng = element.center.lon;
          } else {
            return; // Skip if we can't get coordinates
          }

          const amenity = element.tags?.amenity;
          const name = element.tags?.name || `${amenity || 'POI'}`;
          const id = `poi-${element.type}-${element.id}`;

          // Skip if marker already exists
          if (poiMarkersRef.current[id] || markersRef.current[id]) {
            return;
          }

          // Determine icon and color based on amenity type
          let iconColor = '#6b7280'; // Default gray
          let icon = '📍';
          
          switch (amenity) {
            case 'hospital':
              iconColor = '#ef4444'; // Red
              icon = '🏥';
              break;
            case 'police':
              iconColor = '#3b82f6'; // Blue
              icon = '🚔';
              break;
            case 'fire_station':
              iconColor = '#f59e0b'; // Orange/Amber
              icon = '🚒';
              break;
            case 'pharmacy':
              iconColor = '#10b981'; // Green
              icon = '💊';
              break;
            case 'clinic':
              iconColor = '#8b5cf6'; // Purple
              icon = '🏥';
              break;
            default:
              iconColor = '#6b7280';
              icon = '📍';
          }

          // Create custom icon for POI (visible in dark mode with good contrast)
          const poiIcon = L.divIcon({
            className: 'poi-marker',
            html: `
              <div style="
                background-color: ${iconColor};
                width: 32px;
                height: 32px;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 3px solid white;
                box-shadow: 0 2px 8px rgba(0,0,0,0.5);
                font-size: 18px;
              ">${icon}</div>
            `,
            iconSize: [32, 32],
            iconAnchor: [16, 16],
            popupAnchor: [0, -16],
          });

          // Create marker
          const marker = L.marker([lat, lng], { icon: poiIcon });
          
          // Add popup
          marker.bindPopup(`
            <div style="color: #000; min-width: 150px;">
              <strong style="font-size: 14px; display: block; margin-bottom: 4px;">${icon} ${name}</strong>
              <span style="font-size: 12px; color: #666;">${amenity ? amenity.charAt(0).toUpperCase() + amenity.slice(1).replace('_', ' ') : 'Point of Interest'}</span>
            </div>
          `);

          // Add to map
          marker.addTo(map.current!);
          poiMarkersRef.current[id] = marker;
        });

        console.log(`✅ Loaded ${Object.keys(poiMarkersRef.current).length} POIs for dark mode visibility`);
        setPoisLoaded(true);
      } catch (error) {
        console.error('❌ Error fetching POIs:', error);
        // Don't block map functionality if POI fetch fails
        setPoisLoaded(true);
      }
    };

    // Fetch POIs when map is ready
    fetchPOIs();

    // Also fetch POIs when map moves significantly (debounced)
    const handleMapMoveEnd = debounce(() => {
      // Clear existing POI markers and reload
      Object.values(poiMarkersRef.current).forEach(marker => {
        map.current?.removeLayer(marker);
      });
      poiMarkersRef.current = {};
      setPoisLoaded(false);
    }, 2000);

    map.current?.on('moveend', handleMapMoveEnd);

    return () => {
      map.current?.off('moveend', handleMapMoveEnd);
    };
  }, [map, mapLoaded, poisLoaded]);

  // Get current device location and drop a pin
  const getMyLocation = useCallback(() => {
    if (!map.current || !navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }

    setIsGettingLocation(true);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracy = position.coords.accuracy;

        const location = { lat, lng, accuracy };
        setMyLocation(location);

        // Remove existing location marker
        if (myLocationMarkerRef.current) {
          map.current?.removeLayer(myLocationMarkerRef.current);
        }

        // Create custom location pin icon (red pin)
        const locationIcon = L.divIcon({
          className: 'custom-location-pin',
          html: `
            <div style="
              width: 40px;
              height: 40px;
              background-color: #ef4444;
              border-radius: 50% 50% 50% 0;
              transform: rotate(-45deg);
              border: 3px solid white;
              box-shadow: 0 2px 8px rgba(0,0,0,0.3);
              position: relative;
            ">
              <div style="
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) rotate(45deg);
                width: 12px;
                height: 12px;
                background-color: white;
                border-radius: 50%;
              "></div>
            </div>
          `,
          iconSize: [40, 40],
          iconAnchor: [20, 40],
          popupAnchor: [0, -40]
        });

        // Add location marker
        const locationMarker = L.marker([lat, lng], { icon: locationIcon })
          .addTo(map.current!);

        // Get address using reverse geocoding
        let address = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
        try {
          const { default: MapMyIndiaApiService } = await import('@/lib/services/mapmyindiaApiService');
          const reverseGeocode = await MapMyIndiaApiService.reverseGeocode(lat, lng);
          if (reverseGeocode.length > 0) {
            address = reverseGeocode[0].placeAddress || reverseGeocode[0].placeName || address;
          }
        } catch (error) {
          console.error('Error getting address:', error);
        }

        // Create popup with location details
        const popupContent = `
          <div style="padding: 12px; min-width: 250px;">
            <h3 style="margin: 0 0 8px 0; font-weight: bold; color: #ef4444; font-size: 14px;">
              📍 Your Current Location
            </h3>
            <div style="margin-bottom: 8px; font-size: 12px; color: #333;">
              <div><strong>Latitude:</strong> ${lat.toFixed(6)}</div>
              <div><strong>Longitude:</strong> ${lng.toFixed(6)}</div>
              ${accuracy ? `<div><strong>Accuracy:</strong> ±${Math.round(accuracy)}m</div>` : ''}
            </div>
            <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #eee; font-size: 11px; color: #666;">
              ${address}
            </div>
            <div style="margin-top: 8px; display: flex; gap: 4px;">
              <button onclick="navigator.clipboard.writeText('${lat.toFixed(6)}, ${lng.toFixed(6)}'); alert('Coordinates copied!');" 
                      style="padding: 4px 8px; background: #3b82f6; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 11px;">
                Copy Coords
              </button>
            </div>
          </div>
        `;

        locationMarker.bindPopup(popupContent).openPopup();
        myLocationMarkerRef.current = locationMarker;

        // Center map on location
        map.current.setView([lat, lng], 16, {
          animate: true,
          duration: 1.0
        });

        // Call callback if provided
        if (onLocationPinned) {
          onLocationPinned(location);
        }

        setIsGettingLocation(false);
        console.log('✅ Location pinned:', { lat, lng, accuracy, address });
      },
      (error) => {
        setIsGettingLocation(false);
        let errorMessage = 'Failed to get location';
        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMessage = 'Location access denied. Please enable location permissions.';
            break;
          case error.POSITION_UNAVAILABLE:
            errorMessage = 'Location information unavailable.';
            break;
          case error.TIMEOUT:
            errorMessage = 'Location request timed out.';
            break;
        }
        alert(errorMessage);
        console.error('Location error:', error);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
      }
    );
  }, [map, onLocationPinned]);

  return (
    <div className="relative w-full h-full min-h-0">
      <div ref={mapContainer} className="w-full h-full rounded-lg min-h-0" />
      
      {/* Map View Toggle Button (Standard/Satellite/Dark Mode) */}
      {mapLoaded && (
        <button
          onClick={switchMapView}
          className="absolute top-4 right-4 z-[1000] bg-gray-800 hover:bg-gray-700 text-white px-4 py-2 rounded-lg shadow-lg flex items-center gap-2 transition-colors border border-gray-600"
          style={{ zIndex: 1000 }}
          title={
            mapViewType === 'default' 
              ? 'Switch to Satellite View' 
              : mapViewType === 'satellite'
              ? 'Switch to Dark Mode'
              : 'Switch to Standard View'
          }
        >
          {mapViewType === 'default' ? (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
              </svg>
              <span>Standard</span>
            </>
          ) : mapViewType === 'satellite' ? (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10"/>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
              </svg>
              <span>Satellite</span>
            </>
          ) : (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
              </svg>
              <span>Dark Mode</span>
            </>
          )}
        </button>
      )}

      {/* Show Route to Triggers Button */}
      {showRouteToTriggers && mapLoaded && (
        <button
          onClick={onShowRouteToTriggers}
          disabled={isCalculatingRoutes}
          className={`absolute top-16 right-4 z-[1000] px-4 py-2 rounded-lg shadow-lg flex items-center gap-2 transition-colors border ${
            isCalculatingRoutes 
              ? 'bg-cyan-600/70 text-cyan-200 border-cyan-500 cursor-wait' 
              : 'bg-cyan-500 hover:bg-cyan-600 text-white border-cyan-400 hover:shadow-cyan-500/50'
          }`}
          style={{ zIndex: 1000 }}
          title={isCalculatingRoutes ? "Calculating routes..." : "Show routes between admin and active SOS triggers"}
        >
          {isCalculatingRoutes ? (
            <>
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
              <span className="font-medium">Calculating Routes...</span>
            </>
          ) : (
            <>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
                <circle cx="12" cy="10" r="3"/>
                <path d="M12 2L12 6M12 18L12 22M2 12L6 12M18 12L22 12"/>
                <path d="M5.64 5.64L7.76 7.76M16.24 16.24L18.36 18.36M5.64 18.36L7.76 16.24M16.24 7.76L18.36 5.64"/>
                <path d="M3 10L7 10M17 10L21 10M10 3L10 7M10 17L10 21" strokeWidth="1.5"/>
              </svg>
              <span className="font-medium">Show Route to Triggers</span>
            </>
          )}
        </button>
      )}

      {/* Location Info Display */}
      {myLocation && (
        <div className="absolute bottom-4 left-4 z-[1000] bg-black/90 text-white p-3 rounded-lg shadow-lg max-w-xs">
          <div className="text-sm font-semibold mb-2 text-green-400">📍 Your Location</div>
          <div className="text-xs space-y-1">
            <div>Lat: {myLocation.lat.toFixed(6)}</div>
            <div>Lng: {myLocation.lng.toFixed(6)}</div>
            {myLocation.accuracy && (
              <div className="text-gray-400">Accuracy: ±{Math.round(myLocation.accuracy)}m</div>
            )}
          </div>
        </div>
      )}
      
      {/* Loading indicator */}
      {!mapLoaded && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-lg">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cyan-400"></div>
        </div>
      )}
    </div>
  );
};

// ===========================
// Helper Functions for Route Animations
// ===========================

/**
 * Creates a route drawing animation effect
 * Animates the route being drawn from start to end
 */
function createRouteDrawingAnimation(
  route: Route,
  polyline: L.Polyline,
  options: { drawingDuration: number }
) {
  if (!route.coordinates || route.coordinates.length < 2) return;

  const { drawingDuration } = options;
  const totalPoints = route.coordinates.length;
  let currentPoint = 0;
  const stepDuration = drawingDuration / totalPoints;

  // Start with just the first point
  polyline.setLatLngs([route.coordinates[0]]);

  const drawInterval = setInterval(() => {
    currentPoint++;
    if (currentPoint >= totalPoints) {
      clearInterval(drawInterval);
      // Set complete route
      polyline.setLatLngs(route.coordinates);
      return;
    }
    // Add next point
    polyline.setLatLngs(route.coordinates.slice(0, currentPoint + 1));
  }, stepDuration);

  return () => clearInterval(drawInterval);
}

/**
 * Creates moving dot markers along a route
 * Returns an array of cleanup functions
 */
function createMovingDot(
  route: Route,
  map: L.Map,
  options: {
    speed: number; // seconds for full cycle
    dotSize: number;
    dotColor: string;
    dotCount: number;
  }
): any[] {
  if (!route.coordinates || route.coordinates.length < 2) {
    return [];
  }

  const dots: any[] = [];
  const { speed, dotSize, dotColor, dotCount } = options;

  for (let i = 0; i < dotCount; i++) {
    // Create dot marker
    const dotIcon = L.divIcon({
      className: 'route-moving-dot',
      html: `
        <div style="
          width: ${dotSize}px;
          height: ${dotSize}px;
          background-color: ${dotColor};
          border-radius: 50%;
          border: 2px solid white;
          box-shadow: 0 2px 8px rgba(0,0,0,0.4);
          animation: pulseDot 2s ease-in-out infinite;
        "></div>
      `,
      iconSize: [dotSize, dotSize],
      iconAnchor: [dotSize / 2, dotSize / 2],
    });

    const dotMarker = L.marker(route.coordinates[0], {
      icon: dotIcon,
      interactive: false,
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(map);

    // Animate dot along route
    let currentIndex = Math.floor((i / dotCount) * route.coordinates.length);
    const intervalMs = (speed * 1000) / route.coordinates.length;

    const animationInterval = setInterval(() => {
      currentIndex = (currentIndex + 1) % route.coordinates.length;
      const newPos = route.coordinates[currentIndex];
      dotMarker.setLatLng(newPos);
    }, intervalMs);

    dots.push({
      marker: dotMarker,
      interval: animationInterval,
    });
  }

  return dots;
}

/**
 * Cleanup route animation resources
 */
function cleanupRouteAnimation(dots: any[]) {
  if (!dots || !Array.isArray(dots)) return;
  
  dots.forEach((dot) => {
    if (dot.interval) {
      clearInterval(dot.interval);
    }
    if (dot.marker) {
      dot.marker.remove();
    }
  });
}
