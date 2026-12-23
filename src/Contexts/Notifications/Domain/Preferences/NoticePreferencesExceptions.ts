import { Exception } from '@Architecture/Domain';

/** The change names a kind that is not one of the six kinds of notice. */
export class UnknownNoticeKind extends Exception {
  constructor(kind: string) {
    super({
      service: 'Notifications',
      type: 'UnknownNoticeKind',
      message:
        'A notice kind is booking-confirmed, booking-requested, message, booking-withdrawn, booking-cancelled or email-verification',
      context: { kind },
    });
  }
}

/** The change turns off a kind that is always on: a notice about payments or about security cannot be turned off. */
export class NoticeKindAlwaysOn extends Exception {
  constructor(kind: string) {
    super({
      service: 'Notifications',
      type: 'NoticeKindAlwaysOn',
      message: 'A notice about payments or security is always on, and cannot be turned off',
      context: { kind },
    });
  }
}

/** The change gives a value that is not a boolean: a notice kind is on (true) or off (false). */
export class NoticeValueNotBoolean extends Exception {
  constructor(kind: string) {
    super({
      service: 'Notifications',
      type: 'NoticeValueNotBoolean',
      message: 'A notice preference is true or false',
      context: { kind },
    });
  }
}
