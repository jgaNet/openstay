import { ListingStatus } from './listing';

/** The actions a host takes on a listing's status. Changing the description is not one of them. */
export type LifecycleAction = 'publish' | 'suspend' | 'archive';

const MOVES: Record<LifecycleAction, { readonly from: readonly ListingStatus[]; readonly to: ListingStatus }> = {
  publish: { from: ['draft', 'suspended'], to: 'published' },
  suspend: { from: ['published'], to: 'suspended' },
  archive: { from: ['draft', 'published', 'suspended'], to: 'archived' },
};

/** The status `action` leads to from `current`, or undefined when the action is refused in that status. */
export function statusAfter(current: ListingStatus, action: LifecycleAction): ListingStatus | undefined {
  const move = MOVES[action];
  return move.from.includes(current) ? move.to : undefined;
}

/** An archived listing changes no more: its description is fixed. */
export function isEditable(status: ListingStatus): boolean {
  return status !== 'archived';
}
