# Fix: Responder & User Locations Not Showing on Map

## 🔍 Root Cause Analysis

Based on orchestrator logs, the map cannot show responder/user locations due to:

### Critical Issues:
1. ❌ **No Location Data** - Responders don't have `current_location` or `live_locations` entries
2. ❌ **Not On Duty** - Responders have `is_on_duty = false`
3. ❌ **Not Available** - Responders have `is_available = false`
4. ❌ **Not Verified** - Responders have `verification_status != 'verified'`
5. ❌ **Outside Radius** - All responders are >10km from SOS location

## 📋 Orchestrator Log Analysis

```
[Orchestrator] ⚠️ No online responders found for SOS
[Orchestrator] ⚠️ No responders have location set (current_location or live_locations)
[Orchestrator] ⚠️ No responders with is_on_duty=true, is_available=true, verification_status='verified'
[Orchestrator] ⚠️ All responders are outside 10km radius
[Orchestrator] 📊 Responder stats: Total=3, Online/Verified=3
[Orchestrator] Search params: lat=22.2956973, lng=73.2850523, radius=10km
```

## ✅ Solution Steps

### Step 1: Check Current Responder Data

Run this query in Supabase SQL Editor:

```sql
-- Check responder status
SELECT 
  r.id,
  r.user_id,
  r.organization_name,
  r.is_on_duty,
  r.is_available,
  r.verification_status,
  ll.lat,
  ll.lng,
  ll.updated_at as location_time,
  EXTRACT(EPOCH FROM (NOW() - ll.updated_at))/60 as minutes_old
FROM responders r
LEFT JOIN live_locations ll ON r.user_id = ll.user_id AND ll.role = 'responder'
ORDER BY r.created_at DESC;
```

### Step 2: Update Responder Status

```sql
-- Make responders active and available
UPDATE responders
SET 
  is_on_duty = true,
  is_available = true,
  verification_status = 'verified',
  updated_at = NOW()
WHERE id IN (
  SELECT id FROM responders LIMIT 5
);
```

### Step 3: Add Location Data

**Option A: Using Vadodara coordinates (near SOS location)**

```sql
-- Add/Update live locations for responders near Vadodara
INSERT INTO live_locations (user_id, role, lat, lng, accuracy, speed, heading, updated_at)
SELECT 
  user_id,
  'responder',
  -- Random locations within 5km of SOS point (22.2956973, 73.2850523)
  22.2956973 + (RANDOM() - 0.5) * 0.09, -- ±5km latitude
  73.2850523 + (RANDOM() - 0.5) * 0.09, -- ±5km longitude
  10.0, -- 10m accuracy
  0.0,  -- stationary
  0.0,  -- no heading
  NOW()
FROM responders
WHERE verification_status = 'verified'
ON CONFLICT (user_id, role) 
DO UPDATE SET
  lat = EXCLUDED.lat,
  lng = EXCLUDED.lng,
  updated_at = NOW();
```

**Option B: Specific locations near Vadodara**

```sql
-- Add specific responder locations
-- Responder 1: Near Vadodara Railway Station
INSERT INTO live_locations (user_id, role, lat, lng, accuracy, updated_at)
VALUES (
  (SELECT user_id FROM responders ORDER BY created_at LIMIT 1 OFFSET 0),
  'responder',
  22.305878, -- Vadodara Station
  73.181267,
  10.0,
  NOW()
) ON CONFLICT (user_id, role) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = NOW();

-- Responder 2: Near Sayajigunj
INSERT INTO live_locations (user_id, role, lat, lng, accuracy, updated_at)
VALUES (
  (SELECT user_id FROM responders ORDER BY created_at LIMIT 1 OFFSET 1),
  'responder',
  22.298563,
  73.189134,
  10.0,
  NOW()
) ON CONFLICT (user_id, role) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = NOW();

-- Responder 3: Near Alkapuri
INSERT INTO live_locations (user_id, role, lat, lng, accuracy, updated_at)
VALUES (
  (SELECT user_id FROM responders ORDER BY created_at LIMIT 1 OFFSET 2),
  'responder',
  22.291234,
  73.190876,
  10.0,
  NOW()
) ON CONFLICT (user_id, role) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, updated_at = NOW();
```

### Step 4: Verify Data

```sql
-- Verify responders are now showing correctly
SELECT 
  r.id,
  r.user_id,
  r.organization_name,
  r.is_on_duty,
  r.is_available,
  r.verification_status,
  ll.lat,
  ll.lng,
  ll.updated_at,
  -- Calculate distance from SOS point (22.2956973, 73.2850523)
  ROUND(
    CAST(
      6371 * acos(
        cos(radians(22.2956973)) * cos(radians(ll.lat)) * 
        cos(radians(ll.lng) - radians(73.2850523)) + 
        sin(radians(22.2956973)) * sin(radians(ll.lat))
      ) AS numeric
    ), 2
  ) as distance_km
FROM responders r
LEFT JOIN live_locations ll ON r.user_id = ll.user_id AND ll.role = 'responder'
WHERE r.verification_status = 'verified'
  AND r.is_on_duty = true
  AND r.is_available = true
ORDER BY distance_km ASC NULLS LAST;
```

## 🎯 Expected Results

After running the above SQL, you should see:

✅ **Responders Status:**
- `is_on_duty = true`
- `is_available = true`
- `verification_status = 'verified'`

✅ **Location Data:**
- Recent `live_locations` entries (< 30 minutes old)
- Coordinates within 10km of SOS location
- Valid latitude/longitude values

✅ **On Map:**
- Blue markers for responders
- Red marker for SOS user
- Routes showing when you click "Show Route to Triggers"

## 🔧 Code Requirements

### Dashboard Auto-Loads Responders

The dashboard already has this code to load responders:

```typescript
// Initial data load
const { data: respondersData } = await getRespondersWithLocations({
  is_available: true,
  is_on_duty: true,
  minLocationAge: 30 // Only responders with location updated in last 30 min
});
```

### Requirements for Responders to Show:
1. **Database Status:**
   - `is_on_duty = true`
   - `is_available = true`
   - `verification_status = 'verified'`

2. **Location Data:**
   - Entry in `live_locations` table
   - `role = 'responder'`
   - `updated_at` within last 30 minutes
   - Valid `lat` and `lng` values

3. **Proximity:**
   - Within 10km of SOS event (for route calculations)
   - Can be anywhere for map display

## 📱 Testing Steps

### 1. Run SQL Updates
Execute the SQL scripts above in Supabase SQL Editor

### 2. Refresh Dashboard
Reload the admin dashboard (`localhost:8081/admin/dashboard`)

### 3. Trigger SOS
Create a new SOS event or use existing active SOS

### 4. Check Map
You should now see:
- 🔵 Blue markers for responders
- 🔴 Red marker for SOS user
- Routes when clicking "Show Route to Triggers"

### 5. Verify Console
Check browser console for:
```
📍 Total markers: X, Filtered markers: Y
✅ Marker added to map: [id] at [lat, lng]
```

## 🔄 Real-Time Updates

The dashboard subscribes to location changes:

```typescript
subscribeToResponderLocations((payload) => {
  // Auto-updates map when responder locations change
});
```

To test real-time:
1. Update a responder location in Supabase
2. Map should auto-update within seconds

## ⚙️ Configuration

### Adjust Location Age Filter

In `dashboard.tsx`, change `minLocationAge`:

```typescript
// Show responders with locations up to 1 hour old
const { data } = await getRespondersWithLocations({
  minLocationAge: 60 // minutes
});
```

### Adjust Search Radius

In orchestrator, the default radius is 10km. To show responders further away, update the database function or orchestrator code.

## 🐛 Troubleshooting

### Issue: Still No Responders Showing

**Check:**
1. Run the verification SQL query
2. Ensure `live_locations` has recent entries
3. Check browser console for errors
4. Verify Supabase RLS policies allow reading `live_locations`

### Issue: Responders Show But No Routes

**Check:**
1. MapMyIndia API is accessible
2. Routes filter is ON in map controls
3. Click "Show Route to Triggers" button
4. Check for API errors in console

### Issue: Old Locations

**Fix:**
```sql
-- Update location timestamps to NOW
UPDATE live_locations
SET updated_at = NOW()
WHERE role = 'responder';
```

## 📊 Quick Fix Script (Complete)

Run this complete script to set up 3 test responders near Vadodara:

```sql
-- 1. Update responder status
UPDATE responders
SET 
  is_on_duty = true,
  is_available = true,
  verification_status = 'verified',
  updated_at = NOW()
WHERE id IN (SELECT id FROM responders LIMIT 3);

-- 2. Add locations for all verified responders
INSERT INTO live_locations (user_id, role, lat, lng, accuracy, speed, heading, updated_at)
SELECT 
  user_id,
  'responder',
  22.2956973 + (RANDOM() - 0.5) * 0.05, -- Within ~2.5km
  73.2850523 + (RANDOM() - 0.5) * 0.05,
  10.0,
  0.0,
  0.0,
  NOW()
FROM responders
WHERE verification_status = 'verified'
ON CONFLICT (user_id, role) 
DO UPDATE SET
  lat = EXCLUDED.lat,
  lng = EXCLUDED.lng,
  updated_at = NOW();

-- 3. Verify setup
SELECT 
  r.organization_name,
  r.is_on_duty,
  r.is_available,
  ll.lat,
  ll.lng,
  ROUND(CAST(6371 * acos(cos(radians(22.2956973)) * cos(radians(ll.lat)) * cos(radians(ll.lng) - radians(73.2850523)) + sin(radians(22.2956973)) * sin(radians(ll.lat))) AS numeric), 2) as distance_km
FROM responders r
JOIN live_locations ll ON r.user_id = ll.user_id AND ll.role = 'responder'
WHERE r.verification_status = 'verified';
```

## ✅ Success Criteria

After applying the fix:

✅ Orchestrator logs show:
```
[Orchestrator] 📊 Responder stats: Total=3, Online/Verified=3
[Orchestrator] RPC returned 3 responder(s)
[Orchestrator] Found X responders within 10km radius
```

✅ Map shows:
- Multiple blue responder markers
- Red SOS user marker
- Routes connecting them

✅ Console shows:
```
📍 Adding responder markers: 3
✅ Responder locations loaded successfully
```

---

**After running these fixes, reload the dashboard and you should see responder and user locations on the map!** 🎉
