import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { LocationProvider } from "@/contexts/LocationContext";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
import Index from "./pages/Index";
import AdminDashboard from "./pages/admin/dashboard";
import AdminLogin from "./pages/admin/login";
import AdminSignup from "./pages/admin/signup";
import UserSignup from "./pages/user/signup";
import TestLiveStream from "./pages/test-live-stream";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000, // 5 minutes
      retry: 3,
    },
  },
});

// Global error handler to catch unhandled promise rejections
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    // Suppress CORS/network errors from MapMyIndia API
    const error = event.reason;
    if (error && typeof error === 'object') {
      const message = error.message || String(error);
      if (message.includes('CORS') || 
          message.includes('mapmyindia') || 
          message.includes('ERR_FAILED') ||
          message.includes('Failed to fetch')) {
        event.preventDefault(); // Prevent error from showing in console
        return;
      }
    }
    // Log other unhandled rejections
    console.error('Unhandled promise rejection:', event.reason);
  });
}

const App = () => (
  <ErrorBoundary
    fallback={
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-center text-white">
          <h1 className="text-2xl font-bold mb-4">Something went wrong</h1>
          <p className="text-gray-400 mb-4">Please refresh the page or contact support.</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
          >
            Refresh Page
          </button>
        </div>
      </div>
    }
  >
  <QueryClientProvider client={queryClient}>
    <LocationProvider>
      <BrowserRouter>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/signup" element={<AdminSignup />} />
            <Route path="/signup" element={<UserSignup />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/test-live-stream" element={<TestLiveStream />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </TooltipProvider>
      </BrowserRouter>
    </LocationProvider>
  </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
