export type OperatorName = 'Carlos' | 'Gabriel' | 'Kaio' | 'Sidiney';

export const OPERATORS: OperatorName[] = ['Carlos', 'Gabriel', 'Kaio', 'Sidiney'];

export interface CatalogItem {
  id: string;
  ref_Articulo: string;
  col_Color: string;
  ref_Descripcion: string;
  Familia: string;
  Largura: string;
  Profundidade: string;
  Altura: string;
  Tipo: string;
  Posicao: string;
}

export interface CatalogFilter {
  Familia: string;
  Largura: string;
  Profundidade: string;
  Altura: string;
  Tipo: string;
  Posicao: string;
}

export type ColorMode =
  | 'laranja'
  | 'cinza'
  | 'galvanizado'
  | 'sem_pintura'
  | 'catalogo'
  | 'informar';

export interface ColorSelection {
  mode: ColorMode;
  code: string;
  label: string;
}

export interface RevisionSnapshot {
  quantity: number;
  colorMode: ColorMode;
  colorCode: string;
  colorLabel: string;
  photoId: string;
}

export interface RevisionLogEntry {
  revisedAt: string;
  revisedBy: OperatorName;
  previous: RevisionSnapshot;
  current: RevisionSnapshot;
}

export interface InventoryRecord {
  palletId: string;
  operator: OperatorName;
  ref_Articulo: string;
  ref_Descripcion: string;
  Familia: string;
  Largura: string;
  Profundidade: string;
  Altura: string;
  Tipo: string;
  Posicao: string;
  colorMode: ColorMode;
  colorCode: string;
  colorLabel: string;
  quantity: number;
  photoId: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: OperatorName;
  revisionCount: number;
  revisionLog: RevisionLogEntry[];
  deleted?: boolean;
}

export interface TransferManifest {
  version: 1;
  exportedAt: string;
  exportedBy: OperatorName;
  records: InventoryRecord[];
}
