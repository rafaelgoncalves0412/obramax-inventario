import type { OperatorName } from '../types/inventory';

interface HeaderProps {
  operator: OperatorName | null;
  onSwitchOperator: () => void;
}

export function Header({ operator, onSwitchOperator }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm shadow-xs">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <img
            src={`${import.meta.env.BASE_URL}logos/hmy-logo.png`}
            alt="HMY"
            className="h-8 w-auto object-contain"
          />
          <span className="h-5 w-px bg-slate-200" aria-hidden="true" />
          <img
            src={`${import.meta.env.BASE_URL}logos/obramax-logo.jpg`}
            alt="Obramax"
            className="h-8 w-auto rounded-xs object-contain"
          />
        </div>

        {operator && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-700 sm:text-sm">
              Operador: <strong className="text-[#002855]">{operator}</strong>
            </span>
            <button
              type="button"
              onClick={onSwitchOperator}
              className="min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 active:bg-slate-200 hover:bg-slate-100"
            >
              Trocar
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
