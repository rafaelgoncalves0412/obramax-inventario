import { useState, useMemo, useEffect, useRef } from 'react';
import { Camera, CheckCircle2, RotateCcw, Search, AlertCircle } from 'lucide-react';
import type {
  CatalogFilter,
  CatalogItem,
  ColorMode,
  ColorSelection,
  InventoryRecord,
  OperatorName,
} from '../types/inventory';
import {
  getAvailableColors,
  getAvailableOptions,
  getFamilies,
  lookupCatalogItems,
  lookupMountedCestoChapa,
} from '../services/catalogEngine';
import { generateNextPalletId } from '../services/palletId';
import { savePhoto, getPhoto, deletePhoto, saveRecord } from '../services/storage';
import { compressImage } from '../utils/imageCompression';
import { CameraModal } from './CameraModal';

interface InventoryFormProps {
  operator: OperatorName;
  catalog: CatalogItem[];
  records: InventoryRecord[];
  onRecordsSaved: (records: InventoryRecord[], photoBlob: Blob) => void;
}

type AttributeKey = keyof Omit<CatalogFilter, 'Familia'>;

const ATTRIBUTE_FIELDS: Array<{ key: AttributeKey; label: string }> = [
  { key: 'Tipo', label: 'Tipo' },
  { key: 'Posicao', label: 'Posição' },
  { key: 'Largura', label: 'Largura' },
  { key: 'Profundidade', label: 'Profundidade' },
  { key: 'Altura', label: 'Altura' },
];

const EMPTY_FILTER: CatalogFilter = {
  Familia: '',
  Largura: '',
  Profundidade: '',
  Altura: '',
  Tipo: '',
  Posicao: '',
};

function resolveAutoSelectedFilter(
  catalog: CatalogItem[],
  draft: CatalogFilter,
): CatalogFilter {
  if (!draft.Familia) {
    return { ...EMPTY_FILTER };
  }

  let current = { ...draft };
  // Iteratively settle single-option attributes until stable
  for (let pass = 0; pass < ATTRIBUTE_FIELDS.length; pass++) {
    let changed = false;
    const options = getAvailableOptions(catalog, current);

    for (const { key } of ATTRIBUTE_FIELDS) {
      const available = options[key];
      if (current[key] && !available.includes(current[key])) {
        current = { ...current, [key]: '' };
        changed = true;
      }
      if (!current[key] && available.length === 1) {
        current = { ...current, [key]: available[0] };
        changed = true;
      }
    }

    if (!changed) break;
  }

  return current;
}

interface FormDraft {
  familySearch: string;
  filter: CatalogFilter;
  cestoMode?: 'desmontado' | 'montado';
  colorMode: ColorMode | null;
  selectedColorCode?: string;
  customColor: string;
  selectedItemId: string | null;
  quantity: string;
}

function getDraftKey(operator: OperatorName): string {
  return `obramax-form-draft-${operator}`;
}

function getDraftPhotoKey(operator: OperatorName): string {
  return `__draft__-${operator}`;
}

function loadDraft(operator: OperatorName): FormDraft | null {
  try {
    const raw = localStorage.getItem(getDraftKey(operator));
    if (!raw) return null;
    return JSON.parse(raw) as FormDraft;
  } catch {
    return null;
  }
}

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function InventoryForm({
  operator,
  catalog,
  records,
  onRecordsSaved,
}: InventoryFormProps) {
  const initialDraft = useMemo(() => loadDraft(operator), [operator]);

  const [familySearch, setFamilySearch] = useState(initialDraft?.familySearch ?? '');
  const [productSearch, setProductSearch] = useState('');
  const [filter, setFilter] = useState<CatalogFilter>(initialDraft?.filter ?? EMPTY_FILTER);
  const [cestoMode, setCestoMode] = useState<'desmontado' | 'montado'>(
    initialDraft?.cestoMode ?? 'desmontado',
  );
  const [colorMode, setColorMode] = useState<ColorMode | null>(initialDraft?.colorMode ?? null);
  const [selectedColorCode, setSelectedColorCode] = useState<string>(
    initialDraft?.selectedColorCode ?? '',
  );
  const [customColor, setCustomColor] = useState(initialDraft?.customColor ?? '');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    initialDraft?.selectedItemId ?? null,
  );
  const [selectedMountedIds, setSelectedMountedIds] = useState<{
    baseId: string | null;
    leftId: string | null;
    rightId: string | null;
  }>({ baseId: null, leftId: null, rightId: null });
  const [quantity, setQuantity] = useState(initialDraft?.quantity ?? '');
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [repeatPromptPalletId, setRepeatPromptPalletId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      const draft: FormDraft = {
        familySearch,
        filter,
        cestoMode,
        colorMode,
        selectedColorCode,
        customColor,
        selectedItemId,
        quantity,
      };
      localStorage.setItem(getDraftKey(operator), JSON.stringify(draft));
    } catch {
      // Ignore storage errors
    }
  }, [
    operator,
    familySearch,
    filter,
    cestoMode,
    colorMode,
    selectedColorCode,
    customColor,
    selectedItemId,
    quantity,
  ]);

  useEffect(() => {
    if (!initialDraft) return;
    let cancelled = false;
    getPhoto(getDraftPhotoKey(operator))
      .then((blob) => {
        if (!cancelled && blob && blob.size > 0) {
          setPhotoBlob(blob);
          setPhotoPreviewUrl(URL.createObjectURL(blob));
        }
      })
      .catch(() => {
        // Ignore IndexedDB draft read failure
      });
    return () => {
      cancelled = true;
    };
  }, [operator, initialDraft]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const allFamilies = useMemo(() => getFamilies(catalog), [catalog]);

  const filteredFamilies = useMemo(() => {
    const q = normalizeSearchText(familySearch.trim());
    if (!q) return allFamilies;
    return allFamilies.filter((f) => normalizeSearchText(f).includes(q));
  }, [allFamilies, familySearch]);

  const isMountedCesto = filter.Familia === 'Cesto Chapa' && cestoMode === 'montado';

  const mountedBaseCatalog = useMemo(() => {
    if (!isMountedCesto) return catalog;
    return catalog.filter(
      (item) => item.Familia === 'Cesto Chapa' && item.Posicao === 'Base',
    );
  }, [catalog, isMountedCesto]);

  const availableOptions = useMemo(() => {
    if (!filter.Familia) {
      return {
        Largura: [],
        Profundidade: [],
        Altura: [],
        Tipo: [],
        Posicao: [],
      } as Record<AttributeKey, string[]>;
    }
    if (isMountedCesto) {
      return getAvailableOptions(mountedBaseCatalog, {
        ...filter,
        Posicao: 'Base',
      });
    }
    return getAvailableOptions(catalog, filter);
  }, [catalog, mountedBaseCatalog, filter, isMountedCesto]);

  const isFilterComplete = Boolean(
    filter.Familia &&
      filter.Largura &&
      filter.Profundidade &&
      filter.Altura &&
      filter.Tipo &&
      (isMountedCesto || filter.Posicao),
  );

  const availableColors = useMemo(() => {
    if (!filter.Familia) {
      return [] as ColorSelection[];
    }
    return getAvailableColors(catalog, filter, { isMountedCesto });
  }, [catalog, filter, isMountedCesto]);

  const colorSelection: ColorSelection | null = useMemo(() => {
    if (colorMode === 'informar') {
      const trimmed = customColor.trim();
      return {
        mode: 'informar',
        code: trimmed,
        label: trimmed,
      };
    }

    if (availableColors.length === 1) {
      return availableColors[0];
    }

    if (!colorMode) {
      return null;
    }

    return (
      availableColors.find(
        (c) =>
          c.mode === colorMode &&
          (c.mode !== 'catalogo' || c.code === selectedColorCode),
      ) ?? null
    );
  }, [availableColors, colorMode, selectedColorCode, customColor]);

  const lookupResult = useMemo(() => {
    if (!isFilterComplete || isMountedCesto || !colorSelection) {
      return { matches: [] as CatalogItem[], exactColorMatch: false };
    }
    if (colorSelection.mode === 'informar' && !customColor.trim()) {
      return { matches: [] as CatalogItem[], exactColorMatch: false };
    }
    return lookupCatalogItems(catalog, filter, colorSelection);
  }, [catalog, filter, isFilterComplete, isMountedCesto, customColor, colorSelection]);

  const mountedLookup = useMemo(() => {
    if (!isFilterComplete || !isMountedCesto || !colorSelection) {
      return { bases: [], lefts: [], rights: [] };
    }
    if (colorSelection.mode === 'informar' && !customColor.trim()) {
      return { bases: [], lefts: [], rights: [] };
    }
    return lookupMountedCestoChapa(catalog, filter, colorSelection);
  }, [catalog, filter, isFilterComplete, isMountedCesto, customColor, colorSelection]);

  const selectedMountedParts = useMemo(() => {
    const base =
      mountedLookup.bases.length === 1
        ? mountedLookup.bases[0]
        : mountedLookup.bases.find((i) => i.id === selectedMountedIds.baseId) ?? null;
    const left =
      mountedLookup.lefts.length === 1
        ? mountedLookup.lefts[0]
        : mountedLookup.lefts.find((i) => i.id === selectedMountedIds.leftId) ?? null;
    const right =
      mountedLookup.rights.length === 1
        ? mountedLookup.rights[0]
        : mountedLookup.rights.find((i) => i.id === selectedMountedIds.rightId) ?? null;
    return { base, left, right };
  }, [mountedLookup, selectedMountedIds]);

  const displayedMatches = useMemo(() => {
    const q = normalizeSearchText(productSearch.trim());
    if (!q || filter.Familia !== 'Exp. Gerais') {
      return lookupResult.matches;
    }
    return lookupResult.matches.filter((item) =>
      normalizeSearchText(
        `${item.ref_Articulo} ${item.ref_Descripcion} ${item.col_Color}`,
      ).includes(q),
    );
  }, [lookupResult.matches, productSearch, filter.Familia]);

  const selectedItem = useMemo(() => {
    if (displayedMatches.length === 1) {
      return displayedMatches[0];
    }
    return displayedMatches.find((item) => item.id === selectedItemId) ?? null;
  }, [displayedMatches, selectedItemId]);

  function handleFamilyChange(newFamily: string) {
    setSuccessBanner(null);
    setErrorMsg(null);
    setProductSearch('');
    setSelectedItemId(null);
    setSelectedMountedIds({ baseId: null, leftId: null, rightId: null });
    if (newFamily !== 'Cesto Chapa') {
      setCestoMode('desmontado');
    }
    const next = resolveAutoSelectedFilter(catalog, {
      ...EMPTY_FILTER,
      Familia: newFamily,
    });
    setFilter(next);
  }

  function handleCestoModeChange(mode: 'desmontado' | 'montado') {
    setCestoMode(mode);
    setSelectedItemId(null);
    setSelectedMountedIds({ baseId: null, leftId: null, rightId: null });
    if (mode === 'montado') {
      const baseCatalog = catalog.filter(
        (item) => item.Familia === 'Cesto Chapa' && item.Posicao === 'Base',
      );
      setFilter(
        resolveAutoSelectedFilter(baseCatalog, {
          ...EMPTY_FILTER,
          Familia: 'Cesto Chapa',
          Posicao: 'Base',
        }),
      );
    } else {
      setFilter(
        resolveAutoSelectedFilter(catalog, {
          ...EMPTY_FILTER,
          Familia: 'Cesto Chapa',
        }),
      );
    }
  }

  function handleAttributeChange(key: AttributeKey, value: string) {
    setSuccessBanner(null);
    setErrorMsg(null);
    setSelectedItemId(null);
    setSelectedMountedIds({ baseId: null, leftId: null, rightId: null });
    const sourceCatalog = isMountedCesto ? mountedBaseCatalog : catalog;
    const next = resolveAutoSelectedFilter(sourceCatalog, {
      ...filter,
      ...(isMountedCesto ? { Posicao: 'Base' } : {}),
      [key]: value,
    });
    setFilter(next);
  }

  async function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setCompressingPhoto(true);
    try {
      let processed: Blob;
      try {
        processed = await compressImage(file);
      } catch {
        // Fallback to raw file if browser canvas fails on a mobile device
        processed = file;
      }
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
      setPhotoBlob(processed);
      setPhotoPreviewUrl(URL.createObjectURL(processed));
      void savePhoto(getDraftPhotoKey(operator), processed).catch(() => {});
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao processar a foto.',
      );
    } finally {
      setCompressingPhoto(false);
    }
  }

  function handleRetakePhoto() {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoBlob(null);
    setPhotoPreviewUrl(null);
    void deletePhoto(getDraftPhotoKey(operator)).catch(() => {});
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (galleryInputRef.current) {
      galleryInputRef.current.value = '';
    }
  }

  function handleCameraCapture(blob: Blob) {
    setCameraOpen(false);
    setErrorMsg(null);
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoBlob(blob);
    setPhotoPreviewUrl(URL.createObjectURL(blob));
    void savePhoto(getDraftPhotoKey(operator), blob).catch(() => {});
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessBanner(null);

    if (isMountedCesto) {
      if (
        !selectedMountedParts.base ||
        !selectedMountedParts.left ||
        !selectedMountedParts.right
      ) {
        setErrorMsg(
          'Selecione todos os 3 componentes (Base, Lateral Esquerda e Lateral Direita) do Cesto Montado.',
        );
        return;
      }
    } else if (!selectedItem) {
      setErrorMsg('Selecione um produto válido no catálogo antes de registrar.');
      return;
    }

    if (!colorSelection || (colorSelection.mode === 'informar' && !customColor.trim())) {
      setErrorMsg('Selecione ou informe a cor antes de registrar.');
      return;
    }

    const parsedQty = Number.parseFloat(quantity);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setErrorMsg('Informe uma quantidade maior que zero.');
      return;
    }

    if (!photoBlob) {
      setErrorMsg('Tire ou anexe a foto do palete/volume.');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const buildRecord = (
        palletId: string,
        photoId: string,
        item: CatalogItem,
      ): InventoryRecord => ({
        palletId,
        operator,
        ref_Articulo: item.ref_Articulo,
        ref_Descripcion: item.ref_Descripcion,
        Familia: item.Familia,
        Largura: item.Largura,
        Profundidade: item.Profundidade,
        Altura: item.Altura,
        Tipo: item.Tipo,
        Posicao: item.Posicao,
        colorMode: colorSelection.mode,
        colorCode: colorSelection.code,
        colorLabel: colorSelection.label,
        quantity: parsedQty,
        photoId,
        createdAt: now,
        updatedAt: now,
        updatedBy: operator,
        revisionCount: 0,
        revisionLog: [],
      });

      if (
        isMountedCesto &&
        selectedMountedParts.base &&
        selectedMountedParts.left &&
        selectedMountedParts.right
      ) {
        const id1 = generateNextPalletId(operator, records);
        const rec1 = buildRecord(id1, id1, selectedMountedParts.base);
        const id2 = generateNextPalletId(operator, [...records, rec1]);
        const rec2 = buildRecord(id2, id1, selectedMountedParts.left);
        const id3 = generateNextPalletId(operator, [...records, rec1, rec2]);
        const rec3 = buildRecord(id3, id1, selectedMountedParts.right);

        await savePhoto(id1, photoBlob);
        await Promise.all([saveRecord(rec1), saveRecord(rec2), saveRecord(rec3)]);
        onRecordsSaved([rec1, rec2, rec3], photoBlob);

        setSuccessBanner(`Paletes ${id1}, ${id2}, ${id3} registrados (Cesto Montado)!`);
        setRepeatPromptPalletId(`${id1}–${id3}`);
      } else if (selectedItem) {
        const palletId = generateNextPalletId(operator, records);
        const newRecord = buildRecord(palletId, palletId, selectedItem);

        await savePhoto(palletId, photoBlob);
        await saveRecord(newRecord);
        onRecordsSaved([newRecord], photoBlob);

        setSuccessBanner(`Palete ${palletId} registrado!`);
        setRepeatPromptPalletId(palletId);
      }
      setQuantity('');
      handleRetakePhoto();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao salvar o registro.',
      );
    } finally {
      setSaving(false);
    }
  }

  function handleContinueSameFamily() {
    setRepeatPromptPalletId(null);
    setSuccessBanner(null);
    setErrorMsg(null);
  }

  function handleResetForNewProduct() {
    setRepeatPromptPalletId(null);
    setSuccessBanner(null);
    setErrorMsg(null);
    setFamilySearch('');
    setProductSearch('');
    setFilter(EMPTY_FILTER);
    setCestoMode('desmontado');
    setColorMode('laranja');
    setCustomColor('');
    setSelectedItemId(null);
    setSelectedMountedIds({ baseId: null, leftId: null, rightId: null });
    setQuantity('');
    handleRetakePhoto();
    try {
      localStorage.removeItem(getDraftKey(operator));
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {successBanner && (
        <div
          role="status"
          className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-emerald-900 shadow-xs"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span className="font-bold">{successBanner}</span>
          </div>

          {repeatPromptPalletId && (
            <div className="space-y-2 border-t border-emerald-200 pt-2.5">
              <p className="text-xs font-semibold text-emerald-800">
                Tem mais algum palete dessa mesma família ({filter.Familia}) para cadastrar?
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleContinueSameFamily}
                  className="min-h-[40px] flex-1 rounded-xl bg-[#F37021] px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#dc6118]"
                >
                  Sim, cadastrar outro igual
                </button>
                <button
                  type="button"
                  onClick={handleResetForNewProduct}
                  className="min-h-[40px] flex-1 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                >
                  Não, novo produto
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-red-900 shadow-xs"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />
          <span className="text-sm font-medium">{errorMsg}</span>
        </div>
      )}

      {/* Step 1: Família */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#002855]">
            1. Família do Produto
          </h2>
          <button
            type="button"
            onClick={handleResetForNewProduct}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Limpar selecionados
          </button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={familySearch}
            onChange={(e) => {
              setFamilySearch(e.target.value);
              if (filter.Familia && e.target.value.trim() !== filter.Familia) {
                setFilter(EMPTY_FILTER);
              }
            }}
            placeholder="Buscar família... (ex: ref)"
            aria-label="Buscar família"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3 text-sm focus:border-[#002855] focus:bg-white focus:outline-none"
          />
        </div>
        {familySearch.trim().length > 0 && familySearch.trim() !== filter.Familia && (
          <div
            role="listbox"
            aria-label="Sugestões de família"
            className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-1.5 space-y-1"
          >
            {filteredFamilies.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500">
                Nenhuma família encontrada para &quot;{familySearch.trim()}&quot;.
              </p>
            ) : (
              filteredFamilies.map((family) => (
                <button
                  key={family}
                  type="button"
                  role="option"
                  aria-selected={filter.Familia === family}
                  onClick={() => {
                    handleFamilyChange(family);
                    setFamilySearch('');
                  }}
                  className="flex w-full items-center justify-between rounded-lg bg-white px-3 py-2.5 text-left text-sm font-semibold text-slate-800 shadow-2xs transition active:bg-orange-50 hover:border-[#F37021] hover:bg-orange-50"
                >
                  <span>{family}</span>
                  <span className="text-xs font-bold text-[#F37021]">Selecionar</span>
                </button>
              ))
            )}
          </div>
        )}
        <div>
          <label
            htmlFor="familia-select"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Família
          </label>
          <select
            id="familia-select"
            value={filter.Familia}
            onChange={(e) => handleFamilyChange(e.target.value)}
            className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-medium text-slate-900 focus:border-[#002855] focus:outline-none"
          >
            <option value="">Selecione a família...</option>
            {filteredFamilies.map((family) => (
              <option key={family} value={family}>
                {family}
              </option>
            ))}
          </select>
        </div>

        {filter.Familia === 'Cesto Chapa' && (
          <div className="space-y-1.5 pt-1">
            <span className="block text-xs font-semibold text-slate-600">
              Modo do Cesto Chapa
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCestoModeChange('desmontado')}
                className={`min-h-[44px] rounded-xl border-2 px-3 py-2 text-xs font-bold transition ${
                  cestoMode === 'desmontado'
                    ? 'border-[#002855] bg-blue-50 text-[#002855]'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                Desmontado
              </button>
              <button
                type="button"
                onClick={() => handleCestoModeChange('montado')}
                className={`min-h-[44px] rounded-xl border-2 px-3 py-2 text-xs font-bold transition ${
                  cestoMode === 'montado'
                    ? 'border-[#F37021] bg-orange-50 text-[#c9530d]'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                Montado (3 peças)
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Atributos em Cascata */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#002855]">
          2. Especificações
        </h2>
        {isMountedCesto && (
          <p className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-900">
            Modo Montado: selecionará automaticamente Base + Lateral Esquerda + Lateral Direita.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ATTRIBUTE_FIELDS.filter(({ key }) => !(isMountedCesto && key === 'Posicao')).map(({ key, label }) => {
            const options = availableOptions[key];
            const selectId = `attr-${key}`;
            return (
              <div key={key}>
                <label
                  htmlFor={selectId}
                  className="mb-1 block text-xs font-semibold text-slate-600"
                >
                  {label}
                </label>
                <select
                  id={selectId}
                  disabled={!filter.Familia}
                  value={filter[key]}
                  onChange={(e) => handleAttributeChange(key, e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#002855] focus:outline-none"
                >
                  <option value="">Selecione...</option>
                  {options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </section>

      {/* Step 3: Cor */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#002855]">
          3. Cor
        </h2>

        {!filter.Familia ? (
          <p className="text-sm text-slate-500">
            Selecione a família do produto para exibir as cores disponíveis.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {availableColors.map((option) => {
              const isSelected =
                colorSelection?.mode === option.mode &&
                colorSelection?.code === option.code;
              const buttonText =
                option.mode === 'catalogo'
                  ? `Cor ${option.code}`
                  : `${option.label} (${option.code})`;
              const activeStyle =
                option.mode === 'laranja'
                  ? 'border-[#F37021] bg-orange-50 text-[#c9530d]'
                  : 'border-[#002855] bg-slate-100 text-[#002855]';

              return (
                <button
                  key={option.code}
                  type="button"
                  onClick={() => {
                    setColorMode(option.mode);
                    setSelectedColorCode(option.code);
                    setSelectedItemId(null);
                  }}
                  className={`min-h-[48px] rounded-xl border-2 px-2 py-2 text-xs font-bold transition sm:text-sm ${
                    isSelected
                      ? activeStyle
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {buttonText}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setColorMode('informar');
                setSelectedColorCode('');
                setSelectedItemId(null);
              }}
              className={`min-h-[48px] rounded-xl border-2 px-2 py-2 text-xs font-bold transition sm:text-sm ${
                colorMode === 'informar'
                  ? 'border-[#002855] bg-blue-50 text-[#002855]'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              Informar
            </button>
          </div>
        )}

        {colorMode === 'informar' && (
          <div>
            <label
              htmlFor="custom-color-input"
              className="mb-1 block text-xs font-semibold text-slate-600"
            >
              Informe a Cor / Código
            </label>
            <input
              id="custom-color-input"
              type="text"
              value={customColor}
              onChange={(e) => {
                setCustomColor(e.target.value);
                setSelectedItemId(null);
              }}
              placeholder="Ex: Branco ou 0045"
              className="min-h-[46px] w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-[#002855] focus:outline-none"
            />
          </div>
        )}
      </section>

      {/* Step 4: PROCV */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#002855]">
          4. Identificação do Produto (PROCV)
        </h2>

        {!isFilterComplete && (
          <p className="text-sm text-slate-500">
            Selecione a família e todas as especificações para localizar o código.
          </p>
        )}

        {isFilterComplete && colorMode !== 'informar' && !colorSelection && (
          <p className="text-sm text-slate-500">
            Selecione uma das cores disponíveis acima para localizar o código.
          </p>
        )}

        {isFilterComplete && colorMode === 'informar' && !customColor.trim() && (
          <p className="text-sm text-slate-500">
            Informe a cor para buscar os itens correspondentes.
          </p>
        )}

        {!isMountedCesto &&
          isFilterComplete &&
          colorSelection &&
          (colorMode !== 'informar' || Boolean(customColor.trim())) &&
          lookupResult.matches.length === 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Nenhum item encontrado para esta combinação e cor. Verifique os
              filtros ou escolha <strong>Informar</strong>.
            </div>
          )}

        {isMountedCesto &&
          isFilterComplete &&
          colorSelection &&
          (colorMode !== 'informar' || Boolean(customColor.trim())) && (
            <div className="space-y-3">
              {[
                {
                  title: '1. Base',
                  candidates: mountedLookup.bases,
                  selected: selectedMountedParts.base,
                  selectedId: selectedMountedIds.baseId,
                  onSelect: (id: string) =>
                    setSelectedMountedIds((prev) => ({ ...prev, baseId: id })),
                },
                {
                  title: '2. Lateral Esquerda',
                  candidates: mountedLookup.lefts,
                  selected: selectedMountedParts.left,
                  selectedId: selectedMountedIds.leftId,
                  onSelect: (id: string) =>
                    setSelectedMountedIds((prev) => ({ ...prev, leftId: id })),
                },
                {
                  title: '3. Lateral Direita',
                  candidates: mountedLookup.rights,
                  selected: selectedMountedParts.right,
                  selectedId: selectedMountedIds.rightId,
                  onSelect: (id: string) =>
                    setSelectedMountedIds((prev) => ({ ...prev, rightId: id })),
                },
              ].map((part) => (
                <div
                  key={part.title}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase text-[#002855]">
                      {part.title}
                    </span>
                    <span className="text-xs font-semibold text-slate-600">
                      Cor: {colorSelection.label} ({colorSelection.code})
                    </span>
                  </div>
                  {part.candidates.length === 0 ? (
                    <p className="text-xs font-semibold text-amber-800">
                      Componente não encontrado na planilha para esta combinação.
                    </p>
                  ) : part.candidates.length === 1 ? (
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">
                        {part.candidates[0].ref_Articulo}
                      </p>
                      <p className="text-xs text-slate-700">
                        {part.candidates[0].ref_Descripcion}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600">
                        {part.candidates.length} opções — toque para escolher:
                      </p>
                      {part.candidates.map((item) => (
                        <label
                          key={item.id}
                          className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${
                            part.selected?.id === item.id
                              ? 'border-[#002855] bg-blue-50'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`mounted-${part.title}`}
                            checked={part.selected?.id === item.id}
                            onChange={() => part.onSelect(item.id)}
                            className="mt-0.5 accent-[#002855]"
                          />
                          <div>
                            <span className="font-bold text-slate-900">
                              {item.ref_Articulo}
                            </span>
                            <p className="text-slate-600">{item.ref_Descripcion}</p>
                          </div>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

        {!isMountedCesto &&
          filter.Familia === 'Exp. Gerais' &&
          lookupResult.matches.length > 0 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={productSearch}
                onChange={(e) => {
                  setProductSearch(e.target.value);
                  setSelectedItemId(null);
                }}
                placeholder="Filtrar produto por descrição, código ou medida..."
                aria-label="Filtrar produto"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3 text-sm focus:border-[#002855] focus:bg-white focus:outline-none"
              />
            </div>
          )}

        {!isMountedCesto &&
          filter.Familia === 'Exp. Gerais' &&
          lookupResult.matches.length > 0 &&
          displayedMatches.length === 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
              Nenhum produto encontrado para &quot;{productSearch.trim()}&quot;.
            </p>
          )}

        {displayedMatches.length === 1 && selectedItem && colorSelection && (
          <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50/50 p-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase text-emerald-700">
                Código (ref_Articulo)
              </span>
              <span className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200">
                Cor: {colorSelection.label} ({colorSelection.code})
              </span>
            </div>
            <p className="text-lg font-extrabold text-slate-900">
              {selectedItem.ref_Articulo}
            </p>
            <p className="text-sm text-slate-700">
              {selectedItem.ref_Descripcion}
            </p>
          </div>
        )}

        {displayedMatches.length > 1 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">
              {displayedMatches.length} itens encontrados — toque para selecionar:
            </p>
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {displayedMatches.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                return (
                  <label
                    key={item.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition ${
                      isSelected
                        ? 'border-[#002855] bg-blue-50/50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="procv-match"
                      value={item.ref_Articulo}
                      checked={isSelected}
                      onChange={() => setSelectedItemId(item.id)}
                      className="mt-1 h-4 w-4 accent-[#002855]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {item.ref_Articulo}
                        </span>
                        <span className="text-xs text-slate-500">
                          Cor catálogo: {item.col_Color || 'NA'}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700">
                        {item.ref_Descripcion}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Step 5: Quantidade e Foto */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#002855]">
          5. Quantidade e Foto do Palete/Volume
        </h2>

        <div>
          <label
            htmlFor="quantity-input"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Quantidade
          </label>
          <input
            id="quantity-input"
            type="number"
            min="1"
            step="any"
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="Ex: 10"
            className="min-h-[48px] w-full rounded-xl border border-slate-300 px-3 text-base font-semibold focus:border-[#002855] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="pallet-photo-input"
            className="mb-1 block text-xs font-semibold text-slate-600"
          >
            Foto do Palete/Volume
          </label>

          {!photoPreviewUrl && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#002855] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition active:scale-[0.99] hover:bg-[#001d3d]"
              >
                <Camera className="h-5 w-5" />
                <span>Abrir Câmera do App (Recomendado)</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  id="pallet-photo-input"
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
                <input
                  ref={galleryInputRef}
                  id="pallet-gallery-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Escolher da Galeria
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Câmera do Celular
                </button>
              </div>
            </div>
          )}

          <CameraModal
            open={cameraOpen}
            onClose={() => setCameraOpen(false)}
            onCapture={handleCameraCapture}
            onFallbackToFile={() => fileInputRef.current?.click()}
          />

          {compressingPhoto && (
            <p className="mt-2 text-xs font-medium text-slate-500">
              Comprimindo imagem...
            </p>
          )}

          {photoPreviewUrl && (
            <div className="mt-2 space-y-2">
              <img
                src={photoPreviewUrl}
                alt="Pré-visualização do palete"
                className="max-h-56 w-full rounded-xl border border-slate-200 object-cover"
              />
              <button
                type="button"
                onClick={handleRetakePhoto}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" />
                Refazer Foto
              </button>
            </div>
          )}

          {!photoPreviewUrl && !compressingPhoto && (
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
              <Camera className="h-4 w-4" />
              <span>A foto será comprimida automaticamente antes de salvar.</span>
            </div>
          )}
        </div>
      </section>

      <button
        type="submit"
        disabled={saving || compressingPhoto}
        className="flex min-h-[54px] w-full items-center justify-center rounded-2xl bg-[#F37021] px-6 py-3 text-base font-extrabold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-60 hover:bg-[#dc6118]"
      >
        {saving ? 'Salvando...' : 'Registrar Palete'}
      </button>
    </form>
  );
}
