import { NoticePreferenceKind, SwitchableNoticeValues } from './DTOs';

/** What a reader is answered: every kind of notice with its value. The kinds that are always on are on. */
export type NoticePreferencesView = Record<NoticePreferenceKind, boolean>;

/** The view of an account's values: the four switchable kinds as they are, the two always-on kinds on. */
export function noticePreferencesView(values: SwitchableNoticeValues): NoticePreferencesView {
  return {
    'booking-confirmed': values['booking-confirmed'],
    'booking-requested': values['booking-requested'],
    message: values.message,
    'booking-withdrawn': values['booking-withdrawn'],
    'booking-cancelled': true,
    'email-verification': true,
  };
}
