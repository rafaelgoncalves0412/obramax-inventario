import { useState } from 'react';
import {
  FileSpreadsheet,
  FolderArchive,
  Share2,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Cloud,
} from 'lucide-react';
import type { CatalogItem, InventoryRecord, OperatorName } from '../types/inventory';
import { generateExcelReport, generateFullReportZip, type ReportLogos } from '../services/excelReportService';
import { createTransferZip, importAndMergeTransferZip } from '../services/transferService';
import { parseCatalogFromCsv, parseCatalogFromWorkbook } from '../services/catalogEngine';
import { getAllPhotos, saveCatalog, savePhoto, saveRecord } from '../services/storage';
import {
  getCloudConfig,
  isCloudConfigured,
  pushCloudCatalog,
  saveCloudConfig,
} from '../services/cloudSyncService';

interface DataAndReportTabProps {
  operator: OperatorName;
  records: InventoryRecord[];
  photos: Map<string, Blob>;
  catalogCount: number;
  cloudStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  cloudMessage?: string | null;
  onSyncCloud?: () => Promise<void>;
  onRecordsMerged: (merged: InventoryRecord[], updatedPhotos: Map<string, Blob>) => void;
  onCatalogUpdated: (items: CatalogItem[]) => void;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function fetchLogos(): Promise<ReportLogos> {
  const logos: ReportLogos = {};
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}logos/hmy-logo.png`);
    if (res.ok) {
      logos.hmy = await res.arrayBuffer();
    }
  } catch {
    // Graceful offline fallback
  }

  try {
    const res = await fetch(`${import.meta.env.BASE_URL}logos/obramax-logo.jpg`);
    if (res.ok) {
      logos.obramax = await res.arrayBuffer();
    }
  } catch {
    // Graceful offline fallback
  }

  return logos;
}

export function DataAndReportTab({
  operator,
  records,
  photos,
  catalogCount,
  cloudStatus = 'idle',
  cloudMessage = null,
  onSyncCloud,
  onRecordsMerged,
  onCatalogUpdated,
}: DataAndReportTabProps) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const initialCloud = getCloudConfig();
  const [showCloudConfig, setShowCloudConfig] = useState(false);
  const [cloudUrl, setCloudUrl] = useState(initialCloud?.url ?? '');
  const [cloudKey, setCloudKey] = useState(initialCloud?.anonKey ?? '');

  async function handleDownloadExcel() {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const logos = await fetchLogos();
      const blob = await generateExcelReport(records, photos, logos);
      triggerDownload(blob, 'Relatorio_Inventario_Obramax.xlsx');
      setStatusMsg('Relatório Excel gerado com sucesso!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar relatório Excel.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadFullZip() {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const logos = await fetchLogos();
      const blob = await generateFullReportZip(records, photos, logos);
      triggerDownload(blob, 'Inventario_Obramax_Completo.zip');
      setStatusMsg('Pacote completo (.zip) gerado com sucesso!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar pacote completo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExportTransfer() {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const blob = await createTransferZip(records, photos, operator);
      const filename = `Transferencia_Inventario_${operator}.zip`;
      const file = new File([blob], filename, { type: 'application/zip' });

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: 'Inventário Obramax — Transferência',
          files: [file],
        });
        setStatusMsg('Pacote de transferência compartilhado!');
      } else {
        triggerDownload(blob, filename);
        setStatusMsg('Pacote de transferência baixado (.zip)!');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg('Compartilhamento cancelado.');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Erro ao exportar transferência.',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleImportTransfer(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);

    try {
      let workingRecords = [...records];
      let totalAdded = 0;
      let totalUpdated = 0;
      let totalSkipped = 0;

      for (const file of Array.from(files)) {
        const buffer = await file.arrayBuffer();
        const summary = await importAndMergeTransferZip(
          buffer,
          workingRecords,
          (photoId, blob) => savePhoto(photoId, blob),
        );
        workingRecords = summary.mergedRecords;
        totalAdded += summary.added;
        totalUpdated += summary.updated;
        totalSkipped += summary.skipped;
      }

      for (const rec of workingRecords) {
        await saveRecord(rec);
      }

      const refreshedPhotos = await getAllPhotos();
      onRecordsMerged(workingRecords, refreshedPhotos);
      setStatusMsg(
        `Importação concluída: +${totalAdded} novos, ${totalUpdated} atualizados, ${totalSkipped} ignorados.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao importar pacote .zip.',
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleCatalogUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);

    try {
      const items = file.name.toLowerCase().endsWith('.csv')
        ? parseCatalogFromCsv(await file.text())
        : await parseCatalogFromWorkbook(await file.arrayBuffer());
      await saveCatalog(items);
      onCatalogUpdated(items);

      if (isCloudConfigured()) {
        try {
          await pushCloudCatalog(items, operator);
          setStatusMsg(
            `Catálogo atualizado localmente e na nuvem: ${items.length} itens`,
          );
        } catch {
          setStatusMsg(
            `Catálogo atualizado localmente (${items.length} itens). Será sincronizado com a nuvem depois.`,
          );
        }
      } else {
        setStatusMsg(`Catálogo atualizado: ${items.length} itens`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao importar planilha de produtos.',
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-5">
      {statusMsg && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <span className="text-sm font-semibold">{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-red-900"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-red-600" />
          <span className="text-sm font-semibold">{errorMsg}</span>
        </div>
      )}

      {/* Relatório Final Excel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div>
          <h2 className="text-base font-bold text-[#002855]">
            Relatório Final Excel
          </h2>
          <p className="text-xs text-slate-500">
            {records.length} palete(s) registrado(s) pronto(s) para exportação.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleDownloadExcel}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#002855] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 hover:bg-[#001d3f]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Baixar Relatório Excel (.xlsx)
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleDownloadFullZip}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#F37021] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 hover:bg-[#dc6118]"
          >
            <FolderArchive className="h-4 w-4" />
            Baixar Pacote Completo (.zip)
          </button>
        </div>
      </section>

      {/* Transferência entre Aparelhos */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div>
          <h2 className="text-base font-bold text-[#002855]">
            Transferência entre Aparelhos
          </h2>
          <p className="text-xs text-slate-500">
            Compartilhe via Bluetooth/WhatsApp ou unifique pacotes de outros operadores.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleExportTransfer}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#002855] bg-white px-4 py-2.5 text-sm font-bold text-[#002855] disabled:opacity-60 hover:bg-slate-50"
          >
            <Share2 className="h-4 w-4" />
            Exportar / Compartilhar Pacote (.zip)
          </button>

          <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-100">
            <Upload className="h-4 w-4" />
            <span>Importar e Unificar (.zip)</span>
            <input
              type="file"
              accept=".zip"
              multiple
              disabled={busy}
              onChange={handleImportTransfer}
              className="sr-only"
            />
          </label>
        </div>
      </section>

      {/* Sincronização em Nuvem (Supabase) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#002855]">
              Sincronização em Nuvem (Equipe)
            </h2>
            <p className="text-xs text-slate-500">
              {isCloudConfigured()
                ? cloudMessage ?? 'Conectado ao Supabase para sincronizar os 4 aparelhos.'
                : 'Nuvem não configurada. Configure abaixo para sincronizar os 4 celulares automaticamente.'}
            </p>
          </div>
          <Cloud className="h-5 w-5 shrink-0 text-[#002855]" />
        </div>

        <div className="flex flex-wrap gap-2">
          {isCloudConfigured() && onSyncCloud && (
            <button
              type="button"
              disabled={busy || cloudStatus === 'syncing'}
              onClick={() => void onSyncCloud()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#002855] px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${cloudStatus === 'syncing' ? 'animate-spin' : ''}`}
              />
              {cloudStatus === 'syncing' ? 'Sincronizando...' : 'Sincronizar Agora'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCloudConfig((v) => !v)}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {showCloudConfig ? 'Fechar Config. Nuvem' : 'Configurar Supabase'}
          </button>
        </div>

        {showCloudConfig && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <input
              type="url"
              value={cloudUrl}
              onChange={(e) => setCloudUrl(e.target.value)}
              placeholder="Supabase Project URL (https://xxx.supabase.co)"
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
            <input
              type="text"
              value={cloudKey}
              onChange={(e) => setCloudKey(e.target.value)}
              placeholder="Supabase Anon Public Key"
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                saveCloudConfig({ url: cloudUrl, anonKey: cloudKey });
                setShowCloudConfig(false);
                setStatusMsg('Configuração da nuvem salva! Sincronizando...');
                if (onSyncCloud && isCloudConfigured()) {
                  void onSyncCloud();
                }
              }}
              className="min-h-[42px] w-full rounded-lg bg-[#F37021] px-4 py-2 text-xs font-bold text-white"
            >
              Salvar e Conectar
            </button>
          </div>
        )}
      </section>

      {/* Atualizar Planilha de Produtos */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div>
          <h2 className="text-base font-bold text-[#002855]">
            Atualizar Planilha de Produtos (.xlsx)
          </h2>
          <p className="text-xs text-slate-500">
            Catálogo atual: <strong>{catalogCount}</strong> itens. Atualizar a planilha não apaga registros já salvos.
          </p>
        </div>

        <label className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
          <RefreshCw className="h-4 w-4" />
          <span>Atualizar Planilha de Produtos (.xlsx)</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            disabled={busy}
            onChange={handleCatalogUpload}
            className="sr-only"
          />
        </label>
      </section>
    </div>
  );
}
