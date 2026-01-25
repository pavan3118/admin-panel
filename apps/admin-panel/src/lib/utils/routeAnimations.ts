/**
 * Route Animation Utilities
 * Functions for animating routes with moving dots and drawing animations
 */

import L from 'leaflet';

export interface Route {
  id: string;
  coordinates: [number, number][];
  color?: string;
  distance?: number;
  duration?: number;
}

export interface RouteAnimationConfig {
  speed?: number; // animation duration in seconds
  dotSize?: number; // size of the animated dot in pixels
  dotColor?: string; // color of the animated dot
  dotCount?: number; // number of dots per route (default: 1)
  enableDrawing?: boolean; // enable route drawing animation
  drawingDuration?: number; // duration of drawing animation in ms
}

export interface MovingDotMarker extends L.Marker {
  _animationInterval?: NodeJS.Timeout;
  _animationStartTime?: number;
}

/**
 * Calculate positions along a route path for animation
 */
function calculateRoutePositions(
  coordinates: [number, number][],
  numPoints: number = 100
): [number, number][] {
  if (coordinates.length < 2) return coordinates;
  
  const positions: [number, number][] = [];
  const totalDistance = calculateRouteDistance(coordinates);
  const segmentLength = totalDistance / numPoints;
  
  let currentDistance = 0;
  let segmentIndex = 0;
  
  for (let i = 0; i < numPoints; i++) {
    const targetDistance = i * segmentLength;
    
    // Find the segment containing this distance
    while (segmentIndex < coordinates.length - 1) {
      const segmentStart = coordinates[segmentIndex];
      const segmentEnd = coordinates[segmentIndex + 1];
      const segmentDist = calculateDistance(segmentStart, segmentEnd);
      
      if (currentDistance + segmentDist >= targetDistance) {
        // Interpolate position along this segment
        const ratio = (targetDistance - currentDistance) / segmentDist;
        const lat = segmentStart[0] + (segmentEnd[0] - segmentStart[0]) * ratio;
        const lng = segmentStart[1] + (segmentEnd[1] - segmentStart[1]) * ratio;
        positions.push([lat, lng]);
        break;
      }
      
      currentDistance += segmentDist;
      segmentIndex++;
    }
    
    // If we've reached the end, use the last coordinate
    if (segmentIndex >= coordinates.length - 1) {
      positions.push(coordinates[coordinates.length - 1]);
      break;
    }
  }
  
  return positions;
}

/**
 * Calculate total distance of a route
 */
function calculateRouteDistance(coordinates: [number, number][]): number {
  let totalDistance = 0;
  for (let i = 0; i < coordinates.length - 1; i++) {
    totalDistance += calculateDistance(coordinates[i], coordinates[i + 1]);
  }
  return totalDistance;
}

/**
 * Calculate distance between two points (Haversine formula)
 */
function calculateDistance(
  point1: [number, number],
  point2: [number, number]
): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = (point2[0] - point1[0]) * Math.PI / 180;
  const dLng = (point2[1] - point1[1]) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(point1[0] * Math.PI / 180) * Math.cos(point2[0] * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Create an animated moving dot along a route
 */
export function createMovingDot(
  route: Route,
  map: L.Map,
  config: RouteAnimationConfig = {}
): MovingDotMarker[] {
  const {
    speed = 10, // seconds for one complete cycle
    dotSize = 10,
    dotColor = '#4285F4',
    dotCount = 1
  } = config;

  if (!route.coordinates || route.coordinates.length < 2) {
    console.warn('Route has insufficient coordinates for animation');
    return [];
  }

  const dots: MovingDotMarker[] = [];
  const positions = calculateRoutePositions(route.coordinates, 200); // High resolution for smooth animation
  
  // Create multiple dots with staggered start positions
  for (let dotIndex = 0; dotIndex < dotCount; dotIndex++) {
    const startOffset = dotIndex / dotCount; // Stagger dots along the route
    
    // Create dot icon
    const dotIcon = L.divIcon({
      className: 'route-moving-dot',
      html: `
        <div style="
          width: ${dotSize}px;
          height: ${dotSize}px;
          background-color: ${dotColor || route.color || '#4285F4'};
          border-radius: 50%;
          border: 2px solid white;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3);
          animation: pulseDot 2s ease-in-out infinite;
        "></div>
      `,
      iconSize: [dotSize, dotSize],
      iconAnchor: [dotSize / 2, dotSize / 2]
    });

    // Start at offset position
    const startIndex = Math.floor(startOffset * positions.length);
    const startPos = positions[startIndex];
    
    const dot = L.marker(startPos, {
      icon: dotIcon,
      zIndexOffset: 3000, // Above routes and labels
      keyboard: false,
      interactive: false
    }) as MovingDotMarker;

    dot.addTo(map);

    // Animate dot along route
    let currentIndex = startIndex;
    const animationInterval = setInterval(() => {
      currentIndex = (currentIndex + 1) % positions.length;
      const newPos = positions[currentIndex];
      dot.setLatLng(newPos);
    }, (speed * 1000) / positions.length); // Move one position per interval

    dot._animationInterval = animationInterval;
    dots.push(dot);
  }

  return dots;
}

/**
 * Create route drawing animation (progressive drawing effect)
 */
export function createRouteDrawingAnimation(
  route: Route,
  polyline: L.Polyline,
  config: RouteAnimationConfig = {}
): void {
  const {
    drawingDuration = 2000 // 2 seconds
  } = config;

  if (!route.coordinates || route.coordinates.length < 2) {
    return;
  }

  // Get current style
  const currentOptions = (polyline.options as any);
  const originalOpacity = currentOptions.opacity || 1;

  // Start with opacity 0
  polyline.setStyle({ opacity: 0 });

  // Gradually increase opacity
  const startTime = Date.now();
  const animate = () => {
    const elapsed = Date.now() - startTime;
    const progress = Math.min(elapsed / drawingDuration, 1);
    
    // Easing function (ease-out)
    const easedProgress = 1 - Math.pow(1 - progress, 3);
    
    polyline.setStyle({ opacity: easedProgress * originalOpacity });

    if (progress < 1) {
      requestAnimationFrame(animate);
    }
  };

  animate();
}

/**
 * Clean up animation (stop and remove dots)
 */
export function cleanupRouteAnimation(dots: MovingDotMarker[]): void {
  dots.forEach(dot => {
    if (dot._animationInterval) {
      clearInterval(dot._animationInterval);
    }
    if (dot.getMap()) {
      dot.remove();
    }
  });
}

/**
 * Stop animation but keep dots (pause)
 */
export function pauseRouteAnimation(dots: MovingDotMarker[]): void {
  dots.forEach(dot => {
    if (dot._animationInterval) {
      clearInterval(dot._animationInterval);
      dot._animationInterval = undefined;
    }
  });
}

/**
 * Resume animation (after pause)
 */
export function resumeRouteAnimation(
  dots: MovingDotMarker[],
  route: Route,
  map: L.Map,
  config: RouteAnimationConfig = {}
): void {
  const {
    speed = 10
  } = config;

  if (!route.coordinates || route.coordinates.length < 2) {
    return;
  }

  const positions = calculateRoutePositions(route.coordinates, 200);

  dots.forEach((dot, dotIndex) => {
    if (!dot._animationInterval) {
      let currentIndex = Math.floor((dotIndex / dots.length) * positions.length);
      
      const animationInterval = setInterval(() => {
        currentIndex = (currentIndex + 1) % positions.length;
        const newPos = positions[currentIndex];
        dot.setLatLng(newPos);
      }, (speed * 1000) / positions.length);

      dot._animationInterval = animationInterval;
    }
  });
}
