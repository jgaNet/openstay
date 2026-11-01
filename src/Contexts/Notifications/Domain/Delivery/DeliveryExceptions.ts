import { Exception } from '@Architecture/Domain';

type DeliveryRule = 'UnknownNoticeKind' | 'NoticeAlreadyAccepted';

/** Every refusal about a notice's delivery, one `type` per rule. */
export class DeliveryException extends Exception {
  constructor(type: DeliveryRule, message: string, context?: unknown) {
    super({ service: 'Notifications', type, message, context });
  }
}

/** A notice is owed for a new booking or a new request, nothing else. */
export class UnknownNoticeKind extends DeliveryException {
  constructor(kind: string) {
    super('UnknownNoticeKind', 'A notice is of kind booking-confirmed or booking-requested', { kind });
  }
}

/** A notice the service accepted is not sent again. */
export class NoticeAlreadyAccepted extends DeliveryException {
  constructor(deliveryId: string) {
    super('NoticeAlreadyAccepted', 'The notice was already accepted', { deliveryId });
  }
}
