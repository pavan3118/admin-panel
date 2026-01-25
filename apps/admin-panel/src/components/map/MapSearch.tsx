/**
 * Enhanced Map Search Component
 * Provides location search, POI search, and marker search functionality
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X, Clock, MapPin, Navigation, Building2 } from 'lucide-react';
import { debounce } from '@/lib/utils';
import MapMyIndiaApiService from '@/lib/services/mapmyindiaApiService';
import { MapMarker } from '@/types/sos';
import { calculateETAsForResults, rankSearchResults, ETACalculation } from '@/lib/utils/searchUtils';

export interface SearchResult {
  id: string;
  name: string;
  type: 'location' | 'poi' | 'marker';
  latitude: number;
  longitude: number;
  address?: string;
  category?: string;
  distance?: number; // in km
  eta?: string; // estimated time of arrival
  marker?: MapMarker;
}

interface MapSearchProps {
  onLocationSelect: (location: { lat: number; lng: number; name: string }) => void;
  markers?: MapMarker[];
  currentLocation?: { lat: number; lng: number } | null;
  placeholder?: string;
  className?: string;
}

export const MapSearch: React.FC<MapSearchProps> = ({
  onLocationSelect,
  markers = [],
  currentLocation,
  placeholder = "Search location, POI, or marker...",
  className = ""
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [recentSearches, setRecentSearches] = useState<SearchResult[]>([]);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Load recent searches from localStorage
  useEffect(() => {
    const stored = localStorage.getItem('mapRecentSearches');
    if (stored) {
      try {
        setRecentSearches(JSON.parse(stored).slice(0, 5)); // Keep last 5
      } catch (e) {
        console.warn('Failed to load recent searches:', e);
      }
    }
  }, []);

  // Save to recent searches
  const addToRecentSearches = useCallback((result: SearchResult) => {
    const updated = [result, ...recentSearches.filter(r => r.id !== result.id)].slice(0, 5);
    setRecentSearches(updated);
    localStorage.setItem('mapRecentSearches', JSON.stringify(updated));
  }, [recentSearches]);

  // Debounced search function
  const performSearch = useCallback(async (searchQuery: string) => {
    if (!searchQuery.trim()) {
      setResults([]);
      setShowResults(false);
      return;
    }

    setIsSearching(true);
    const allResults: SearchResult[] = [];

    try {
      // 1. Location search (geocoding)
      try {
        const geocodeResults = await MapMyIndiaApiService.geocode(searchQuery, {
          limit: 5,
          region: 'IND'
        });

        const locationResults: SearchResult[] = geocodeResults.map((result: any, index: number) => ({
          id: `location-${result.place_id || index}`,
          name: result.placeName,
          type: 'location' as const,
          latitude: result.latitude,
          longitude: result.longitude,
          address: result.placeAddress || result.placeName,
        }));

        allResults.push(...locationResults);
      } catch (error) {
        console.warn('Geocoding search failed:', error);
      }

      // 2. POI search (if query matches POI pattern)
      if (searchQuery.toLowerCase().match(/(hospital|police|fire|pharmacy|clinic)/i)) {
        try {
          // Use MapMyIndia searchPlaces if available
          if (currentLocation && MapMyIndiaApiService.searchPlaces) {
            const poiResults = await MapMyIndiaApiService.searchPlaces(
              searchQuery,
              [currentLocation.lat, currentLocation.lng],
              {
                radius: 10000, // 10km
                limit: 5
              }
            );

            const poiSearchResults: SearchResult[] = poiResults.map((result: any, index: number) => ({
              id: `poi-${result.place_id || index}`,
              name: result.placeName || result.name,
              type: 'poi' as const,
              latitude: result.latitude,
              longitude: result.longitude,
              address: result.placeAddress || result.placeName,
              category: result.category,
            }));

            allResults.push(...poiSearchResults);
          }
        } catch (error) {
          console.warn('POI search failed:', error);
        }
      }

      // 3. Marker search (search in existing markers)
      const markerResults: SearchResult[] = markers
        .filter(marker => {
          const searchLower = searchQuery.toLowerCase();
          const idMatch = marker.id.toLowerCase().includes(searchLower);
          const typeMatch = marker.type.toLowerCase().includes(searchLower);
          const dataMatch = JSON.stringify(marker.data || {}).toLowerCase().includes(searchLower);
          
          // Check popup content if available
          const popupMatch = marker.popup?.title.toLowerCase().includes(searchLower) ||
                           marker.popup?.content.toLowerCase().includes(searchLower);
          
          return idMatch || typeMatch || dataMatch || popupMatch;
        })
        .slice(0, 5)
        .map(marker => ({
          id: `marker-${marker.id}`,
          name: marker.popup?.title || `Marker ${marker.id}`,
          type: 'marker' as const,
          latitude: marker.latitude,
          longitude: marker.longitude,
          address: marker.popup?.content || marker.type,
          marker,
        }));

      allResults.push(...markerResults);

      // Calculate distance if current location available
      if (currentLocation) {
        allResults.forEach(result => {
          const distance = calculateDistance(
            currentLocation.lat,
            currentLocation.lng,
            result.latitude,
            result.longitude
          );
          result.distance = distance;
        });
      }

      // Calculate ETAs for search results (if current location available)
      let etaMap: Map<string, ETACalculation> | undefined;
      if (currentLocation && allResults.length > 0) {
        try {
          console.log('🔄 Calculating ETAs for search results...');
          etaMap = await calculateETAsForResults(
            currentLocation,
            allResults,
            {
              maxConcurrent: 3, // Limit concurrent API calls
              withTraffic: true
            }
          );

          // Add ETA strings to results
          allResults.forEach(result => {
            const eta = etaMap?.get(result.id);
            if (eta) {
              result.eta = eta.eta;
            }
          });

          console.log(`✅ Calculated ETAs for ${etaMap.size} results`);
        } catch (error) {
          console.warn('⚠️ ETA calculation failed (continuing without ETAs):', error);
        }
      }

      // Rank search results
      const rankedResults = rankSearchResults(
        allResults,
        searchQuery,
        currentLocation || undefined,
        etaMap,
        {
          relevanceWeight: 40,
          distanceWeight: 25,
          typeWeight: 15,
          etaWeight: 20,
          typePreferences: {
            marker: 100, // Markers get highest preference
            location: 80, // Locations get medium-high preference
            poi: 60 // POIs get medium preference
          }
        }
      );

      setResults(rankedResults);
      setShowResults(true);
    } catch (error) {
      console.error('Search error:', error);
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [markers, currentLocation]);

  // Debounced search
  const debouncedSearch = useCallback(
    debounce((q: string) => performSearch(q), 300),
    [performSearch]
  );

  // Handle query change
  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (value.trim()) {
      debouncedSearch(value);
    } else {
      setResults([]);
      setShowResults(false);
    }
  };

  // Handle result selection
  const handleResultSelect = (result: SearchResult) => {
    addToRecentSearches(result);
    onLocationSelect({
      lat: result.latitude,
      lng: result.longitude,
      name: result.name
    });
    setQuery(result.name);
    setShowResults(false);
  };

  // Handle clear
  const handleClear = () => {
    setQuery('');
    setResults([]);
    setShowResults(false);
  };

  // Click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setShowResults(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Calculate distance between two points (Haversine formula)
  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // Get icon for result type
  const getResultIcon = (type: string, category?: string) => {
    if (type === 'poi') {
      const categoryMap: { [key: string]: string } = {
        hospital: '🏥',
        police: '🚔',
        fire_station: '🚒',
        pharmacy: '💊',
        clinic: '🏥',
      };
      return categoryMap[category || ''] || '📍';
    }
    if (type === 'marker') return '📍';
    return '📍';
  };

  return (
    <div ref={searchContainerRef} className={`relative ${className}`}>
      {/* Search Input */}
      <div className="relative">
        <div className="absolute left-3 top-1/2 transform -translate-y-1/2 text-cyan-400">
          <Search className="w-4 h-4" />
        </div>
        <input
          type="text"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          onFocus={() => {
            if (results.length > 0 || recentSearches.length > 0) {
              setShowResults(true);
            }
          }}
          placeholder={placeholder}
          className="w-full pl-10 pr-10 py-2 bg-black/50 border border-cyan-400/50 rounded-md text-white placeholder-gray-400 text-sm focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/50"
        />
        {query && (
          <button
            onClick={handleClear}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        {isSearching && (
          <div className="absolute right-10 top-1/2 transform -translate-y-1/2">
            <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin"></div>
          </div>
        )}
      </div>

      {/* Search Results Dropdown */}
      {showResults && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-black/95 border border-cyan-400/50 rounded-md shadow-xl z-50 max-h-96 overflow-y-auto">
          {/* Recent Searches (when no query) */}
          {!query.trim() && recentSearches.length > 0 && (
            <div className="p-2 border-b border-gray-700">
              <div className="flex items-center gap-2 px-2 py-1 text-xs text-gray-400">
                <Clock className="w-3 h-3" />
                <span>Recent Searches</span>
              </div>
              {recentSearches.map(result => (
                <button
                  key={result.id}
                  onClick={() => handleResultSelect(result)}
                  className="w-full px-3 py-2 hover:bg-cyan-500/20 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2">
                    <span>{getResultIcon(result.type, result.category)}</span>
                    <div className="flex-1">
                      <div className="text-sm text-cyan-300 font-medium">{result.name}</div>
                      {result.address && (
                        <div className="text-xs text-gray-400">{result.address}</div>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Search Results */}
          {query.trim() && results.length > 0 && (
            <div className="p-2">
              {results.map((result, index) => (
                <button
                  key={`${result.id}-${index}`}
                  onClick={() => handleResultSelect(result)}
                  className="w-full px-3 py-2 hover:bg-cyan-500/20 cursor-pointer text-left border-b border-gray-700 last:border-b-0"
                >
                  <div className="flex items-start gap-2">
                    <span className="text-lg mt-0.5">{getResultIcon(result.type, result.category)}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="text-sm text-cyan-300 font-medium truncate">{result.name}</div>
                        {result.distance !== undefined && (
                          <span className="text-xs text-gray-400 whitespace-nowrap">
                            {result.distance.toFixed(1)} km
                          </span>
                        )}
                        {result.eta && (
                          <span className="text-xs text-green-400 whitespace-nowrap flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {result.eta}
                          </span>
                        )}
                      </div>
                      {result.address && (
                        <div className="text-xs text-gray-400 truncate mt-0.5">{result.address}</div>
                      )}
                      {result.category && result.type === 'poi' && (
                        <div className="text-xs text-cyan-400 mt-0.5">{result.category}</div>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* No Results */}
          {query.trim() && results.length === 0 && !isSearching && (
            <div className="p-4 text-center text-gray-400 text-sm">
              No results found
            </div>
          )}
        </div>
      )}
    </div>
  );
};
