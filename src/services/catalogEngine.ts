import ExcelJS from 'exceljs';
import type { CatalogFilter, CatalogItem, ColorSelection } from '../types/inventory';

type AttributeKey = keyof Omit<CatalogFilter, 'Familia'>;
type CatalogColumnKey = keyof Omit<CatalogItem, 'id'>;

const FILTER_KEYS: Array<keyof CatalogFilter> = [
  'Familia',
  'Largura',
  'Profundidade',
  'Altura',
  'Tipo',
  'Posicao',
];

const ATTR_KEYS: AttributeKey[] = [
  'Largura',
  'Profundidade',
  'Altura',
  'Tipo',
  'Posicao',
];

const REQUIRED_COLUMNS: Array<{ key: CatalogColumnKey; label: string; aliases: string[] }> = [
  { key: 'ref_Articulo', label: 'ref_Articulo', aliases: ['ref_articulo'] },
  { key: 'col_Color', label: 'col_Color', aliases: ['col_color'] },
  { key: 'ref_Descripcion', label: 'ref_Descripcion', aliases: ['ref_descripcion'] },
  { key: 'Familia', label: 'Familia', aliases: ['familia'] },
  { key: 'Largura', label: 'Largura', aliases: ['largura'] },
  { key: 'Profundidade', label: 'Profundidade', aliases: ['profundidade'] },
  { key: 'Altura', label: 'Altura', aliases: ['altura'] },
  { key: 'Tipo', label: 'Tipo', aliases: ['tipo'] },
  { key: 'Posicao', label: 'Posição', aliases: ['posição', 'posicao'] },
];

const HEADER_ALIAS_TO_KEY = new Map<string, CatalogColumnKey>(
  REQUIRED_COLUMNS.flatMap((col) =>
    col.aliases.map((alias) => [alias, col.key] as const),
  ),
);

function compareOptionValues(a: string, b: string): number {
  if (a === 'NA' && b !== 'NA') return 1;
  if (b === 'NA' && a !== 'NA') return -1;
  const baseCmp = a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
  if (baseCmp !== 0) return baseCmp;
  return a.localeCompare(b, 'pt-BR', { numeric: true });
}

function extractCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('');
    }
    if ('result' in value) {
      return extractCellText(value.result as ExcelJS.CellValue);
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text;
    }
  }
  return String(value);
}

/**
 * Normalizes a catalog attribute value: trims whitespace and maps empty, null,
 * undefined, or case-insensitive "NA" to `"NA"`.
 */
export function normalizeAttr(value: unknown): string {
  if (value === null || value === undefined) return 'NA';
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.toUpperCase() === 'NA') return 'NA';
  return trimmed;
}

/**
 * Returns a unique, deterministically sorted list of non-empty `Familia` values.
 */
export function getFamilies(catalog: CatalogItem[]): string[] {
  const families = new Set<string>();
  for (const item of catalog) {
    const family = item.Familia.trim();
    if (family) {
      families.add(family);
    }
  }
  return Array.from(families).sort(compareOptionValues);
}

/**
 * Filters the catalog by all provided non-empty fields in `filter` and returns
 * unique sorted option lists for each attribute dropdown (with `"NA"` placed last).
 */
export function getAvailableOptions(
  catalog: CatalogItem[],
  filter: Partial<CatalogFilter>,
): Record<AttributeKey, string[]> {
  const activeEntries = FILTER_KEYS.flatMap((key) => {
    const raw = filter[key];
    const trimmed = raw?.trim();
    return trimmed ? ([[key, trimmed]] as const) : [];
  });

  const filtered =
    activeEntries.length === 0
      ? catalog
      : catalog.filter((item) =>
          activeEntries.every(([key, target]) => item[key].trim() === target),
        );

  const sets: Record<AttributeKey, Set<string>> = {
    Largura: new Set(),
    Profundidade: new Set(),
    Altura: new Set(),
    Tipo: new Set(),
    Posicao: new Set(),
  };

  for (const item of filtered) {
    for (const key of ATTR_KEYS) {
      sets[key].add(normalizeAttr(item[key]));
    }
  }

  return {
    Largura: Array.from(sets.Largura).sort(compareOptionValues),
    Profundidade: Array.from(sets.Profundidade).sort(compareOptionValues),
    Altura: Array.from(sets.Altura).sort(compareOptionValues),
    Tipo: Array.from(sets.Tipo).sort(compareOptionValues),
    Posicao: Array.from(sets.Posicao).sort(compareOptionValues),
  };
}

/**
 * Maps a raw catalog `col_Color` code to a structured `ColorSelection` with a friendly label.
 */
export function resolveCatalogColorOption(rawColor: string): ColorSelection {
  const code = rawColor.trim();
  if (code === '0009') {
    return { mode: 'laranja', code: '0009', label: 'Laranja' };
  }
  if (code === '0017') {
    return { mode: 'cinza', code: '0017', label: 'Cinza' };
  }
  if (code === '0153') {
    return { mode: 'galvanizado', code: '0153', label: 'Galvanizado' };
  }
  if (code === '0') {
    return { mode: 'sem_pintura', code: '0', label: 'Sem Pintura' };
  }
  return { mode: 'catalogo', code, label: code };
}

const COLOR_SORT_ORDER: Record<string, number> = {
  '0009': 1,
  '0017': 2,
  '0153': 3,
  '0': 4,
};

/**
 * Returns the unique, sorted list of catalog colors actually available for the current filter.
 */
export function getAvailableColors(
  catalog: CatalogItem[],
  filter: Partial<CatalogFilter>,
  options?: { isMountedCesto?: boolean },
): ColorSelection[] {
  const matchingItems = options?.isMountedCesto
    ? catalog.filter((item) => {
        if (item.Familia.trim() !== 'Cesto Chapa') return false;
        if (filter.Tipo?.trim() && item.Tipo.trim() !== filter.Tipo.trim()) return false;
        if (filter.Profundidade?.trim() && item.Profundidade.trim() !== filter.Profundidade.trim()) {
          return false;
        }
        if (filter.Altura?.trim() && item.Altura.trim() !== filter.Altura.trim()) return false;
        if (filter.Largura?.trim()) {
          const larg = item.Largura.trim();
          if (larg !== filter.Largura.trim() && larg !== 'NA') return false;
        }
        return true;
      })
    : (() => {
        const activeEntries = FILTER_KEYS.flatMap((key) => {
          const trimmed = filter[key]?.trim();
          return trimmed ? ([[key, trimmed]] as const) : [];
        });
        if (activeEntries.length === 0) return catalog;
        return catalog.filter((item) =>
          activeEntries.every(([key, target]) => item[key].trim() === target),
        );
      })();

  const seen = new Set<string>();
  const colors: ColorSelection[] = [];
  for (const item of matchingItems) {
    const code = item.col_Color.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    colors.push(resolveCatalogColorOption(code));
  }

  return colors.sort((a, b) => {
    const orderA = COLOR_SORT_ORDER[a.code] ?? 99;
    const orderB = COLOR_SORT_ORDER[b.code] ?? 99;
    if (orderA !== orderB) return orderA - orderB;
    return compareOptionValues(a.code, b.code);
  });
}

/**
 * Performs the PROCV-equivalent lookup across all 6 `CatalogFilter` fields and
 * matches `col_Color` against `color.code` (trimmed, case-insensitive).
 * In `informar` mode, falls back to attribute matches when the custom color is absent.
 */
export function lookupCatalogItems(
  catalog: CatalogItem[],
  filter: CatalogFilter,
  color: ColorSelection,
): { matches: CatalogItem[]; exactColorMatch: boolean } {
  const attrMatches = catalog.filter((item) =>
    FILTER_KEYS.every((key) => item[key].trim() === filter[key].trim()),
  );

  if (attrMatches.length === 0) {
    return { matches: [], exactColorMatch: false };
  }

  const targetColor = color.code.trim().toLowerCase();
  const colorMatches = targetColor
    ? attrMatches.filter((item) => item.col_Color.trim().toLowerCase() === targetColor)
    : [];

  if (colorMatches.length > 0) {
    return { matches: colorMatches, exactColorMatch: true };
  }

  if (color.mode === 'informar') {
    return { matches: attrMatches, exactColorMatch: false };
  }

  return { matches: [], exactColorMatch: false };
}

export interface MountedCestoLookupResult {
  bases: CatalogItem[];
  lefts: CatalogItem[];
  rights: CatalogItem[];
}

/**
 * Finds the 3 components (Base, Lateral Esquerda, Lateral Direita) of a mounted Cesto Chapa.
 * Lateral components match Tipo, Profundidade, Altura (their catalog Largura is "NA").
 */
export function lookupMountedCestoChapa(
  catalog: CatalogItem[],
  dims: Pick<CatalogFilter, 'Tipo' | 'Largura' | 'Profundidade' | 'Altura'>,
  color: ColorSelection,
): MountedCestoLookupResult {
  const baseLookup = lookupCatalogItems(
    catalog,
    {
      Familia: 'Cesto Chapa',
      Tipo: dims.Tipo,
      Posicao: 'Base',
      Largura: dims.Largura,
      Profundidade: dims.Profundidade,
      Altura: dims.Altura,
    },
    color,
  );

  const lateralFilterBase = {
    Familia: 'Cesto Chapa',
    Tipo: dims.Tipo,
    Largura: 'NA',
    Profundidade: dims.Profundidade,
    Altura: dims.Altura,
  };

  const leftLookup = lookupCatalogItems(
    catalog,
    { ...lateralFilterBase, Posicao: 'Lateral Esquerda' },
    color,
  );

  const rightLookup = lookupCatalogItems(
    catalog,
    { ...lateralFilterBase, Posicao: 'Lateral Direita' },
    color,
  );

  return {
    bases: baseLookup.matches,
    lefts: leftLookup.matches,
    rights: rightLookup.matches,
  };
}

function locateHeaderRow(worksheet: ExcelJS.Worksheet): {
  headerRowNumber: number;
  columnMap: Partial<Record<CatalogColumnKey, number>>;
} {
  let bestRowNumber = 1;
  let bestMap: Partial<Record<CatalogColumnKey, number>> = {};
  let bestCount = -1;

  const maxScan = Math.min(worksheet.rowCount, 50);
  for (let rowNumber = 1; rowNumber <= maxScan; rowNumber++) {
    const row = worksheet.getRow(rowNumber);
    const currentMap: Partial<Record<CatalogColumnKey, number>> = {};
    let matchCount = 0;

    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const normalizedHeader = extractCellText(cell.value).trim().toLowerCase();
      const key = HEADER_ALIAS_TO_KEY.get(normalizedHeader);
      if (key && currentMap[key] === undefined) {
        currentMap[key] = colNumber;
        matchCount++;
      }
    });

    if (matchCount > bestCount) {
      bestCount = matchCount;
      bestMap = currentMap;
      bestRowNumber = rowNumber;
    }

    if (matchCount === REQUIRED_COLUMNS.length) {
      break;
    }
  }

  return { headerRowNumber: bestRowNumber, columnMap: bestMap };
}

/**
 * Parses an `.xlsx` ArrayBuffer into normalized `CatalogItem[]`, reading `Planilha3`
 * (or the first worksheet) and validating all required catalog columns.
 */
export async function parseCatalogFromWorkbook(
  buffer: ArrayBuffer,
): Promise<CatalogItem[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.getWorksheet('Planilha3') ?? workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('Nenhuma planilha encontrada no arquivo Excel.');
  }

  const { headerRowNumber, columnMap } = locateHeaderRow(worksheet);
  const missingColumns = REQUIRED_COLUMNS.filter(
    (col) => columnMap[col.key] === undefined,
  ).map((col) => col.label);

  if (missingColumns.length > 0) {
    throw new Error(
      `Colunas obrigatórias ausentes na planilha: ${missingColumns.join(', ')}`,
    );
  }

  const items: CatalogItem[] = [];
  for (let rowNumber = headerRowNumber + 1; rowNumber <= worksheet.rowCount; rowNumber++) {
    const row = worksheet.getRow(rowNumber);
    const refArticulo = extractCellText(row.getCell(columnMap.ref_Articulo!).value).trim();
    if (!refArticulo) continue;

    items.push({
      id: `row-${rowNumber}`,
      ref_Articulo: refArticulo,
      col_Color: extractCellText(row.getCell(columnMap.col_Color!).value).trim(),
      ref_Descripcion: extractCellText(row.getCell(columnMap.ref_Descripcion!).value).trim(),
      Familia: extractCellText(row.getCell(columnMap.Familia!).value).trim(),
      Largura: normalizeAttr(extractCellText(row.getCell(columnMap.Largura!).value)),
      Profundidade: normalizeAttr(extractCellText(row.getCell(columnMap.Profundidade!).value)),
      Altura: normalizeAttr(extractCellText(row.getCell(columnMap.Altura!).value)),
      Tipo: normalizeAttr(extractCellText(row.getCell(columnMap.Tipo!).value)),
      Posicao: normalizeAttr(extractCellText(row.getCell(columnMap.Posicao!).value)),
    });
  }

  return items;
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Parses a CSV catalog export with the same 9 expected columns as the Excel sheet.
 */
export function parseCatalogFromCsv(csvText: string): CatalogItem[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('Arquivo CSV vazio ou sem dados.');
  }

  const headerRow = rows[0];
  const columnMap: Partial<Record<CatalogColumnKey, number>> = {};
  headerRow.forEach((cell, idx) => {
    const mapped = HEADER_ALIAS_TO_KEY.get(cell.trim().toLowerCase());
    if (mapped && columnMap[mapped] === undefined) {
      columnMap[mapped] = idx;
    }
  });

  const missingColumns = REQUIRED_COLUMNS.filter(
    (col) => columnMap[col.key] === undefined,
  );
  if (missingColumns.length > 0) {
    throw new Error(
      `Colunas obrigatórias ausentes no CSV: ${missingColumns.map((c) => c.label).join(', ')}`,
    );
  }

  const items: CatalogItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const refArticulo = (cells[columnMap.ref_Articulo!] ?? '').trim();
    if (!refArticulo) continue;

    items.push({
      id: `row-${i + 1}`,
      ref_Articulo: refArticulo,
      col_Color: (cells[columnMap.col_Color!] ?? '').trim(),
      ref_Descripcion: (cells[columnMap.ref_Descripcion!] ?? '').trim(),
      Familia: (cells[columnMap.Familia!] ?? '').trim(),
      Largura: normalizeAttr(cells[columnMap.Largura!]),
      Profundidade: normalizeAttr(cells[columnMap.Profundidade!]),
      Altura: normalizeAttr(cells[columnMap.Altura!]),
      Tipo: normalizeAttr(cells[columnMap.Tipo!]),
      Posicao: normalizeAttr(cells[columnMap.Posicao!]),
    });
  }

  if (items.length === 0) {
    throw new Error('Nenhum item encontrado no CSV.');
  }
  return items;
}
