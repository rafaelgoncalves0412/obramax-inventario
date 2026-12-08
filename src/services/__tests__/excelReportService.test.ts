// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { InventoryRecord } from '../../types/inventory';
import {
  buildConsolidatedRows,
  generateExcelReport,
  generateFullReportZip,
} from '../excelReportService';

// Minimal valid 1x1 JPEG bytes
const TINY_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
  0x00, 0x03, 0x02, 0x02, 0x03, 0x02, 0x02, 0x03, 0x03, 0x03, 0x03, 0x04,
  0x03, 0x03, 0x04, 0x05, 0x08, 0x05, 0x05, 0x04, 0x04, 0x05, 0x0a, 0x07,
  0x07, 0x06, 0x08, 0x0c, 0x0a, 0x0c, 0x0c, 0x0b, 0x0a, 0x0b, 0x0b, 0x0d,
  0x0e, 0x12, 0x10, 0x0d, 0x0e, 0x11, 0x0e, 0x0b, 0x0b, 0x10, 0x16, 0x10,
  0x11, 0x13, 0x14, 0x15, 0x15, 0x15, 0x0c, 0x0f, 0x17, 0x18, 0x16, 0x14,
  0x18, 0x12, 0x14, 0x15, 0x14, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x09, 0xff, 0xc4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  0xd2, 0xcf, 0x20, 0xff, 0xd9,
]);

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
    photoId: 'photo-car-001',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    updatedBy: 'Carlos',
    revisionCount: 0,
    revisionLog: [],
    ...overrides,
  };
}

function getRowTextValues(row: ExcelJS.Row, colCount: number): unknown[] {
  const values: unknown[] = [];
  for (let i = 1; i <= colCount; i++) {
    values.push(row.getCell(i).value);
  }
  return values;
}

describe('excelReportService', () => {
  describe('buildConsolidatedRows', () => {
    it('returns empty array for empty input', () => {
      expect(buildConsolidatedRows([])).toEqual([]);
    });

    it('groups records by article, colorCode, colorLabel, and description, sums quantities and sorts palletIds', () => {
      const records: InventoryRecord[] = [
        makeRecord({
          palletId: 'GAB-002',
          operator: 'Gabriel',
          ref_Articulo: 'ART-100',
          colorCode: 'LAR',
          colorLabel: 'Laranja',
          ref_Descripcion: 'Longarina 2000',
          quantity: 12,
        }),
        makeRecord({
          palletId: 'CAR-001',
          operator: 'Carlos',
          ref_Articulo: 'ART-100',
          colorCode: 'LAR',
          colorLabel: 'Laranja',
          ref_Descripcion: 'Longarina 2000',
          quantity: 8,
        }),
        makeRecord({
          palletId: 'KAI-001',
          operator: 'Kaio',
          ref_Articulo: 'ART-100',
          colorCode: 'CIN',
          colorLabel: 'Cinza',
          ref_Descripcion: 'Longarina 2000',
          quantity: 5,
        }),
        makeRecord({
          palletId: 'SID-001',
          operator: 'Sidiney',
          ref_Articulo: 'ART-200',
          colorCode: 'LAR',
          colorLabel: 'Laranja',
          ref_Descripcion: 'Montante 3000',
          quantity: 4,
        }),
      ];

      const consolidated = buildConsolidatedRows(records);

      expect(consolidated).toHaveLength(3);

      const art100Lar = consolidated.find(
        (r) => r.ref_Articulo === 'ART-100' && r.colorCode === 'LAR',
      );
      expect(art100Lar).toEqual({
        ref_Articulo: 'ART-100',
        colorCode: 'LAR',
        colorLabel: 'Laranja',
        ref_Descripcion: 'Longarina 2000',
        totalQuantity: 20,
        palletCount: 2,
        palletIds: ['CAR-001', 'GAB-002'],
      });

      const art100Cin = consolidated.find(
        (r) => r.ref_Articulo === 'ART-100' && r.colorCode === 'CIN',
      );
      expect(art100Cin).toEqual({
        ref_Articulo: 'ART-100',
        colorCode: 'CIN',
        colorLabel: 'Cinza',
        ref_Descripcion: 'Longarina 2000',
        totalQuantity: 5,
        palletCount: 1,
        palletIds: ['KAI-001'],
      });

      const art200 = consolidated.find((r) => r.ref_Articulo === 'ART-200');
      expect(art200).toEqual({
        ref_Articulo: 'ART-200',
        colorCode: 'LAR',
        colorLabel: 'Laranja',
        ref_Descripcion: 'Montante 3000',
        totalQuantity: 4,
        palletCount: 1,
        palletIds: ['SID-001'],
      });
    });
  });

  describe('generateExcelReport', () => {
    it('generates a valid xlsx with 3 sheets, header banner, logos, sorted pallet rows, embedded photos, consolidated rows, and chronological revision log', async () => {
      const hmyLogoBytes = fs.readFileSync(
        path.resolve(__dirname, '../../../public/logos/hmy-logo.png'),
      );
      const obramaxLogoBytes = fs.readFileSync(
        path.resolve(__dirname, '../../../public/logos/obramax-logo.jpg'),
      );

      const recordB = makeRecord({
        palletId: 'GAB-002',
        operator: 'Gabriel',
        ref_Articulo: 'ART-100',
        ref_Descripcion: 'Longarina 2000',
        Familia: 'PORTA-PALETE',
        Largura: '2000',
        Profundidade: '100',
        Altura: '120',
        Tipo: 'VIGA',
        Posicao: 'B2',
        colorMode: 'laranja',
        colorCode: 'LAR',
        colorLabel: 'Laranja',
        quantity: 15,
        photoId: 'photo-gab-002',
        createdAt: '2026-12-08T09:00:00.000Z',
        updatedAt: '2026-12-08T11:30:00.000Z',
        updatedBy: 'Kaio',
        revisionCount: 1,
        revisionLog: [
          {
            revisedAt: '2026-12-08T11:30:00.000Z',
            revisedBy: 'Kaio',
            previous: {
              quantity: 12,
              colorMode: 'cinza',
              colorCode: 'CIN',
              colorLabel: 'Cinza',
              photoId: 'photo-gab-old',
            },
            current: {
              quantity: 15,
              colorMode: 'laranja',
              colorCode: 'LAR',
              colorLabel: 'Laranja',
              photoId: 'photo-gab-002',
            },
          },
        ],
      });

      const recordA = makeRecord({
        palletId: 'CAR-001',
        operator: 'Carlos',
        ref_Articulo: 'ART-100',
        ref_Descripcion: 'Longarina 2000',
        Familia: 'PORTA-PALETE',
        Largura: '2000',
        Profundidade: '100',
        Altura: '120',
        Tipo: 'VIGA',
        Posicao: 'A1',
        colorMode: 'laranja',
        colorCode: 'LAR',
        colorLabel: 'Laranja',
        quantity: 10,
        photoId: 'photo-car-001',
        createdAt: '2026-12-08T08:00:00.000Z',
        updatedAt: '2026-12-08T10:15:00.000Z',
        updatedBy: 'Sidiney',
        revisionCount: 1,
        revisionLog: [
          {
            revisedAt: '2026-12-08T10:15:00.000Z',
            revisedBy: 'Sidiney',
            previous: {
              quantity: 9,
              colorMode: 'laranja',
              colorCode: 'LAR',
              colorLabel: 'Laranja',
              photoId: 'photo-car-001',
            },
            current: {
              quantity: 10,
              colorMode: 'laranja',
              colorCode: 'LAR',
              colorLabel: 'Laranja',
              photoId: 'photo-car-001',
            },
          },
        ],
      });

      const recordC = makeRecord({
        palletId: 'KAI-003',
        operator: 'Kaio',
        ref_Articulo: 'ART-200',
        ref_Descripcion: 'Montante 3000',
        colorMode: 'cinza',
        colorCode: 'CIN',
        colorLabel: 'Cinza',
        quantity: 7,
        photoId: 'photo-missing',
        revisionCount: 0,
        revisionLog: [],
      });

      const photos = new Map<string, Blob>([
        ['photo-car-001', new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' })],
        ['photo-gab-002', new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' })],
      ]);

      // Pass unsorted records to verify sorting by palletId
      const blob = await generateExcelReport([recordB, recordC, recordA], photos, {
        hmy: hmyLogoBytes,
        obramax: obramaxLogoBytes,
      });

      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await blob.arrayBuffer());

      expect(workbook.worksheets.map((ws) => ws.name)).toEqual([
        'Levantamento Detalhado',
        'Consolidado por Material',
        'Log de Revisões',
      ]);

      // 1. Levantamento Detalhado
      const detailedSheet = workbook.getWorksheet('Levantamento Detalhado')!;
      const bannerText = [1, 2, 3]
        .flatMap((rowIdx) =>
          getRowTextValues(detailedSheet.getRow(rowIdx), 18).map((v) =>
            String(v ?? ''),
          ),
        )
        .join(' | ');
      expect(bannerText).toContain('Relatório de Inventário Obramax — HMY');
      expect(bannerText).toContain('Total de Volumes/Paletes');
      expect(bannerText).toContain('3');
      expect(bannerText).toContain('Quantidade Total');
      expect(bannerText).toContain('32');

      const expectedDetailedHeaders = [
        'Nº Palete/Volume',
        'Operador',
        'Código (ref_Articulo)',
        'Cor',
        'Cód. Cor',
        'Descrição (ref_Descripcion)',
        'Família',
        'Largura',
        'Profundidade',
        'Altura',
        'Tipo',
        'Posição',
        'Quantidade',
        'Revisado',
        'Qtd. Revisões',
        'Data/Hora',
        'Arquivo Foto',
        'Foto',
      ];
      expect(getRowTextValues(detailedSheet.getRow(5), 18)).toEqual(
        expectedDetailedHeaders,
      );

      // Row 6 -> CAR-001 (sorted first)
      const row6 = detailedSheet.getRow(6);
      expect(getRowTextValues(row6, 17)).toEqual([
        'CAR-001',
        'Carlos',
        'ART-100',
        'Laranja',
        'LAR',
        'Longarina 2000',
        'PORTA-PALETE',
        '2000',
        '100',
        '120',
        'VIGA',
        'A1',
        10,
        'Sim',
        1,
        '2026-12-08T10:15:00.000Z',
        'CAR-001.jpg',
      ]);
      expect(row6.height).toBe(75);

      // Row 7 -> GAB-002
      const row7 = detailedSheet.getRow(7);
      expect(row7.getCell(1).value).toBe('GAB-002');
      expect(row7.getCell(13).value).toBe(15);
      expect(row7.getCell(14).value).toBe('Sim');
      expect(row7.getCell(17).value).toBe('GAB-002.jpg');
      expect(row7.height).toBe(75);

      // Row 8 -> KAI-003 (no revision, missing photo)
      const row8 = detailedSheet.getRow(8);
      expect(row8.getCell(1).value).toBe('KAI-003');
      expect(row8.getCell(13).value).toBe(7);
      expect(row8.getCell(14).value).toBe('Não');
      expect(row8.getCell(15).value).toBe(0);
      expect(row8.getCell(17).value).toBe('KAI-003.jpg');

      // Images: 2 logos + 2 pallet photos = 4 images on detailedSheet
      const images = detailedSheet.getImages();
      expect(images.length).toBe(4);

      const fotoImages = images.filter(
        (img) => Math.floor(img.range.tl.col) === 17,
      );
      expect(fotoImages).toHaveLength(2);
      expect(fotoImages.map((img) => Math.floor(img.range.tl.row))).toEqual([
        5, 6,
      ]);

      // 2. Consolidado por Material
      const consolidatedSheet = workbook.getWorksheet(
        'Consolidado por Material',
      )!;
      const expectedConsolidatedHeaders = [
        'Código (ref_Articulo)',
        'Cor',
        'Cód. Cor',
        'Descrição (ref_Descripcion)',
        'Quantidade Total',
        'Qtd. Paletes',
        'Paletes Relacionados',
      ];
      // Find header row in consolidated sheet (row 5 or 4)
      const consolidatedHeaderRowIdx = [3, 4, 5].find(
        (idx) =>
          consolidatedSheet.getRow(idx).getCell(1).value ===
          'Código (ref_Articulo)',
      );
      expect(consolidatedHeaderRowIdx).toBeDefined();
      expect(
        getRowTextValues(
          consolidatedSheet.getRow(consolidatedHeaderRowIdx!),
          7,
        ),
      ).toEqual(expectedConsolidatedHeaders);

      const firstConsRow = consolidatedSheet.getRow(
        consolidatedHeaderRowIdx! + 1,
      );
      const secondConsRow = consolidatedSheet.getRow(
        consolidatedHeaderRowIdx! + 2,
      );
      const consRowsData = [
        getRowTextValues(firstConsRow, 7),
        getRowTextValues(secondConsRow, 7),
      ];
      expect(consRowsData).toContainEqual([
        'ART-100',
        'Laranja',
        'LAR',
        'Longarina 2000',
        25,
        2,
        'CAR-001, GAB-002',
      ]);
      expect(consRowsData).toContainEqual([
        'ART-200',
        'Cinza',
        'CIN',
        'Montante 3000',
        7,
        1,
        'KAI-003',
      ]);

      // 3. Log de Revisões
      const revisionSheet = workbook.getWorksheet('Log de Revisões')!;
      const expectedRevisionHeaders = [
        'Nº Palete/Volume',
        'Revisado Por',
        'Data/Hora',
        'Qtd. Anterior',
        'Qtd. Nova',
        'Cor Anterior',
        'Cor Nova',
        'Foto Alterada',
      ];
      const revisionHeaderRowIdx = [3, 4, 5].find(
        (idx) =>
          revisionSheet.getRow(idx).getCell(1).value === 'Nº Palete/Volume',
      );
      expect(revisionHeaderRowIdx).toBeDefined();
      expect(
        getRowTextValues(revisionSheet.getRow(revisionHeaderRowIdx!), 8),
      ).toEqual(expectedRevisionHeaders);

      // Chronological: CAR-001 (10:15) before GAB-002 (11:30)
      expect(
        getRowTextValues(
          revisionSheet.getRow(revisionHeaderRowIdx! + 1),
          8,
        ),
      ).toEqual([
        'CAR-001',
        'Sidiney',
        '2026-12-08T10:15:00.000Z',
        9,
        10,
        'Laranja',
        'Laranja',
        'Não',
      ]);

      expect(
        getRowTextValues(
          revisionSheet.getRow(revisionHeaderRowIdx! + 2),
          8,
        ),
      ).toEqual([
        'GAB-002',
        'Kaio',
        '2026-12-08T11:30:00.000Z',
        12,
        15,
        'Cinza',
        'Laranja',
        'Sim',
      ]);
    });

    it('works without logos and without photos', async () => {
      const record = makeRecord({ palletId: 'CAR-001', photoId: 'missing' });
      const blob = await generateExcelReport([record], new Map());

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await blob.arrayBuffer());

      const detailedSheet = workbook.getWorksheet('Levantamento Detalhado')!;
      expect(detailedSheet.getImages()).toHaveLength(0);
      expect(detailedSheet.getRow(6).getCell(1).value).toBe('CAR-001');
    });
  });

  describe('generateFullReportZip', () => {
    it('creates a zip containing Relatorio_Inventario_Obramax.xlsx and fotos/<palletId>.jpg for available photos', async () => {
      const record1 = makeRecord({
        palletId: 'CAR-001',
        photoId: 'photo-car-001',
      });
      const record2 = makeRecord({
        palletId: 'GAB-002',
        operator: 'Gabriel',
        photoId: 'photo-missing',
      });

      const photos = new Map<string, Blob>([
        ['photo-car-001', new Blob([TINY_JPEG_BYTES], { type: 'image/jpeg' })],
      ]);

      const zipBlob = await generateFullReportZip([record1, record2], photos);
      expect(zipBlob).toBeInstanceOf(Blob);

      const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
      const xlsxEntry = zip.file('Relatorio_Inventario_Obramax.xlsx');
      expect(xlsxEntry).not.toBeNull();

      // Verify the embedded xlsx is valid
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await xlsxEntry!.async('arraybuffer'));
      expect(workbook.worksheets).toHaveLength(3);

      const photoEntry = zip.file('fotos/CAR-001.jpg');
      expect(photoEntry).not.toBeNull();
      const extractedPhotoBytes = new Uint8Array(
        await photoEntry!.async('arraybuffer'),
      );
      expect(extractedPhotoBytes).toEqual(TINY_JPEG_BYTES);

      expect(zip.file('fotos/GAB-002.jpg')).toBeNull();
    });
  });
});
