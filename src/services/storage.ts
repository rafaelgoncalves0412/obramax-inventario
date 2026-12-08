import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CatalogItem, InventoryRecord, OperatorName } from '../types/inventory';

export const DEFAULT_DB_NAME = 'obramax-inventario-db';
const DB_VERSION = 1;
const ACTIVE_OPERATOR_KEY = 'activeOperator';

interface InventarioDBSchema extends DBSchema {
  catalog: {
    key: string;
    value: CatalogItem;
  };
  records: {
    key: string;
    value: InventoryRecord;
  };
  photos: {
    key: string;
    value: Blob;
  };
  settings: {
    key: string;
    value: unknown;
  };
}

async function withDB<T>(
  dbName: string,
  fn: (db: IDBPDatabase<InventarioDBSchema>) => Promise<T>
): Promise<T> {
  const db = await openDB<InventarioDBSchema>(dbName, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains('catalog')) {
        database.createObjectStore('catalog', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('records')) {
        database.createObjectStore('records', { keyPath: 'palletId' });
      }
      if (!database.objectStoreNames.contains('photos')) {
        database.createObjectStore('photos');
      }
      if (!database.objectStoreNames.contains('settings')) {
        database.createObjectStore('settings');
      }
    },
  });

  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

export async function getActiveOperator(
  dbName: string = DEFAULT_DB_NAME
): Promise<OperatorName | null> {
  return withDB(dbName, async (db) => {
    const value = await db.get('settings', ACTIVE_OPERATOR_KEY);
    return (value as OperatorName | undefined) ?? null;
  });
}

export async function setActiveOperator(
  operator: OperatorName | null,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  await withDB(dbName, async (db) => {
    if (operator === null) {
      await db.delete('settings', ACTIVE_OPERATOR_KEY);
    } else {
      await db.put('settings', operator, ACTIVE_OPERATOR_KEY);
    }
  });
}

export async function getCatalog(
  defaultItems?: CatalogItem[],
  dbName: string = DEFAULT_DB_NAME
): Promise<CatalogItem[]> {
  return withDB(dbName, async (db) => {
    const items = await db.getAll('catalog');
    if (items.length === 0 && defaultItems) {
      return defaultItems;
    }
    return items;
  });
}

export async function saveCatalog(
  items: CatalogItem[],
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  await withDB(dbName, async (db) => {
    const tx = db.transaction('catalog', 'readwrite');
    await tx.store.clear();
    for (const item of items) {
      await tx.store.put(item);
    }
    await tx.done;
  });
}

export async function getAllRecords(
  dbName: string = DEFAULT_DB_NAME
): Promise<InventoryRecord[]> {
  return withDB(dbName, (db) => db.getAll('records'));
}

export async function saveRecord(
  record: InventoryRecord,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  await withDB(dbName, async (db) => {
    await db.put('records', record);
  });
}

export async function savePhoto(
  photoId: string,
  blob: Blob,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  await withDB(dbName, async (db) => {
    await db.put('photos', blob, photoId);
  });
}

export async function getPhoto(
  photoId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<Blob | undefined> {
  return withDB(dbName, (db) => db.get('photos', photoId));
}

export async function deletePhoto(
  photoId: string,
  dbName: string = DEFAULT_DB_NAME
): Promise<void> {
  await withDB(dbName, (db) => db.delete('photos', photoId));
}

export async function getAllPhotos(
  dbName: string = DEFAULT_DB_NAME
): Promise<Map<string, Blob>> {
  return withDB(dbName, async (db) => {
    const map = new Map<string, Blob>();
    const tx = db.transaction('photos', 'readonly');
    let cursor = await tx.store.openCursor();
    while (cursor) {
      map.set(String(cursor.key), cursor.value);
      cursor = await cursor.continue();
    }
    await tx.done;
    return map;
  });
}
