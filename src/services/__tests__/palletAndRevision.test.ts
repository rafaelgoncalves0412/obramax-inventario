// @vitest-environment node
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { CatalogItem, ColorSelection, InventoryRecord } from '../../types/inventory';
import { OPERATOR_PREFIXES, generateNextPalletId } from '../palletId';
import { applyRevision } from '../revisionService';
import {
  getActiveOperator,
  getAllPhotos,
  getAllRecords,
  getCatalog,
  getPhoto,
  saveCatalog,
  savePhoto,
  saveRecord,
  setActiveOperator,
} from '../storage';

function makeRecord(overrides: Partial<InventoryRecord> = {}): InventoryRecord {
  return {
    palletId: 'CAR-001',
    operator: 'Carlos',
    ref_Articulo: 'ART-100',
    ref_Descripcion: 'VIGA PERFIL C',
    Familia: 'ESTRUCTURAL',
    Largura: '100',
    Profundidade: '50',
    Altura: '2000',
    Tipo: 'VIGA',
    Posicao: 'A1',
    colorMode: 'laranja',
    colorCode: 'RAL2004',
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

function makeCatalogItem(overrides: Partial<CatalogItem> = {}): CatalogItem {
  return {
    id: 'cat-1',
    ref_Articulo: 'ART-100',
    col_Color: 'RAL2004',
    ref_Descripcion: 'VIGA PERFIL C',
    Familia: 'ESTRUCTURAL',
    Largura: '100',
    Profundidade: '50',
    Altura: '2000',
    Tipo: 'VIGA',
    Posicao: 'A1',
    ...overrides,
  };
}

let dbCounter = 0;
function nextTestDbName(): string {
  dbCounter += 1;
  return `obramax-test-db-${dbCounter}`;
}

describe('palletId', () => {
  it('maps each operator to the expected 3-letter prefix', () => {
    expect(OPERATOR_PREFIXES).toEqual({
      Carlos: 'CAR',
      Gabriel: 'GAB',
      Kaio: 'KAI',
      Sidiney: 'SID',
    });
  });

  it('starts at 001 for each operator when existingRecords is empty', () => {
    expect(generateNextPalletId('Carlos', [])).toBe('CAR-001');
    expect(generateNextPalletId('Gabriel', [])).toBe('GAB-001');
    expect(generateNextPalletId('Kaio', [])).toBe('KAI-001');
    expect(generateNextPalletId('Sidiney', [])).toBe('SID-001');
  });

  it('increments from max sequence for the requested operator and ignores others', () => {
    const records = [
      makeRecord({ palletId: 'CAR-001', operator: 'Carlos' }),
      makeRecord({ palletId: 'CAR-005', operator: 'Carlos' }),
      makeRecord({ palletId: 'GAB-012', operator: 'Gabriel' }),
      makeRecord({ palletId: 'KAI-099', operator: 'Kaio' }),
    ];

    expect(generateNextPalletId('Carlos', records)).toBe('CAR-006');
    expect(generateNextPalletId('Gabriel', records)).toBe('GAB-013');
    expect(generateNextPalletId('Kaio', records)).toBe('KAI-100');
    expect(generateNextPalletId('Sidiney', records)).toBe('SID-001');
  });

  it('ignores non-matching or malformed pallet IDs and handles 4-digit numbers', () => {
    const records = [
      makeRecord({ palletId: 'CAR-ABC' }),
      makeRecord({ palletId: 'CAR-' }),
      makeRecord({ palletId: 'CAR-001-EXTRA' }),
      makeRecord({ palletId: 'CAR-999' }),
    ];

    expect(generateNextPalletId('Carlos', records)).toBe('CAR-1000');
  });
});

describe('revisionService', () => {
  it('applies a revision without mutating input and records previous/current snapshots', () => {
    const original = makeRecord({
      palletId: 'GAB-002',
      operator: 'Gabriel',
      quantity: 15,
      colorMode: 'laranja',
      colorCode: 'RAL2004',
      colorLabel: 'Laranja',
      photoId: 'photo-initial',
      createdAt: '2026-12-08T09:00:00.000Z',
      updatedAt: '2026-12-08T09:00:00.000Z',
      updatedBy: 'Gabriel',
      revisionCount: 0,
      revisionLog: [],
    });

    const nextColor: ColorSelection = {
      mode: 'cinza',
      code: 'RAL7035',
      label: 'Cinza Claro',
    };

    const revised = applyRevision(
      original,
      { quantity: 20, color: nextColor, photoId: 'photo-rev-1' },
      'Carlos',
      '2026-12-08T11:30:00.000Z'
    );

    // Input must remain untouched
    expect(original.quantity).toBe(15);
    expect(original.colorMode).toBe('laranja');
    expect(original.revisionCount).toBe(0);
    expect(original.revisionLog).toHaveLength(0);

    // Output updated accurately
    expect(revised.palletId).toBe('GAB-002');
    expect(revised.operator).toBe('Gabriel');
    expect(revised.createdAt).toBe('2026-12-08T09:00:00.000Z');
    expect(revised.quantity).toBe(20);
    expect(revised.colorMode).toBe('cinza');
    expect(revised.colorCode).toBe('RAL7035');
    expect(revised.colorLabel).toBe('Cinza Claro');
    expect(revised.photoId).toBe('photo-rev-1');
    expect(revised.updatedAt).toBe('2026-12-08T11:30:00.000Z');
    expect(revised.updatedBy).toBe('Carlos');
    expect(revised.revisionCount).toBe(1);
    expect(revised.revisionLog).toEqual([
      {
        revisedAt: '2026-12-08T11:30:00.000Z',
        revisedBy: 'Carlos',
        previous: {
          quantity: 15,
          colorMode: 'laranja',
          colorCode: 'RAL2004',
          colorLabel: 'Laranja',
          photoId: 'photo-initial',
        },
        current: {
          quantity: 20,
          colorMode: 'cinza',
          colorCode: 'RAL7035',
          colorLabel: 'Cinza Claro',
          photoId: 'photo-rev-1',
        },
      },
    ]);
  });

  it('supports multiple sequential revisions and defaults nowIso when omitted', () => {
    const initial = makeRecord({ quantity: 5, photoId: 'p0' });

    const rev1 = applyRevision(
      initial,
      {
        quantity: 8,
        color: { mode: 'informar', code: 'CUSTOM-01', label: 'Azul Especial' },
        photoId: 'p1',
      },
      'Kaio',
      '2026-12-08T12:00:00.000Z'
    );

    const rev2 = applyRevision(
      rev1,
      {
        quantity: 12,
        color: { mode: 'laranja', code: 'RAL2004', label: 'Laranja' },
        photoId: 'p2',
      },
      'Sidiney'
    );

    expect(rev1.revisionCount).toBe(1);
    expect(rev1.revisionLog).toHaveLength(1);

    expect(rev2.revisionCount).toBe(2);
    expect(rev2.updatedBy).toBe('Sidiney');
    expect(Number.isNaN(Date.parse(rev2.updatedAt))).toBe(false);
    expect(rev2.revisionLog).toHaveLength(2);
    expect(rev2.revisionLog[0].revisedBy).toBe('Kaio');
    expect(rev2.revisionLog[1]).toEqual({
      revisedAt: rev2.updatedAt,
      revisedBy: 'Sidiney',
      previous: {
        quantity: 8,
        colorMode: 'informar',
        colorCode: 'CUSTOM-01',
        colorLabel: 'Azul Especial',
        photoId: 'p1',
      },
      current: {
        quantity: 12,
        colorMode: 'laranja',
        colorCode: 'RAL2004',
        colorLabel: 'Laranja',
        photoId: 'p2',
      },
    });
  });
});

describe('storage (IndexedDB)', () => {
  it('gets, sets, and clears the active operator', async () => {
    const dbName = nextTestDbName();

    expect(await getActiveOperator(dbName)).toBeNull();

    await setActiveOperator('Gabriel', dbName);
    expect(await getActiveOperator(dbName)).toBe('Gabriel');

    await setActiveOperator('Sidiney', dbName);
    expect(await getActiveOperator(dbName)).toBe('Sidiney');

    await setActiveOperator(null, dbName);
    expect(await getActiveOperator(dbName)).toBeNull();
  });

  it('returns default catalog when empty and replaces catalog atomically on saveCatalog', async () => {
    const dbName = nextTestDbName();
    const defaults = [
      makeCatalogItem({ id: 'def-1', ref_Articulo: 'ART-DEF-1' }),
      makeCatalogItem({ id: 'def-2', ref_Articulo: 'ART-DEF-2' }),
    ];

    expect(await getCatalog(undefined, dbName)).toEqual([]);
    expect(await getCatalog(defaults, dbName)).toEqual(defaults);

    const savedFirst = [
      makeCatalogItem({ id: 'c1', ref_Articulo: 'ART-1' }),
      makeCatalogItem({ id: 'c2', ref_Articulo: 'ART-2' }),
    ];
    await saveCatalog(savedFirst, dbName);
    expect(await getCatalog(defaults, dbName)).toEqual(savedFirst);

    const savedReplacement = [makeCatalogItem({ id: 'c3', ref_Articulo: 'ART-3' })];
    await saveCatalog(savedReplacement, dbName);
    expect(await getCatalog(defaults, dbName)).toEqual(savedReplacement);
  });

  it('saves, updates, and retrieves inventory records', async () => {
    const dbName = nextTestDbName();

    expect(await getAllRecords(dbName)).toEqual([]);

    const rec1 = makeRecord({ palletId: 'CAR-001', quantity: 10 });
    const rec2 = makeRecord({ palletId: 'GAB-001', operator: 'Gabriel', quantity: 25 });
    await saveRecord(rec1, dbName);
    await saveRecord(rec2, dbName);

    const all = await getAllRecords(dbName);
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.palletId === 'CAR-001')?.quantity).toBe(10);
    expect(all.find((r) => r.palletId === 'GAB-001')?.quantity).toBe(25);

    const updatedRec1 = applyRevision(
      rec1,
      {
        quantity: 30,
        color: { mode: 'cinza', code: 'RAL7035', label: 'Cinza' },
        photoId: 'photo-updated',
      },
      'Kaio',
      '2026-12-08T14:00:00.000Z'
    );
    await saveRecord(updatedRec1, dbName);

    const afterUpdate = await getAllRecords(dbName);
    expect(afterUpdate).toHaveLength(2);
    expect(afterUpdate.find((r) => r.palletId === 'CAR-001')).toEqual(updatedRec1);
  });

  it('saves, retrieves, and lists all photo Blobs', async () => {
    const dbName = nextTestDbName();

    expect(await getPhoto('missing', dbName)).toBeUndefined();
    expect(await getAllPhotos(dbName)).toEqual(new Map());

    const blob1 = new Blob(['image-bytes-1'], { type: 'image/jpeg' });
    const blob2 = new Blob(['image-bytes-2-longer'], { type: 'image/png' });

    await savePhoto('photo-1', blob1, dbName);
    await savePhoto('photo-2', blob2, dbName);

    const fetched1 = await getPhoto('photo-1', dbName);
    expect(fetched1).toBeInstanceOf(Blob);
    expect(fetched1?.size).toBe(blob1.size);
    expect(fetched1?.type).toBe('image/jpeg');
    expect(await fetched1?.text()).toBe('image-bytes-1');

    const replacementBlob1 = new Blob(['replaced-bytes'], { type: 'image/webp' });
    await savePhoto('photo-1', replacementBlob1, dbName);
    const refetched1 = await getPhoto('photo-1', dbName);
    expect(await refetched1?.text()).toBe('replaced-bytes');
    expect(refetched1?.type).toBe('image/webp');

    const allPhotos = await getAllPhotos(dbName);
    expect(allPhotos.size).toBe(2);
    expect(allPhotos.get('photo-1')?.size).toBe(replacementBlob1.size);
    expect(allPhotos.get('photo-2')?.size).toBe(blob2.size);
  });
});
