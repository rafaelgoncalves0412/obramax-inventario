import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CatalogItem, InventoryRecord, OperatorName } from '../types/inventory';

export interface CloudCatalogData {
  updatedAt: string;
  updatedBy: string;
  items: CatalogItem[];
}

export interface CloudConfig {
  url: string;
  anonKey: string;
}

export interface CloudClientAdapter {
  fetchAllRecords: () => Promise<InventoryRecord[]>;
  upsertRecords: (records: InventoryRecord[]) => Promise<void>;
  uploadPhoto: (photoId: string, blob: Blob) => Promise<void>;
  downloadPhoto: (photoId: string) => Promise<Blob | null>;
}

export interface CloudMergeResult {
  merged: InventoryRecord[];
  toUpload: InventoryRecord[];
  fromRemote: InventoryRecord[];
}

export interface CloudSyncResult {
  mergedRecords: InventoryRecord[];
  mergedPhotos: Map<string, Blob>;
  uploadedCount: number;
  downloadedCount: number;
}

const CLOUD_URL_KEY = 'obramax-supabase-url';
const CLOUD_KEY_KEY = 'obramax-supabase-anon-key';
const TABLE_NAME = 'inventory_records';
const BUCKET_NAME = 'pallet-photos';
const CATALOG_TABLE = 'app_catalog';
const CATALOG_SYNC_KEY = 'obramax-cloud-catalog-at';

let cachedClientKey = '';
let cachedClient: SupabaseClient | null = null;

function getSupabaseClient(config: CloudConfig): SupabaseClient {
  const key = `${config.url}::${config.anonKey}`;
  if (!cachedClient || cachedClientKey !== key) {
    cachedClient = createClient(config.url, config.anonKey);
    cachedClientKey = key;
  }
  return cachedClient;
}

const DEFAULT_CLOUD_CONFIG: CloudConfig = {
  url: 'https://avrvhmwndzadxaksrmlb.supabase.co',
  anonKey: 'sb_publishable_YWYazLWx248-uGL5V7pMVg_JBYCvCcd',
};

export function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function getCloudConfig(): CloudConfig | null {
  const envUrl = normalizeSupabaseUrl(
    (import.meta.env?.VITE_SUPABASE_URL as string | undefined) ?? '',
  );
  const envKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();
  if (envUrl && envKey) {
    return { url: envUrl, anonKey: envKey };
  }

  try {
    const storedUrl = normalizeSupabaseUrl(
      localStorage.getItem(CLOUD_URL_KEY) ?? '',
    );
    const storedKey = localStorage.getItem(CLOUD_KEY_KEY)?.trim();
    if (storedUrl && storedKey) {
      return { url: storedUrl, anonKey: storedKey };
    }
  } catch {
    // Ignore storage access errors
  }

  return DEFAULT_CLOUD_CONFIG;
}

export function saveCloudConfig(config: CloudConfig | null): void {
  try {
    const normalizedUrl = config ? normalizeSupabaseUrl(config.url) : '';
    const trimmedKey = config ? config.anonKey.trim() : '';
    if (!normalizedUrl || !trimmedKey) {
      localStorage.removeItem(CLOUD_URL_KEY);
      localStorage.removeItem(CLOUD_KEY_KEY);
      return;
    }
    localStorage.setItem(CLOUD_URL_KEY, normalizedUrl);
    localStorage.setItem(CLOUD_KEY_KEY, trimmedKey);
  } catch {
    // Ignore storage access errors
  }
}

export function isCloudConfigured(): boolean {
  return getCloudConfig() !== null;
}

function isFirstNewer(candidate: InventoryRecord, baseline: InventoryRecord): boolean {
  if (candidate.revisionCount !== baseline.revisionCount) {
    return candidate.revisionCount > baseline.revisionCount;
  }
  return Date.parse(candidate.updatedAt) > Date.parse(baseline.updatedAt);
}

export function mergeCloudAndLocalRecords(
  localRecords: InventoryRecord[],
  remoteRecords: InventoryRecord[],
): CloudMergeResult {
  const localMap = new Map<string, InventoryRecord>();
  for (const rec of localRecords) {
    localMap.set(rec.palletId, rec);
  }

  const remoteMap = new Map<string, InventoryRecord>();
  for (const rec of remoteRecords) {
    remoteMap.set(rec.palletId, rec);
  }

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const merged: InventoryRecord[] = [];
  const toUpload: InventoryRecord[] = [];
  const fromRemote: InventoryRecord[] = [];

  for (const palletId of allIds) {
    const local = localMap.get(palletId);
    const remote = remoteMap.get(palletId);

    if (local && !remote) {
      merged.push(local);
      toUpload.push(local);
    } else if (!local && remote) {
      merged.push(remote);
      fromRemote.push(remote);
    } else if (local && remote) {
      if (isFirstNewer(remote, local)) {
        merged.push(remote);
        fromRemote.push(remote);
      } else if (isFirstNewer(local, remote)) {
        merged.push(local);
        toUpload.push(local);
      } else {
        merged.push(local);
      }
    }
  }

  merged.sort((a, b) => a.palletId.localeCompare(b.palletId));
  return { merged, toUpload, fromRemote };
}

export function createSupabaseCloudAdapter(config: CloudConfig): CloudClientAdapter {
  const client: SupabaseClient = getSupabaseClient(config);

  return {
    async fetchAllRecords() {
      const { data, error } = await client
        .from(TABLE_NAME)
        .select('data');
      if (error) throw new Error(`Erro ao buscar registros na nuvem: ${error.message}`);
      return (data ?? []).map((row) => (row as { data: InventoryRecord }).data);
    },

    async upsertRecords(records: InventoryRecord[]) {
      if (records.length === 0) return;
      const rows = records.map((rec) => ({
        pallet_id: rec.palletId,
        operator: rec.operator,
        revision_count: rec.revisionCount,
        updated_at: rec.updatedAt,
        data: rec,
      }));
      const { error } = await client
        .from(TABLE_NAME)
        .upsert(rows, { onConflict: 'pallet_id' });
      if (error) throw new Error(`Erro ao enviar registros para a nuvem: ${error.message}`);
    },

    async uploadPhoto(photoId: string, blob: Blob) {
      const { error } = await client.storage
        .from(BUCKET_NAME)
        .upload(`${photoId}.jpg`, blob, {
          contentType: 'image/jpeg',
          upsert: true,
        });
      if (error) throw new Error(`Erro ao enviar foto ${photoId}: ${error.message}`);
    },

    async downloadPhoto(photoId: string) {
      const { data, error } = await client.storage
        .from(BUCKET_NAME)
        .download(`${photoId}.jpg`);
      if (error || !data) return null;
      return data;
    },
  };
}

export async function syncWithCloud(
  localRecords: InventoryRecord[],
  localPhotos: Map<string, Blob>,
  saveLocalRecord: (record: InventoryRecord) => Promise<void>,
  saveLocalPhoto: (photoId: string, blob: Blob) => Promise<void>,
  adapterOverride?: CloudClientAdapter,
): Promise<CloudSyncResult> {
  const adapter =
    adapterOverride ??
    (() => {
      const cfg = getCloudConfig();
      if (!cfg) {
        throw new Error('Sincronização em nuvem não configurada.');
      }
      return createSupabaseCloudAdapter(cfg);
    })();

  const remoteRecords = await adapter.fetchAllRecords();
  const { merged, toUpload, fromRemote } = mergeCloudAndLocalRecords(
    localRecords,
    remoteRecords,
  );

  // Upload new/newer local records and their photos
  if (toUpload.length > 0) {
    for (const rec of toUpload) {
      const photo = localPhotos.get(rec.photoId);
      if (photo) {
        await adapter.uploadPhoto(rec.photoId, photo);
      }
    }
    await adapter.upsertRecords(toUpload);
  }

  // Save new/newer remote records and download missing photos locally
  const mergedPhotos = new Map<string, Blob>(localPhotos);
  for (const rec of fromRemote) {
    await saveLocalRecord(rec);
    if (!mergedPhotos.has(rec.photoId)) {
      const remoteBlob = await adapter.downloadPhoto(rec.photoId);
      if (remoteBlob) {
        await saveLocalPhoto(rec.photoId, remoteBlob);
        mergedPhotos.set(rec.photoId, remoteBlob);
      }
    }
  }

  // Also fetch any missing photos for records already in merged
  for (const rec of merged) {
    if (!mergedPhotos.has(rec.photoId)) {
      const remoteBlob = await adapter.downloadPhoto(rec.photoId);
      if (remoteBlob) {
        await saveLocalPhoto(rec.photoId, remoteBlob);
        mergedPhotos.set(rec.photoId, remoteBlob);
      }
    }
  }

  return {
    mergedRecords: merged,
    mergedPhotos,
    uploadedCount: toUpload.length,
    downloadedCount: fromRemote.length,
  };
}

export function getSavedCloudCatalogTimestamp(): string | null {
  try {
    return localStorage.getItem(CATALOG_SYNC_KEY);
  } catch {
    return null;
  }
}

export function setSavedCloudCatalogTimestamp(ts: string): void {
  try {
    localStorage.setItem(CATALOG_SYNC_KEY, ts);
  } catch {
    // Ignore storage access errors
  }
}

export async function fetchCloudCatalog(): Promise<CloudCatalogData | null> {
  const cfg = getCloudConfig();
  if (!cfg) return null;
  const client = getSupabaseClient(cfg);
  const { data, error } = await client
    .from(CATALOG_TABLE)
    .select('updated_at, updated_by, items')
    .eq('id', 'active')
    .maybeSingle();

  if (error || !data) return null;
  const row = data as { updated_at: string; updated_by: string; items: CatalogItem[] };
  if (!Array.isArray(row.items) || row.items.length === 0) return null;
  return {
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    items: row.items,
  };
}

export async function pushCloudCatalog(
  items: CatalogItem[],
  updatedBy: OperatorName,
): Promise<string> {
  const cfg = getCloudConfig();
  if (!cfg) {
    throw new Error('Sincronização em nuvem não configurada.');
  }
  const client = getSupabaseClient(cfg);
  const now = new Date().toISOString();
  const { error } = await client.from(CATALOG_TABLE).upsert(
    {
      id: 'active',
      updated_at: now,
      updated_by: updatedBy,
      items,
    },
    { onConflict: 'id' },
  );
  if (error) {
    throw new Error(`Erro ao enviar catálogo para a nuvem: ${error.message}`);
  }
  setSavedCloudCatalogTimestamp(now);
  return now;
}
