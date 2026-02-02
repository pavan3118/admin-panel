import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { addSecurityHeaders } from "./utils/csp";
import { supabase } from "./lib/supabase";
import { initZegoAdminRTCFromEnv } from "./lib/services/zegoAdminRTC";

// Initialize ZEGOCLOUD from env (dev: VITE_ZEGO_APP_ID + VITE_ZEGO_SERVER_SECRET; prod: VITE_ZEGO_TOKEN_API_URL)
initZegoAdminRTCFromEnv();

// Import diagnostic utilities to expose functions to window
import "./lib/utils/mediaSoupDiagnostics";
import { attachZegoDebugToWindow } from "./lib/debug/zegoLiveStreamDebug";

// Expose Supabase client and ZEGO debug to window for console diagnostic scripts (development only)
if (typeof window !== 'undefined' && import.meta.env.DEV) {
  (window as any).supabase = supabase;
  attachZegoDebugToWindow();
  console.log('💡 [DEV] Supabase client exposed to window.supabase; ZEGO Live Stream debug: __ZEGO_DEBUG__() or __ZEGO_DEBUG__(roomId, streamId)');
}

// Initialize security measures only in production
if (import.meta.env.PROD) {
  addSecurityHeaders();
  
  // Disable right-click context menu in production
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  
  // Disable common developer shortcuts
  document.addEventListener('keydown', (e) => {
    if (
      (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74)) || // Ctrl+Shift+I/J
      (e.ctrlKey && e.keyCode === 85) || // Ctrl+U
      e.keyCode === 123 // F12
    ) {
      e.preventDefault();
    }
  });
} else {
  // In development, completely disable CSP to avoid connection issues
  console.log('[DEV] CSP disabled for development - allowing all connections');
  
  // Remove any existing CSP meta tags
  const existingCSP = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  if (existingCSP) {
    existingCSP.remove();
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
