/**
 * Admin Authentication Utilities
 * 
 * Provides functions to ensure valid admin authentication before making API calls.
 * Handles token refresh, expiration checks, and session validation.
 */

import { supabase } from '@/lib/supabase';

/**
 * Check if we're currently on a protected admin route
 * This prevents redirect loops when already on dashboard
 */
function isOnProtectedRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return path.startsWith('/admin/dashboard') || 
         path.startsWith('/admin/') && path !== '/admin/login';
}

/**
 * Enhanced authentication check for admin panel
 * Ensures valid session and refreshes token if needed
 * ✅ FIXED: Less aggressive redirects - only redirects if not on protected route
 */
export async function ensureValidAdminAuth(shouldRedirect: boolean = true): Promise<boolean> {
  try {
    // Step 1: Get current session
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    
    if (sessionError) {
      console.error('❌ Session check error:', sessionError);
      // Don't redirect on temporary errors if we're already on protected route
      if (shouldRedirect && !isOnProtectedRoute() && typeof window !== 'undefined') {
        window.location.href = '/admin/login';
      }
      return false;
    }

    if (!session) {
      console.log('⚠️ No session found');
      // Only redirect if we're not already on a protected route
      // This prevents redirect loops when clicking stream links
      if (shouldRedirect && !isOnProtectedRoute() && typeof window !== 'undefined') {
        console.log('⚠️ Redirecting to login (not on protected route)');
        window.location.href = '/admin/login';
      } else if (!isOnProtectedRoute()) {
        console.log('⚠️ Would redirect but shouldRedirect=false or already on protected route');
      }
      return false;
    }

    // Step 2: Check token expiration
    const token = session.access_token;
    if (!token) {
      console.error('❌ No access token in session');
      // Only redirect if not on protected route
      if (shouldRedirect && !isOnProtectedRoute() && typeof window !== 'undefined') {
        window.location.href = '/admin/login';
      }
      return false;
    }

    // Decode token to check expiration
    try {
      const tokenPayload = JSON.parse(atob(token.split('.')[1]));
      const tokenExp = tokenPayload.exp || 0;
      const now = Date.now() / 1000;
      const timeUntilExpiry = tokenExp - now;

      console.log('🔑 Token info:', {
        expiresAt: new Date(tokenExp * 1000).toISOString(),
        currentTime: new Date().toISOString(),
        timeUntilExpiry: `${Math.round(timeUntilExpiry / 60)} minutes`,
        isExpired: timeUntilExpiry < 0,
        expiresSoon: timeUntilExpiry < 300 // Less than 5 minutes
      });

      // If token is expired or expiring soon (within 5 minutes), refresh it
      if (timeUntilExpiry < 300) {
        console.log('🔄 Token expiring soon or expired, refreshing...');
        
        const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
        
        if (refreshError) {
          console.error('❌ Failed to refresh token:', refreshError);
          // Don't redirect immediately - might be temporary issue
          // Only redirect if we're not on a protected route
          if (shouldRedirect && !isOnProtectedRoute() && typeof window !== 'undefined') {
            window.location.href = '/admin/login';
          }
          // Return false but don't force redirect if on protected route
          return false;
        }

        if (!refreshData.session) {
          console.error('❌ No session after refresh');
          // Only redirect if not on protected route
          if (shouldRedirect && !isOnProtectedRoute() && typeof window !== 'undefined') {
            window.location.href = '/admin/login';
          }
          return false;
        }

        console.log('✅ Token refreshed successfully');
      }
    } catch (decodeError) {
      console.error('❌ Error decoding token:', decodeError);
      // Token might be invalid format, try to refresh anyway
      const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError || !refreshData.session) {
        // Only redirect if not on protected route
        if (shouldRedirect && !isOnProtectedRoute() && typeof window !== 'undefined') {
          window.location.href = '/admin/login';
        }
        return false;
      }
    }

    return true;
  } catch (error) {
    console.error('❌ Error in ensureValidAdminAuth:', error);
    return false;
  }
}

/**
 * Get current admin user ID and token
 * Ensures valid auth before returning
 */
export async function getAdminAuthInfo(): Promise<{ userId: string; token: string } | null> {
  const isValid = await ensureValidAdminAuth();
  if (!isValid) {
    return null;
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token || !session.user?.id) {
    return null;
  }

  return {
    userId: session.user.id,
    token: session.access_token
  };
}

/**
 * Force refresh admin session
 * Useful before critical operations
 */
export async function refreshAdminSession(): Promise<boolean> {
  try {
    console.log('🔄 Forcing session refresh...');
    const { data, error } = await supabase.auth.refreshSession();
    
    if (error) {
      console.error('❌ Session refresh failed:', error);
      // Don't redirect immediately - might be temporary issue
      // Only redirect if we're not on a protected route
      if (!isOnProtectedRoute() && typeof window !== 'undefined') {
        window.location.href = '/admin/login';
      }
      return false;
    }

    if (!data.session) {
      console.error('❌ No session after refresh');
      // Only redirect if not on protected route
      if (!isOnProtectedRoute() && typeof window !== 'undefined') {
        window.location.href = '/admin/login';
      }
      return false;
    }

    console.log('✅ Session refreshed successfully');
    return true;
  } catch (error) {
    console.error('❌ Error refreshing session:', error);
    return false;
  }
}

/**
 * Get valid token with automatic refresh
 * ✅ NEW: Always returns fresh token, refreshes if expiring soon
 */
export async function getValidToken(): Promise<string> {
  // Try to get current session
  let { data: { session }, error } = await supabase.auth.getSession();
  
  // If no session, user needs to login
  if (!session || error) {
    console.error('❌ No active session - please login');
    throw new Error('No active session - please login');
  }
  
  // Check if token is about to expire (within 5 minutes)
  const expiresAt = session.expires_at ? session.expires_at * 1000 : null;
  const now = Date.now();
  const fiveMinutes = 5 * 60 * 1000;
  
  // If we have expires_at and it's expiring soon, refresh
  if (expiresAt && (expiresAt - now < fiveMinutes)) {
    console.log('🔄 Token expiring soon, refreshing...');
    
    // Refresh the session
    const { data: { session: newSession }, error: refreshError } = await supabase.auth.refreshSession();
    
    if (refreshError || !newSession) {
      console.error('❌ Failed to refresh token:', refreshError);
      throw new Error('Failed to refresh token - please login again');
    }
    
    session = newSession;
    console.log('✅ Token refreshed successfully');
  } else if (!expiresAt) {
    // If no expires_at, check token payload
    try {
      const tokenPayload = JSON.parse(atob(session.access_token.split('.')[1]));
      const tokenExp = tokenPayload.exp || 0;
      const timeUntilExpiry = (tokenExp * 1000) - now;
      
      if (timeUntilExpiry < fiveMinutes) {
        console.log('🔄 Token expiring soon (from payload), refreshing...');
        const { data: { session: newSession }, error: refreshError } = await supabase.auth.refreshSession();
        
        if (refreshError || !newSession) {
          throw new Error('Failed to refresh token - please login again');
        }
        
        session = newSession;
        console.log('✅ Token refreshed successfully');
      }
    } catch (decodeError) {
      // If we can't decode, try refreshing anyway
      console.log('🔄 Unable to decode token, refreshing...');
      const { data: { session: newSession }, error: refreshError } = await supabase.auth.refreshSession();
      
      if (refreshError || !newSession) {
        throw new Error('Failed to refresh token - please login again');
      }
      
      session = newSession;
    }
  }
  
  if (!session.access_token) {
    throw new Error('No access token available - please login again');
  }
  
  return session.access_token;
}

/**
 * Check authentication state and return session info
 * ✅ NEW: Helper to check auth before operations
 */
export async function checkAuth(): Promise<{ token: string; userId: string; session: any } | null> {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    
    if (!session || error) {
      console.error('❌ No active session - admin needs to login');
      return null;
    }
    
    console.log('✅ Active session:', {
      user: session.user.id,
      expiresAt: session.expires_at ? new Date(session.expires_at * 1000).toISOString() : 'unknown'
    });
    
    return {
      token: session.access_token,
      userId: session.user.id,
      session
    };
  } catch (error) {
    console.error('❌ Error checking auth:', error);
    return null;
  }
}

/**
 * Join SOS with fresh authentication
 * Ensures token is refreshed before joining
 */
export async function joinSOSWithFreshAuth(
  joinSOSFn: (request: { sos_id: string; user_id: string; role: string; is_producer: boolean }) => Promise<any>,
  sosId: string,
  userId: string
): Promise<any> {
  // Step 1: Refresh auth
  await refreshAdminSession();
  
  // Step 2: Wait a moment for token to update
  await new Promise(resolve => setTimeout(resolve, 1000));
  
  // Step 3: Ensure valid auth
  const isValid = await ensureValidAdminAuth();
  if (!isValid) {
    throw new Error('Authentication failed - please log in again');
  }
  
  // Step 4: Try joining SOS
  return await joinSOSFn({
    sos_id: sosId,
    user_id: userId,
    role: 'admin',
    is_producer: false
  });
}
