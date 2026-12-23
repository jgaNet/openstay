/**
 * The kinds of notice an account has a preference for (request 75): the four an account turns on and off for itself, and the two
 * that are always on, because one is about payments and the other about security. `booking-withdrawn` is a request its traveller
 * took back before its host answered, told to the host (the withdraw-a-request storm).
 */
export const NOTICE_PREFERENCE_KINDS = [
  'booking-confirmed',
  'booking-requested',
  'message',
  'booking-withdrawn',
  'booking-cancelled',
  'email-verification',
] as const;

export type NoticePreferenceKind = (typeof NOTICE_PREFERENCE_KINDS)[number];

/** The kinds an account turns on and off for itself. Each is on until its account turns it off. */
export const SWITCHABLE_NOTICE_KINDS = [
  'booking-confirmed',
  'booking-requested',
  'message',
  'booking-withdrawn',
] as const;

export type SwitchableNoticeKind = (typeof SWITCHABLE_NOTICE_KINDS)[number];

/** The value of each switchable kind for one account. */
export type SwitchableNoticeValues = Record<SwitchableNoticeKind, boolean>;

/** The kinds that are always on: a change that turns one off is refused, and a change that turns one on changes nothing. */
export const ALWAYS_ON_NOTICE_KINDS = ['booking-cancelled', 'email-verification'] as const;

/** Every account starts with every switchable kind on. */
export const DEFAULT_NOTICE_VALUES: SwitchableNoticeValues = {
  'booking-confirmed': true,
  'booking-requested': true,
  message: true,
  'booking-withdrawn': true,
};

export function isSwitchableNoticeKind(kind: string): kind is SwitchableNoticeKind {
  return (SWITCHABLE_NOTICE_KINDS as readonly string[]).includes(kind);
}

export function isAlwaysOnNoticeKind(kind: string): boolean {
  return (ALWAYS_ON_NOTICE_KINDS as readonly string[]).includes(kind);
}
