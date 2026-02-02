/**
 * Test Page for Live SOS View (ZEGOCLOUD)
 * Use this to test the ZEGOCLOUD viewer-only live stream
 */

import React from 'react';
import LiveSosView from '@/components/admin/LiveSosView';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Info, ExternalLink } from 'lucide-react';

export default function TestLiveStream() {
  // Test SOS / room: RoomID = sos_<SOS_ID>
  const ACTIVE_STREAM = {
    sosId: '4e161a3a-4115-411a-8a5b-8ed2d93c11e9',
    roomId: 'sos_4e161a3a-4115-411a-8a5b-8ed2d93c11e9',
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-black to-gray-900 p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold text-cyan-300">
            🎥 Live SOS View (ZEGOCLOUD)
          </h1>
          <p className="text-gray-400">
            Viewer-only live stream — Camera OFF, Microphone OFF
          </p>
        </div>

        {/* Info Alert */}
        <Alert className="bg-cyan-500/10 border-cyan-400/50">
          <Info className="h-4 w-4" />
          <AlertTitle className="text-cyan-300">Room Details</AlertTitle>
          <AlertDescription className="text-gray-300 space-y-1 mt-2">
            <div className="grid grid-cols-2 gap-2 text-sm font-mono">
              <div className="text-gray-400">SOS ID:</div>
              <div className="text-cyan-300">{ACTIVE_STREAM.sosId}</div>
              <div className="text-gray-400">Room ID:</div>
              <div className="text-cyan-300">{ACTIVE_STREAM.roomId}</div>
            </div>
            <p className="text-xs text-gray-500 mt-2">Configure ZEGOCLOUD credentials in zegoAdminRTC.ts</p>
          </AlertDescription>
        </Alert>

        {/* Live SOS View (ZEGOCLOUD UI Kit) */}
        <LiveSosView
          sosId={ACTIVE_STREAM.sosId}
          label={`SOS ${ACTIVE_STREAM.sosId}`}
        />

        {/* Troubleshooting Tips */}
        <Alert className="bg-yellow-500/10 border-yellow-400/50">
          <Info className="h-4 w-4" />
          <AlertTitle className="text-yellow-300">ZEGOCLOUD Viewer</AlertTitle>
          <AlertDescription className="text-gray-300 mt-2">
            <div className="space-y-1 text-sm">
              <div>• Set AppID and Server (VITE_ZEGO_APP_ID, VITE_ZEGO_SERVER) and use Orchestrator or token API for token</div>
              <div>• Room ID format: <code className="bg-black/30 px-1 rounded">sos_&lt;SOS_ID&gt;</code></div>
            </div>
            <div className="mt-4 pt-4 border-t border-yellow-400/30">
              <p className="text-yellow-300 font-semibold">If you don't see video/audio:</p>
              <ul className="list-disc list-inside text-sm space-y-1 mt-2">
                <li>Configure ZEGOCLOUD credentials (see TODO in zegoAdminRTC.ts)</li>
                <li>Ensure user/responder app is publishing to the same room (sos_&lt;SOS_ID&gt;)</li>
                <li>Check browser console for errors</li>
              </ul>
            </div>
          </AlertDescription>
        </Alert>

        {/* Quick Actions */}
        <div className="flex justify-center gap-4">
          <Button
            onClick={() => window.location.reload()}
            className="bg-cyan-600 hover:bg-cyan-700"
          >
            🔄 Refresh Page
          </Button>
          <Button
            onClick={() => window.open('/admin/dashboard', '_blank')}
            variant="outline"
            className="border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/20"
          >
            <ExternalLink className="h-4 w-4 mr-2" />
            Open Dashboard
          </Button>
        </div>

        {/* Documentation Links */}
        <div className="text-center text-sm text-gray-500 space-y-2">
          <p>
            📚 RTC logic: <code className="bg-gray-800 px-2 py-1 rounded">src/lib/services/zegoAdminRTC.ts</code>
          </p>
          <p>
            🔧 ZEGOCLOUD credentials: set via <code className="bg-gray-800 px-2 py-1 rounded">setZegoAdminRTCConfig</code> or backend token API
          </p>
        </div>
      </div>
    </div>
  );
}
