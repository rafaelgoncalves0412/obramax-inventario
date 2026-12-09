import { useState, useEffect } from 'react';
import { ClipboardPlus, ListChecks, Database } from 'lucide-react';
import defaultCatalogData from './data/defaultCatalog.json';
import type { CatalogItem, InventoryRecord, OperatorName } from './types/inventory';
import {
  getActiveOperator,
  setActiveOperator,
  getCatalog,
  getAllRecords,
  getAllPhotos,
  saveRecord,
  savePhoto,
  saveCatalog,
  deletePhoto,
} from './services/storage';
import {
  fetchCloudCatalog,
  getSavedCloudCatalogTimestamp,
  isCloudConfigured,
  setSavedCloudCatalogTimestamp,
  syncWithCloud,
} from './services/cloudSyncService';
import { Header, type ThemeMode } from './components/Header';
import { OperatorSelect } from './components/OperatorSelect';
import { InventoryForm } from './components/InventoryForm';
import { RecordsList } from './components/RecordsList';
import { DataAndReportTab } from './components/DataAndReportTab';

type AppTab = 'registrar' | 'registros' | 'dados';

const DEFAULT_CATALOG = defaultCatalogData as CatalogItem[];
const THEME_STORAGE_KEY = 'obramax-theme';

function getInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [operator, setOperator] = useState<OperatorName | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('registrar');
  const [catalog, setCatalog] = useState<CatalogItem[]>(DEFAULT_CATALOG);
  const [records, setRecords] = useState<InventoryRecord[]>([]);
  const [photos, setPhotos] = useState<Map<string, Blob>>(() => new Map());
  const [cloudStatus, setCloudStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute(
        'content',
        theme === 'dark' ? 'dark' : 'only light',
      );
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [theme]);

  function handleToggleTheme() {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }

  async function runCloudSync(
    currentRecords: InventoryRecord[],
    currentPhotos: Map<string, Blob>,
  ) {
    if (!isCloudConfigured()) return;
    setCloudStatus('syncing');
    setCloudMessage(null);
    try {
      const result = await syncWithCloud(
        currentRecords,
        currentPhotos,
        saveRecord,
        savePhoto,
      );
      setRecords(result.mergedRecords);
      setPhotos(result.mergedPhotos);

      // Sync cloud catalog if a newer one was published by any phone
      const cloudCatalog = await fetchCloudCatalog().catch(() => null);
      if (
        cloudCatalog &&
        cloudCatalog.updatedAt !== getSavedCloudCatalogTimestamp()
      ) {
        await saveCatalog(cloudCatalog.items);
        setCatalog(cloudCatalog.items);
        setSavedCloudCatalogTimestamp(cloudCatalog.updatedAt);
      }

      setCloudStatus('synced');
      setCloudMessage(
        `Nuvem sincronizada (${result.mergedRecords.length} registros).`,
      );
    } catch (err) {
      setCloudStatus('error');
      setCloudMessage(
        err instanceof Error ? err.message : 'Erro ao sincronizar com a nuvem.',
      );
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function loadInitialData() {
      try {
        const [savedOperator, loadedCatalog, loadedRecords, rawPhotos] =
          await Promise.all([
            getActiveOperator(),
            getCatalog(DEFAULT_CATALOG),
            getAllRecords(),
            getAllPhotos(),
          ]);

        // Exclude temporary draft photos from active in-memory Map
        const loadedPhotos = new Map<string, Blob>();
        for (const [key, blob] of rawPhotos.entries()) {
          if (!key.startsWith('__draft__-')) {
            loadedPhotos.set(key, blob);
          }
        }

        if (cancelled) return;
        setOperator(savedOperator);
        setCatalog(loadedCatalog);
        setRecords(loadedRecords);
        setPhotos(loadedPhotos);

        if (isCloudConfigured()) {
          void runCloudSync(loadedRecords, loadedPhotos);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadInitialData();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSelectOperator(selected: OperatorName) {
    await setActiveOperator(selected);
    setOperator(selected);
  }

  async function handleSwitchOperator() {
    await setActiveOperator(null);
    setOperator(null);
  }

  function handleRecordsSaved(newRecords: InventoryRecord[], photoBlob: Blob) {
    if (newRecords.length === 0) return;
    const nextRecords = [...records, ...newRecords];
    const nextPhotos = new Map(photos);
    nextPhotos.set(newRecords[0].photoId, photoBlob);
    setRecords(nextRecords);
    setPhotos(nextPhotos);
    void runCloudSync(nextRecords, nextPhotos);
  }

  function handleRecordUpdated(
    updatedRecord: InventoryRecord,
    newPhoto?: { id: string; blob: Blob },
  ) {
    const nextRecords = records.map((r) =>
      r.palletId === updatedRecord.palletId ? updatedRecord : r,
    );
    const nextPhotos = new Map(photos);
    if (newPhoto) {
      nextPhotos.set(newPhoto.id, newPhoto.blob);
    }
    setRecords(nextRecords);
    setPhotos(nextPhotos);
    void runCloudSync(nextRecords, nextPhotos);
  }

  async function handleRecordDeleted(record: InventoryRecord) {
    if (!operator) return;
    const deletedRecord: InventoryRecord = {
      ...record,
      deleted: true,
      updatedAt: new Date().toISOString(),
      updatedBy: operator,
      revisionCount: record.revisionCount + 1,
    };
    const nextRecords = records.map((r) =>
      r.palletId === record.palletId ? deletedRecord : r,
    );
    const photoStillUsed = nextRecords.some(
      (r) => !r.deleted && r.photoId === record.photoId,
    );
    const nextPhotos = new Map(photos);
    if (!photoStillUsed) {
      nextPhotos.delete(record.photoId);
    }

    setRecords(nextRecords);
    setPhotos(nextPhotos);

    await saveRecord(deletedRecord);
    if (!photoStillUsed) {
      await deletePhoto(record.photoId).catch(() => {});
    }
    void runCloudSync(nextRecords, nextPhotos);
  }

  function handleRecordsMerged(
    merged: InventoryRecord[],
    updatedPhotos: Map<string, Blob>,
  ) {
    setRecords(merged);
    setPhotos(updatedPhotos);
  }

  const activeRecords = records.filter((r) => !r.deleted);

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-white text-slate-900 pb-20 dark:bg-[#002855] dark:text-white">
      <Header
        operator={operator}
        onSwitchOperator={handleSwitchOperator}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      {loading ? (
        <main className="mx-auto w-full max-w-3xl px-3 py-12 text-center text-sm font-medium text-slate-500 dark:text-blue-200 sm:px-4">
          Carregando inventário...
        </main>
      ) : !operator ? (
        <main className="w-full">
          <OperatorSelect onSelect={handleSelectOperator} />
        </main>
      ) : (
        <>
          <nav
            aria-label="Navegação principal"
            className="border-b border-slate-200 bg-white dark:border-[#1e4976] dark:bg-[#001d3d]"
          >
            <div className="mx-auto grid w-full max-w-3xl grid-cols-3">
              <button
                type="button"
                onClick={() => setActiveTab('registrar')}
                className={`flex min-h-[48px] min-w-0 items-center justify-center gap-1 border-b-2 px-1.5 py-2.5 text-[11px] font-bold transition sm:gap-1.5 sm:px-2 sm:text-sm ${
                  activeTab === 'registrar'
                    ? 'border-[#F37021] text-[#002855] dark:text-orange-400'
                    : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <ClipboardPlus className="h-4 w-4 shrink-0" />
                <span className="truncate">Registrar</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('registros')}
                className={`flex min-h-[48px] min-w-0 items-center justify-center gap-1 border-b-2 px-1.5 py-2.5 text-[11px] font-bold transition sm:gap-1.5 sm:px-2 sm:text-sm ${
                  activeTab === 'registros'
                    ? 'border-[#F37021] text-[#002855] dark:text-orange-400'
                    : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <ListChecks className="h-4 w-4 shrink-0" />
                <span className="truncate">Registros ({activeRecords.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('dados')}
                className={`flex min-h-[48px] min-w-0 items-center justify-center gap-1 border-b-2 px-1.5 py-2.5 text-[11px] font-bold transition sm:gap-1.5 sm:px-2 sm:text-sm ${
                  activeTab === 'dados'
                    ? 'border-[#F37021] text-[#002855] dark:text-orange-400'
                    : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Database className="h-4 w-4 shrink-0" />
                <span className="truncate">Dados &amp; Relatório</span>
              </button>
            </div>
          </nav>

          <main className="mx-auto w-full max-w-3xl px-3 py-4 sm:px-4 sm:py-5">
            {activeTab === 'registrar' && (
              <InventoryForm
                operator={operator}
                catalog={catalog}
                records={records}
                onRecordsSaved={handleRecordsSaved}
              />
            )}

            {activeTab === 'registros' && (
              <RecordsList
                operator={operator}
                records={activeRecords}
                photos={photos}
                onRecordUpdated={handleRecordUpdated}
                onRecordDeleted={handleRecordDeleted}
              />
            )}

            {activeTab === 'dados' && (
              <DataAndReportTab
                operator={operator}
                records={activeRecords}
                photos={photos}
                catalogCount={catalog.length}
                cloudStatus={cloudStatus}
                cloudMessage={cloudMessage}
                onSyncCloud={() => runCloudSync(records, photos)}
                onRecordsMerged={handleRecordsMerged}
                onCatalogUpdated={setCatalog}
              />
            )}
          </main>
        </>
      )}
    </div>
  );
}

export default App;
