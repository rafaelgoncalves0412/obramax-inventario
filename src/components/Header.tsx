import { Moon, Sun } from 'lucide-react';
import type { OperatorName } from '../types/inventory';

export type ThemeMode = 'light' | 'dark';

interface HeaderProps {
  operator: OperatorName | null;
  onSwitchOperator: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function Header({
  operator,
  onSwitchOperator,
  theme,
  onToggleTheme,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mx-auto w-full max-w-3xl px-3 py-2 sm:px-4">
        {/* Linha 1: Uma logo em cada canto */}
        <div className="flex w-full items-center justify-between gap-3">
          <div
            className="flex min-w-0 items-center rounded-md px-1.5 py-0.5"
            style={{ backgroundColor: '#ffffff' }}
          >
            <img
              src={`${import.meta.env.BASE_URL}logos/hmy-logo.png`}
              alt="HMY"
              className="h-7 w-auto max-w-[130px] object-contain sm:h-9 sm:max-w-[160px]"
            />
          </div>

          <div
            className="flex min-w-0 items-center rounded-md px-1.5 py-0.5"
            style={{ backgroundColor: '#ffffff' }}
          >
            <img
              src={`${import.meta.env.BASE_URL}logos/obramax-logo.jpg`}
              alt="Obramax"
              className="h-7 w-auto max-w-[140px] rounded-xs object-contain sm:h-9 sm:max-w-[180px]"
            />
          </div>
        </div>

        {/* Linha 2: Operador + Trocar + Alternar Tema (sem sobrepor logos) */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            {operator ? (
              <span className="block truncate text-xs font-medium text-slate-700 dark:text-slate-300 sm:text-sm">
                Operador:{' '}
                <strong className="text-[#002855] dark:text-orange-400">
                  {operator}
                </strong>
              </span>
            ) : (
              <span className="block truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                Inventário Obramax
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Alternar tema"
              title={
                theme === 'light'
                  ? 'Mudar para fundo escuro'
                  : 'Mudar para fundo claro'
              }
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition active:bg-slate-100 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {theme === 'light' ? (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span>Escuro</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Claro</span>
                </>
              )}
            </button>

            {operator && (
              <button
                type="button"
                onClick={onSwitchOperator}
                className="min-h-[36px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition active:bg-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Trocar
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
