import { useState, useMemo, useEffect } from 'react';
import { Search, Pencil, History, X, PackageCheck, Trash2, AlertTriangle } from 'lucide-react';
import type {
  ColorMode,
  ColorSelection,
  InventoryRecord,
  OperatorName,
} from '../types/inventory';
import { applyRevision } from '../services/revisionService';
import { savePhoto, saveRecord } from '../services/storage';
import { compressImage } from '../utils/imageCompression';

interface RecordsListProps {
  operator: OperatorName;
  records: InventoryRecord[];
  photos: Map<string, Blob>;
  onRecordUpdated: (record: InventoryRecord, newPhoto?: { id: string; blob: Blob }) => void;
  onRecordDeleted?: (record: InventoryRecord) => Promise<void> | void;
}

export function RecordsList({
  operator,
  records,
  photos,
  onRecordUpdated,
  onRecordDeleted,
}: RecordsListProps) {
  const [search, setSearch] = useState('');
  const [editingRecord, setEditingRecord] = useState<InventoryRecord | null>(null);
  const [historyRecord, setHistoryRecord] = useState<InventoryRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InventoryRecord | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleting, setDeleting] = useState(false);

  // Edit modal state
  const [editQty, setEditQty] = useState('');
  const [editColorMode, setEditColorMode] = useState<ColorMode>('laranja');
  const [editCustomColor, setEditCustomColor] = useState('');
  const [editPhotoBlob, setEditPhotoBlob] = useState<Blob | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingRevision, setSavingRevision] = useState(false);

  const thumbnailUrls = useMemo(() => {
    const urls = new Map<string, string>();
    for (const record of records) {
      const blob = photos.get(record.photoId);
      if (blob) {
        urls.set(record.palletId, URL.createObjectURL(blob));
      }
    }
    return urls;
  }, [records, photos]);

  useEffect(() => {
    return () => {
      for (const url of thumbnailUrls.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [thumbnailUrls]);

  const filteredRecords = useMemo(() => {
    const sorted = [...records].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const q = search.trim().toLowerCase();
    if (!q) return sorted;

    return sorted.filter(
      (r) =>
        r.palletId.toLowerCase().includes(q) ||
        r.ref_Articulo.toLowerCase().includes(q) ||
        r.ref_Descripcion.toLowerCase().includes(q) ||
        r.operator.toLowerCase().includes(q),
    );
  }, [records, search]);

  function openEditModal(record: InventoryRecord) {
    setEditingRecord(record);
    setEditQty(String(record.quantity));
    setEditColorMode(record.colorMode);
    setEditCustomColor(record.colorMode === 'informar' ? record.colorLabel : '');
    setEditPhotoBlob(null);
    setEditError(null);
  }

  async function handleEditPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file);
      setEditPhotoBlob(compressed);
      setEditError(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Erro ao comprimir foto.');
    }
  }

  async function handleSaveRevision(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRecord) return;

    const parsedQty = Number.parseFloat(editQty);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setEditError('Informe uma quantidade maior que zero.');
      return;
    }

    if (editColorMode === 'informar' && !editCustomColor.trim()) {
      setEditError('Informe a cor personalizada.');
      return;
    }

    const color: ColorSelection =
      editColorMode === 'laranja'
        ? { mode: 'laranja', code: '0009', label: 'Laranja' }
        : editColorMode === 'cinza'
          ? { mode: 'cinza', code: '0017', label: 'Cinza' }
          : editColorMode === 'galvanizado'
            ? { mode: 'galvanizado', code: '0153', label: 'Galvanizado' }
            : editColorMode === 'sem_pintura'
              ? { mode: 'sem_pintura', code: '0', label: 'Sem Pintura' }
              : editColorMode === 'catalogo'
                ? {
                    mode: 'catalogo',
                    code: editingRecord.colorCode,
                    label: editingRecord.colorLabel,
                  }
                : {
                    mode: 'informar',
                    code: editCustomColor.trim(),
                    label: editCustomColor.trim(),
                  };

    setSavingRevision(true);
    setEditError(null);

    try {
      const nextPhotoId = editPhotoBlob
        ? `${editingRecord.palletId}-rev${editingRecord.revisionCount + 1}`
        : editingRecord.photoId;

      if (editPhotoBlob) {
        await savePhoto(nextPhotoId, editPhotoBlob);
      }

      const revised = applyRevision(
        editingRecord,
        {
          quantity: parsedQty,
          color,
          photoId: nextPhotoId,
        },
        operator,
      );

      await saveRecord(revised);
      onRecordUpdated(
        revised,
        editPhotoBlob ? { id: nextPhotoId, blob: editPhotoBlob } : undefined,
      );
      setEditingRecord(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Erro ao salvar revisão.');
    } finally {
      setSavingRevision(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por palete, código, descrição ou operador..."
          aria-label="Buscar registros"
          className="min-h-[46px] w-full rounded-2xl border border-slate-300 bg-white pl-9 pr-4 text-sm shadow-xs focus:border-[#002855] focus:outline-none"
        />
      </div>

      {filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
          <PackageCheck className="mx-auto mb-2 h-8 w-8 text-slate-400" />
          <p className="text-sm font-medium">Nenhum registro encontrado.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((record) => {
            const thumbUrl = thumbnailUrls.get(record.palletId);
            return (
              <article
                key={record.palletId}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex gap-3">
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={`Foto ${record.palletId}`}
                      className="h-20 w-20 shrink-0 rounded-xl border border-slate-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-medium text-slate-400">
                      Sem foto
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-lg bg-[#002855] px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-white">
                        {record.palletId}
                      </span>

                      {record.revisionCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setHistoryRecord(record)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 hover:bg-amber-200"
                        >
                          <History className="h-3.5 w-3.5" />
                          Revisado ({record.revisionCount}x)
                        </button>
                      )}
                    </div>

                    <p className="text-sm font-bold text-slate-900">
                      {record.ref_Articulo}{' '}
                      <span className="font-normal text-slate-500">
                        • {record.colorLabel} ({record.colorCode})
                      </span>
                    </p>
                    <p className="truncate text-xs text-slate-600">
                      {record.ref_Descripcion}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600">
                      <span>
                        Qtd: <strong className="text-slate-900">{record.quantity}</strong>
                      </span>
                      <span>
                        Operador: <strong>{record.operator}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                  {onRecordDeleted && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(record);
                        setDeleteStep(1);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(record)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Revisar / Editar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal de Revisão / Edição */}
      {editingRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Revisar ${editingRecord.palletId}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
        >
          <form
            onSubmit={handleSaveRevision}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#002855]">
                Revisar {editingRecord.palletId}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                aria-label="Fechar modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {editError}
              </p>
            )}

            <div>
              <label
                htmlFor="edit-qty-input"
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Nova Quantidade
              </label>
              <input
                id="edit-qty-input"
                type="number"
                min="1"
                step="any"
                value={editQty}
                onChange={(e) => setEditQty(e.target.value)}
                className="min-h-[46px] w-full rounded-xl border border-slate-300 px-3 text-base font-semibold focus:border-[#002855] focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-600">
                Cor
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(
                  [
                    { mode: 'laranja', label: 'Laranja' },
                    { mode: 'cinza', label: 'Cinza' },
                    { mode: 'galvanizado', label: 'Galvanizado' },
                    { mode: 'sem_pintura', label: 'Sem Pintura' },
                    { mode: 'informar', label: 'Informar' },
                  ] as { mode: ColorMode; label: string }[]
                ).map(({ mode, label }) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setEditColorMode(mode)}
                    className={`min-h-[42px] rounded-xl border-2 px-2 text-xs font-bold ${
                      editColorMode === mode
                        ? 'border-[#002855] bg-blue-50 text-[#002855]'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {editColorMode === 'informar' && (
                <input
                  type="text"
                  value={editCustomColor}
                  onChange={(e) => setEditCustomColor(e.target.value)}
                  placeholder="Informe a cor/código"
                  className="min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="edit-photo-input"
                className="mb-1 block text-xs font-semibold text-slate-600"
              >
                Nova Foto (opcional)
              </label>
              <input
                id="edit-photo-input"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleEditPhotoChange}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-200 file:px-3 file:py-2 file:font-semibold file:text-slate-800"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="min-h-[46px] flex-1 rounded-xl border border-slate-300 text-sm font-bold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingRevision}
                className="min-h-[46px] flex-1 rounded-xl bg-[#F37021] text-sm font-bold text-white disabled:opacity-60"
              >
                {savingRevision ? 'Salvando...' : 'Salvar Revisão'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de Histórico de Revisões */}
      {historyRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Histórico de ${historyRecord.palletId}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
        >
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#002855]">
                Histórico de Revisões — {historyRecord.palletId}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryRecord(null)}
                aria-label="Fechar histórico"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              {historyRecord.revisionLog.map((entry, idx) => (
                <div
                  key={`${entry.revisedAt}-${idx}`}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-bold text-slate-800">
                    <span>Revisado por {entry.revisedBy}</span>
                    <span className="text-slate-500">
                      {new Date(entry.revisedAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    Quantidade: {entry.previous.quantity} →{' '}
                    <strong>{entry.current.quantity}</strong>
                  </p>
                  <p className="text-slate-700">
                    Cor: {entry.previous.colorLabel} →{' '}
                    <strong>{entry.current.colorLabel}</strong>
                  </p>
                  {entry.previous.photoId !== entry.current.photoId && (
                    <p className="text-slate-700">
                      Foto atualizada ({entry.current.photoId})
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Exclusão com Double Check */}
      {deleteTarget && onRecordDeleted && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Excluir ${deleteTarget.palletId}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-4 sm:items-center"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  {deleteStep === 1
                    ? `Excluir palete ${deleteTarget.palletId}?`
                    : `Confirmação final — ${deleteTarget.palletId}`}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {deleteStep === 1
                    ? `${deleteTarget.ref_Articulo} • ${deleteTarget.ref_Descripcion} (Qtd: ${deleteTarget.quantity}). Deseja continuar com a exclusão?`
                    : 'Esta ação removerá o palete do inventário e dos relatórios finais. Tem certeza absoluta que deseja excluir?'}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteStep(1);
                }}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>

              {deleteStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setDeleteStep(2)}
                  className="min-h-[44px] flex-1 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                >
                  Sim, continuar
                </button>
              ) : (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    setDeleting(true);
                    try {
                      await onRecordDeleted(deleteTarget);
                      setDeleteTarget(null);
                      setDeleteStep(1);
                    } finally {
                      setDeleting(false);
                    }
                  }}
                  className="min-h-[44px] flex-1 rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
                >
                  {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
