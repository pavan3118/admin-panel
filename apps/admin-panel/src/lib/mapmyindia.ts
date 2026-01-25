/**
 * Map My India Configuration and Utilities
 * Replaces Mapbox with Map My India APIs
 */

// Map My India configuration
export const MAPMYINDIA_CONFIG = {
  apiKey: import.meta.env.VITE_MAPMYINDIA_API_KEY || '7b0b779a0a52676b34ba82a41664db0d',
  clientId: import.meta.env.VITE_MAPMYINDIA_CLIENT_ID || '96dHZVzsAusFUi8e-cpQpGcx5KNDohFfADJpH1coohKAP1XM0ij6ZDx5OgNZMhtIJnyJ7KiEl61IA4eV2BK71x7l646JrIMQ',
  clientSecret: import.meta.env.VITE_MAPMYINDIA_CLIENT_SECRET || 'lrFxI-iSEg_sYOgMANA_Ql-K66YYZtoQsrox6_gZu_Kz2rLvGdjGEin3qB55R1C1__WwIZF1q-RWx3Yau9e5v6SApjw2qZ-niZ_ykrnz95k=',
  center: [22.3072, 73.1812] as [number, number], // Vadodara, Gujarat [lat, lng] - Leaflet uses [lat, lng]
  zoom: 12,
  maxZoom: 18,
  minZoom: 8,
  // Map My India base URLs
  baseUrl: 'https://apis.mapmyindia.com',
  mapsJsUrl: 'https://apis.mapmyindia.com/map_v3/js',
  geocodingUrl: 'https://atlas.mapmyindia.com/api/places',
  routingUrl: 'https://apis.mapmyindia.com/advancedmaps/v1',
  trafficUrl: 'https://apis.mapmyindia.com/advancedmaps/v1',
  matrixUrl: 'https://apis.mapmyindia.com/advancedmaps/v1',
  elocUrl: 'https://atlas.mapmyindia.com/api/places/eloc',
  tilesUrl: 'https://maptiles.mapmyindia.com/advancedmaps/v1'
};

// Validate Map My India configuration
export const validateMapMyIndiaConfig = () => {
  const apiKey = MAPMYINDIA_CONFIG.apiKey;
  
  if (!apiKey || apiKey === 'your-api-key-here') {
    console.warn('⚠️ Map My India API key not configured. Please set VITE_MAPMYINDIA_API_KEY');
    return false;
  }
  
  if (apiKey.length < 10) {
    console.warn('⚠️ Invalid Map My India API key format');
    return false;
  }
  
  return true;
};

// Map My India map styles/types
export const MAPMYINDIA_STYLES = {
  standard: 'standard',
  hybrid: 'hybrid', // Satellite with labels
  terrain: 'terrain',
  dark: 'dark',
  light: 'light',
  night: 'night'
};

// Map My India clustering configuration
export const CLUSTERING_CONFIG = {
  maxZoom: 14,
  radius: 50,
  minPoints: 2,
  maxPoints: 100
};

// Map My India performance configuration
export const PERFORMANCE_CONFIG = {
  maxZoom: 18,
  minZoom: 8,
  maxPitch: 60,
  maxBearing: 360,
  antialias: true,
  preserveDrawingBuffer: false,
  trackResize: true,
  refreshExpiredTiles: true,
  fadeDuration: 300
};

// Map My India marker configurations
export const MARKER_CONFIG = {
  sos: {
    color: '#ef4444',
    size: 'large',
    icon: '🚨'
  },
  helper: {
    color: '#22c55e',
    size: 'medium',
    icon: '🆘'
  },
  responder: {
    color: '#3b82f6',
    size: 'medium',
    icon: '🚑'
  },
  hospital: {
    color: '#8b5cf6',
    size: 'small',
    icon: '🏥'
  }
};

// Map My India utility functions
export const mapmyindiaUtils = {
  // Convert coordinates to GeoJSON feature
  createFeature: (coordinates: [number, number], properties: any = {}) => ({
    type: 'Feature' as const,
    geometry: {
      type: 'Point' as const,
      coordinates: [coordinates[1], coordinates[0]] // Leaflet uses [lat, lng], GeoJSON uses [lng, lat]
    },
    properties
  }),

  // Create GeoJSON collection from coordinates array
  createFeatureCollection: (features: any[]) => ({
    type: 'FeatureCollection' as const,
    features
  }),

  // Calculate distance between two points (Haversine formula)
  calculateDistance: (point1: [number, number], point2: [number, number]): number => {
    const R = 6371; // Earth's radius in kilometers
    const [lat1, lng1] = point1; // Map My India uses [lat, lng]
    const [lat2, lng2] = point2;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  },

  // Format distance for display
  formatDistance: (distance: number): string => {
    if (distance < 1) {
      return `${Math.round(distance * 1000)}m`;
    }
    return `${distance.toFixed(1)}km`;
  },

  // Get bounds from coordinates array
  getBounds: (coordinates: [number, number][]): [[number, number], [number, number]] => {
    if (coordinates.length === 0) {
      return [[0, 0], [0, 0]];
    }

    let minLat = coordinates[0][0];
    let maxLat = coordinates[0][0];
    let minLng = coordinates[0][1];
    let maxLng = coordinates[0][1];

    coordinates.forEach(([lat, lng]) => {
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
    });

    return [[minLat, minLng], [maxLat, maxLng]];
  },

  // Validate coordinates (Map My India uses [lat, lng])
  isValidCoordinate: (coordinate: [number, number]): boolean => {
    const [lat, lng] = coordinate;
    return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  },

  // Convert [lat, lng] to [lng, lat] for APIs that need it
  toLngLat: (latLng: [number, number]): [number, number] => {
    return [latLng[1], latLng[0]];
  },

  // Convert [lng, lat] to [lat, lng] for Leaflet
  toLatLng: (lngLat: [number, number]): [number, number] => {
    return [lngLat[1], lngLat[0]];
  },

  // Debounce function for performance
  debounce: <T extends (...args: any[]) => any>(func: T, wait: number): T => {
    let timeout: NodeJS.Timeout;
    return ((...args: any[]) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => func(...args), wait);
    }) as T;
  },

  // Throttle function for performance
  throttle: <T extends (...args: any[]) => any>(func: T, limit: number): T => {
    let inThrottle: boolean;
    return ((...args: any[]) => {
      if (!inThrottle) {
        func(...args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    }) as T;
  }
};

// Test Map My India configuration
export const testMapMyIndiaConfiguration = () => {
  const isValid = validateMapMyIndiaConfig();
  
  console.log('Map My India Configuration Test:');
  console.log('- API Key Valid:', isValid);
  console.log('- API Key:', MAPMYINDIA_CONFIG.apiKey.substring(0, 10) + '...');
  console.log('- Center:', MAPMYINDIA_CONFIG.center);
  console.log('- Zoom:', MAPMYINDIA_CONFIG.zoom);
  
  return { isValid, config: MAPMYINDIA_CONFIG };
};

// Export default configuration
export default MAPMYINDIA_CONFIG;
