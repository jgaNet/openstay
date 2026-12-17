import { DomainEvent, IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  TraderAddressLength,
  TraderLegalNameLength,
  TraderMediatorNameLength,
  TraderMediatorWebsite,
  TraderRegistrationNumberLength,
} from './TraderInformationExceptions';

/** A legal name is 1 to 200 characters, not counting a blank one (request 78). */
export const LEGAL_NAME_MAX = 200;
/** A registration number is 1 to 50 characters, not counting a blank one (request 78). */
export const REGISTRATION_NUMBER_MAX = 50;
/** An address is 1 to 500 characters, not counting a blank one (request 78). */
export const ADDRESS_MAX = 500;
/** A consumer mediator's name is 1 to 200 characters, not counting a blank one (terms, article 6.9). */
export const MEDIATOR_NAME_MAX = 200;
/** A consumer mediator's website is an https address of at most 300 characters (terms, article 6.9). */
export const MEDIATOR_WEBSITE_MAX = 300;

/**
 * The consumer mediator a professional host adheres to, which it must name to a consumer traveller (terms, article 6.9; Code de la
 * consommation, L612-1 and following): its name and its website.
 */
export interface TraderMediatorValue {
  name: string;
  website: string;
}

/** What a professional host gives about the business it trades as, as it is kept; `mediator` is null while it named none. */
export interface TraderInformationValue {
  legalName: string;
  registrationNumber: string;
  address: string;
  mediator: TraderMediatorValue | null;
}

/** What a host gives: the mediator may be left out, which is the same as none. */
export type TraderInformationInput = Omit<TraderInformationValue, 'mediator'> & {
  mediator?: TraderMediatorValue | null;
};

/**
 * The trader information of a host (request 78): who the business is, as the host declared it. Each text is trimmed, and is
 * kept trimmed; the length counts characters, and a text of only spaces is no text at all, so each is refused by its own rule.
 */
export class TraderInformation extends ValueObject<TraderInformationValue> {
  static create({
    legalName,
    registrationNumber,
    address,
    mediator,
  }: TraderInformationInput): IResult<TraderInformation> {
    const name = legalName.trim();
    if (!isWithin(name, LEGAL_NAME_MAX)) return Result.fail(new TraderLegalNameLength());

    const registration = registrationNumber.trim();
    if (!isWithin(registration, REGISTRATION_NUMBER_MAX)) return Result.fail(new TraderRegistrationNumberLength());

    const place = address.trim();
    if (!isWithin(place, ADDRESS_MAX)) return Result.fail(new TraderAddressLength());

    let mediated: TraderMediatorValue | null = null;
    if (mediator) {
      const mediatorName = mediator.name.trim();
      if (!isWithin(mediatorName, MEDIATOR_NAME_MAX)) return Result.fail(new TraderMediatorNameLength());

      const website = mediator.website.trim();
      if (!isHttpsAddress(website)) return Result.fail(new TraderMediatorWebsite());
      mediated = { name: mediatorName, website };
    }

    return Result.ok(
      new TraderInformation({ legalName: name, registrationNumber: registration, address: place, mediator: mediated }),
    );
  }

  protected equalsValue(a: TraderInformationValue, b: TraderInformationValue): boolean {
    return (
      a.legalName === b.legalName &&
      a.registrationNumber === b.registrationNumber &&
      a.address === b.address &&
      a.mediator?.name === b.mediator?.name &&
      a.mediator?.website === b.mediator?.website
    );
  }

  private constructor(value: TraderInformationValue) {
    super(value);
  }
}

/** Between one and `max` characters: a text of only spaces has none, so it is refused. */
function isWithin(text: string, max: number): boolean {
  const length = [...text].length;
  return length >= 1 && length <= max;
}

/** An https address with a host, of at most 300 characters: a traveller follows it to the mediator's own site. */
function isHttpsAddress(text: string): boolean {
  if ([...text].length > MEDIATOR_WEBSITE_MAX || /\s/.test(text)) return false;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname.length > 0 && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

/** A host declared its trader information, so it is a professional host; giving it again replaces it (request 78). */
export class TraderInformationDeclaredEvent extends DomainEvent<{ accountId: string }> {}

/** A host cleared its trader information, so it is a private host again (request 78). */
export class TraderInformationClearedEvent extends DomainEvent<{ accountId: string }> {}
