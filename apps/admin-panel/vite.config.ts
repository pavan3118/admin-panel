import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8081,
  },
  build: {
    outDir: "../../dist/admin",
    emptyOutDir: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'ui-vendor': ['@tanstack/react-query'],
          'map-vendor': ['leaflet'],
          'dashboard-realtime': ['./src/components/admin/RealtimeSOSDashboard'],
          'dashboard-webrtc': ['./src/components/admin/WebRTCPlayerDashboard'],
          'dashboard-sos-history': ['./src/components/admin/SOSHistoryDashboard'],
          'dashboard-sos-report': ['./src/components/admin/SOSReportDashboard'],
          'dashboard-emergency-mission': ['./src/components/admin/EmergencyMissionDashboard'],
          'dashboard-api-settings': ['./src/components/admin/APISettingsDashboard'],
        },
      },
    },
  },
  plugins: [
    react(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
