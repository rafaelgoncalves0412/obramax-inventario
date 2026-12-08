// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import JSZip from 'jszip';
import type { InventoryRecord, TransferManifest } from '../../types/inventory';
import {
  createTransferZip,
  importAndMergeTransferZip,
} from '../transferService';

function makeRecord(overrides: Partial<InventoryRecord> = {}): InventoryRecord {
  return {
    palletId: 'CAR-001',
    operator: 'Carlos',
    ref_Articulo: 'ART-100',
    ref_Descripcion: 'Porta-Palete 2000x1000',
    Familia: 'PORTA-PALETE',
    Largura: '2000',
    Profundidade: '1000',
    Altura: '3000',
    Tipo: 'LONGARINA',
    Posicao: 'A1',
    colorMode: 'laranja',
    colorCode: 'LAR',
    colorLabel: 'Laranja',
    quantity: 10,
    photoId: 'photo-1',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    updatedBy: 'Carlos',
    revisionCount: 0,
    revisionLog: [],
    ...overrides,
  };
}

describe('transferService', () => {
  describe('createTransferZip', () => {
    it('creates a zip with manifest.json and current + historical revisionLog photos', async () => {
      const record1 = makeRecord({
        palletId: 'CAR-001',
        operator: 'Carlos',
        photoId: 'photo-current-1',
        revisionCount: 1,
        revisionLog: [
          {
            revisedAt: '2026-12-08T11:00:00.000Z',
            revisedBy: 'Gabriel',
            previous: {
              quantity: 8,
              colorMode: 'laranja',
              colorCode: 'LAR',
              colorLabel: 'Laranja',
              photoId: 'photo-prev-1',
            },
            current: {
              quantity: 10,
              colorMode: 'laranja',
              colorCode: 'LAR',
              colorLabel: 'Laranja',
              photoId: 'photo-current-1',
            },
          },
        ],
      });

      const record2 = makeRecord({
        palletId: 'CAR-002',
        photoId: 'photo-missing',
      });

      const photos = new Map<string, Blob>([
        ['photo-current-1', new Blob(['current-img-bytes'], { type: 'image/jpeg' })],
        ['photo-prev-1', new Blob(['prev-img-bytes'], { type: 'image/jpeg' })],
        ['unrelated-photo', new Blob(['should-not-be-included'], { type: 'image/jpeg' })],
      ]);

      const zipBlob = await createTransferZip([record1, record2], photos, 'Carlos');
      expect(zipBlob).toBeInstanceOf(Blob);

      const loaded = await JSZip.loadAsync(await zipBlob.arrayBuffer());
      const manifestEntry = loaded.file('manifest.json');
      expect(manifestEntry).not.toBeNull();

      const manifest: TransferManifest = JSON.parse(await manifestEntry!.async('string'));
      expect(manifest.version).toBe(1);
      expect(manifest.exportedBy).toBe('Carlos');
      expect(typeof manifest.exportedAt).toBe('string');
      expect(Number.isNaN(Date.parse(manifest.exportedAt))).toBe(false);
      expect(manifest.records).toEqual([record1, record2]);

      const currentPhotoFile = loaded.file('fotos/photo-current-1.jpg');
      const prevPhotoFile = loaded.file('fotos/photo-prev-1.jpg');
      expect(currentPhotoFile).not.toBeNull();
      expect(prevPhotoFile).not.toBeNull();
      expect(await currentPhotoFile!.async('string')).toBe('current-img-bytes');
      expect(await prevPhotoFile!.async('string')).toBe('prev-img-bytes');

      expect(loaded.file('fotos/photo-missing.jpg')).toBeNull();
      expect(loaded.file('fotos/unrelated-photo.jpg')).toBeNull();
    });
  });

  describe('importAndMergeTransferZip', () => {
    it('adds new records from another operator and saves extracted photos', async () => {
      const existing = makeRecord({ palletId: 'CAR-001', operator: 'Carlos' });
      const incoming = makeRecord({
        palletId: 'GAB-001',
        operator: 'Gabriel',
        updatedBy: 'Gabriel',
        photoId: 'photo-gab-1',
      });

      const photos = new Map<string, Blob>([
        ['photo-gab-1', new Blob(['gab-photo-data'], { type: 'image/jpeg' })],
      ]);
      const zipBlob = await createTransferZip([incoming], photos, 'Gabriel');
      const zipBuffer = new Uint8Array(await zipBlob.arrayBuffer());

      const savedPhotos = new Map<string, string>();
      const savePhotoFn = vi.fn(async (photoId: string, blob: Blob) => {
        savedPhotos.set(photoId, await blob.text());
      });

      const summary = await importAndMergeTransferZip(zipBuffer, [existing], savePhotoFn);

      expect(summary.added).toBe(1);
      expect(summary.updated).toBe(0);
      expect(summary.skipped).toBe(0);
      expect(summary.mergedRecords).toHaveLength(2);
      expect(summary.mergedRecords.map((r) => r.palletId)).toEqual(['CAR-001', 'GAB-001']);
      expect(savePhotoFn).toHaveBeenCalledTimes(1);
      expect(savedPhotos.get('photo-gab-1')).toBe('gab-photo-data');
    });

    it('updates existing palletId when imported revisionCount is higher or updatedAt is newer at equal revisionCount', async () => {
      const existingHigherRevTarget = makeRecord({
        palletId: 'CAR-001',
        quantity: 5,
        revisionCount: 1,
        updatedAt: '2026-12-08T12:00:00.000Z',
      });
      const existingEqualRevTarget = makeRecord({
        palletId: 'CAR-002',
        quantity: 7,
        revisionCount: 2,
        updatedAt: '2026-12-08T10:00:00.000Z',
      });

      const importedHigherRev = makeRecord({
        palletId: 'CAR-001',
        quantity: 12,
        revisionCount: 2,
        updatedAt: '2026-12-08T11:00:00.000Z',
        updatedBy: 'Kaio',
      });
      const importedNewerTime = makeRecord({
        palletId: 'CAR-002',
        quantity: 15,
        revisionCount: 2,
        updatedAt: '2026-12-08T13:00:00.000Z',
        updatedBy: 'Sidiney',
      });

      const zipBlob = await createTransferZip(
        [importedHigherRev, importedNewerTime],
        new Map(),
        'Kaio',
      );
      const summary = await importAndMergeTransferZip(
        await zipBlob.arrayBuffer(),
        [existingHigherRevTarget, existingEqualRevTarget],
        async () => {},
      );

      expect(summary.added).toBe(0);
      expect(summary.updated).toBe(2);
      expect(summary.skipped).toBe(0);
      expect(summary.mergedRecords.find((r) => r.palletId === 'CAR-001')?.quantity).toBe(12);
      expect(summary.mergedRecords.find((r) => r.palletId === 'CAR-002')?.quantity).toBe(15);
    });

    it('skips imported records when existing revisionCount is higher or updatedAt is newer or equal', async () => {
      const existingLowerRevCase = makeRecord({
        palletId: 'CAR-001',
        quantity: 20,
        revisionCount: 3,
        updatedAt: '2026-12-08T09:00:00.000Z',
      });
      const existingNewerTimeCase = makeRecord({
        palletId: 'CAR-002',
        quantity: 30,
        revisionCount: 1,
        updatedAt: '2026-12-08T14:00:00.000Z',
      });
      const existingEqualTimeCase = makeRecord({
        palletId: 'CAR-003',
        quantity: 40,
        revisionCount: 1,
        updatedAt: '2026-12-08T14:00:00.000Z',
      });

      const importedOlderRev = makeRecord({
        palletId: 'CAR-001',
        quantity: 1,
        revisionCount: 2,
        updatedAt: '2026-12-08T16:00:00.000Z',
      });
      const importedOlderTime = makeRecord({
        palletId: 'CAR-002',
        quantity: 2,
        revisionCount: 1,
        updatedAt: '2026-12-08T12:00:00.000Z',
      });
      const importedEqualTime = makeRecord({
        palletId: 'CAR-003',
        quantity: 3,
        revisionCount: 1,
        updatedAt: '2026-12-08T14:00:00.000Z',
      });

      const zipBlob = await createTransferZip(
        [importedOlderRev, importedOlderTime, importedEqualTime],
        new Map(),
        'Gabriel',
      );
      const summary = await importAndMergeTransferZip(
        await zipBlob.arrayBuffer(),
        [existingLowerRevCase, existingNewerTimeCase, existingEqualTimeCase],
        async () => {},
      );

      expect(summary.added).toBe(0);
      expect(summary.updated).toBe(0);
      expect(summary.skipped).toBe(3);
      expect(summary.mergedRecords.find((r) => r.palletId === 'CAR-001')?.quantity).toBe(20);
      expect(summary.mergedRecords.find((r) => r.palletId === 'CAR-002')?.quantity).toBe(30);
      expect(summary.mergedRecords.find((r) => r.palletId === 'CAR-003')?.quantity).toBe(40);
    });

    it('throws a clear error when manifest.json is missing or invalid', async () => {
      const emptyZip = new JSZip();
      const emptyBuf = await emptyZip.generateAsync({ type: 'uint8array' });
      await expect(
        importAndMergeTransferZip(emptyBuf, [], async () => {}),
      ).rejects.toThrow(/manifest\.json/i);

      const badJsonZip = new JSZip();
      badJsonZip.file('manifest.json', '{not-valid-json');
      const badJsonBuf = await badJsonZip.generateAsync({ type: 'uint8array' });
      await expect(
        importAndMergeTransferZip(badJsonBuf, [], async () => {}),
      ).rejects.toThrow(/manifest\.json/i);

      const badVersionZip = new JSZip();
      badVersionZip.file(
        'manifest.json',
        JSON.stringify({ version: 99, exportedAt: '2026-12-08T10:00:00.000Z', exportedBy: 'Carlos', records: [] }),
      );
      const badVersionBuf = await badVersionZip.generateAsync({ type: 'uint8array' });
      await expect(
        importAndMergeTransferZip(badVersionBuf, [], async () => {}),
      ).rejects.toThrow(/manifest/i);

      const badRecordsZip = new JSZip();
      badRecordsZip.file(
        'manifest.json',
        JSON.stringify({ version: 1, exportedAt: '2026-12-08T10:00:00.000Z', exportedBy: 'Carlos', records: 'not-an-array' }),
      );
      const badRecordsBuf = await badRecordsZip.generateAsync({ type: 'uint8array' });
      await expect(
        importAndMergeTransferZip(badRecordsBuf, [], async () => {}),
      ).rejects.toThrow(/manifest/i);
    });
  });
});
