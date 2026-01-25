/**
 * Test Page for Live MediaSoup Stream
 * Use this to test the live stream that's currently active
 */

import React from 'react';
import LiveStreamConsumer from '@/components/admin/LiveStreamConsumer';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Info, ExternalLink } from 'lucide-react';

export default function TestLiveStream() {
  // Current active stream details
  const ACTIVE_STREAM = {
    sosId: '4e161a3a-4115-411a-8a5b-8ed2d93c11e9',
    audioProducerId: 'bcd37de5-c724-475f-90db-8efc9e61b504',
    videoProducerId: '6127c3c7-315c-458f-ae82-a6b4f7882bcf',
    serverUrl: 'ws://34.100.155.72:3000'
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-black to-gray-900 p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold text-cyan-300">
            🎥 Live MediaSoup Stream Test
          </h1>
          <p className="text-gray-400">
            Testing live stream from mobile device
          </p>
        </div>

        {/* Info Alert */}
        <Alert className="bg-cyan-500/10 border-cyan-400/50">
          <Info className="h-4 w-4" />
          <AlertTitle className="text-cyan-300">Active Stream Details</AlertTitle>
          <AlertDescription className="text-gray-300 space-y-1 mt-2">
            <div className="grid grid-cols-2 gap-2 text-sm font-mono">
              <div className="text-gray-400">Server:</div>
              <div className="text-cyan-300">{ACTIVE_STREAM.serverUrl}</div>
              
              <div className="text-gray-400">SOS ID:</div>
              <div className="text-cyan-300">{ACTIVE_STREAM.sosId}</div>
              
              <div className="text-gray-400">Audio Producer:</div>
              <div className="text-cyan-300">{ACTIVE_STREAM.audioProducerId}</div>
              
              <div className="text-gray-400">Video Producer:</div>
              <div className="text-cyan-300">{ACTIVE_STREAM.videoProducerId}</div>
            </div>
          </AlertDescription>
        </Alert>

        {/* Live Stream Component */}
        <LiveStreamConsumer
          sosId={ACTIVE_STREAM.sosId}
          audioProducerId={ACTIVE_STREAM.audioProducerId}
          videoProducerId={ACTIVE_STREAM.videoProducerId}
        />

        {/* Troubleshooting Tips */}
        <Alert className="bg-yellow-500/10 border-yellow-400/50">
          <Info className="h-4 w-4" />
          <AlertTitle className="text-yellow-300">Expected Console Logs</AlertTitle>
          <AlertDescription className="text-gray-300 mt-2">
            <div className="space-y-1 text-sm font-mono">
              <div>✅ Connected to signaling server</div>
              <div>✅ Joined room successfully</div>
              <div>📊 Existing producers: 2</div>
              <div>✅ MediaSoup device loaded</div>
              <div>✅ Receive transport created</div>
              <div>✅ audio streaming started!</div>
              <div>✅ video streaming started!</div>
            </div>
            <div className="mt-4 pt-4 border-t border-yellow-400/30">
              <p className="text-yellow-300 font-semibold">If you don't see video/audio:</p>
              <ul className="list-disc list-inside text-sm space-y-1 mt-2">
                <li>Check browser console for errors</li>
                <li>Verify mobile app is still streaming</li>
                <li>Check server status: <code className="bg-black/30 px-1 rounded">sudo systemctl status advance-sos-realtime</code></li>
                <li>Try refreshing the page</li>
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
            📚 See <code className="bg-gray-800 px-2 py-1 rounded">MEDIASOUP_SFU_ARCHITECTURE.md</code> for implementation details
          </p>
          <p>
            🔧 See <code className="bg-gray-800 px-2 py-1 rounded">MEDIASOUP_TROUBLESHOOTING_GUIDE.md</code> for debugging help
          </p>
        </div>
      </div>
    </div>
  );
}
