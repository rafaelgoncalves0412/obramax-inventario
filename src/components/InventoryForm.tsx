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
import { getAvailableOptions, getFamilies, lookupCatalogItems } from '../services/catalogEngine';
import { generateNextPalletId } from '../services/palletId';
import { savePhoto, getPhoto, deletePhoto, saveRecord } from '../services/storage';
import { compressImage } from '../utils/imageCompression';
import { CameraModal } from './CameraModal';

interface InventoryFormProps {
  operator: OperatorName;
  catalog: CatalogItem[];
  records: InventoryRecord[];
  onRecordSaved: (record: InventoryRecord, photoBlob: Blob) => void;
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
  colorMode: ColorMode;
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

export function InventoryForm({
  operator,
  catalog,
  records,
  onRecordSaved,
}: InventoryFormProps) {
  const initialDraft = useMemo(() => loadDraft(operator), [operator]);

  const [familySearch, setFamilySearch] = useState(initialDraft?.familySearch ?? '');
  const [filter, setFilter] = useState<CatalogFilter>(initialDraft?.filter ?? EMPTY_FILTER);
  const [colorMode, setColorMode] = useState<ColorMode>(initialDraft?.colorMode ?? 'laranja');
  const [customColor, setCustomColor] = useState(initialDraft?.customColor ?? '');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    initialDraft?.selectedItemId ?? null,
  );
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
        colorMode,
        customColor,
        selectedItemId,
        quantity,
      };
      localStorage.setItem(getDraftKey(operator), JSON.stringify(draft));
    } catch {
      // Ignore storage errors
    }
  }, [operator, familySearch, filter, colorMode, customColor, selectedItemId, quantity]);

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
    const normalizeSearch = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const q = normalizeSearch(familySearch.trim());
    if (!q) return allFamilies;
    return allFamilies.filter((f) => normalizeSearch(f).includes(q));
  }, [allFamilies, familySearch]);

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
    return getAvailableOptions(catalog, filter);
  }, [catalog, filter]);

  const isFilterComplete = Boolean(
    filter.Familia &&
      filter.Largura &&
      filter.Profundidade &&
      filter.Altura &&
      filter.Tipo &&
      filter.Posicao,
  );

  const colorSelection: ColorSelection = useMemo(() => {
    if (colorMode === 'laranja') {
      return { mode: 'laranja', code: '0009', label: 'Laranja' };
    }
    if (colorMode === 'cinza') {
      return { mode: 'cinza', code: '0017', label: 'Cinza' };
    }
    const trimmed = customColor.trim();
    return {
      mode: 'informar',
      code: trimmed,
      label: trimmed,
    };
  }, [colorMode, customColor]);

  const lookupResult = useMemo(() => {
    if (!isFilterComplete) {
      return { matches: [] as CatalogItem[], exactColorMatch: false };
    }
    if (colorMode === 'informar' && !customColor.trim()) {
      return { matches: [] as CatalogItem[], exactColorMatch: false };
    }
    return lookupCatalogItems(catalog, filter, colorSelection);
  }, [catalog, filter, isFilterComplete, colorMode, customColor, colorSelection]);

  const selectedItem = useMemo(() => {
    if (lookupResult.matches.length === 1) {
      return lookupResult.matches[0];
    }
    return lookupResult.matches.find((item) => item.id === selectedItemId) ?? null;
  }, [lookupResult.matches, selectedItemId]);

  function handleFamilyChange(newFamily: string) {
    setSuccessBanner(null);
    setErrorMsg(null);
    setSelectedItemId(null);
    const next = resolveAutoSelectedFilter(catalog, {
      ...EMPTY_FILTER,
      Familia: newFamily,
    });
    setFilter(next);
  }

  function handleAttributeChange(key: AttributeKey, value: string) {
    setSuccessBanner(null);
    setErrorMsg(null);
    setSelectedItemId(null);
    const next = resolveAutoSelectedFilter(catalog, {
      ...filter,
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

    if (!selectedItem) {
      setErrorMsg('Selecione um produto válido no catálogo antes de registrar.');
      return;
    }

    if (colorMode === 'informar' && !customColor.trim()) {
      setErrorMsg('Informe a cor ou código da cor.');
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
      const palletId = generateNextPalletId(operator, records);
      const photoId = palletId;
      const now = new Date().toISOString();

      const newRecord: InventoryRecord = {
        palletId,
        operator,
        ref_Articulo: selectedItem.ref_Articulo,
        ref_Descripcion: selectedItem.ref_Descripcion,
        Familia: selectedItem.Familia,
        Largura: selectedItem.Largura,
        Profundidade: selectedItem.Profundidade,
        Altura: selectedItem.Altura,
        Tipo: selectedItem.Tipo,
        Posicao: selectedItem.Posicao,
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
      };

      await savePhoto(photoId, photoBlob);
      await saveRecord(newRecord);
      onRecordSaved(newRecord, photoBlob);

      setSuccessBanner(`Palete ${palletId} registrado!`);
      setRepeatPromptPalletId(palletId);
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
    setFilter(EMPTY_FILTER);
    setColorMode('laranja');
    setCustomColor('');
    setSelectedItemId(null);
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
      </section>

      {/* Step 2: Atributos em Cascata */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#002855]">
          2. Especificações
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ATTRIBUTE_FIELDS.map(({ key, label }) => {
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
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              setColorMode('laranja');
              setSelectedItemId(null);
            }}
            className={`min-h-[48px] rounded-xl border-2 px-2 py-2 text-xs font-bold transition sm:text-sm ${
              colorMode === 'laranja'
                ? 'border-[#F37021] bg-orange-50 text-[#c9530d]'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            Laranja (0009)
          </button>
          <button
            type="button"
            onClick={() => {
              setColorMode('cinza');
              setSelectedItemId(null);
            }}
            className={`min-h-[48px] rounded-xl border-2 px-2 py-2 text-xs font-bold transition sm:text-sm ${
              colorMode === 'cinza'
                ? 'border-[#002855] bg-slate-100 text-[#002855]'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            Cinza (0017)
          </button>
          <button
            type="button"
            onClick={() => {
              setColorMode('informar');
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

        {isFilterComplete && colorMode === 'informar' && !customColor.trim() && (
          <p className="text-sm text-slate-500">
            Informe a cor para buscar os itens correspondentes.
          </p>
        )}

        {isFilterComplete &&
          (colorMode !== 'informar' || Boolean(customColor.trim())) &&
          lookupResult.matches.length === 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Nenhum item encontrado para esta combinação e cor. Verifique os
              filtros ou escolha <strong>Informar</strong>.
            </div>
          )}

        {lookupResult.matches.length === 1 && selectedItem && (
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

        {lookupResult.matches.length > 1 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">
              {lookupResult.matches.length} itens encontrados — toque para selecionar:
            </p>
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {lookupResult.matches.map((item) => {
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
