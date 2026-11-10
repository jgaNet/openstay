import { Exception } from '@Architecture/Domain';

/** The refusals of the Messaging context: one class per rule, so that a client can act on each differently. */
export class InvalidMessageText extends Exception {
  constructor(length: unknown) {
    super({
      service: 'Messaging',
      type: 'InvalidMessageText',
      message: 'A message is a text of 1 to 2,000 characters',
      context: { length },
    });
  }
}

export class CannotWriteToYourOwnListing extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'CannotWriteToYourOwnListing',
      message: 'The host of a listing cannot write to their own listing',
    });
  }
}

export class ViewersDoNotWrite extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'ViewersDoNotWrite',
      message: 'A viewer of the organisation reads the conversation and writes nothing in it',
    });
  }
}

export class NotYourBooking extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'NotYourBooking',
      message: 'A conversation is about a booking of the traveller, of the listing it is about',
    });
  }
}

export class InvalidAttachmentName extends Exception {
  constructor(length: unknown) {
    super({
      service: 'Messaging',
      type: 'InvalidAttachmentName',
      message: 'A file name is a text of 1 to 200 characters',
      context: { length },
    });
  }
}

export class InvalidAttachmentSize extends Exception {
  constructor(size: number) {
    super({
      service: 'Messaging',
      type: 'InvalidAttachmentSize',
      message: 'A file is 1 byte to 5 MB (5,242,880 bytes)',
      context: { size },
    });
  }
}

export class UnsupportedAttachmentType extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'UnsupportedAttachmentType',
      message: 'A file is a PDF, a JPEG or a PNG, as its first bytes say',
    });
  }
}

export class NotYourAttachment extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'NotYourAttachment',
      message: 'A message attaches only uploads its sender made to this conversation',
    });
  }
}

export class AttachmentAlreadyAttached extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'AttachmentAlreadyAttached',
      message: 'An upload is attached to one message only',
    });
  }
}

export class InvalidReportReason extends Exception {
  constructor(length: unknown) {
    super({
      service: 'Messaging',
      type: 'InvalidReportReason',
      message: 'A reason for reporting a message is a text of 1 to 500 characters',
      context: { length },
    });
  }
}

export class CannotReportThisMessage extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'CannotReportThisMessage',
      message:
        'A message is reported by someone on the other side of the conversation from its sender, never by a viewer',
    });
  }
}

export class MessageAlreadyReported extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'MessageAlreadyReported',
      message: 'An account reports a message once',
    });
  }
}
