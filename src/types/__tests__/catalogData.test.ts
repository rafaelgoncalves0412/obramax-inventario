import { describe, expect, it } from 'vitest';
import defaultCatalog from '../../data/defaultCatalog.json';
import { OPERATORS, type CatalogItem } from '../inventory';

describe('inventory types & defaultCatalog', () => {
  it('defines the 4 fixed operators', () => {
    expect(OPERATORS).toEqual(['Carlos', 'Gabriel', 'Kaio', 'Sidiney']);
  });

  it('contains exactly 1045 catalog items from updated spreadsheet', () => {
    const items = defaultCatalog as CatalogItem[];
    expect(items).toHaveLength(1045);
  });

  it('trims base fields and normalizes empty or NA attributes to "NA"', () => {
    const items = defaultCatalog as CatalogItem[];
    const attrKeys: Array<keyof Pick<CatalogItem, 'Largura' | 'Profundidade' | 'Altura' | 'Tipo' | 'Posicao'>> = [
      'Largura',
      'Profundidade',
      'Altura',
      'Tipo',
      'Posicao',
    ];

    for (const item of items) {
      expect(item.id).toMatch(/^row-\d+$/);
      expect(item.ref_Articulo).toBe(item.ref_Articulo.trim());
      expect(item.col_Color).toBe(item.col_Color.trim());
      expect(item.ref_Descripcion).toBe(item.ref_Descripcion.trim());
      expect(item.Familia).toBe(item.Familia.trim());
      expect(item.ref_Articulo.length).toBeGreaterThan(0);

      for (const key of attrKeys) {
        const val = item[key];
        expect(val).toBe(val.trim());
        expect(val.length).toBeGreaterThan(0);
        if (val.toUpperCase() === 'NA') {
          expect(val).toBe('NA');
        }
      }
    }
  });

  it('preserves sample rows accurately', () => {
    const items = defaultCatalog as CatalogItem[];
    const row2 = items.find((item) => item.id === 'row-2');
    expect(row2).toEqual({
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
    });

    const row14 = items.find((item) => item.id === 'row-14');
    expect(row14).toEqual({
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
    });
  });
});
