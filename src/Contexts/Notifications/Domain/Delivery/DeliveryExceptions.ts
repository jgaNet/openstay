import { Exception } from '@Architecture/Domain';

/** A notice is one of the kinds the outside service knows. */
export class NoticeKindUnknown extends Exception {
  constructor({ kind }: { kind: string }) {
    super({
      service: 'Notifications',
      type: 'NoticeKindUnknown',
      message: 'A notice is booking-confirmed or booking-requested',
      context: { kind },
    });
  }
}
