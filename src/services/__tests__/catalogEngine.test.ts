import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import defaultCatalog from '../../data/defaultCatalog.json';
import type { CatalogFilter, CatalogItem, ColorSelection } from '../../types/inventory';
import {
  getAvailableColors,
  getAvailableOptions,
  getFamilies,
  lookupCatalogItems,
  lookupMountedCestoChapa,
  normalizeAttr,
  parseCatalogFromWorkbook,
  resolveCatalogColorOption,
} from '../catalogEngine';

const sampleCatalog: CatalogItem[] = [
  {
    id: 'row-2',
    ref_Articulo: '00000000008',
    col_Color: '0045',
    ref_Descripcion: 'Tape poste 90x30 - HMY',
    Familia: 'Exp. Gerais',
    Largura: 'NA',
    Profundidade: 'NA',
    Altura: 'NA',
    Tipo: 'NA',
    Posicao: 'NA',
  },
  {
    id: 'row-14',
    ref_Articulo: '008011--5056',
    col_Color: '0009',
    ref_Descripcion: 'Conj Long Caixa Inf 120x50x3200mm 1500kg',
    Familia: 'Longarinas',
    Largura: '3200',
    Profundidade: '50',
    Altura: '120',
    Tipo: 'Caixa',
    Posicao: 'Inferior',
  },
  {
    id: 'row-15',
    ref_Articulo: '008011--5057',
    col_Color: '0017',
    ref_Descripcion: 'Conj Long Caixa Inf 120x50x3200mm Cinza',
    Familia: 'Longarinas',
    Largura: '3200',
    Profundidade: '50',
    Altura: '120',
    Tipo: 'Caixa',
    Posicao: 'Inferior',
  },
  {
    id: 'row-16',
    ref_Articulo: '008011--6000',
    col_Color: '0009',
    ref_Descripcion: 'Conj Long Degrau Sup 90x40x1800mm',
    Familia: 'Longarinas',
    Largura: '1800',
    Profundidade: '40',
    Altura: '90',
    Tipo: 'Degrau',
    Posicao: 'Superior',
  },
  {
    id: 'row-17',
    ref_Articulo: '008012--1000',
    col_Color: '0009',
    ref_Descripcion: 'Montante 100x80x5000',
    Familia: 'Montantes',
    Largura: '100',
    Profundidade: '80',
    Altura: '5000',
    Tipo: 'NA',
    Posicao: 'NA',
  },
];

async function createWorkbookBuffer(
  build: (workbook: ExcelJS.Workbook) => void,
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  const data = await workbook.xlsx.writeBuffer();
  return data instanceof ArrayBuffer ? data : new Uint8Array(data).buffer;
}

describe('catalogEngine', () => {
  describe('normalizeAttr', () => {
    it('trims non-empty strings and preserves values', () => {
      expect(normalizeAttr('  3200  ')).toBe('3200');
      expect(normalizeAttr('Inferior')).toBe('Inferior');
    });

    it('returns "NA" for empty, null, undefined, or case-insensitive NA', () => {
      expect(normalizeAttr('')).toBe('NA');
      expect(normalizeAttr('   ')).toBe('NA');
      expect(normalizeAttr(null)).toBe('NA');
      expect(normalizeAttr(undefined)).toBe('NA');
      expect(normalizeAttr('NA')).toBe('NA');
      expect(normalizeAttr('na')).toBe('NA');
      expect(normalizeAttr(' Na ')).toBe('NA');
    });

    it('converts numbers and booleans to trimmed strings', () => {
      expect(normalizeAttr(3200)).toBe('3200');
      expect(normalizeAttr(0)).toBe('0');
    });
  });

  describe('getFamilies', () => {
    it('returns unique sorted list of non-empty Familia values', () => {
      const withBlank: CatalogItem[] = [
        ...sampleCatalog,
        {
          ...sampleCatalog[0],
          id: 'row-99',
          Familia: '   ',
        },
      ];
      expect(getFamilies(withBlank)).toEqual([
        'Exp. Gerais',
        'Longarinas',
        'Montantes',
      ]);
    });
  });

  describe('getAvailableOptions', () => {
    it('returns unique sorted values for each attribute with NA last', () => {
      const options = getAvailableOptions(sampleCatalog, {});
      expect(options).toEqual({
        Largura: ['100', '1800', '3200', 'NA'],
        Profundidade: ['40', '50', '80', 'NA'],
        Altura: ['90', '120', '5000', 'NA'],
        Tipo: ['Caixa', 'Degrau', 'NA'],
        Posicao: ['Inferior', 'Superior', 'NA'],
      });
    });

    it('filters by all provided non-empty fields and cascades options', () => {
      const options = getAvailableOptions(sampleCatalog, {
        Familia: 'Longarinas',
        Largura: '3200',
        Tipo: '  ',
      });
      expect(options).toEqual({
        Largura: ['3200'],
        Profundidade: ['50'],
        Altura: ['120'],
        Tipo: ['Caixa'],
        Posicao: ['Inferior'],
      });
    });

    it('returns empty arrays when no items match the filter', () => {
      const options = getAvailableOptions(sampleCatalog, {
        Familia: 'Inexistente',
      });
      expect(options).toEqual({
        Largura: [],
        Profundidade: [],
        Altura: [],
        Tipo: [],
        Posicao: [],
      });
    });
  });

  describe('lookupCatalogItems', () => {
    const baseFilter: CatalogFilter = {
      Familia: 'Longarinas',
      Largura: '3200',
      Profundidade: '50',
      Altura: '120',
      Tipo: 'Caixa',
      Posicao: 'Inferior',
    };

    it('returns matching items with exactColorMatch=true when color matches', () => {
      const color: ColorSelection = { mode: 'laranja', code: '0009', label: 'Laranja' };
      const result = lookupCatalogItems(sampleCatalog, baseFilter, color);
      expect(result.exactColorMatch).toBe(true);
      expect(result.matches.map((m) => m.ref_Articulo)).toEqual(['008011--5056']);
    });

    it('matches col_Color case-insensitively and trimmed', () => {
      const catalogWithSpaces: CatalogItem[] = [
        { ...sampleCatalog[0], col_Color: ' ab12 ' },
      ];
      const filter: CatalogFilter = {
        Familia: 'Exp. Gerais',
        Largura: 'NA',
        Profundidade: 'NA',
        Altura: 'NA',
        Tipo: 'NA',
        Posicao: 'NA',
      };
      const color: ColorSelection = { mode: 'informar', code: 'AB12', label: 'AB12' };
      const result = lookupCatalogItems(catalogWithSpaces, filter, color);
      expect(result.exactColorMatch).toBe(true);
      expect(result.matches).toHaveLength(1);
    });

    it('returns empty matches with exactColorMatch=false for laranja/cinza when color is absent', () => {
      const filter: CatalogFilter = {
        Familia: 'Exp. Gerais',
        Largura: 'NA',
        Profundidade: 'NA',
        Altura: 'NA',
        Tipo: 'NA',
        Posicao: 'NA',
      };
      const color: ColorSelection = { mode: 'cinza', code: '0017', label: 'Cinza' };
      const result = lookupCatalogItems(sampleCatalog, filter, color);
      expect(result.exactColorMatch).toBe(false);
      expect(result.matches).toEqual([]);
    });

    it('returns attribute-matched items with exactColorMatch=false for informar mode when custom color is not in spreadsheet', () => {
      const color: ColorSelection = {
        mode: 'informar',
        code: '9999',
        label: 'Azul Especial',
      };
      const result = lookupCatalogItems(sampleCatalog, baseFilter, color);
      expect(result.exactColorMatch).toBe(false);
      expect(result.matches.map((m) => m.ref_Articulo)).toEqual([
        '008011--5056',
        '008011--5057',
      ]);
    });

    it('returns exactColorMatch=true when informar mode matches an existing col_Color', () => {
      const color: ColorSelection = { mode: 'informar', code: '0017', label: '0017' };
      const result = lookupCatalogItems(sampleCatalog, baseFilter, color);
      expect(result.exactColorMatch).toBe(true);
      expect(result.matches.map((m) => m.ref_Articulo)).toEqual(['008011--5057']);
    });

    it('returns empty matches even in informar mode when attributes do not match any item', () => {
      const color: ColorSelection = { mode: 'informar', code: '9999', label: '9999' };
      const result = lookupCatalogItems(
        sampleCatalog,
        { ...baseFilter, Altura: '999' },
        color,
      );
      expect(result.exactColorMatch).toBe(false);
      expect(result.matches).toEqual([]);
    });

    it('performs PROCV lookup accurately on defaultCatalog.json', () => {
      const items = defaultCatalog as CatalogItem[];
      const result = lookupCatalogItems(items, baseFilter, {
        mode: 'laranja',
        code: '0009',
        label: 'Laranja',
      });
      expect(result.exactColorMatch).toBe(true);
      expect(result.matches.some((m) => m.ref_Articulo === '008011--5056')).toBe(true);
    });

    it('finds Base, Lateral Esquerda, and Lateral Direita for mounted Cesto Chapa', () => {
      const items = defaultCatalog as CatalogItem[];
      const mounted = lookupMountedCestoChapa(
        items,
        {
          Tipo: 'Palete',
          Largura: '1150',
          Profundidade: '1000',
          Altura: '500',
        },
        { mode: 'cinza', code: '0017', label: 'Cinza' },
      );
      expect(mounted.bases.map((b) => b.ref_Articulo)).toEqual(['008329--1600']);
      expect(mounted.lefts.map((l) => l.ref_Articulo)).toEqual(['008329--1597']);
      expect(mounted.rights.map((r) => r.ref_Articulo)).toEqual(['008329--1598']);
    });
  });

  describe('parseCatalogFromWorkbook', () => {
    it('parses Planilha3 with Posição header, trims fields, and normalizes empty/NA attributes', async () => {
      const buffer = await createWorkbookBuffer((wb) => {
        wb.addWorksheet('Outras');
        const ws = wb.addWorksheet('Planilha3');
        ws.addRow([
          'ref_Articulo',
          'col_Color',
          'ref_Descripcion',
          'Familia',
          'Largura',
          'Profundidade',
          'Altura',
          'Tipo',
          'Posição',
        ]);
        ws.addRow([
          ' 00000000008  ',
          ' 0045 ',
          ' Tape poste 90x30 ',
          ' Exp. Gerais ',
          null,
          '',
          'na',
          ' Na ',
          undefined,
        ]);
        ws.addRow([
          '008011--5056',
          '0009',
          'Conj Long Caixa Inf',
          'Longarinas',
          3200,
          50,
          120,
          'Caixa',
          'Inferior',
        ]);
        ws.addRow(['', '', '', '', '', '', '', '', '']);
      });

      const items = await parseCatalogFromWorkbook(buffer);
      expect(items).toEqual([
        {
          id: 'row-2',
          ref_Articulo: '00000000008',
          col_Color: '0045',
          ref_Descripcion: 'Tape poste 90x30',
          Familia: 'Exp. Gerais',
          Largura: 'NA',
          Profundidade: 'NA',
          Altura: 'NA',
          Tipo: 'NA',
          Posicao: 'NA',
        },
        {
          id: 'row-3',
          ref_Articulo: '008011--5056',
          col_Color: '0009',
          ref_Descripcion: 'Conj Long Caixa Inf',
          Familia: 'Longarinas',
          Largura: '3200',
          Profundidade: '50',
          Altura: '120',
          Tipo: 'Caixa',
          Posicao: 'Inferior',
        },
      ]);
    });

    it('falls back to first worksheet and accepts Posicao without accent', async () => {
      const buffer = await createWorkbookBuffer((wb) => {
        const ws = wb.addWorksheet('Catalogo');
        ws.addRow(['Título qualquer']);
        ws.addRow([
          'ref_Articulo',
          'col_Color',
          'ref_Descripcion',
          'Familia',
          'Largura',
          'Profundidade',
          'Altura',
          'Tipo',
          'Posicao',
        ]);
        ws.addRow([
          '008006--0208',
          '0017',
          'Pino Fechamento',
          'Fixação',
          'NA',
          'NA',
          'NA',
          'NA',
          'NA',
        ]);
      });

      const items = await parseCatalogFromWorkbook(buffer);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        id: 'row-3',
        ref_Articulo: '008006--0208',
        Posicao: 'NA',
      });
    });

    it('throws a clear Error when required columns are missing', async () => {
      const buffer = await createWorkbookBuffer((wb) => {
        const ws = wb.addWorksheet('Planilha3');
        ws.addRow([
          'ref_Articulo',
          'col_Color',
          'ref_Descripcion',
          'Familia',
          'Largura',
          'Profundidade',
          // missing Altura, Tipo, Posição
        ]);
        ws.addRow(['0001', '0009', 'Desc', 'Fam', '100', '50']);
      });

      await expect(parseCatalogFromWorkbook(buffer)).rejects.toThrow(
        /Altura.*Tipo.*Posi/i,
      );
    });

    it('throws a clear Error when workbook has no worksheets', async () => {
      const buffer = await createWorkbookBuffer(() => {
        // empty workbook
      });

      await expect(parseCatalogFromWorkbook(buffer)).rejects.toThrow(/planilha/i);
    });
  });

  describe('resolveCatalogColorOption & getAvailableColors', () => {
    it('maps known color codes to friendly labels and keeps unknown codes as catalogo', () => {
      expect(resolveCatalogColorOption('0009')).toEqual({
        mode: 'laranja',
        code: '0009',
        label: 'Laranja',
      });
      expect(resolveCatalogColorOption('0017')).toEqual({
        mode: 'cinza',
        code: '0017',
        label: 'Cinza',
      });
      expect(resolveCatalogColorOption('0153')).toEqual({
        mode: 'galvanizado',
        code: '0153',
        label: 'Galvanizado',
      });
      expect(resolveCatalogColorOption('0')).toEqual({
        mode: 'sem_pintura',
        code: '0',
        label: 'Sem Pintura',
      });
      expect(resolveCatalogColorOption('0045')).toEqual({
        mode: 'catalogo',
        code: '0045',
        label: '0045',
      });
    });

    it('returns only floating colors that exist for the filtered items', () => {
      const catalog: CatalogItem[] = [
        {
          id: '1',
          ref_Articulo: 'A1',
          col_Color: '0009',
          ref_Descripcion: 'Item Laranja',
          Familia: 'Longarinas',
          Largura: '3200',
          Profundidade: '50',
          Altura: '120',
          Tipo: 'Caixa',
          Posicao: 'Inf',
        },
        {
          id: '2',
          ref_Articulo: 'A2',
          col_Color: '0017',
          ref_Descripcion: 'Item Cinza',
          Familia: 'Longarinas',
          Largura: '3200',
          Profundidade: '50',
          Altura: '120',
          Tipo: 'Caixa',
          Posicao: 'Inf',
        },
        {
          id: '3',
          ref_Articulo: 'B1',
          col_Color: '0153',
          ref_Descripcion: 'Plano Galv',
          Familia: 'Plano Metalico',
          Largura: '125',
          Profundidade: '1000',
          Altura: '22',
          Tipo: 'NA',
          Posicao: 'NA',
        },
        {
          id: '4',
          ref_Articulo: 'C1',
          col_Color: '0',
          ref_Descripcion: 'Etiqueta',
          Familia: 'Etiq. Carga',
          Largura: 'NA',
          Profundidade: 'NA',
          Altura: 'NA',
          Tipo: 'NA',
          Posicao: 'NA',
        },
      ];

      expect(getAvailableColors(catalog, { Familia: 'Longarinas' }).map((c) => c.label)).toEqual([
        'Laranja',
        'Cinza',
      ]);
      expect(getAvailableColors(catalog, { Familia: 'Plano Metalico' }).map((c) => c.label)).toEqual([
        'Galvanizado',
      ]);
      expect(getAvailableColors(catalog, { Familia: 'Etiq. Carga' }).map((c) => c.label)).toEqual([
        'Sem Pintura',
      ]);
    });
  });
});
