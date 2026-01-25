import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { 
  X,
  Info,
  MapPin,
  Radio,
  Monitor,
  Clock,
  FileText,
  Key
} from 'lucide-react';

interface DisclaimerPanelProps {
  onClose: () => void;
}

export const DisclaimerPanel: React.FC<DisclaimerPanelProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
      <Card className="bg-black/95 border-cyan-400/50 shadow-[0_0_24px_#00fff7] max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <CardHeader className="border-b border-cyan-400/30 pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Info className="w-6 h-6 text-yellow-400" />
              <CardTitle className="text-cyan-300 text-xl">Disclaimer & Information</CardTitle>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="text-gray-400 hover:text-white hover:bg-gray-800"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>
          <CardDescription className="text-gray-400 mt-2">
            Map markers legend and dashboard information
          </CardDescription>
        </CardHeader>
        
        <CardContent className="pt-6 space-y-6">
          {/* POI Markers Legend */}
          <div>
            <h3 className="text-lg font-semibold text-cyan-300 mb-4 flex items-center gap-2">
              <MapPin className="w-5 h-5" />
              Points of Interest (POI) Markers
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Hospitals */}
              <div className="flex items-center gap-3 p-3 bg-black/50 border border-red-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-red-500 flex items-center justify-center text-xl border-2 border-white shadow-lg">
                  🏥
                </div>
                <div>
                  <div className="text-white font-medium">Hospitals</div>
                  <div className="text-gray-400 text-sm">Red markers</div>
                </div>
              </div>

              {/* Police Stations */}
              <div className="flex items-center gap-3 p-3 bg-black/50 border border-blue-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center text-xl border-2 border-white shadow-lg">
                  🚔
                </div>
                <div>
                  <div className="text-white font-medium">Police Stations</div>
                  <div className="text-gray-400 text-sm">Blue markers</div>
                </div>
              </div>

              {/* Fire Stations */}
              <div className="flex items-center gap-3 p-3 bg-black/50 border border-amber-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-amber-500 flex items-center justify-center text-xl border-2 border-white shadow-lg">
                  🚒
                </div>
                <div>
                  <div className="text-white font-medium">Fire Stations</div>
                  <div className="text-gray-400 text-sm">Orange/Amber markers</div>
                </div>
              </div>

              {/* Pharmacies */}
              <div className="flex items-center gap-3 p-3 bg-black/50 border border-green-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-green-500 flex items-center justify-center text-xl border-2 border-white shadow-lg">
                  💊
                </div>
                <div>
                  <div className="text-white font-medium">Pharmacies</div>
                  <div className="text-gray-400 text-sm">Green markers</div>
                </div>
              </div>

              {/* Clinics */}
              <div className="flex items-center gap-3 p-3 bg-black/50 border border-purple-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-purple-500 flex items-center justify-center text-xl border-2 border-white shadow-lg">
                  🏥
                </div>
                <div>
                  <div className="text-white font-medium">Clinics</div>
                  <div className="text-gray-400 text-sm">Purple markers</div>
                </div>
              </div>
            </div>
          </div>

          {/* Dashboard Information */}
          <div className="border-t border-cyan-400/30 pt-6">
            <h3 className="text-lg font-semibold text-cyan-300 mb-4 flex items-center gap-2">
              <Info className="w-5 h-5" />
              Dashboard Information
            </h3>
            <div className="space-y-3">
              {/* Overview */}
              <div className="flex items-start gap-4 p-4 bg-black/50 border border-cyan-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-cyan-500/20 flex items-center justify-center border border-cyan-400/50 flex-shrink-0">
                  <div className="w-3 h-3 rounded-full bg-cyan-400"></div>
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-white font-medium">Overview</h4>
                  </div>
                  <p className="text-gray-400 text-sm">
                    Main dashboard with geo-spatial map view, real-time SOS feed, and system statistics. 
                    Monitor active emergencies and view map markers.
                  </p>
                </div>
              </div>

              {/* Real-time SOS */}
              <div className="flex items-start gap-4 p-4 bg-black/50 border border-red-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center border border-red-400/50 flex-shrink-0">
                  <Radio className="w-5 h-5 text-red-400" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-white font-medium">Real-time SOS</h4>
                  </div>
                  <p className="text-gray-400 text-sm">
                    View and manage active SOS emergencies in real-time. Track live emergency events 
                    with detailed information and response status.
                  </p>
                </div>
              </div>

              {/* Live Stream (WebRTC) */}
              <div className="flex items-start gap-4 p-4 bg-black/50 border border-blue-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center border border-blue-400/50 flex-shrink-0">
                  <Monitor className="w-5 h-5 text-blue-400" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-white font-medium">Live Stream (WebRTC)</h4>
                  </div>
                  <p className="text-gray-400 text-sm">
                    View live video streams from emergency responders using WebRTC technology. 
                    Monitor real-time video feeds from active emergency situations.
                  </p>
                </div>
              </div>

              {/* SOS History */}
              <div className="flex items-start gap-4 p-4 bg-black/50 border border-purple-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-purple-500/20 flex items-center justify-center border border-purple-400/50 flex-shrink-0">
                  <Clock className="w-5 h-5 text-purple-400" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-white font-medium">SOS History</h4>
                  </div>
                  <p className="text-gray-400 text-sm">
                    Browse historical SOS events and past emergencies. View completed and resolved 
                    emergency incidents with detailed records and analytics.
                  </p>
                </div>
              </div>

              {/* SOS Report */}
              <div className="flex items-start gap-4 p-4 bg-black/50 border border-green-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-green-500/20 flex items-center justify-center border border-green-400/50 flex-shrink-0">
                  <FileText className="w-5 h-5 text-green-400" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-white font-medium">SOS Report</h4>
                  </div>
                  <p className="text-gray-400 text-sm">
                    Generate comprehensive reports and analytics for SOS events. Export data, 
                    view statistics, and analyze emergency response performance.
                  </p>
                </div>
              </div>

              {/* API Settings */}
              <div className="flex items-start gap-4 p-4 bg-black/50 border border-orange-400/30 rounded-lg">
                <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center border border-orange-400/50 flex-shrink-0">
                  <Key className="w-5 h-5 text-orange-400" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="text-white font-medium">API Settings</h4>
                  </div>
                  <p className="text-gray-400 text-sm">
                    Configure API endpoints, authentication keys, and service connections. 
                    Manage integrations with external services and configure system settings.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Close Button */}
          <div className="flex justify-end pt-4 border-t border-cyan-400/30">
            <Button
              onClick={onClose}
              className="bg-cyan-500/20 text-cyan-300 border border-cyan-400 hover:bg-cyan-500/30"
            >
              Close
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
