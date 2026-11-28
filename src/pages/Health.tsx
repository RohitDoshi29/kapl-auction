import { useState, useEffect } from 'react';
import { firestore } from '@/integrations/firebase/client';
import { collection, getDocs, limit, query } from 'firebase/firestore';

interface HealthStatus {
  status: 'ok' | 'degraded' | 'error';
  version: string;
  environment: string;
  timestamp: string;
  database: 'connected' | 'not_initialized' | 'error';
  realtimeAvailable: boolean;
  details?: Record<string, unknown>;
}

export default function Health() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const checkHealth = async () => {
      try {
        let dbStatus: HealthStatus['database'] = 'connected';
        let realtimeAvailable = true;

        try {
          await getDocs(query(collection(firestore, 'tournaments'), limit(1)));
        } catch (err: any) {
          const msg = String(err?.message || '');
          const code = String(err?.code || '');
          if (code === 'not-found' || msg.includes('does not exist')) {
            dbStatus = 'not_initialized';
            setError('Firestore (default) database has not been created yet for project kapl-auction.');
          } else {
            dbStatus = 'error';
            setError(msg || 'Firestore query failed');
          }
          realtimeAvailable = false;
        }

        const status: HealthStatus = {
          status: dbStatus === 'connected' ? 'ok' : 'degraded',
          version: '3.0.0',
          environment: import.meta.env.VITE_ENVIRONMENT || 'production',
          timestamp: new Date().toISOString(),
          database: dbStatus,
          realtimeAvailable,
          details: {
            backend: 'firebase',
            uptime: Math.floor(performance.now() / 1000),
            buildTime: typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : 'unknown',
          },
        };

        setHealth(status);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Health check failed';
        setError(message);
        setHealth({
          status: 'error',
          version: '3.0.0',
          environment: import.meta.env.VITE_ENVIRONMENT || 'production',
          timestamp: new Date().toISOString(),
          database: 'error',
          realtimeAvailable: false,
        });
      }
    };

    checkHealth();
  }, []);

  if (!health) {
    return <div className="text-xs">Checking...</div>;
  }

  return (
    <pre className="text-xs font-mono p-4">
      {JSON.stringify(health, null, 2)}
      {error && `\nError: ${error}`}
    </pre>
  );
}

declare const __BUILD_TIME__: string | undefined;
