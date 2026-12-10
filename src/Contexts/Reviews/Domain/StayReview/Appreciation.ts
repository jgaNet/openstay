/**
 * The appreciations a host may give the guest of a stay, with their review (ADR 145): one word on how the stay went, never on who the
 * guest is, taken from this closed list and nothing else. The traveller's passport shows it on the stamp of that stay.
 */
export const APPRECIATIONS = [
  'exemplary',
  'careful',
  'spotless',
  'quiet',
  'follows-house-rules',
  'on-time',
  'great-communicator',
  'easy-going',
  'self-sufficient',
  'warm',
  'fun',
  'bon-vivant',
  'curious',
  'thoughtful',
  'welcome-back',
  'lovely-family',
] as const;

export type Appreciation = (typeof APPRECIATIONS)[number];

/** Whether a value is one of the appreciations a host may give. */
export function isAppreciation(value: unknown): value is Appreciation {
  return typeof value === 'string' && (APPRECIATIONS as readonly string[]).includes(value);
}
