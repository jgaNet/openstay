import { Exception } from '@Architecture/Domain';

const service = 'Activations';

/** The code declares no reservable feature of that name: nothing else may be reserved (the feature-reservations storm). */
export class UnknownFeature extends Exception {
  constructor(feature: string) {
    super({ service, type: 'UnknownFeature', message: 'No reservable feature has that name', context: { feature } });
  }
}

/** A beneficiary is an organisation or an account, `{ kind, id }`, its id a text of 1 to 100 characters. */
export class InvalidBeneficiary extends Exception {
  constructor(beneficiary: unknown) {
    super({
      service,
      type: 'InvalidBeneficiary',
      message: 'A beneficiary is { kind: "organisation" | "account", id }',
      context: { beneficiary },
    });
  }
}

/** A reservation names at least one beneficiary when it is made. */
export class BeneficiaryRequired extends Exception {
  constructor() {
    super({
      service,
      type: 'BeneficiaryRequired',
      message: 'A reservation names at least one organisation or account',
    });
  }
}

/** Accounts knows no organisation, or no account, of that id. */
export class UnknownBeneficiary extends Exception {
  constructor(beneficiary: unknown) {
    super({
      service,
      type: 'UnknownBeneficiary',
      message: 'No organisation or account of that id exists',
      context: { beneficiary },
    });
  }
}

/** The end of a reservation is a date, in ISO 8601. */
export class InvalidReservationEnd extends Exception {
  constructor(until: unknown) {
    super({
      service,
      type: 'InvalidReservationEnd',
      message: 'The end of a reservation is an ISO 8601 date',
      context: { until },
    });
  }
}

/** The end of a reservation is in the future, at the clock's now. */
export class ReservationEndNotInFuture extends Exception {
  constructor(until: string) {
    super({
      service,
      type: 'ReservationEndNotInFuture',
      message: 'The end of a reservation is in the future',
      context: { until },
    });
  }
}

/** A reservation lasts twelve months at most from the decision that sets or extends its end. */
export class ReservationTooLong extends Exception {
  constructor(until: string, latest: string) {
    super({
      service,
      type: 'ReservationTooLong',
      message: 'A reservation ends twelve months after the decision at the latest',
      context: { until, latest },
    });
  }
}

/** An extension sets an end later than the one the reservation has. */
export class ReservationEndNotLater extends Exception {
  constructor(until: string, current: string) {
    super({
      service,
      type: 'ReservationEndNotLater',
      message: 'An extension ends later than the reservation does now',
      context: { until, current },
    });
  }
}

/** The feature is reserved already, until its date: a client is added to it, or its date extended, rather than reserved again. */
export class FeatureAlreadyReserved extends Exception {
  constructor(feature: string) {
    super({
      service,
      type: 'FeatureAlreadyReserved',
      message: 'The feature is reserved already',
      context: { feature },
    });
  }
}

/** The feature is open to everyone, for good (ADR 222): opened early, or its reservation's date passed. */
export class FeatureAlreadyOpen extends Exception {
  constructor(feature: string) {
    super({
      service,
      type: 'FeatureAlreadyOpen',
      message: 'The feature is open to everyone, for good',
      context: { feature },
    });
  }
}

/** The feature was never reserved: there is no reservation to add to, take from or extend. */
export class FeatureNotReserved extends Exception {
  constructor(feature: string) {
    super({ service, type: 'FeatureNotReserved', message: 'The feature is not reserved', context: { feature } });
  }
}

/** The reservation names that beneficiary already: one reservation names each once. */
export class AlreadyBeneficiary extends Exception {
  constructor(beneficiary: unknown) {
    super({
      service,
      type: 'AlreadyBeneficiary',
      message: 'The reservation names it already',
      context: { beneficiary },
    });
  }
}

/** The reservation does not name that beneficiary. */
export class NotABeneficiary extends Exception {
  constructor(beneficiary: unknown) {
    super({ service, type: 'NotABeneficiary', message: 'The reservation does not name it', context: { beneficiary } });
  }
}
