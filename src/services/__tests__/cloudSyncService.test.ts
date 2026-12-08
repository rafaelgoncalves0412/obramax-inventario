import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { InventoryRecord } from '../../types/inventory';
import {
  mergeCloudAndLocalRecords,
  normalizeSupabaseUrl,
  syncWithCloud,
  type CloudClientAdapter,
} from '../cloudSyncService';

function makeRecord(overrides: Partial<InventoryRecord> = {}): InventoryRecord {
  return {
    palletId: 'CAR-001',
    operator: 'Carlos',
    ref_Articulo: '008004--0039',
    ref_Descripcion: 'Fundo Liso',
    Familia: 'Exp. Gerais',
    Largura: '1100',
    Profundidade: '300',
    Altura: 'NA',
    Tipo: 'NA',
    Posicao: 'NA',
    colorMode: 'cinza',
    colorCode: '0017',
    colorLabel: 'Cinza',
    quantity: 10,
    photoId: 'CAR-001',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    updatedBy: 'Carlos',
    revisionCount: 0,
    revisionLog: [],
    ...overrides,
  };
}

describe('cloudSyncService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('normalizes Supabase URLs by stripping /rest/v1 or trailing paths', () => {
    expect(
      normalizeSupabaseUrl('https://avrvhmwndzadxaksrmlb.supabase.co/rest/v1/'),
    ).toBe('https://avrvhmwndzadxaksrmlb.supabase.co');
    expect(
      normalizeSupabaseUrl('  https://avrvhmwndzadxaksrmlb.supabase.co/  '),
    ).toBe('https://avrvhmwndzadxaksrmlb.supabase.co');
  });

  it('merges local and remote records keeping highest revisionCount or newest updatedAt', () => {
    const local = [
      makeRecord({ palletId: 'CAR-001', quantity: 10, revisionCount: 0 }),
      makeRecord({ palletId: 'CAR-002', quantity: 5, revisionCount: 1 }),
    ];
    const remote = [
      makeRecord({
        palletId: 'CAR-001',
        quantity: 15,
        revisionCount: 1,
        updatedAt: '2026-12-08T11:00:00.000Z',
      }),
      makeRecord({
        palletId: 'GAB-001',
        operator: 'Gabriel',
        photoId: 'GAB-001',
        quantity: 20,
      }),
    ];

    const { merged, toUpload, fromRemote } = mergeCloudAndLocalRecords(local, remote);

    expect(merged).toHaveLength(3);
    expect(merged.find((r) => r.palletId === 'CAR-001')?.quantity).toBe(15);
    expect(merged.find((r) => r.palletId === 'CAR-002')?.quantity).toBe(5);
    expect(merged.find((r) => r.palletId === 'GAB-001')?.quantity).toBe(20);
    expect(toUpload.map((r) => r.palletId)).toEqual(['CAR-002']);
    expect(fromRemote.map((r) => r.palletId)).toEqual(['CAR-001', 'GAB-001']);
  });

  it('syncWithCloud uploads newer local records/photos and downloads missing remote records/photos', async () => {
    const localRecords = [makeRecord({ palletId: 'CAR-001', photoId: 'CAR-001' })];
    const localPhotos = new Map<string, Blob>([
      ['CAR-001', new Blob(['car-photo'], { type: 'image/jpeg' })],
    ]);

    const remoteRecords = [
      makeRecord({ palletId: 'GAB-001', operator: 'Gabriel', photoId: 'GAB-001' }),
    ];

    const upsertRecords = vi.fn().mockResolvedValue(undefined);
    const uploadPhoto = vi.fn().mockResolvedValue(undefined);
    const downloadPhoto = vi
      .fn()
      .mockResolvedValue(new Blob(['gab-photo'], { type: 'image/jpeg' }));

    const adapter: CloudClientAdapter = {
      fetchAllRecords: vi.fn().mockResolvedValue(remoteRecords),
      upsertRecords,
      uploadPhoto,
      downloadPhoto,
    };

    const saveLocalRecord = vi.fn().mockResolvedValue(undefined);
    const saveLocalPhoto = vi.fn().mockResolvedValue(undefined);

    const result = await syncWithCloud(
      localRecords,
      localPhotos,
      saveLocalRecord,
      saveLocalPhoto,
      adapter,
    );

    expect(upsertRecords).toHaveBeenCalledWith([localRecords[0]]);
    expect(uploadPhoto).toHaveBeenCalledWith('CAR-001', localPhotos.get('CAR-001'));
    expect(downloadPhoto).toHaveBeenCalledWith('GAB-001');
    expect(saveLocalRecord).toHaveBeenCalledWith(remoteRecords[0]);
    expect(saveLocalPhoto).toHaveBeenCalledTimes(1);
    expect(result.mergedRecords).toHaveLength(2);
    expect(result.uploadedCount).toBe(1);
    expect(result.downloadedCount).toBe(1);
  });
});
