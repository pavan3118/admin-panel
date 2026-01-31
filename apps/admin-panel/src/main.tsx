
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { addSecurityHeaders } from "./utils/csp";
import { supabase } from "./lib/supabase";

// Import diagnostic utilities to expose functions to window
import "./lib/utils/mediaSoupDiagnostics";

// Expose Supabase client to window for console diagnostic scripts (development only)
if (typeof window !== 'undefined' && import.meta.env.DEV) {
  (window as any).supabase = supabase;
  console.log('💡 [DEV] Supabase client exposed to window.supabase for diagnostic scripts');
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
