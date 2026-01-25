/**
 * Comprehensive Map Features Component
 * Adds Google Maps-like functionality using Map My India APIs:
 * - Traffic layers
 * - Route planning with alternatives
 * - Place search
 * - ETA calculations
 * - Location sharing
 * - Multi-stop routes
 * - Nearby attractions
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import L from 'leaflet';
import { MAPMYINDIA_CONFIG } from '@/lib/mapmyindia';
import MapMyIndiaApiService from '@/lib/services/mapmyindiaApiService';

// Type definitions for Map My India results
interface GeocodingResult {
  place_id: string;
  placeName: string;
  placeAddress: string;
  latitude: number;
  longitude: number;
}

interface PlaceSearchResult {
  id: string;
  name: string;
  category: string;
  address: string;
  location: [number, number];
  distance?: number;
}

interface NearbyAttraction {
  id: string;
  name: string;
  type: string;
  location: [number, number];
  distance: number;
}

interface ETAResult {
  distance: number;
  duration: number;
  durationInTraffic?: number;
  route: [number, number][];
  summary: string;
}
import {
  Search,
  Navigation,
  Route,
  Clock,
  MapPin,
  Share2,
  Layers,
  AlertCircle,
  X,
  ExternalLink,
  Camera,
  Compass,
  Home,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface MapFeaturesProps {
  map: L.Map | null; // Leaflet map instance
  mapLoaded: boolean;
}

export const MapFeatures: React.FC<MapFeaturesProps> = ({ map, mapLoaded }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodingResult[]>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<GeocodingResult | null>(null);
  
  const [routeOrigin, setRouteOrigin] = useState<[number, number] | null>(null);
  const [routeDestination, setRouteDestination] = useState<[number, number] | null>(null);
  const [showRoutePanel, setShowRoutePanel] = useState(false);
  
  const [etaResult, setEtaResult] = useState<ETAResult | null>(null);
  const [showETAPanel, setShowETAPanel] = useState(false);
  
  const [mapStyle, setMapStyle] = useState<'street' | 'satellite' | 'terrain' | 'dark' | 'light'>('street');
  const [showTraffic, setShowTraffic] = useState(false);
  const [trafficLayerAdded, setTrafficLayerAdded] = useState(false);
  
  const [nearbyPlaces, setNearbyPlaces] = useState<PlaceSearchResult[]>([]);
  const [nearbyAttractions, setNearbyAttractions] = useState<NearbyAttraction[]>([]);
  const [showNearbyPanel, setShowNearbyPanel] = useState(false);
  const [placeCategory, setPlaceCategory] = useState<'restaurant' | 'hospital' | 'atm' | 'school' | 'shop' | null>(null);
  
  const routeSourceRef = useRef<mapboxgl.GeoJSONSource | null>(null);
  const routeLayerRef = useRef<string | null>(null);
  const originMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const destinationMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const [isRouteMode, setIsRouteMode] = useState(false);

  // Search for places
  const handleSearch = useCallback(async () => {
    if (!searchQuery.trim() || !map) return;

    setIsSearching(true);
    try {
      const center = map.getCenter();
      // Map My India uses [lat, lng] format
      const centerLatLng = [center.lat, center.lng] as [number, number];
      const results = await MapMyIndiaApiService.geocode(searchQuery, {
        limit: 10,
        region: 'IND'
      });
      
      setSearchResults(results);
      setShowSearchResults(true);
      
      if (results.length > 0) {
        // Focus on first result
        const firstResult = results[0];
        // Map My India uses [lat, lng] format
        map.setView([firstResult.latitude, firstResult.longitude], 15);
      }
    } catch (error) {
      console.error('Search error:', error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [searchQuery, map]);

  // Handle place selection
  const handlePlaceSelect = useCallback((place: GeocodingResult) => {
    setSelectedPlace(place);
    setShowSearchResults(false);
    
    if (map) {
      // Map My India uses [lat, lng] format
      map.setView([place.latitude, place.longitude], 15);

      // Add marker for selected place using Leaflet
      const marker = L.marker([place.latitude, place.longitude])
        .addTo(map)
        .bindPopup(`<strong>${place.placeName}</strong>`)
        .openPopup();
    }
  }, [map]);

  // Calculate route
  // Handle map click for route planning
  useEffect(() => {
    if (!map || !isRouteMode) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const clickedPoint: [number, number] = [lat, lng]; // Leaflet uses [lat, lng]

      if (!routeOrigin) {
        // Set origin
        setRouteOrigin(clickedPoint);
        
        // Add origin marker using Leaflet
        if (originMarkerRef.current) {
          map.removeLayer(originMarkerRef.current);
        }
        const originIcon = L.divIcon({
          className: 'custom-marker',
          html: '<div style="background-color: #22c55e; width: 20px; height: 20px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3);"></div>',
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });
        originMarkerRef.current = L.marker(clickedPoint, { icon: originIcon })
          .addTo(map)
          .bindPopup('<strong>Origin</strong>');
      } else if (!routeDestination) {
        // Set destination
        setRouteDestination(clickedPoint);
        
        // Add destination marker using Leaflet
        if (destinationMarkerRef.current) {
          map.removeLayer(destinationMarkerRef.current);
        }
        const destIcon = L.divIcon({
          className: 'custom-marker',
          html: '<div style="background-color: #ef4444; width: 20px; height: 20px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3);"></div>',
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });
        destinationMarkerRef.current = L.marker(clickedPoint, { icon: destIcon })
          .addTo(map)
          .bindPopup('<strong>Destination</strong>');

        // Calculate route
        if (routeOrigin) {
          calculateRoute(routeOrigin, clickedPoint);
        }
      }
    };

    map.on('click', handleMapClick);

    return () => {
      map.off('click', handleMapClick);
    };
  }, [map, isRouteMode, routeOrigin, routeDestination]);

  // Calculate ETA
  const calculateETA = useCallback(async (origin: [number, number], destination: [number, number]) => {
    if (!map || !mapLoaded) return;

    try {
      const eta = await MapboxApiService.calculateETA(origin, destination, {
        profile: showTraffic ? 'driving-traffic' : 'driving',
      });

      setEtaResult(eta);
      setShowETAPanel(true);
    } catch (error) {
      console.error('ETA calculation error:', error);
    }
  }, [map, mapLoaded, showTraffic]);

  // Toggle traffic layer
  // Note: Map My India traffic is integrated into routing API withTraffic parameter
  // Visual traffic layer on map may require additional Map My India traffic tile service
  useEffect(() => {
    if (!map || !mapLoaded) return;
    
    // Traffic is handled via routing API withTraffic parameter
    // Visual traffic overlay on map tiles would need Map My India traffic tile service
    console.log('Traffic mode:', showTraffic ? 'enabled' : 'disabled');
    console.log('Note: Traffic data is included in routing calculations when withTraffic=true');
  }, [map, mapLoaded, showTraffic]);

  // Change map style
  const handleMapStyleChange = useCallback((style: 'street' | 'satellite' | 'terrain' | 'dark' | 'light') => {
    if (!map) return;

    setMapStyle(style);
    // Map My India uses different tile styles
    // For now, we'll use standard tiles (you can extend this for different styles)
    // Note: Map My India tile styles are limited compared to Mapbox
    console.log('Map style changed to:', style);
    // The tile layer is set in MapMyIndiaMap component
  }, [map]);

  // Search nearby places
  const searchNearbyPlaces = useCallback(async (category: 'restaurant' | 'hospital' | 'atm' | 'school' | 'shop') => {
    if (!map) return;

    const center = map.getCenter();
    try {
      // Map My India uses [lat, lng] format
      const places = await MapMyIndiaApiService.searchPlaces('', [center.lat, center.lng] as [number, number], {
        category,
        radius: 5000, // 5km
        limit: 20,
      });

      setNearbyPlaces(places);
      setPlaceCategory(category);
      setShowNearbyPanel(true);

      // Add markers for places
      places.forEach(place => {
        L.marker([place.location[0], place.location[1]], {
          icon: L.divIcon({
            className: 'custom-marker',
            html: '<div style="background-color: #22c55e; width: 20px; height: 20px; border-radius: 50%; border: 2px solid white;"></div>'
          })
        })
          .addTo(map)
          .bindPopup(`
            <div>
              <strong>${place.name}</strong><br/>
              <span>${place.address}</span><br/>
              <span>${MapMyIndiaApiService.formatDistance(place.distance || 0)} away</span>
            </div>
          `);
      });
    } catch (error) {
      console.error('Nearby places search error:', error);
    }
  }, [map]);

  // Explore nearby attractions
  const exploreNearbyAttractions = useCallback(async () => {
    if (!map) return;

    const center = map.getCenter();
    try {
      // Map My India uses [lat, lng] format
      const attractions = await MapMyIndiaApiService.exploreNearby([center.lat, center.lng] as [number, number], {
        limit: 15,
      });

      setNearbyAttractions(attractions);
      setShowNearbyPanel(true);

      // Add markers for attractions using Leaflet
      attractions.forEach(attraction => {
        L.marker([attraction.location[0], attraction.location[1]], {
          icon: L.divIcon({
            className: 'custom-marker',
            html: '<div style="background-color: #f59e0b; width: 20px; height: 20px; border-radius: 50%; border: 2px solid white;"></div>'
          })
        })
          .addTo(map)
          .bindPopup(`
            <div>
              <strong>${attraction.name}</strong><br/>
              <span>${MapMyIndiaApiService.formatDistance(attraction.distance)} away</span>
            </div>
          `);
      });
    } catch (error) {
      console.error('Nearby attractions error:', error);
    }
  }, [map]);

  // Share location
  const shareLocation = useCallback(() => {
    if (!map) return;

    const center = map.getCenter();
    const zoom = map.getZoom();
    // Map My India uses [lat, lng] format
    const shareUrl = MapMyIndiaApiService.generateLocationShareURL([center.lat, center.lng] as [number, number], zoom);
    
    if (navigator.share) {
      navigator.share({
        title: 'My Location',
        text: `Check out this location: ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`,
        url: shareUrl,
      });
    } else {
      navigator.clipboard.writeText(shareUrl);
      alert('Location URL copied to clipboard!');
    }
  }, [map]);

  // Share route
  const shareRoute = useCallback(() => {
    if (!routeOrigin || !routeDestination) return;

    // Map My India uses [lat, lng] format
    const shareUrl = MapMyIndiaApiService.generateRouteShareURL(routeOrigin, routeDestination);
    
    if (navigator.share) {
      navigator.share({
        title: 'Route',
        text: 'Check out this route',
        url: shareUrl,
      });
    } else {
      navigator.clipboard.writeText(shareUrl);
      alert('Route URL copied to clipboard!');
    }
  }, [routeOrigin, routeDestination]);

  if (!mapLoaded || !map) {
    return null;
  }

  return (
    <div className="absolute top-4 left-4 z-10 space-y-2">
      {/* Search Bar */}
      <Card className="w-80 bg-black/90 border-cyan-400/50">
        <CardContent className="p-3">
          <div className="flex gap-2">
            <Input
              type="text"
              placeholder="Search places..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
              className="bg-black/50 border-cyan-400/50 text-white"
            />
            <Button
              onClick={handleSearch}
              disabled={isSearching}
              size="sm"
              className="bg-cyan-500 hover:bg-cyan-600"
            >
              {isSearching ? '...' : <Search className="w-4 h-4" />}
            </Button>
          </div>

          {/* Search Results */}
          {showSearchResults && searchResults.length > 0 && (
            <div className="mt-2 max-h-60 overflow-y-auto space-y-1">
              {searchResults.map((result) => (
                <div
                  key={result.id}
                  onClick={() => handlePlaceSelect(result)}
                  className="p-2 bg-gray-800/50 rounded cursor-pointer hover:bg-gray-700/50 text-sm text-white"
                >
                  <div className="font-medium">{result.place_name.split(',')[0]}</div>
                  <div className="text-xs text-gray-400">{result.place_name}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Map Controls */}
      <Card className="bg-black/90 border-cyan-400/50">
        <CardContent className="p-2 space-y-2">
          {/* Map Style Selector */}
          <div className="flex gap-1 flex-wrap">
            <Button
              size="sm"
              variant={mapStyle === 'street' ? 'default' : 'outline'}
              onClick={() => handleMapStyleChange('street')}
              className="text-xs"
            >
              Street
            </Button>
            <Button
              size="sm"
              variant={mapStyle === 'satellite' ? 'default' : 'outline'}
              onClick={() => handleMapStyleChange('satellite')}
              className="text-xs"
            >
              Satellite
            </Button>
            <Button
              size="sm"
              variant={mapStyle === 'terrain' ? 'default' : 'outline'}
              onClick={() => handleMapStyleChange('terrain')}
              className="text-xs"
            >
              Terrain
            </Button>
            <Button
              size="sm"
              variant={mapStyle === 'dark' ? 'default' : 'outline'}
              onClick={() => handleMapStyleChange('dark')}
              className="text-xs"
            >
              Dark
            </Button>
          </div>

          {/* Traffic Toggle */}
          <Button
            size="sm"
            variant={showTraffic ? 'default' : 'outline'}
            onClick={() => setShowTraffic(!showTraffic)}
            className="w-full text-xs"
          >
            <AlertCircle className="w-3 h-3 mr-1" />
            {showTraffic ? 'Hide Traffic' : 'Show Traffic'}
          </Button>

          {/* Route Planning */}
          <Button
            size="sm"
            variant={isRouteMode ? 'default' : 'outline'}
            onClick={() => {
              setIsRouteMode(!isRouteMode);
              setShowRoutePanel(!showRoutePanel);
              if (!isRouteMode) {
                // Reset route when starting new route
                setRouteOrigin(null);
                setRouteDestination(null);
                if (originMarkerRef.current) originMarkerRef.current.remove();
                if (destinationMarkerRef.current) destinationMarkerRef.current.remove();
              }
            }}
            className="w-full text-xs"
          >
            <Route className="w-3 h-3 mr-1" />
            {isRouteMode ? 'Cancel Route' : 'Plan Route'}
          </Button>

          {/* Nearby Places */}
          <div className="grid grid-cols-2 gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => searchNearbyPlaces('restaurant')}
              className="text-xs"
            >
              🍔 Food
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => searchNearbyPlaces('hospital')}
              className="text-xs"
            >
              🏥 Hospitals
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => searchNearbyPlaces('atm')}
              className="text-xs"
            >
              🏧 ATMs
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => exploreNearbyAttractions()}
              className="text-xs"
            >
              🎯 Attractions
            </Button>
          </div>

          {/* Share Location */}
          <Button
            size="sm"
            variant="outline"
            onClick={shareLocation}
            className="w-full text-xs"
          >
            <Share2 className="w-3 h-3 mr-1" />
            Share Location
          </Button>
        </CardContent>
      </Card>

      {/* Route Panel */}
      {showRoutePanel && (
        <Card className="w-80 bg-black/90 border-cyan-400/50 max-h-96 overflow-y-auto">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm text-cyan-300">Route Planning</CardTitle>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowRoutePanel(false)}
                className="h-6 w-6 p-0"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="text-xs text-gray-400">
              {isRouteMode
                ? routeOrigin
                  ? routeDestination
                    ? 'Route calculated. Click to plan new route.'
                    : 'Click on map to set destination'
                  : 'Click on map to set origin'
                : 'Enable route planning to start'}
            </div>
            {routeOrigin && (
              <div className="text-xs text-green-400">
                ✓ Origin set: {routeOrigin[1].toFixed(4)}, {routeOrigin[0].toFixed(4)}
              </div>
            )}
            {routeDestination && (
              <div className="text-xs text-red-400">
                ✓ Destination set: {routeDestination[1].toFixed(4)}, {routeDestination[0].toFixed(4)}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ETA Panel */}
      {showETAPanel && etaResult && (
        <Card className="w-80 bg-black/90 border-cyan-400/50">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm text-cyan-300">Estimated Time</CardTitle>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowETAPanel(false)}
                className="h-6 w-6 p-0"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-400">Duration:</span>
                <span className="text-white font-medium">
                  {MapMyIndiaApiService.formatDuration(etaResult.duration)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-400">Distance:</span>
                <span className="text-white font-medium">
                  {MapMyIndiaApiService.formatDistance(etaResult.distance)}
                </span>
              </div>
              {etaResult.durationInTraffic && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-400">With Traffic:</span>
                  <span className="text-orange-400 font-medium">
                    {MapMyIndiaApiService.formatDuration(etaResult.durationInTraffic)}
                  </span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Nearby Places Panel */}
      {showNearbyPanel && (nearbyPlaces.length > 0 || nearbyAttractions.length > 0) && (
        <Card className="w-80 bg-black/90 border-cyan-400/50 max-h-96 overflow-y-auto">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm text-cyan-300">
                {placeCategory ? `Nearby ${placeCategory}s` : 'Nearby Attractions'}
              </CardTitle>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setShowNearbyPanel(false);
                  setNearbyPlaces([]);
                  setNearbyAttractions([]);
                }}
                className="h-6 w-6 p-0"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {(nearbyPlaces.length > 0 ? nearbyPlaces : nearbyAttractions).map((item, index) => (
              <div
                key={item.id || index}
                className="p-2 bg-gray-800/50 rounded cursor-pointer hover:bg-gray-700/50"
                onClick={() => {
                  if (map) {
                    // Leaflet uses setView instead of flyTo, and [lat, lng] format
                    map.setView([item.location[0], item.location[1]], 16);
                  }
                }}
              >
                <div className="font-medium text-sm text-white">{item.name}</div>
                <div className="text-xs text-gray-400 mt-1">
                  {'distance' in item && item.distance !== undefined
                    ? MapMyIndiaApiService.formatDistance(item.distance)
                    : 'distance' in item && item.distance !== undefined
                    ? MapMyIndiaApiService.formatDistance(item.distance || 0)
                    : ''}
                </div>
                {'address' in item && (
                  <div className="text-xs text-gray-500 mt-1">{item.address}</div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
};
