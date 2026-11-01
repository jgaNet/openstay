import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** The title is 1 to 100 characters once its spaces are trimmed. */
export class TitleInvalid extends Exception {
  constructor({ title }: { title: string }) {
    super({
      service: SERVICE,
      type: 'TitleInvalid',
      message: 'The title has 1 to 100 characters, not only spaces',
      context: { length: title.length },
    });
  }
}

/** The city is not blank. */
export class CityBlank extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'CityBlank', message: 'The city is not blank' });
  }
}

/** The capacity is a whole number of guests, from 1 to 16. */
export class CapacityOutOfRange extends Exception {
  constructor({ capacity }: { capacity: number }) {
    super({
      service: SERVICE,
      type: 'CapacityOutOfRange',
      message: 'The capacity is a whole number of guests, from 1 to 16',
      context: { capacity },
    });
  }
}

/** The nightly price is a whole number of cents, at least 100. */
export class NightlyPriceTooLow extends Exception {
  constructor({ nightlyPrice }: { nightlyPrice: number }) {
    super({
      service: SERVICE,
      type: 'NightlyPriceTooLow',
      message: 'The nightly price is a whole number of cents, at least 100',
      context: { nightlyPrice },
    });
  }
}

/** The cleaning fee is a whole number of cents, 0 or more. */
export class CleaningFeeInvalid extends Exception {
  constructor({ cleaningFee }: { cleaningFee: number }) {
    super({
      service: SERVICE,
      type: 'CleaningFeeInvalid',
      message: 'The cleaning fee is a whole number of cents, 0 or more',
      context: { cleaningFee },
    });
  }
}

/** The cancellation policy is one of flexible, moderate and strict. */
export class UnknownCancellationPolicy extends Exception {
  constructor({ policy }: { policy: string }) {
    super({
      service: SERVICE,
      type: 'UnknownCancellationPolicy',
      message: 'The cancellation policy is flexible, moderate or strict',
      context: { policy },
    });
  }
}

/** Only an account with the host role creates a listing. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'NotAHost', message: 'Only a host creates a listing' });
  }
}

/** Only the host of a listing changes it. */
export class ListingNotYours extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingNotYours',
      message: 'Only the host of a listing changes it',
      context: { listingId },
    });
  }
}

/** An archived listing changes no more. */
export class ListingIsArchived extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingIsArchived',
      message: 'An archived listing changes no more',
      context: { listingId },
    });
  }
}

/** A listing that is already published cannot be published again. */
export class ListingAlreadyPublished extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingAlreadyPublished',
      message: 'The listing is already published',
      context: { listingId },
    });
  }
}

/** Only a published listing is suspended. */
export class ListingNotPublished extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingNotPublished',
      message: 'Only a published listing is suspended',
      context: { listingId },
    });
  }
}

/** A listing belongs to one organisation at most: one already in an organisation is not moved again. */
export class ListingAlreadyInOrganisation extends Exception {
  constructor({ listingId, organisationId }: { listingId: string; organisationId: string }) {
    super({
      service: SERVICE,
      type: 'ListingAlreadyInOrganisation',
      message: 'The listing already belongs to an organisation',
      context: { listingId, organisationId },
    });
  }
}

/** Only the owner of an organisation moves listings into it. */
export class NotTheOwnerOfOrganisation extends Exception {
  constructor({ organisationId }: { organisationId: string }) {
    super({
      service: SERVICE,
      type: 'NotTheOwnerOfOrganisation',
      message: 'Only the owner of an organisation moves listings into it',
      context: { organisationId },
    });
  }
}
