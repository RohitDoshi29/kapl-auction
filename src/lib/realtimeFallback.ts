import { firestore } from '@/integrations/firebase/client';
import { collection, getDocs, limit, onSnapshot, query } from 'firebase/firestore';
import { logger } from '@/lib/logger';

type RealtimeListener = (data: any) => void;

interface PollingSubscription {
  key: string;
  interval: NodeJS.Timeout | null;
  table: string;
  filter?: (row: any) => boolean;
  listeners: RealtimeListener[];
}

const pollingSubscriptions = new Map<string, PollingSubscription>();
let realtimeHealthy = true;
const pollInterval = 5000; // 5 seconds default

export function initRealtimeFallback() {
  const healthCheck = setInterval(() => {
    checkRealtimeHealth();
  }, 30000);

  return () => clearInterval(healthCheck);
}

async function checkRealtimeHealth(): Promise<boolean> {
  try {
    await getDocs(query(collection(firestore, 'tournaments'), limit(1)));
    realtimeHealthy = true;
    logger.debug('Firebase Firestore connection healthy');
    return true;
  } catch (error) {
    logger.warn('Firebase Firestore health check notice, enabling polling fallback', {
      error: error instanceof Error ? error.message : String(error),
    });
    realtimeHealthy = false;
    resumeAllPolling();
    return false;
  }
}

export function subscribeWithFallback<T>(
  table: string,
  callback: (data: T[]) => void,
  filter?: (row: T) => boolean
): () => void {
  const key = `${table}_${Math.random().toString(36).substring(7)}`;

  if (realtimeHealthy) {
    const unsubscribe = onSnapshot(
      collection(firestore, table),
      (snapshot) => {
        let rows = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as unknown as T);
        if (filter) {
          rows = rows.filter(filter);
        }
        callback(rows);
      },
      (err) => {
        logger.warn(`Firestore listener notice for ${table}, enabling polling fallback`, {
          error: err.message,
        });
        realtimeHealthy = false;
        startPolling(key, table, callback, filter);
      }
    );

    return () => {
      unsubscribe();
      stopPolling(key);
    };
  }

  startPolling(key, table, callback, filter);
  return () => stopPolling(key);
}

function startPolling<T>(
  key: string,
  table: string,
  callback: (data: T[]) => void,
  filter?: (row: T) => boolean
) {
  if (pollingSubscriptions.has(key)) {
    return;
  }

  logger.info(`Starting polling fallback for ${table}`);

  const subscription: PollingSubscription = {
    key,
    interval: null,
    table,
    filter: filter as any,
    listeners: [callback],
  };

  const poll = async () => {
    try {
      await fetchAndCallback(table, callback, filter);
    } catch (error) {
      logger.error(`Polling error for ${table}`, error);
    }
  };

  poll();
  subscription.interval = setInterval(poll, pollInterval);
  pollingSubscriptions.set(key, subscription);
}

function stopPolling(key: string) {
  const subscription = pollingSubscriptions.get(key);
  if (subscription?.interval) {
    clearInterval(subscription.interval);
    logger.info(`Stopped polling for ${subscription.table}`);
  }
  pollingSubscriptions.delete(key);
}

function resumeAllPolling() {
  for (const [key, subscription] of pollingSubscriptions) {
    if (!subscription.interval) {
      logger.info(`Resuming polling for ${subscription.table}`);
      startPolling(
        key,
        subscription.table,
        (data: any) => {
          for (const listener of subscription.listeners) {
            listener(data);
          }
        },
        subscription.filter
      );
    }
  }
}

async function fetchAndCallback<T>(
  table: string,
  callback: (data: T[]) => void,
  filter?: (row: T) => boolean
) {
  try {
    const snap = await getDocs(collection(firestore, table));
    let filtered = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as unknown as T);
    if (filter) {
      filtered = filtered.filter(filter);
    }
    callback(filtered);
  } catch (error) {
    logger.error(`Error fetching ${table} from Firestore`, error);
  }
}

export function isRealtimeHealthy(): boolean {
  return realtimeHealthy;
}

export function getPollingStatus() {
  const subscriptions = Array.from(pollingSubscriptions.values()).map((sub) => ({
    table: sub.table,
    isPolling: sub.interval !== null,
  }));

  return {
    realtimeHealthy,
    activePolling: subscriptions.length > 0,
    subscriptions,
  };
}
