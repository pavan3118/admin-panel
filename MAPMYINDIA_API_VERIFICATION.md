# MapMyIndia API Accessibility Verification

## 🔍 How to Check MapMyIndia API Accessibility

### Method 1: Browser Console Test (Recommended)

Open your browser console (F12) and run this test script:

```javascript
// Test MapMyIndia API Proxy
async function testMapMyIndiaAPI() {
  console.log('🧪 Testing MapMyIndia API Proxy...');
  
  const PROXY_ENDPOINT = 'https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/mapmyindia-proxy';
  
  // Test 1: Check if proxy endpoint is accessible
  console.log('\n1️⃣ Testing proxy endpoint accessibility...');
  try {
    const healthCheck = await fetch(PROXY_ENDPOINT, {
      method: 'OPTIONS',
      headers: {
        'Content-Type': 'application/json'
      }
    });
    console.log('✅ Proxy endpoint is accessible:', healthCheck.status === 200 || healthCheck.status === 204);
  } catch (error) {
    console.error('❌ Proxy endpoint not accessible:', error.message);
    return;
  }
  
  // Test 2: Test OAuth token request
  console.log('\n2️⃣ Testing OAuth token request...');
  try {
    const tokenResponse = await fetch(PROXY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1MjI1MjYzMiwiZXhwIjoyMDY3ODI4NjMyfQ.0qanU4VHNkQLYIWSkDw8kimy0jG0X72MkB5FXRWiRBo'
      },
      body: JSON.stringify({
        action: 'getOAuthToken'
      })
    });
    
    if (tokenResponse.ok) {
      const tokenData = await tokenResponse.json();
      console.log('✅ OAuth token request successful:', tokenData.success);
      if (tokenData.data?.access_token) {
        console.log('✅ Access token received:', tokenData.data.access_token.substring(0, 20) + '...');
      }
    } else {
      const errorText = await tokenResponse.text();
      console.error('❌ OAuth token request failed:', tokenResponse.status, errorText);
    }
  } catch (error) {
    console.error('❌ OAuth token request error:', error.message);
  }
  
  // Test 3: Test route calculation (directions)
  console.log('\n3️⃣ Testing route calculation (directions)...');
  try {
    const routeResponse = await fetch(PROXY_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ka3ZjYm5zaW1raHBta2xsbmdvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1MjI1MjYzMiwiZXhwIjoyMDY3ODI4NjMyfQ.0qanU4VHNkQLYIWSkDw8kimy0jG0X72MkB5FXRWiRBo'
      },
      body: JSON.stringify({
        action: 'getDirections',
        params: {
          origin: [22.3072, 73.1812], // Vadodara center
          destination: [22.2956973, 73.2850523], // SOS location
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
      console.log('✅ Route calculation successful:', routeData.success);
      if (routeData.data?.routes?.[0]) {
        const route = routeData.data.routes[0];
        console.log('✅ Route details:');
        console.log('   Distance:', (route.distance / 1000).toFixed(2), 'km');
        console.log('   Duration:', Math.round(route.duration / 60), 'minutes');
        console.log('   Has geometry:', !!route.geometry);
      }
    } else {
      const errorText = await routeResponse.text();
      console.error('❌ Route calculation failed:', routeResponse.status, errorText);
    }
  } catch (error) {
    console.error('❌ Route calculation error:', error.message);
  }
  
  console.log('\n✅ Test complete! Check results above.');
}

// Run the test
testMapMyIndiaAPI();
```

---

### Method 2: Check Network Tab

1. Open browser DevTools (F12)
2. Go to **Network** tab
3. Click **"Show Route to Triggers"** button in dashboard
4. Look for requests to:
   - `mapmyindia-proxy` (Supabase Edge Function)
   - `apis.mapmyindia.com` (if direct calls are attempted)

**What to look for:**
- ✅ **200 OK** = API is working
- ❌ **CORS error** = Proxy needs CORS headers
- ❌ **404 Not Found** = Edge Function not deployed
- ❌ **401 Unauthorized** = API key/auth issue
- ❌ **500 Internal Server Error** = Server-side error

---

### Method 3: Check Edge Function Deployment

Verify the Edge Function is deployed:

1. Go to Supabase Dashboard
2. Navigate to **Edge Functions**
3. Check if `mapmyindia-proxy` function exists
4. Check function logs for errors

**Edge Function URL:**
```
https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/mapmyindia-proxy
```

---

## 🔧 Configuration Check

### API Keys Configuration

**File:** `apps/admin-panel/src/lib/mapmyindia.ts`

Current configuration:
- **API Key:** `7b0b779a0a52676b34ba82a41664db0d` (fallback)
- **Client ID:** `96dHZVzsAusFUi8e-cpQpGcx5KNDohFfADJpH1coohKAP1XM0ij6ZDx5OgNZMhtIJnyJ7KiEl61IA4eV2BK71x7l646JrIMQ`
- **Client Secret:** `lrFxI-iSEg_sYOgMANA_Ql-K66YYZtoQsrox6_gZu_Kz2rLvGdjGEin3qB55R1C1__WwIZF1q-RWx3Yau9e5v6SApjw2qZ-niZ_ykrnz95k=`

**Environment Variables (Optional):**
- `VITE_MAPMYINDIA_API_KEY`
- `VITE_MAPMYINDIA_CLIENT_ID`
- `VITE_MAPMYINDIA_CLIENT_SECRET`

---

## 🐛 Common Issues & Solutions

### Issue 1: CORS Error
**Error:** `CORS error: MapMyIndia proxy Edge Function needs CORS headers configured`

**Solution:**
- The Edge Function already has CORS headers configured
- Check if the function is deployed correctly
- Verify the function URL is correct

### Issue 2: 404 Not Found
**Error:** `404 Not Found` when calling proxy

**Solution:**
1. Deploy the Edge Function:
   ```bash
   supabase functions deploy mapmyindia-proxy
   ```
2. Verify deployment in Supabase Dashboard

### Issue 3: 401 Unauthorized
**Error:** `401 Unauthorized` when calling proxy

**Solution:**
- Check if API key is valid
- Verify Edge Function has access to environment variables
- Check Supabase service role key is correct

### Issue 4: Network Error
**Error:** `Failed to fetch` or `Network error`

**Solution:**
- Check internet connection
- Verify Supabase URL is accessible
- Check firewall/proxy settings

---

## ✅ Expected Results

When everything is working correctly, you should see:

1. **Proxy Endpoint:** ✅ Accessible (200/204 status)
2. **OAuth Token:** ✅ Success (access_token received)
3. **Route Calculation:** ✅ Success (route with distance/duration)

---

## 📊 Quick Status Check

Run this in browser console for a quick check:

```javascript
fetch('https://odkvcbnsimkhpmkllngo.supabase.co/functions/v1/mapmyindia-proxy', {
  method: 'OPTIONS'
}).then(r => console.log('Proxy Status:', r.status === 200 || r.status === 204 ? '✅ OK' : '❌ Error'))
  .catch(e => console.error('❌ Proxy Error:', e.message));
```

---

## 🎯 Next Steps

1. **Run the browser console test** (Method 1)
2. **Check the results** - look for ✅ or ❌ indicators
3. **If errors occur**, check the Network tab (Method 2)
4. **Verify Edge Function deployment** (Method 3)
5. **Fix any configuration issues** based on error messages

---

## 📝 Notes

- The API uses a **proxy service** to avoid CORS issues
- Direct calls to MapMyIndia API will fail due to CORS
- All API calls go through the Supabase Edge Function proxy
- The proxy handles OAuth token management automatically
