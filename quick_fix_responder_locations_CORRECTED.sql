-- ===================================================================
-- QUICK FIX: Enable Responder Locations on Map (CORRECTED)
-- ===================================================================
-- This script sets up responders with proper status and locations
-- Run this in Supabase SQL Editor
-- ===================================================================

-- Step 1: Update responder status (make them active and available)
-- ===================================================================
UPDATE responders
SET 
  is_on_duty = true,
  is_available = true,
  verification_status = 'verified',
  updated_at = NOW()
WHERE id IN (SELECT id FROM responders LIMIT 5);

-- Step 2: Create unique constraint if it doesn't exist
-- ===================================================================
-- This ensures the ON CONFLICT clause works properly
ALTER TABLE live_locations
ADD CONSTRAINT live_locations_user_role_unique UNIQUE (user_id, role)
ON CONFLICT DO NOTHING;

-- Step 3: Delete existing locations for verified responders
-- ===================================================================
-- Clean up before inserting new data
DELETE FROM live_locations
WHERE user_id IN (SELECT user_id FROM responders WHERE verification_status = 'verified')
AND role = 'responder';

-- Step 4: Add live locations for responders
-- ===================================================================
-- This places responders near Vadodara (22.2956973, 73.2850523)
-- within approximately 5km radius

INSERT INTO live_locations (user_id, role, lat, lng, accuracy, speed, heading, updated_at)
SELECT 
  user_id,
  'responder',
  -- Random positions within ~5km of SOS location
  22.2956973 + (RANDOM() - 0.5) * 0.09, -- ±5km latitude
  73.2850523 + (RANDOM() - 0.5) * 0.09, -- ±5km longitude
  10.0,  -- 10m accuracy (good GPS signal)
  0.0,   -- stationary (0 speed)
  0.0,   -- no heading
  NOW()  -- current timestamp
FROM responders
WHERE verification_status = 'verified';

-- Step 5: Verify the setup
-- ===================================================================
-- Check that responders now have valid data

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
  -- Calculate distance from SOS point (Vadodara)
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
ORDER BY distance_km ASC NULLS LAST;

-- ===================================================================
-- Expected Results:
-- ===================================================================
-- You should see:
-- ✅ is_on_duty = true
-- ✅ is_available = true  
-- ✅ verification_status = 'verified'
-- ✅ lat/lng values near 22.29, 73.28
-- ✅ distance_km < 10 km
-- ✅ location_time = recent (NOW)
-- ===================================================================
