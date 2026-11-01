/** How a booking is refunded when it is cancelled. What each one means comes with cancellations. */
export enum CancellationPolicy {
  FLEXIBLE = 'flexible',
  MODERATE = 'moderate',
  STRICT = 'strict',
}

export function isCancellationPolicy(value: string): value is CancellationPolicy {
  return Object.values(CancellationPolicy).includes(value as CancellationPolicy);
}
