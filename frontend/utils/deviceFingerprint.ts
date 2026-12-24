const DEVICE_STORAGE_KEY = 'soma_device_token_v1';
const IDB_NAME = 'soma_device_identity_db';
const IDB_STORE = 'identity';
const IDB_KEY = 'device_token';

let cachedToken: string | null = null;

function generateRandomToken(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;

  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();

  const screenSig =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : '0x0';

  const cores =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? String(navigator.hardwareConcurrency)
      : '0';

  const raw = `${randomPart}|${tz}|${screenSig}|${cores}`;
  return raw.slice(0, 128);
}

function readFromIndexedDb(): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const openReq = indexedDB.open(IDB_NAME, 1);
      openReq.onupgradeneeded = () => {
        const db = openReq.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      openReq.onsuccess = () => {
        try {
          const db = openReq.result;
          const tx = db.transaction(IDB_STORE, 'readonly');
          const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY);
          getReq.onsuccess = () => {
            const val = typeof getReq.result === 'string' ? getReq.result : null;
            db.close();
            resolve(val);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
      openReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeToIndexedDb(token: string): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    const openReq = indexedDB.open(IDB_NAME, 1);
    openReq.onupgradeneeded = () => {
      const db = openReq.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    openReq.onsuccess = () => {
      try {
        const db = openReq.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(token, IDB_KEY);
        tx.oncomplete = () => db.close();
      } catch {
        // Ignore storage write failure in private browsing
      }
    };
  } catch {
    // Ignore storage write failure
  }
}

/**
 * Returns a persistent per-device token stored across localStorage + IndexedDB
 * so switching accounts on the same device still respects the shared starter pool.
 */
export async function getOrCreateDeviceToken(): Promise<string> {
  if (cachedToken) return cachedToken;

  let token: string | null = null;
  try {
    token = localStorage.getItem(DEVICE_STORAGE_KEY);
  } catch {
    // Ignore localStorage restrictions
  }

  if (!token) {
    token = await readFromIndexedDb();
  }

  if (!token || token.length < 8) {
    token = generateRandomToken();
  }

  cachedToken = token;
  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, token);
  } catch {
    // Ignore quota/privacy mode errors
  }
  writeToIndexedDb(token);
  return token;
}

export function getCachedDeviceTokenSync(): string {
  if (cachedToken) return cachedToken;
  try {
    const stored = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (stored && stored.length >= 8) {
      cachedToken = stored;
      return stored;
    }
  } catch {
    // Ignore
  }
  const fresh = generateRandomToken();
  cachedToken = fresh;
  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, fresh);
  } catch {
    // Ignore
  }
  writeToIndexedDb(fresh);
  return fresh;
}
