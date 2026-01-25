import React, { useEffect, useState } from 'react';
import { AdminDataService } from '@/lib/services/adminDataService';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  CheckCircle2, 
  XCircle, 
  RefreshCw, 
  Database, 
  AlertCircle,
  Activity
} from 'lucide-react';

interface TableStatus {
  accessible: boolean;
  count?: number;
  error?: string;
}

interface TableGroup {
  name: string;
  description: string;
  tables: string[];
}

const TABLE_GROUPS: TableGroup[] = [
  {
    name: 'Users & Profiles',
    description: 'User accounts and profile information',
    tables: ['users', 'user_profiles', 'onboarding_status', 'user_settings']
  },
  {
    name: 'SOS Alerts & Locations',
    description: 'Emergency alerts and location tracking',
    tables: ['sos_alerts', 'sos_media', 'sos_locations', 'location_history', 'location_shares']
  },
  {
    name: 'Emergency Contacts',
    description: 'User emergency contact information',
    tables: ['emergency_contacts']
  },
  {
    name: 'Helpers & Responders',
    description: 'Helper and responder management',
    tables: ['responders', 'sos_assignments', 'helper_locations', 'helper_eta_updates', 'emergency_responses']
  },
  {
    name: 'Messages & Communications',
    description: 'Chat messages and communications',
    tables: ['user_messages', 'admin_messages', 'chat_messages', 'encrypted_messages', 'secure_channels']
  },
  {
    name: 'Notifications',
    description: 'All notification types',
    tables: ['emergency_notifications', 'helper_notifications', 'notifications']
  },
  {
    name: 'Media & Attachments',
    description: 'Media files and attachments',
    tables: ['media_attachments']
  },
  {
    name: 'Communities',
    description: 'Community groups and interactions',
    tables: ['communities']
  },
  {
    name: 'Email Verification',
    description: 'Email verification tracking',
    tables: ['email_verifications']
  },
  {
    name: 'Analytics',
    description: 'Analytics and event tracking',
    tables: ['analytics_events', 'sos_analytics']
  },
  {
    name: 'Emergency Services',
    description: 'Emergency service providers',
    tables: ['emergency_services']
  }
];

export const DatabaseTablesStatus: React.FC = () => {
  const [tableStatuses, setTableStatuses] = useState<Record<string, TableStatus>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const checkAllTables = async () => {
    setIsLoading(true);
    try {
      console.log('🔍 Checking all database tables...');
      const statuses = await AdminDataService.getAllTablesStatus();
      setTableStatuses(statuses);
      setLastUpdated(new Date());
      console.log('✅ Table status check complete:', statuses);
    } catch (error) {
      console.error('❌ Error checking tables:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    checkAllTables();
  }, []);

  const getStatusIcon = (status: TableStatus | undefined) => {
    if (!status) return <Activity className="h-4 w-4 text-gray-400" />;
    if (status.accessible) {
      return <CheckCircle2 className="h-4 w-4 text-green-500" />;
    }
    return <XCircle className="h-4 w-4 text-red-500" />;
  };

  const getStatusBadge = (status: TableStatus | undefined) => {
    if (!status) {
      return <Badge variant="outline">Unknown</Badge>;
    }
    if (status.accessible) {
      return (
        <Badge variant="default" className="bg-green-500">
          Accessible {status.count !== undefined && `(${status.count})`}
        </Badge>
      );
    }
    return (
      <Badge variant="destructive">
        Not Accessible
      </Badge>
    );
  };

  const getTotalStats = () => {
    const total = Object.keys(tableStatuses).length;
    const accessible = Object.values(tableStatuses).filter(s => s.accessible).length;
    const totalRecords = Object.values(tableStatuses)
      .filter(s => s.accessible && s.count !== undefined)
      .reduce((sum, s) => sum + (s.count || 0), 0);

    return { total, accessible, totalRecords };
  };

  const stats = getTotalStats();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-5 w-5" />
                Database Tables Status
              </CardTitle>
              <CardDescription>
                Check access and record counts for all database tables
              </CardDescription>
            </div>
            <Button 
              onClick={checkAllTables} 
              disabled={isLoading}
              variant="outline"
              className="flex items-center gap-2"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {lastUpdated && (
            <p className="text-sm text-muted-foreground mb-4">
              Last updated: {lastUpdated.toLocaleString()}
            </p>
          )}

          {/* Summary Stats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <Card>
              <CardContent className="pt-6">
                <div className="text-2xl font-bold">{stats.total}</div>
                <p className="text-xs text-muted-foreground">Total Tables</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="text-2xl font-bold text-green-600">{stats.accessible}</div>
                <p className="text-xs text-muted-foreground">Accessible Tables</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="text-2xl font-bold">{stats.totalRecords.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground">Total Records</p>
              </CardContent>
            </Card>
          </div>

          {/* Table Groups */}
          <div className="space-y-4">
            {TABLE_GROUPS.map((group) => (
              <Card key={group.name}>
                <CardHeader>
                  <CardTitle className="text-lg">{group.name}</CardTitle>
                  <CardDescription>{group.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {group.tables.map((tableName) => {
                      const status = tableStatuses[tableName];
                      return (
                        <div
                          key={tableName}
                          className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            {getStatusIcon(status)}
                            <div>
                              <div className="font-medium">{tableName}</div>
                              {status?.error && (
                                <div className="text-xs text-red-500 flex items-center gap-1 mt-1">
                                  <AlertCircle className="h-3 w-3" />
                                  {status.error}
                                </div>
                              )}
                            </div>
                          </div>
                          {getStatusBadge(status)}
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Instructions */}
          <Card className="mt-6 bg-blue-50 dark:bg-blue-950">
            <CardContent className="pt-6">
              <h3 className="font-semibold mb-2">How to use AdminDataService</h3>
              <p className="text-sm text-muted-foreground mb-3">
                The AdminDataService provides methods to access all database tables. Example usage:
              </p>
              <pre className="bg-background p-4 rounded-md text-xs overflow-x-auto">
{`import { AdminDataService } from '@/lib/services/adminDataService';

// Get all users
const { data: users, error } = await AdminDataService.getAllUsers({
  role: 'user',
  is_verified: true
});

// Get SOS locations for a specific alert
const { data: locations } = await AdminDataService.getSOSLocations({
  sos_id: 'alert-id'
});

// Get analytics events
const { data: events } = await AdminDataService.getAnalyticsEvents({
  date_from: '2024-01-01',
  event_type: 'sos_triggered'
});`}
              </pre>
            </CardContent>
          </Card>
        </CardContent>
      </Card>
    </div>
  );
};
