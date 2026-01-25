# Admin Panel Performance Issues & Analysis

## 🔴 CRITICAL ISSUES

### 1. **WebRTC Admin Handler - DOM Memory Leak** ⚠️ HIGH IMPACT
**Location:** [src/lib/services/webrtcAdminHandler.ts](src/lib/services/webrtcAdminHandler.ts)

**Problem:**
- Lines 308-315: Creates DOM elements and appends to `document.body` without cleanup
- Creates infinite fallback containers in DOM when stream handling fails
- `setInterval` at line 657 never has corresponding cleanup for offer polling
- `activeConnections` Map grows indefinitely as connections are added but never removed
- RTCPeerConnection objects not properly closed, leading to memory accumulation

```typescript
// ❌ BAD: Creates elements without cleanup
const fallbackContainer = document.createElement('div');
document.body.appendChild(fallbackContainer);  // No cleanup mechanism

// ❌ BAD: setInterval without clearing
this.offerPollingInterval = setInterval(async () => { ... });  // Never cleared
```

**Impact:** 
- Memory usage grows continuously while admin panel is open
- Multiple duplicate video/audio elements in DOM
- Browser becomes slower and slower over time
- Potential crash on long sessions

**Fix:** 
- Implement cleanup methods to remove elements and close connections
- Clear intervals in disconnect/cleanup methods
- Remove connections from Map when closed

---

### 2. **MediaSoup Consumer Service - Unmanaged Resources** ⚠️ HIGH IMPACT
**Location:** [src/lib/services/mediasoupConsumerService.ts](src/lib/services/mediasoupConsumerService.ts)

**Problem:**
- `pendingRequests` Map grows without cleanup if responses timeout
- WebSocket connection not properly closed in error scenarios
- Consumers created but references not cleaned up
- `processingQueue` flag can get stuck if errors occur

```typescript
// ❌ BAD: Timeout cleanup only happens on response
this.pendingRequests.set(requestId, { 
  resolve, reject, timeoutId 
});  // If response never comes, Map entry persists

// ❌ BAD: WebSocket handlers not unsubscribed
this.ws.onmessage = e => this.handleMessage(JSON.parse(e.data));
this.ws.onerror = err => { ... };
this.ws.onclose = () => { ... };
// No way to unsubscribe or cleanup
```

**Impact:**
- Memory leak in `pendingRequests` Map
- WebSocket can stay open even after disconnect
- Zombie connections consuming resources
- Queue processing can halt if errors occur

**Fix:**
- Implement disconnect/cleanup method
- Add timeout-based cleanup for pending requests
- Close WebSocket connections explicitly

---

### 3. **Component Rendering - Excessive Re-renders** ⚠️ MEDIUM IMPACT
**Location:** Multiple dashboard components

**Problem:**
- RealtimeSOSDashboard (939 lines) - Complex filtering logic runs on every render
- WebRTCPlayerDashboard (872 lines) - Multiple useEffect hooks with insufficient dependency arrays
- No memoization of callback functions or components
- Real-time updates trigger full component re-renders instead of list updates

**Example Issues:**
```typescript
// ❌ BAD: Filtering logic runs every render
const filterLiveTriggers = useCallback((events: SOSEvent[], timeWindowMs: number) => {
  const now = new Date();  // New object every call
  const timeThreshold = new Date(now.getTime() - timeWindowMs);  // New object
  return events.filter(event => {
    // Complex date comparisons
  });
}, []);  // No dependencies but creates new Date objects repeatedly
```

**Impact:**
- High CPU usage on dashboard
- Frame drops when multiple events update simultaneously
- Sluggish UI responsiveness
- Battery drain on laptops

---

### 4. **Real-time Subscriptions - Missing Cleanup** ⚠️ MEDIUM IMPACT
**Location:** [src/lib/services/realtime.ts](src/lib/services/realtime.ts)

**Problem:**
- Multiple subscription channels created (sosChannel, helperChannel, responderChannel, hospitalChannel)
- Channels stored in array but not properly unsubscribed when component unmounts
- No error boundary for failed subscriptions
- Channels can accumulate if subscribeToAll is called multiple times

```typescript
// ❌ BAD: Channels stored but cleanup incomplete
this.channels: RealtimeChannel[] = [];
// ... channels subscribed but array grows unbounded
```

**Impact:**
- Multiple concurrent subscriptions consuming memory
- Database connections held indefinitely
- Real-time updates may fire multiple times
- Server connection overload

---

### 5. **Polling Intervals Not Cleared** ⚠️ MEDIUM IMPACT
**Location:** Multiple components

**Problem Files:**
- WebRTCPlayerDashboard.tsx (line 339): `setInterval` for polling without guaranteed cleanup
- SystemStatusPanel.tsx (line 25): Interval increases update frequency to 5s but no validation
- mediasoupConsumerService.ts (line 850): Stats polling interval never cleared

```typescript
// ❌ BAD: Interval not tracked
const pollingInterval = setInterval(async () => {
  // polling logic
}, 5000);
// No cleanup guarantee if component unmounts

// ✅ BETTER:
useEffect(() => {
  const interval = setInterval(() => { ... }, 5000);
  return () => clearInterval(interval);  // Cleanup function
}, []);
```

**Impact:**
- Multiple intervals running after component unmount
- Continuous polling consuming CPU
- Memory leaks from interval callbacks

---

### 6. **TypeScript Configuration Too Lenient** ⚠️ LOW-MEDIUM IMPACT
**Location:** [tsconfig.json](tsconfig.json)

**Problem:**
```json
{
  "compilerOptions": {
    "noImplicitAny": false,        // ❌ Allows implicit any types
    "noUnusedParameters": false,   // ❌ Unused parameters not flagged
    "strictNullChecks": false,     // ❌ Null checking disabled
    "noUnusedLocals": false        // ❌ Unused variables not flagged
  }
}
```

**Impact:**
- Dead code not detected
- Type-related runtime errors
- Harder to maintain clean code
- Performance regressions go unnoticed

---

## 🟡 MODERATE ISSUES

### 7. **Large Bundle Size - Too Many Components**
**Location:** [vite.config.ts](vite.config.ts)

**Problem:**
- 45+ admin components in single folder
- Components not properly code-split
- Lazy loading not implemented
- Initial bundle likely > 2MB

**Impact:**
- Slow initial load time
- Poor performance on slow networks
- High memory usage

**Recommendation:**
```typescript
// Implement lazy loading
const RealtimeSOSDashboard = lazy(() => import('./RealtimeSOSDashboard'));
const WebRTCPlayerDashboard = lazy(() => import('./WebRTCPlayerDashboard'));
```

---

### 8. **Dependency Tree Too Complex**
**Location:** [package.json](package.json)

**Problem:**
- Cesium (18.0.0) + Three.js - Large 3D libraries
- Leaflet + MapBox - Both map libraries loaded
- @cesium/widgets + @cesium/engine - Duplicate cesium packages
- Firebase + Supabase - Possible redundancy
- Multiple animation libraries: @react-spring/web, framer-motion, react-use-gesture

**Impact:**
- Massive bundle bloat
- Conflicting dependencies
- Slow initialization
- Multiple map libraries competing for resources

**Recommendation:**
- Choose between Cesium/Three.js for 3D
- Use only one map library
- Consider feature requirements

---

### 9. **No Error Boundaries or Suspense**
**Location:** [src/App.tsx](src/App.tsx)

**Problem:**
- Single ErrorBoundary at app level
- No Suspense boundaries for async components
- No granular error handling
- Entire app crashes if one component fails

**Impact:**
- Single error takes down entire dashboard
- Poor user experience
- No graceful degradation

---

### 10. **Route Caching Without TTL Validation**
**Location:** [src/lib/services/trafficAwareRouteService.ts](src/lib/services/trafficAwareRouteService.ts)

**Problem:**
- `routeCache` Map grows indefinitely
- No cache expiration/TTL mechanism
- No memory limit checks
- Old cached routes not invalidated

```typescript
const routeCache = new Map<string, RouteCacheEntry>();  // Never cleared
```

**Impact:**
- Memory leaks in long-running sessions
- Stale routing data returned
- Cache hit rate degrades as map grows

---

## 📊 PERFORMANCE METRICS TO MONITOR

1. **Memory Usage**
   - Check DevTools → Performance → Memory
   - Should remain stable during realtime updates
   - Currently likely growing over time

2. **Rendering Performance**
   - DevTools → Performance tab
   - Monitor FPS during SOS event updates
   - Target: 60 FPS, Current: Likely 30-40 FPS

3. **Network Requests**
   - Multiple Realtime subscriptions
   - Should be consolidated
   - Check for duplicate requests

4. **Component Re-renders**
   - DevTools → React Profiler
   - Identify "why did this component render"
   - Look for unnecessary re-renders

---

## ✅ QUICK FIX PRIORITY

### Phase 1 (Critical - Do First):
1. ✅ Add cleanup method to WebRTCAdminHandler
2. ✅ Implement disconnect() in MediaSoupConsumerService
3. ✅ Clear all intervals on unmount (add return statements to useEffect)

### Phase 2 (High - Do Second):
1. ✅ Implement route cache TTL
2. ✅ Memoize expensive functions in dashboards
3. ✅ Add proper channel cleanup in RealtimeService

### Phase 3 (Medium - Refactor):
1. ✅ Code split large components
2. ✅ Reduce dependency tree
3. ✅ Enable stricter TypeScript checks

---

## 🔧 RECOMMENDED FIXES

### WebRTC Cleanup
```typescript
// Add to WebRTCAdminHandler class
async disconnect(): Promise<void> {
  // Close all connections
  for (const [sosId, conn] of this.activeConnections) {
    conn.peerConnection.close();
    if (conn.videoElement?.parentElement) {
      conn.videoElement.parentElement.removeChild(conn.videoElement);
    }
    if (conn.audioElement?.parentElement) {
      conn.audioElement.parentElement.removeChild(conn.audioElement);
    }
  }
  this.activeConnections.clear();
  
  // Clear polling interval
  if (this.offerPollingInterval) {
    clearInterval(this.offerPollingInterval);
  }
  
  // Unsubscribe channels
  if (this.offerChannel) supabase.removeChannel(this.offerChannel);
  if (this.iceChannel) supabase.removeChannel(this.iceChannel);
}
```

### MediaSoup Cleanup
```typescript
async disconnect(): Promise<void> {
  // Clear pending requests and timeout
  this.pendingRequests.forEach(pending => clearTimeout(pending.timeoutId));
  this.pendingRequests.clear();
  
  // Close consumers
  // Close transport
  if (this.recvTransport) {
    this.recvTransport.close();
  }
  
  // Close WebSocket
  if (this.ws) {
    this.ws.close();
    this.ws = null;
  }
}
```

### Realtime Unsubscribe
```typescript
unsubscribe(): void {
  this.channels.forEach(channel => {
    supabase.removeChannel(channel);
  });
  this.channels = [];
}
```

---

## 📝 TESTING RECOMMENDATIONS

1. **Memory Profiling**
   - Open DevTools
   - Take heap snapshot
   - Simulate 1 hour of usage
   - Take second heap snapshot
   - Compare - should be similar

2. **CPU Profiling**
   - Record performance trace
   - Monitor CPU usage during realtime updates
   - Check for expensive functions

3. **Network Monitoring**
   - Count active WebSocket connections
   - Count database subscriptions
   - Verify cleanup on page close

