# 🗺️ Route Calculation Service - Complete Package

## 📦 What Was Created

### 1. Route Calculation Service
**File:** `apps/admin-panel/src/lib/services/routeCalculationService.ts`

A comprehensive TypeScript service for calculating route loops with ETA:
- ✅ Admin → User → Responder → Admin complete loops
- ✅ Distance calculations (meters/kilometers)
- ✅ Duration calculations (seconds/minutes)
- ✅ ETA formatting (e.g., "2:45 PM")
- ✅ Traffic-aware routing
- ✅ Nearest responder finding
- ✅ Coordinate validation
- ✅ Error handling
- ✅ Type-safe interfaces

### 2. React Hook
**File:** `apps/admin-panel/src/lib/hooks/useRouteCalculation.ts`

Easy-to-use React hook:
- ✅ `calculateRoutes()` - Calculate routes
- ✅ `clearRoutes()` - Clear all routes
- ✅ `isCalculating` - Loading state
- ✅ `routes` - Leaflet-compatible routes
- ✅ `error` - Error messages
- ✅ `stats` - Calculation statistics

### 3. Integration Guide
**File:** `ROUTE_CALCULATION_SERVICE_INTEGRATION.md`

Step-by-step integration instructions with examples

## 🎯 Why This Is Better

### Before (Inline Code)
```typescript
❌ 300+ lines in dashboard.tsx
❌ Hard to maintain
❌ Not reusable
❌ Mixed concerns
❌ No type safety
❌ Basic error handling
```

### After (Service + Hook)
```typescript
✅ Separated service (~500 lines)
✅ Reusable hook (~100 lines)
✅ Clean dashboard (~20 lines)
✅ Fully type-safe
✅ Comprehensive error handling
✅ Easy to test
✅ Easy to extend
```

## 🚀 Quick Start

### Step 1: Import the Hook

```typescript
import { useRouteCalculation } from '@/lib/hooks/useRouteCalculation';
```

### Step 2: Use in Component

```typescript
const {
  isCalculating,
  routes,
  calculateRoutes,
  error,
} = useRouteCalculation();
```

### Step 3: Calculate Routes

```typescript
const handleShowRoutes = async () => {
  await calculateRoutes(
    sosEvents,                                    // Active SOS events
    { lat: 22.295744, lng: 73.285099 },          // Admin location
    responders                                    // Available responders
  );
};
```

### Step 4: Display Routes

```typescript
<MapMyIndiaMap
  routes={routes}
  isCalculatingRoutes={isCalculating}
/>
```

## 📊 Features

### Route Loop Calculation
Creates complete triangular route:
1. **Admin → User** (Blue, #4285F4) - Emergency response
2. **User → Responder** (Orange, #FF6B00) - Deployment
3. **Responder → Admin** (Green, #22c55e) - Return

### Distance & ETA
- Real-time traffic data
- Accurate road-following paths
- Formatted durations (e.g., "15 min 30 sec")
- Formatted ETAs (e.g., "2:45 PM")

### Smart Features
- Auto-finds nearest responder
- Validates all coordinates
- Handles API failures gracefully
- 30-second timeout protection
- Detailed error messages

## 🔧 API

### Hook API

```typescript
interface UseRouteCalculationReturn {
  // State
  isCalculating: boolean;
  routes: any[];
  routeLoops: RouteLoop[];
  error: string | null;
  stats: {
    totalRoutes: number;
    successfulRoutes: number;
    failedRoutes: number;
    totalDistance: number;
    averageDuration: number;
  } | null;

  // Methods
  calculateRoutes: (
    events: SOSEvent[],
    adminLocation: { lat: number; lng: number },
    responders: ResponderWithLocation[],
    options?: RouteCalculationOptions
  ) => Promise<void>;
  clearRoutes: () => void;
  resetError: () => void;
}
```

### Options

```typescript
interface RouteCalculationOptions {
  withTraffic?: boolean;       // Default: true
  vehicle?: 'car' | 'bike' | 'foot'; // Default: 'car'
  alternatives?: boolean;      // Default: false
  timeout?: number;            // Default: 30000ms
}
```

## 📈 Usage Examples

### Basic

```typescript
const { calculateRoutes, routes } = useRouteCalculation();

await calculateRoutes(events, adminLoc, responders);
console.log(routes); // Ready to display
```

### With Options

```typescript
await calculateRoutes(events, adminLoc, responders, {
  withTraffic: true,
  vehicle: 'car',
  timeout: 30000,
});
```

### Error Handling

```typescript
await calculateRoutes(events, adminLoc, responders);

if (error) {
  alert(`Route calculation failed: ${error}`);
  resetError();
}
```

### Statistics

```typescript
if (stats) {
  console.log(`Routes: ${stats.successfulRoutes}`);
  console.log(`Distance: ${(stats.totalDistance / 1000).toFixed(2)}km`);
  console.log(`Duration: ${Math.round(stats.averageDuration / 60)}min`);
}
```

## 🎨 Route Display

Each route includes:
- **Coordinates** - Road-following path array
- **Distance** - Total distance in meters
- **Duration** - Total duration in seconds
- **ETA** - Formatted arrival time
- **Color** - Route color (#4285F4, #FF6B00, #22c55e)
- **Weight** - Line thickness (8px or 6px)

## ⚠️ Prerequisites

Before using, ensure:

1. **Responders Have Locations**
   ```sql
   -- Run this SQL script
   quick_fix_responder_locations.sql
   ```

2. **Responders Are Active**
   - `is_on_duty = true`
   - `is_available = true`
   - `verification_status = 'verified'`

3. **SOS Events Have Coordinates**
   - Valid latitude/longitude values
   - Within reasonable range

## 🐛 Troubleshooting

### "No responders available"
**Fix:** Run `quick_fix_responder_locations.sql`

### "Route calculation timeout"
**Cause:** MapMyIndia API not accessible  
**Fix:** Check API configuration

### "No valid routes calculated"
**Cause:** Invalid coordinates or API error  
**Fix:** Validate event/responder locations

## 📚 Documentation

1. **Service Code:** `routeCalculationService.ts`
2. **Hook Code:** `useRouteCalculation.ts`
3. **Integration Guide:** `ROUTE_CALCULATION_SERVICE_INTEGRATION.md`
4. **This README:** Quick reference

## ✅ Benefits

### For Developers
- ✅ Clean, maintainable code
- ✅ Easy to test
- ✅ Reusable across components
- ✅ Type-safe
- ✅ Well-documented

### For Users
- ✅ Fast route calculations
- ✅ Accurate ETAs
- ✅ Visual route display
- ✅ Real-time traffic data
- ✅ Reliable error handling

## 🎯 Integration Checklist

- [ ] Copy service file to `src/lib/services/`
- [ ] Copy hook file to `src/lib/hooks/`
- [ ] Import hook in dashboard
- [ ] Replace old route calculation code
- [ ] Update map component props
- [ ] Test with active SOS events
- [ ] Verify routes display correctly

## 📞 Support

If routes aren't calculating:
1. Check browser console for errors
2. Verify responder data with SQL query
3. Ensure MapMyIndia API is accessible
4. Check network tab for failed requests
5. Review integration guide

---

## 🚀 Summary

**New Route Calculation Service:**
- 📁 2 new files (service + hook)
- 🎯 Clean separation of concerns
- 💪 Robust error handling
- 🔒 Type-safe TypeScript
- ⚡ Easy to use
- 🔄 Reusable

**To use in dashboard:**
```typescript
import { useRouteCalculation } from '@/lib/hooks/useRouteCalculation';

const { calculateRoutes, routes, isCalculating } = useRouteCalculation();

// Calculate
await calculateRoutes(sosEvents, adminLocation, responders);

// Display
<Map routes={routes} isCalculating={isCalculating} />
```

**That's it!** 🎉
