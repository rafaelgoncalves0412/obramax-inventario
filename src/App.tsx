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
} from './services/storage';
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

  useEffect(() => {
    let cancelled = false;

    async function loadInitialData() {
      try {
        const [savedOperator, loadedCatalog, loadedRecords, loadedPhotos] =
          await Promise.all([
            getActiveOperator(),
            getCatalog(DEFAULT_CATALOG),
            getAllRecords(),
            getAllPhotos(),
          ]);

        if (cancelled) return;
        setOperator(savedOperator);
        setCatalog(loadedCatalog);
        setRecords(loadedRecords);
        setPhotos(loadedPhotos);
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

  function handleRecordSaved(newRecord: InventoryRecord, photoBlob: Blob) {
    setRecords((prev) => [...prev, newRecord]);
    setPhotos((prev) => {
      const next = new Map(prev);
      next.set(newRecord.photoId, photoBlob);
      return next;
    });
  }

  function handleRecordUpdated(
    updatedRecord: InventoryRecord,
    newPhoto?: { id: string; blob: Blob },
  ) {
    setRecords((prev) =>
      prev.map((r) => (r.palletId === updatedRecord.palletId ? updatedRecord : r)),
    );
    if (newPhoto) {
      setPhotos((prev) => {
        const next = new Map(prev);
        next.set(newPhoto.id, newPhoto.blob);
        return next;
      });
    }
  }

  function handleRecordsMerged(
    merged: InventoryRecord[],
    updatedPhotos: Map<string, Blob>,
  ) {
    setRecords(merged);
    setPhotos(updatedPhotos);
  }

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
                <span className="truncate">Registros ({records.length})</span>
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
                onRecordSaved={handleRecordSaved}
              />
            )}

            {activeTab === 'registros' && (
              <RecordsList
                operator={operator}
                records={records}
                photos={photos}
                onRecordUpdated={handleRecordUpdated}
              />
            )}

            {activeTab === 'dados' && (
              <DataAndReportTab
                operator={operator}
                records={records}
                photos={photos}
                catalogCount={catalog.length}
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
