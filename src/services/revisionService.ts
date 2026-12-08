import type {
  ColorSelection,
  InventoryRecord,
  OperatorName,
  RevisionLogEntry,
  RevisionSnapshot,
} from '../types/inventory';

export interface RevisionUpdates {
  quantity: number;
  color: ColorSelection;
  photoId: string;
}

/**
 * Returns a new InventoryRecord with updated values, incremented revisionCount,
 * and an appended RevisionLogEntry without mutating the input record.
 */
export function applyRevision(
  record: InventoryRecord,
  updates: RevisionUpdates,
  revisedBy: OperatorName,
  nowIso: string = new Date().toISOString()
): InventoryRecord {
  const previous: RevisionSnapshot = {
    quantity: record.quantity,
    colorMode: record.colorMode,
    colorCode: record.colorCode,
    colorLabel: record.colorLabel,
    photoId: record.photoId,
  };

  const current: RevisionSnapshot = {
    quantity: updates.quantity,
    colorMode: updates.color.mode,
    colorCode: updates.color.code,
    colorLabel: updates.color.label,
    photoId: updates.photoId,
  };

  const entry: RevisionLogEntry = {
    revisedAt: nowIso,
    revisedBy,
    previous,
    current,
  };

  return {
    ...record,
    quantity: current.quantity,
    colorMode: current.colorMode,
    colorCode: current.colorCode,
    colorLabel: current.colorLabel,
    photoId: current.photoId,
    updatedAt: nowIso,
    updatedBy: revisedBy,
    revisionCount: record.revisionCount + 1,
    revisionLog: [...record.revisionLog, entry],
  };
}
