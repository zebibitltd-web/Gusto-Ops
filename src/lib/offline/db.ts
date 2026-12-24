import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface OutboxEntry {
  id: string;
  endpoint: string;
  body: unknown;
  idempotencyKey: string;
  createdAt: number;
  attempts: number;
  lastError?: string;
  /** The server's business code for the last rejection (DUPLICATE, WEIGHT_CHECK ...), so /sync can offer a confirm-and-resend. */
  lastCode?: string;
  /** Who queued it. A phone shared between people never sends or shows another person's records. */
  userId?: string;
  /** True when the server rejected the entry for good (e.g. validation). Kept for a human to review, never auto-deleted. */
  dead?: boolean;
  photoBlobId?: string;
  photoFieldName?: string;
}

interface GustoDB extends DBSchema {
  outbox: { key: string; value: OutboxEntry; indexes: { 'by-created': number } };
  photos: { key: string; value: { id: string; blob: Blob; createdAt: number } };
  cache: { key: string; value: unknown };
}

let dbPromise: Promise<IDBPDatabase<GustoDB>> | null = null;

export function getDB() {
  if (typeof window === 'undefined') throw new Error('IndexedDB only in browser');
  if (!dbPromise) {
    dbPromise = openDB<GustoDB>('gusto-ops', 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const s = db.createObjectStore('outbox', { keyPath: 'id' });
          s.createIndex('by-created', 'createdAt');
          db.createObjectStore('cache');
        }
        if (oldVersion < 2) {
          db.createObjectStore('photos', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}
