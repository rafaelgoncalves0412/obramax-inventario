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
import { Header } from './components/Header';
import { OperatorSelect } from './components/OperatorSelect';
import { InventoryForm } from './components/InventoryForm';
import { RecordsList } from './components/RecordsList';
import { DataAndReportTab } from './components/DataAndReportTab';

type AppTab = 'registrar' | 'registros' | 'dados';

const DEFAULT_CATALOG = defaultCatalogData as CatalogItem[];

export function App() {
  const [loading, setLoading] = useState(true);
  const [operator, setOperator] = useState<OperatorName | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('registrar');
  const [catalog, setCatalog] = useState<CatalogItem[]>(DEFAULT_CATALOG);
  const [records, setRecords] = useState<InventoryRecord[]>([]);
  const [photos, setPhotos] = useState<Map<string, Blob>>(() => new Map());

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
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20">
      <Header operator={operator} onSwitchOperator={handleSwitchOperator} />

      {loading ? (
        <main className="mx-auto max-w-3xl px-4 py-12 text-center text-sm font-medium text-slate-500">
          Carregando inventário...
        </main>
      ) : !operator ? (
        <main>
          <OperatorSelect onSelect={handleSelectOperator} />
        </main>
      ) : (
        <>
          <nav
            aria-label="Navegação principal"
            className="border-b border-slate-200 bg-white"
          >
            <div className="mx-auto grid max-w-3xl grid-cols-3">
              <button
                type="button"
                onClick={() => setActiveTab('registrar')}
                className={`flex min-h-[48px] items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
                  activeTab === 'registrar'
                    ? 'border-[#F37021] text-[#002855]'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <ClipboardPlus className="h-4 w-4 shrink-0" />
                <span>Registrar</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('registros')}
                className={`flex min-h-[48px] items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
                  activeTab === 'registros'
                    ? 'border-[#F37021] text-[#002855]'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <ListChecks className="h-4 w-4 shrink-0" />
                <span>Registros ({records.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('dados')}
                className={`flex min-h-[48px] items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
                  activeTab === 'dados'
                    ? 'border-[#F37021] text-[#002855]'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <Database className="h-4 w-4 shrink-0" />
                <span>Dados &amp; Relatório</span>
              </button>
            </div>
          </nav>

          <main className="mx-auto max-w-3xl px-4 py-5">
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
