import JSZip from 'jszip';
import type {
  InventoryRecord,
  OperatorName,
  TransferManifest,
} from '../types/inventory';

export interface MergeSummary {
  added: number;
  updated: number;
  skipped: number;
  mergedRecords: InventoryRecord[];
}

const PHOTOS_DIR_PREFIX = 'fotos/';
const PHOTO_EXTENSION = '.jpg';

function collectReferencedPhotoIds(records: InventoryRecord[]): Set<string> {
  const photoIds = new Set<string>();

  for (const record of records) {
    if (record.photoId) {
      photoIds.add(record.photoId);
    }

    for (const entry of record.revisionLog ?? []) {
      if (entry.previous?.photoId) {
        photoIds.add(entry.previous.photoId);
      }
      if (entry.current?.photoId) {
        photoIds.add(entry.current.photoId);
      }
    }
  }

  return photoIds;
}

function isValidTransferManifest(value: unknown): value is TransferManifest {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return candidate.version === 1 && Array.isArray(candidate.records);
}

async function parseAndValidateManifest(zip: JSZip): Promise<TransferManifest> {
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    throw new Error('Pacote de transferência inválido: manifest.json ausente.');
  }

  let parsed: unknown;
  try {
    const raw = await manifestFile.async('string');
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Pacote de transferência inválido: manifest.json malformado.');
  }

  if (!isValidTransferManifest(parsed)) {
    throw new Error(
      'Pacote de transferência inválido: manifest.json deve ter version === 1 e records como array.',
    );
  }

  return parsed;
}

async function extractPhotos(
  zip: JSZip,
  savePhotoFn: (photoId: string, blob: Blob) => Promise<void>,
): Promise<void> {
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir || !path.startsWith(PHOTOS_DIR_PREFIX)) {
      continue;
    }

    const withoutPrefix = path.slice(PHOTOS_DIR_PREFIX.length);
    const photoId = withoutPrefix.toLowerCase().endsWith(PHOTO_EXTENSION)
      ? withoutPrefix.slice(0, -PHOTO_EXTENSION.length)
      : withoutPrefix;

    if (!photoId) {
      continue;
    }

    const arrayBuffer = await file.async('arraybuffer');
    const blob = new Blob([arrayBuffer], { type: 'image/jpeg' });
    await savePhotoFn(photoId, blob);
  }
}

function isImportedRecordNewer(
  imported: InventoryRecord,
  existing: InventoryRecord,
): boolean {
  if (imported.revisionCount !== existing.revisionCount) {
    return imported.revisionCount > existing.revisionCount;
  }

  return imported.updatedAt > existing.updatedAt;
}

function mergeInventoryRecords(
  existingRecords: InventoryRecord[],
  importedRecords: InventoryRecord[],
): MergeSummary {
  const recordMap = new Map<string, InventoryRecord>();
  for (const record of existingRecords) {
    recordMap.set(record.palletId, record);
  }

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const imported of importedRecords) {
    const existing = recordMap.get(imported.palletId);

    if (!existing) {
      recordMap.set(imported.palletId, imported);
      added++;
      continue;
    }

    if (isImportedRecordNewer(imported, existing)) {
      recordMap.set(imported.palletId, imported);
      updated++;
    } else {
      skipped++;
    }
  }

  return {
    added,
    updated,
    skipped,
    mergedRecords: Array.from(recordMap.values()),
  };
}

/**
 * Generates a `.zip` transfer package containing `manifest.json` and referenced photos under `fotos/`.
 */
export async function createTransferZip(
  records: InventoryRecord[],
  photos: Map<string, Blob>,
  exportedBy: OperatorName,
): Promise<Blob> {
  const zip = new JSZip();

  const manifest: TransferManifest = {
    version: 1,
    exportedAt: new Date().toISOString(),
    exportedBy,
    records,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const photoIds = collectReferencedPhotoIds(records);
  for (const photoId of photoIds) {
    const photoBlob = photos.get(photoId);
    if (photoBlob) {
      const buffer = await photoBlob.arrayBuffer();
      zip.file(`${PHOTOS_DIR_PREFIX}${photoId}${PHOTO_EXTENSION}`, buffer);
    }
  }

  const uint8 = await zip.generateAsync({ type: 'uint8array' });
  return new Blob([uint8], { type: 'application/zip' });
}

/**
 * Loads a `.zip` transfer package, validates `manifest.json`, extracts photos, and merges records by `palletId`.
 */
export async function importAndMergeTransferZip(
  zipBuffer: ArrayBuffer | Uint8Array,
  existingRecords: InventoryRecord[],
  savePhotoFn: (photoId: string, blob: Blob) => Promise<void>,
): Promise<MergeSummary> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const manifest = await parseAndValidateManifest(zip);

  await extractPhotos(zip, savePhotoFn);

  return mergeInventoryRecords(existingRecords, manifest.records);
}
