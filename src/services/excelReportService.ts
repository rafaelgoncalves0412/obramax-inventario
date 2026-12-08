import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type { InventoryRecord, RevisionLogEntry } from '../types/inventory';

export interface ConsolidatedRow {
  ref_Articulo: string;
  colorCode: string;
  colorLabel: string;
  ref_Descripcion: string;
  totalQuantity: number;
  palletCount: number;
  palletIds: string[];
}

export interface ReportLogos {
  hmy?: Uint8Array | ArrayBuffer;
  obramax?: Uint8Array | ArrayBuffer;
}

const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const REPORT_TITLE = 'Relatório de Inventário Obramax — HMY';
const REPORT_XLSX_FILENAME = 'Relatorio_Inventario_Obramax.xlsx';
const HEADER_FILL_COLOR = 'FF1E3A5F';
const HEADER_TEXT_COLOR = 'FFFFFFFF';
const BANNER_FILL_COLOR = 'FFF1F5F9';

const DETAILED_HEADERS = [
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

const CONSOLIDATED_HEADERS = [
  'Código (ref_Articulo)',
  'Cor',
  'Cód. Cor',
  'Descrição (ref_Descripcion)',
  'Quantidade Total',
  'Qtd. Paletes',
  'Paletes Relacionados',
];

const REVISION_HEADERS = [
  'Nº Palete/Volume',
  'Revisado Por',
  'Data/Hora',
  'Qtd. Anterior',
  'Qtd. Nova',
  'Cor Anterior',
  'Cor Nova',
  'Foto Alterada',
];

function toUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function bytesToBase64DataUrl(
  bytes: Uint8Array,
  extension: 'png' | 'jpeg',
): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  const mime = extension === 'png' ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${btoa(binary)}`;
}

function styleTableHeaderRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 24;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.font = { bold: true, color: { argb: HEADER_TEXT_COLOR }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: HEADER_FILL_COLOR },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  }
}

function applyColumnWidths(sheet: ExcelJS.Worksheet, widths: number[]): void {
  widths.forEach((width, idx) => {
    sheet.getColumn(idx + 1).width = width;
  });
}

function addLogoIfPresent(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  logoBytes: Uint8Array | ArrayBuffer | undefined,
  extension: 'png' | 'jpeg',
  col: number,
): void {
  if (!logoBytes) {
    return;
  }

  const base64 = bytesToBase64DataUrl(toUint8Array(logoBytes), extension);
  const imageId = workbook.addImage({ base64, extension });
  sheet.addImage(imageId, {
    tl: { col, row: 0 },
    ext: { width: 135, height: 48 },
  });
}

function buildDetailedWorksheet(
  workbook: ExcelJS.Workbook,
  records: InventoryRecord[],
  sortedRecords: InventoryRecord[],
  emissionTimestamp: string,
  logos?: ReportLogos,
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet('Levantamento Detalhado');
  const totalQuantity = records.reduce((sum, rec) => sum + rec.quantity, 0);

  for (let rowIdx = 1; rowIdx <= 3; rowIdx++) {
    const row = sheet.getRow(rowIdx);
    row.height = 20;
    for (let col = 1; col <= DETAILED_HEADERS.length; col++) {
      row.getCell(col).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: BANNER_FILL_COLOR },
      };
    }
  }

  addLogoIfPresent(workbook, sheet, logos?.hmy, 'png', 0);
  addLogoIfPresent(workbook, sheet, logos?.obramax, 'jpeg', 15);

  const titleCell = sheet.getCell('C1');
  titleCell.value = REPORT_TITLE;
  titleCell.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };

  const emissionCell = sheet.getCell('C2');
  emissionCell.value = `Emissão: ${emissionTimestamp}`;
  emissionCell.font = { size: 10, color: { argb: 'FF475569' } };

  sheet.getCell('C3').value = 'Total de Volumes/Paletes:';
  sheet.getCell('C3').font = { bold: true, size: 10 };
  sheet.getCell('D3').value = records.length;
  sheet.getCell('D3').font = { bold: true, size: 10 };

  sheet.getCell('F3').value = 'Quantidade Total:';
  sheet.getCell('F3').font = { bold: true, size: 10 };
  sheet.getCell('G3').value = totalQuantity;
  sheet.getCell('G3').font = { bold: true, size: 10 };

  const headerRow = sheet.getRow(5);
  headerRow.values = DETAILED_HEADERS;
  styleTableHeaderRow(headerRow, DETAILED_HEADERS.length);

  applyColumnWidths(sheet, [
    16, 14, 18, 14, 12, 34, 18, 12, 14, 12, 14, 12, 12, 10, 14, 24, 18, 16,
  ]);

  for (const record of sortedRecords) {
    const row = sheet.addRow([
      record.palletId,
      record.operator,
      record.ref_Articulo,
      record.colorLabel,
      record.colorCode,
      record.ref_Descripcion,
      record.Familia,
      record.Largura,
      record.Profundidade,
      record.Altura,
      record.Tipo,
      record.Posicao,
      record.quantity,
      record.revisionCount > 0 ? 'Sim' : 'Não',
      record.revisionCount,
      record.updatedAt,
      `${record.palletId}.jpg`,
      '',
    ]);
    row.height = 75;
    row.alignment = { vertical: 'middle' };
  }

  return sheet;
}

function buildConsolidatedWorksheet(
  workbook: ExcelJS.Workbook,
  records: InventoryRecord[],
  emissionTimestamp: string,
): void {
  const sheet = workbook.addWorksheet('Consolidado por Material');
  const consolidated = buildConsolidatedRows(records);
  const totalQuantity = consolidated.reduce((sum, r) => sum + r.totalQuantity, 0);

  sheet.getCell('A1').value = `${REPORT_TITLE} — Consolidado por Material`;
  sheet.getCell('A1').font = { bold: true, size: 13 };
  sheet.getCell('A2').value =
    `Emissão: ${emissionTimestamp} | Materiais: ${consolidated.length} | Quantidade Total: ${totalQuantity}`;
  sheet.getCell('A2').font = { size: 10, color: { argb: 'FF475569' } };

  const headerRow = sheet.getRow(4);
  headerRow.values = CONSOLIDATED_HEADERS;
  styleTableHeaderRow(headerRow, CONSOLIDATED_HEADERS.length);

  applyColumnWidths(sheet, [20, 14, 12, 38, 16, 14, 40]);

  for (const item of consolidated) {
    const row = sheet.addRow([
      item.ref_Articulo,
      item.colorLabel,
      item.colorCode,
      item.ref_Descripcion,
      item.totalQuantity,
      item.palletCount,
      item.palletIds.join(', '),
    ]);
    row.alignment = { vertical: 'middle', wrapText: true };
  }
}

function buildRevisionLogWorksheet(
  workbook: ExcelJS.Workbook,
  records: InventoryRecord[],
  emissionTimestamp: string,
): void {
  const sheet = workbook.addWorksheet('Log de Revisões');

  const flattened: Array<{ palletId: string; entry: RevisionLogEntry }> = [];
  for (const record of records) {
    for (const entry of record.revisionLog ?? []) {
      flattened.push({ palletId: record.palletId, entry });
    }
  }

  flattened.sort((a, b) =>
    a.entry.revisedAt.localeCompare(b.entry.revisedAt),
  );

  sheet.getCell('A1').value = `${REPORT_TITLE} — Log de Revisões`;
  sheet.getCell('A1').font = { bold: true, size: 13 };
  sheet.getCell('A2').value =
    `Emissão: ${emissionTimestamp} | Total de Revisões: ${flattened.length}`;
  sheet.getCell('A2').font = { size: 10, color: { argb: 'FF475569' } };

  const headerRow = sheet.getRow(4);
  headerRow.values = REVISION_HEADERS;
  styleTableHeaderRow(headerRow, REVISION_HEADERS.length);

  applyColumnWidths(sheet, [18, 16, 26, 14, 14, 16, 16, 14]);

  for (const { palletId, entry } of flattened) {
    const photoChanged =
      entry.previous.photoId !== entry.current.photoId ? 'Sim' : 'Não';
    const row = sheet.addRow([
      palletId,
      entry.revisedBy,
      entry.revisedAt,
      entry.previous.quantity,
      entry.current.quantity,
      entry.previous.colorLabel,
      entry.current.colorLabel,
      photoChanged,
    ]);
    row.alignment = { vertical: 'middle' };
  }
}

/**
 * Groups inventory records by material/color key, summing quantities and sorting pallet IDs.
 */
export function buildConsolidatedRows(
  records: InventoryRecord[],
): ConsolidatedRow[] {
  const groups = new Map<string, ConsolidatedRow>();

  for (const record of records) {
    const key = `${record.ref_Articulo}::${record.colorCode}::${record.colorLabel}::${record.ref_Descripcion}`;
    const existing = groups.get(key);

    if (existing) {
      existing.totalQuantity += record.quantity;
      existing.palletCount += 1;
      existing.palletIds.push(record.palletId);
    } else {
      groups.set(key, {
        ref_Articulo: record.ref_Articulo,
        colorCode: record.colorCode,
        colorLabel: record.colorLabel,
        ref_Descripcion: record.ref_Descripcion,
        totalQuantity: record.quantity,
        palletCount: 1,
        palletIds: [record.palletId],
      });
    }
  }

  return Array.from(groups.values())
    .map((row) => ({
      ...row,
      palletIds: [...row.palletIds].sort((a, b) => a.localeCompare(b)),
    }))
    .sort(
      (a, b) =>
        a.ref_Articulo.localeCompare(b.ref_Articulo) ||
        a.colorCode.localeCompare(b.colorCode) ||
        a.colorLabel.localeCompare(b.colorLabel) ||
        a.ref_Descripcion.localeCompare(b.ref_Descripcion),
    );
}

/**
 * Generates an `.xlsx` workbook Blob containing detailed records with embedded photos and logos,
 * consolidated material totals, and chronological revision history.
 */
export async function generateExcelReport(
  records: InventoryRecord[],
  photos: Map<string, Blob>,
  logos?: ReportLogos,
): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Obramax Inventário — HMY';
  workbook.created = new Date();

  const emissionTimestamp = new Date().toISOString();
  const sortedRecords = [...records].sort((a, b) =>
    a.palletId.localeCompare(b.palletId),
  );

  const detailedSheet = buildDetailedWorksheet(
    workbook,
    records,
    sortedRecords,
    emissionTimestamp,
    logos,
  );

  for (let i = 0; i < sortedRecords.length; i++) {
    const record = sortedRecords[i];
    const photoBlob = photos.get(record.photoId);
    if (!photoBlob) {
      continue;
    }

    const bytes = new Uint8Array(await photoBlob.arrayBuffer());
    const base64 = bytesToBase64DataUrl(bytes, 'jpeg');
    const imageId = workbook.addImage({ base64, extension: 'jpeg' });
    const rowZeroIndex = 5 + i; // Row 6 is 0-indexed row 5
    detailedSheet.addImage(imageId, {
      tl: { col: 17, row: rowZeroIndex },
      ext: { width: 90, height: 68 },
    });
  }

  buildConsolidatedWorksheet(workbook, records, emissionTimestamp);
  buildRevisionLogWorksheet(workbook, records, emissionTimestamp);

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: XLSX_MIME_TYPE });
}

/**
 * Generates a `.zip` bundle containing `Relatorio_Inventario_Obramax.xlsx` and `fotos/<palletId>.jpg`.
 */
export async function generateFullReportZip(
  records: InventoryRecord[],
  photos: Map<string, Blob>,
  logos?: ReportLogos,
): Promise<Blob> {
  const zip = new JSZip();
  const xlsxBlob = await generateExcelReport(records, photos, logos);

  zip.file(REPORT_XLSX_FILENAME, await xlsxBlob.arrayBuffer());

  for (const record of records) {
    const photoBlob = photos.get(record.photoId);
    if (photoBlob) {
      zip.file(`fotos/${record.palletId}.jpg`, await photoBlob.arrayBuffer());
    }
  }

  const uint8 = await zip.generateAsync({ type: 'uint8array' });
  return new Blob([uint8], { type: 'application/zip' });
}
