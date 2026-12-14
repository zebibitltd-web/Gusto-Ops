/**
 * What a pond should DISPLAY, derived from its batches (not the stored status string):
 * a pond with an active batch is Occupied, one inside its resting period is Resting,
 * anything else is Empty. Used by the ponds grid and the stocking picker so they agree.
 */
export type PondDisplay = 'OCCUPIED' | 'RESTING' | 'EMPTY';

export function pondDisplayStatus(
  pond: { status: string; restingUntil: Date | null },
  activeBatches: number,
  now: Date = new Date(),
): PondDisplay {
  if (activeBatches > 0) return 'OCCUPIED';
  if (pond.status === 'RESTING' && pond.restingUntil && pond.restingUntil.getTime() > now.getTime()) return 'RESTING';
  return 'EMPTY';
}

export const POND_DISPLAY_LABEL: Record<PondDisplay, string> = { OCCUPIED: 'Occupied', RESTING: 'Resting', EMPTY: 'Empty' };
