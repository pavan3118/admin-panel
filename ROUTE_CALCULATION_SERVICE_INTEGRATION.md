# Route Calculation Service Integration Guide

## 📁 New Files Created

### 1. **Route Calculation Service**
```
apps/admin-panel/src/lib/services/routeCalculationService.ts
```
Dedicated service for calculating route loops with ETA

### 2. **React Hook**
```
apps/admin-panel/src/lib/hooks/useRouteCalculation.ts
```
React hook for easy integration in components

## ✨ Features

### Route Calculation Service

✅ **Complete Route Loop**
- Admin → User → Responder → Admin
- Three colored route segments
- Road-following paths (not straight lines)

✅ **Distance & ETA Calculations**
- Accurate distance in meters/kilometers
- Duration in seconds/minutes
- Formatted ETA times

✅ **Traffic-Aware Routing**
- Real-time traffic data
- Multiple vehicle types (car, bike, foot)
- Alternative routes support

✅ **Error Handling**
- Validation checks
- Timeout protection
- Detailed error messages

✅ **Smart Responder Selection**
- Finds nearest responder automatically
- Validates all coordinates
- Handles missing data gracefully

## 🔧 Integration Steps

### Step 1: Update Dashboard Imports

In `dashboard.tsx`, add these imports:

```typescript
import { useRouteCalculation } from '@/lib/hooks/useRouteCalculation';
```

### Step 2: Replace Route Calculation Logic

**Remove the old `handleShowRouteToTriggers` function and replace with:**

```typescript
// Use the route calculation hook
const {
  isCalculating: isCalculatingRoutes,
  routes,
  routeLoops,
  error: routeError,
  stats: routeStats,
  calculateRoutes,
  clearRoutes,
  resetError: resetRouteError,
} = useRouteCalculation();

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
      alert('No active SOS triggers found.');
      return;
    }

    // Get admin location
    const adminLocation = userLocation && userLocation.lat && userLocation.lng
      ? { lat: userLocation.lat, lng: userLocation.lng }
      : { lat: MAPMYINDIA_CONFIG.center[0], lng: MAPMYINDIA_CONFIG.center[1] };

    // Calculate routes using the service
    await calculateRoutes(activeEvents, adminLocation, responders, {
      withTraffic: true,
      vehicle: 'car',
      timeout: 30000, // 30 seconds
    });

    // Check for errors
    if (routeError) {
      alert(`Route calculation failed:\n\n${routeError}`);
      return;
    }

    // Show success message
    if (routeStats && routeStats.successfulRoutes > 0) {
      console.log(`✅ Routes calculated: ${routeStats.successfulRoutes} routes`);
      console.log(`   Total distance: ${(routeStats.totalDistance / 1000).toFixed(2)}km`);
      
      // Fit map to show all routes
      setTimeout(() => {
        if (routes.length > 0 && mapRef && mapRef.current) {
          try {
            const allCoords: L.LatLng[] = [];
            routes.forEach(route => {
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
            }
          } catch (error) {
            console.error('Error fitting map:', error);
          }
        }
      }, 500);
    }
  } catch (error: any) {
    console.error('❌ Error in handleShowRouteToTriggers:', error);
    alert('Failed to calculate routes. Check console for details.');
  }
};
```

### Step 3: Update State Management

**Remove old state variables:**
```typescript
// ❌ Remove these
const [isCalculatingRoutes, setIsCalculatingRoutes] = useState(false);
const [routes, setRoutes] = useState([]);
```

**The hook already provides:**
- `isCalculating` → `isCalculatingRoutes`
- `routes` → ready to use
- `routeLoops` → complete route data
- `error` → error messages
- `stats` → calculation statistics

### Step 4: Update Map Component

The `routes` from the hook are already in Leaflet format, so just pass them directly:

```typescript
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
  isCalculatingRoutes={isCalculatingRoutes} // from hook
  routes={routes} // from hook
  onLocationPinned={(location) => {
    console.log('📍 Location pinned:', location);
  }}
/>
```

## 📊 Usage Examples

### Basic Usage

```typescript
// In your component
const { calculateRoutes, isCalculating, routes } = useRouteCalculation();

// Calculate routes
await calculateRoutes(
  sosEvents,
  { lat: 22.295744, lng: 73.285099 },
  responders
);

// Access results
console.log(routes); // Leaflet-compatible routes
console.log(isCalculating); // Loading state
```

### With Options

```typescript
await calculateRoutes(sosEvents, adminLocation, responders, {
  withTraffic: true,      // Include real-time traffic
  vehicle: 'car',         // Vehicle type
  alternatives: false,    // Don't show alternative routes
  timeout: 30000,         // 30-second timeout
});
```

### Clear Routes

```typescript
// Clear all routes from map
clearRoutes();
```

### Error Handling

```typescript
await calculateRoutes(...);

if (routeError) {
  alert(`Error: ${routeError}`);
  resetRouteError();
}
```

## 🎨 Route Display

### Route Colors

| Route Segment | Color | Description |
|--------------|-------|-------------|
| Admin → User | `#4285F4` (Blue) | Primary emergency response |
| User → Responder | `#FF6B00` (Orange) | Emergency deployment |
| Responder → Admin | `#22c55e` (Green) | Return/completion |

### Route Properties

Each route includes:
- **ID:** Unique identifier
- **Coordinates:** Road-following path
- **Distance:** Total meters
- **Duration:** Total seconds
- **ETA:** Formatted arrival time
- **Color:** Route color
- **Weight:** Line thickness (8px or 6px)
- **Opacity:** Line transparency

## 📈 Statistics

The hook provides detailed statistics:

```typescript
{
  totalRoutes: 3,
  successfulRoutes: 3,
  failedRoutes: 0,
  totalDistance: 12500, // meters
  averageDuration: 900, // seconds (15 min)
}
```

## 🔍 Validation

The service validates:

✅ Event coordinates (lat/lng in valid range)  
✅ Responder availability and locations  
✅ Admin location validity  
✅ Route data completeness  

## ⚠️ Error Messages

### "No responders available with valid locations"
**Fix:** Run `quick_fix_responder_locations.sql`

### "Route calculation timeout after 30 seconds"
**Cause:** MapMyIndia API not accessible  
**Fix:** Check API configuration or use mock data

### "No valid routes calculated"
**Cause:** API returned no route data  
**Fix:** Check coordinates and API connectivity

## 🚀 Benefits

### Old Approach (Inline)
- ❌ 300+ lines in dashboard.tsx
- ❌ Hard to maintain
- ❌ Not reusable
- ❌ Mixed concerns

### New Approach (Service)
- ✅ Separated concerns
- ✅ Reusable across components
- ✅ Easy to test
- ✅ Clean dashboard code
- ✅ Type-safe
- ✅ Built-in error handling

## 📝 Complete Integration Example

```typescript
import { useRouteCalculation } from '@/lib/hooks/useRouteCalculation';

const AdminDashboard = () => {
  // ... other state ...

  // Use route calculation hook
  const {
    isCalculating: isCalculatingRoutes,
    routes,
    routeLoops,
    error: routeError,
    stats: routeStats,
    calculateRoutes,
    clearRoutes,
  } = useRouteCalculation();

  // Button handler
  const handleShowRoutes = async () => {
    const activeEvents = sosEvents.filter(e => e.status === 'active');
    
    if (activeEvents.length === 0) {
      alert('No active SOS events');
      return;
    }

    if (responders.length === 0) {
      alert('No responders available. Run SQL fix script.');
      return;
    }

    const adminLoc = { 
      lat: userLocation?.lat || 22.295744, 
      lng: userLocation?.lng || 73.285099 
    };

    await calculateRoutes(activeEvents, adminLoc, responders);

    if (routeError) {
      alert(`Failed: ${routeError}`);
    } else if (routeStats) {
      console.log(`✅ ${routeStats.successfulRoutes} routes calculated`);
    }
  };

  return (
    <div>
      <button 
        onClick={handleShowRoutes}
        disabled={isCalculatingRoutes}
      >
        {isCalculatingRoutes ? 'Calculating...' : 'Show Routes'}
      </button>

      <MapMyIndiaMap
        routes={routes}
        isCalculatingRoutes={isCalculatingRoutes}
        // ... other props
      />
    </div>
  );
};
```

## 🧪 Testing

### Test Route Calculation

```typescript
// In browser console
const testRoutes = async () => {
  const result = await RouteCalculationService.calculateRouteLoopsForEvents(
    sosEvents,
    { lat: 22.295744, lng: 73.285099 },
    responders
  );
  console.log('Test result:', result);
};

testRoutes();
```

### Validate Setup

```typescript
const validation = RouteCalculationService.validateRouteCalculationSetup(
  sosEvents,
  responders
);

console.log('Validation:', validation);
// {
//   valid: true/false,
//   errors: [...],
//   warnings: [...]
// }
```

## ✅ Checklist

Before using the route calculation service:

- [ ] Responders have location data in `live_locations`
- [ ] Responders are `is_on_duty = true`
- [ ] Responders are `is_available = true`
- [ ] Responders are `verification_status = 'verified'`
- [ ] SOS events have valid coordinates
- [ ] Admin location is set (or fallback configured)
- [ ] MapMyIndia API is accessible (or mock enabled)

## 📚 Summary

The new route calculation service:

1. ✅ **Cleaner Code** - Separated from dashboard
2. ✅ **Type-Safe** - Full TypeScript support
3. ✅ **Reusable** - Use in any component
4. ✅ **Maintainable** - Easy to update and test
5. ✅ **Robust** - Built-in error handling
6. ✅ **Fast** - Optimized calculations
7. ✅ **Flexible** - Multiple configuration options

---

**Integration is simple: Import the hook, call `calculateRoutes()`, and display the `routes` on your map!** 🗺️✨
