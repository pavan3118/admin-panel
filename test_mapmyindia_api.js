/**
 * MapMyIndia API Test Script
 * 
 * Run this in browser console to test MapMyIndia API accessibility
 * 
 * Usage:
 * 1. Open browser console (F12)
 * 2. Copy and paste this entire script
 * 3. Press Enter to run
 * 4. Check the console output for results
 */

(async function testMapMyIndiaAPI() {
  console.log('🧪 MapMyIndia API Accessibility Test');
  console.log('=====================================\n');
  
  const PROXY_ENDPOINT = 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/mapmyindia-proxy';
  const AUTH_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1MjI1MjYzMiwiZXhwIjoyMDY3ODI4NjMyfQ.0qanU4VHNkQLYIWSkDw8kimy0jG0X72MkB5FXRWiRBo';
  
  const results = {
    proxyAccessible: false,
    oauthToken: false,
    routeCalculation: false,
    errors: []
  };
  
  // Test 1: Check if proxy endpoint is accessible
  console.log('1️⃣ Testing proxy endpoint accessibility...');
  try {
    const healthCheck = await fetch(PROXY_ENDPOINT, {
      method: 'OPTIONS',
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    if (healthCheck.status === 200 || healthCheck.status === 204) {
      console.log('   ✅ Proxy endpoint is accessible (Status:', healthCheck.status + ')');
      results.proxyAccessible = true;
    } else {
      console.log('   ⚠️ Proxy endpoint returned status:', healthCheck.status);
      results.errors.push(`Proxy returned status ${healthCheck.status}`);
    }
  } catch (error) {
    console.error('   ❌ Proxy endpoint not accessible:', error.message);
    results.errors.push(`Proxy error: ${error.message}`);
    console.log('\n❌ Test failed: Proxy endpoint is not accessible');
    console.log('   Check if Edge Function is deployed and URL is correct');
    return results;
  }
  
  // Test 2: Test OAuth token request
  console.log('\n2️⃣ Testing OAuth token request...');
  try {
    const tokenResponse = await fetch(PROXY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${AUTH_TOKEN}`
      },
      body: JSON.stringify({
        action: 'getOAuthToken'
      })
    });
    
    if (tokenResponse.ok) {
      const tokenData = await tokenResponse.json();
      if (tokenData.success && tokenData.data?.access_token) {
        console.log('   ✅ OAuth token request successful');
        console.log('   ✅ Access token received:', tokenData.data.access_token.substring(0, 30) + '...');
        results.oauthToken = true;
      } else {
        console.log('   ⚠️ OAuth token request returned:', tokenData);
        results.errors.push('OAuth token request returned unexpected format');
      }
    } else {
      const errorText = await tokenResponse.text();
      console.error('   ❌ OAuth token request failed (Status:', tokenResponse.status + ')');
      console.error('   Error:', errorText.substring(0, 200));
      results.errors.push(`OAuth failed: ${tokenResponse.status} - ${errorText.substring(0, 100)}`);
    }
  } catch (error) {
    console.error('   ❌ OAuth token request error:', error.message);
    results.errors.push(`OAuth error: ${error.message}`);
  }
  
  // Test 3: Test route calculation (directions)
  console.log('\n3️⃣ Testing route calculation (directions)...');
  try {
    const routeResponse = await fetch(PROXY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${AUTH_TOKEN}`
      },
      body: JSON.stringify({
        action: 'getDirections',
        params: {
          origin: [22.3072, 73.1812], // Vadodara center [lat, lng]
          destination: [22.2956973, 73.2850523], // SOS location [lat, lng]
          waypoints: [],
          options: {
            alternatives: false,
            geometries: 'polyline',
            overview: 'full',
            steps: true,
            withTraffic: true,
            vehicle: 'car'
          }
        }
      })
    });
    
    if (routeResponse.ok) {
      const routeData = await routeResponse.json();
      if (routeData.success && routeData.data?.routes?.[0]) {
        const route = routeData.data.routes[0];
        console.log('   ✅ Route calculation successful');
        console.log('   ✅ Route details:');
        console.log('      Distance:', (route.distance / 1000).toFixed(2), 'km');
        console.log('      Duration:', Math.round(route.duration / 60), 'minutes');
        console.log('      Has geometry:', !!route.geometry);
        console.log('      Coordinates count:', route.geometry?.coordinates?.length || 0);
        results.routeCalculation = true;
      } else {
        console.log('   ⚠️ Route calculation returned:', routeData);
        results.errors.push('Route calculation returned unexpected format');
      }
    } else {
      const errorText = await routeResponse.text();
      console.error('   ❌ Route calculation failed (Status:', routeResponse.status + ')');
      console.error('   Error:', errorText.substring(0, 200));
      results.errors.push(`Route calculation failed: ${routeResponse.status} - ${errorText.substring(0, 100)}`);
    }
  } catch (error) {
    console.error('   ❌ Route calculation error:', error.message);
    results.errors.push(`Route calculation error: ${error.message}`);
  }
  
  // Summary
  console.log('\n=====================================');
  console.log('📊 Test Summary');
  console.log('=====================================');
  console.log('Proxy Accessible:', results.proxyAccessible ? '✅ YES' : '❌ NO');
  console.log('OAuth Token:', results.oauthToken ? '✅ YES' : '❌ NO');
  console.log('Route Calculation:', results.routeCalculation ? '✅ YES' : '❌ NO');
  
  if (results.errors.length > 0) {
    console.log('\n⚠️ Errors encountered:');
    results.errors.forEach((error, index) => {
      console.log(`   ${index + 1}. ${error}`);
    });
  }
  
  if (results.proxyAccessible && results.oauthToken && results.routeCalculation) {
    console.log('\n✅ All tests passed! MapMyIndia API is fully accessible.');
  } else {
    console.log('\n⚠️ Some tests failed. Check errors above for details.');
    console.log('\n💡 Troubleshooting:');
    console.log('   1. Check if Edge Function is deployed');
    console.log('   2. Verify API keys are configured');
    console.log('   3. Check Network tab for detailed errors');
    console.log('   4. See MAPMYINDIA_API_VERIFICATION.md for more help');
  }
  
  return results;
})();
