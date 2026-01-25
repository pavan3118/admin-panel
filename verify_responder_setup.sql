-- ===================================================================
-- QUICK VERIFICATION: Check if Responder Setup is Complete
-- ===================================================================
-- Run this in Supabase SQL Editor to verify responder locations are set up
-- ===================================================================

-- Check 1: Responders with proper status
-- ===================================================================
SELECT 
  '✅ Responders Status Check' as check_name,
  COUNT(*) as total_responders,
  COUNT(*) FILTER (WHERE is_on_duty = true) as on_duty,
  COUNT(*) FILTER (WHERE is_available = true) as available,
  COUNT(*) FILTER (WHERE verification_status = 'verified') as verified,
  COUNT(*) FILTER (WHERE is_on_duty = true AND is_available = true AND verification_status = 'verified') as ready_responders
FROM responders;

-- Check 2: Responders with live locations
-- ===================================================================
SELECT 
  '✅ Responder Locations Check' as check_name,
  COUNT(DISTINCT r.id) as responders_with_locations,
  COUNT(DISTINCT r.id) FILTER (WHERE ll.lat IS NOT NULL AND ll.lng IS NOT NULL) as with_valid_coords,
  COUNT(DISTINCT r.id) FILTER (WHERE ll.lat = 0 OR ll.lng = 0) as with_zero_coords,
  COUNT(DISTINCT r.id) FILTER (WHERE ll.updated_at > NOW() - INTERVAL '1 hour') as recently_updated
FROM responders r
LEFT JOIN live_locations ll ON r.user_id = ll.user_id AND ll.role = 'responder'
WHERE r.verification_status = 'verified';

-- Check 3: Detailed responder location data
-- ===================================================================
SELECT 
  r.id as responder_id,
  r.user_id,
  r.organization_name,
  r.is_on_duty,
  r.is_available,
  r.verification_status,
  ll.lat,
  ll.lng,
  ll.updated_at as location_time,
  CASE 
    WHEN ll.lat IS NULL OR ll.lng IS NULL THEN '❌ No location'
    WHEN ll.lat = 0 OR ll.lng = 0 THEN '❌ Zero coordinates'
    WHEN ll.lat < -90 OR ll.lat > 90 THEN '❌ Invalid latitude'
    WHEN ll.lng < -180 OR ll.lng > 180 THEN '❌ Invalid longitude'
    WHEN ll.updated_at < NOW() - INTERVAL '24 hours' THEN '⚠️ Stale location (>24h)'
    ELSE '✅ Valid location'
  END as location_status
FROM responders r
LEFT JOIN live_locations ll ON r.user_id = ll.user_id AND ll.role = 'responder'
WHERE r.verification_status = 'verified'
ORDER BY ll.updated_at DESC NULLS LAST;

-- Check 4: Distance from sample SOS location (Vadodara)
-- ===================================================================
SELECT 
  r.id as responder_id,
  r.organization_name,
  ll.lat,
  ll.lng,
  ROUND(
    CAST(
      6371 * acos(
        cos(radians(22.2956973)) * cos(radians(ll.lat)) * 
        cos(radians(ll.lng) - radians(73.2850523)) + 
        sin(radians(22.2956973)) * sin(radians(ll.lat))
      ) AS numeric
    ), 2
  ) as distance_km,
  CASE 
    WHEN ll.lat IS NULL OR ll.lng IS NULL THEN '❌ No location'
    WHEN ROUND(
      CAST(
        6371 * acos(
          cos(radians(22.2956973)) * cos(radians(ll.lat)) * 
          cos(radians(ll.lng) - radians(73.2850523)) + 
          sin(radians(22.2956973)) * sin(radians(ll.lat))
        ) AS numeric
      ), 2
    ) <= 10 THEN '✅ Within 10km'
    WHEN ROUND(
      CAST(
        6371 * acos(
          cos(radians(22.2956973)) * cos(radians(ll.lat)) * 
          cos(radians(ll.lng) - radians(73.2850523)) + 
          sin(radians(22.2956973)) * sin(radians(ll.lat))
        ) AS numeric
      ), 2
    ) <= 20 THEN '⚠️ Within 20km'
    ELSE '❌ Too far (>20km)'
  END as proximity_status
FROM responders r
LEFT JOIN live_locations ll ON r.user_id = ll.user_id AND ll.role = 'responder'
WHERE r.is_on_duty = true 
  AND r.is_available = true 
  AND r.verification_status = 'verified'
ORDER BY distance_km ASC NULLS LAST;

-- Check 5: Summary - Ready for route calculation
-- ===================================================================
SELECT 
  '📊 Route Calculation Readiness Summary' as summary,
  (SELECT COUNT(*) FROM responders WHERE is_on_duty = true AND is_available = true AND verification_status = 'verified') as ready_responders,
  (SELECT COUNT(*) FROM live_locations ll 
   JOIN responders r ON ll.user_id = r.user_id 
   WHERE ll.role = 'responder' 
     AND ll.lat IS NOT NULL 
     AND ll.lng IS NOT NULL 
     AND ll.lat != 0 
     AND ll.lng != 0
     AND r.is_on_duty = true 
     AND r.is_available = true 
     AND r.verification_status = 'verified') as responders_with_valid_locations,
  CASE 
    WHEN (SELECT COUNT(*) FROM live_locations ll 
          JOIN responders r ON ll.user_id = r.user_id 
          WHERE ll.role = 'responder' 
            AND ll.lat IS NOT NULL 
            AND ll.lng IS NOT NULL 
            AND ll.lat != 0 
            AND ll.lng != 0
            AND r.is_on_duty = true 
            AND r.is_available = true 
            AND r.verification_status = 'verified') > 0 
    THEN '✅ Ready for route calculation'
    ELSE '❌ NOT READY - Run quick_fix_responder_locations.sql'
  END as status;
