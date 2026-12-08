import { UserCheck } from 'lucide-react';
import { OPERATORS, type OperatorName } from '../types/inventory';
import { OPERATOR_PREFIXES } from '../services/palletId';

interface OperatorSelectProps {
  onSelect: (operator: OperatorName) => void;
}

export function OperatorSelect({ onSelect }: OperatorSelectProps) {
  return (
    <section className="mx-auto max-w-xl px-4 py-8">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#002855] text-white">
          <UserCheck className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#002855]">Selecione o Operador</h1>
        <p className="mt-1 text-sm text-slate-600">
          Toque no seu nome para iniciar a contagem de inventário.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {OPERATORS.map((operator) => {
          const prefix = OPERATOR_PREFIXES[operator];
          return (
            <button
              key={operator}
              type="button"
              onClick={() => onSelect(operator)}
              className="flex min-h-[76px] items-center justify-between rounded-2xl border-2 border-slate-200 bg-white px-5 py-4 text-left shadow-xs transition active:scale-[0.99] hover:border-[#F37021] hover:bg-orange-50/30"
            >
              <div>
                <span className="block text-lg font-bold text-slate-900">
                  {operator}
                </span>
                <span className="text-xs text-slate-500">
                  Prefixo de palete
                </span>
              </div>
              <span className="rounded-xl bg-[#002855] px-3 py-1.5 text-sm font-extrabold tracking-wider text-white">
                {prefix}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
