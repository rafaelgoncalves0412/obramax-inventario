import type { InventoryRecord, OperatorName } from '../types/inventory';

export const OPERATOR_PREFIXES: Record<OperatorName, string> = {
  Carlos: 'CAR',
  Gabriel: 'GAB',
  Kaio: 'KAI',
  Sidiney: 'SID',
};

/**
 * Generates the next sequential pallet ID for the given operator (e.g. CAR-001).
 */
export function generateNextPalletId(
  operator: OperatorName,
  existingRecords: InventoryRecord[]
): string {
  const prefix = OPERATOR_PREFIXES[operator];
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);

  let maxSequence = 0;
  for (const record of existingRecords) {
    const match = pattern.exec(record.palletId);
    if (!match) continue;
    const sequence = Number.parseInt(match[1], 10);
    if (sequence > maxSequence) {
      maxSequence = sequence;
    }
  }

  return `${prefix}-${String(maxSequence + 1).padStart(3, '0')}`;
}
