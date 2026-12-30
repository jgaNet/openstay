import { Exception } from '@Architecture/Domain';

const refusal = (type: string, message: string) => ({ service: 'Trips', type, message, context: {} });

/** A visit written by hand, or kept before its card was kept, is offered no shared guide (ADR 242). */
export class VisitWithoutCard extends Exception {
  constructor() {
    super(refusal('VisitWithoutCard', 'The visit was not kept from a card: no shared guide is offered to it'));
  }
}

/** A visit keeps one guide (ADR 242): its own, or one it took; it leaves it, or its own is removed, before taking another. */
export class VisitHasGuide extends Exception {
  constructor() {
    super(refusal('VisitHasGuide', 'The visit has a guide already: remove it, or leave it, before taking another'));
  }
}

/** The guide is not shared, or no longer: only a guide its author shares is taken (ADR 242). */
export class GuideNotShared extends Exception {
  constructor() {
    super(refusal('GuideNotShared', 'The guide is not shared'));
  }
}

/** A shared guide is taken for a visit of the card it was written for, never of another place (ADR 242). */
export class GuideOfAnotherCard extends Exception {
  constructor() {
    super(refusal('GuideOfAnotherCard', 'The guide was written for another place than the visit'));
  }
}

/** Only a visit that follows a shared guide leaves it, or has it rated (ADR 242). */
export class NoSharedGuide extends Exception {
  constructor() {
    super(refusal('NoSharedGuide', 'The visit follows no shared guide'));
  }
}
