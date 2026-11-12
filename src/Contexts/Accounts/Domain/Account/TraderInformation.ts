import { DomainEvent, IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  TraderAddressLength,
  TraderLegalNameLength,
  TraderRegistrationNumberLength,
} from './TraderInformationExceptions';

/** A legal name is 1 to 200 characters, not counting a blank one (request 78). */
export const LEGAL_NAME_MAX = 200;
/** A registration number is 1 to 50 characters, not counting a blank one (request 78). */
export const REGISTRATION_NUMBER_MAX = 50;
/** An address is 1 to 500 characters, not counting a blank one (request 78). */
export const ADDRESS_MAX = 500;

/** What a professional host gives about the business it trades as, as it is kept. */
export interface TraderInformationValue {
  legalName: string;
  registrationNumber: string;
  address: string;
}

/**
 * The trader information of a host (request 78): who the business is, as the host declared it. Each text is trimmed, and is
 * kept trimmed; the length counts characters, and a text of only spaces is no text at all, so each is refused by its own rule.
 */
export class TraderInformation extends ValueObject<TraderInformationValue> {
  static create({ legalName, registrationNumber, address }: TraderInformationValue): IResult<TraderInformation> {
    const name = legalName.trim();
    if (!isWithin(name, LEGAL_NAME_MAX)) return Result.fail(new TraderLegalNameLength());

    const registration = registrationNumber.trim();
    if (!isWithin(registration, REGISTRATION_NUMBER_MAX)) return Result.fail(new TraderRegistrationNumberLength());

    const place = address.trim();
    if (!isWithin(place, ADDRESS_MAX)) return Result.fail(new TraderAddressLength());

    return Result.ok(new TraderInformation({ legalName: name, registrationNumber: registration, address: place }));
  }

  protected equalsValue(a: TraderInformationValue, b: TraderInformationValue): boolean {
    return a.legalName === b.legalName && a.registrationNumber === b.registrationNumber && a.address === b.address;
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

/** A host declared its trader information, so it is a professional host; giving it again replaces it (request 78). */
export class TraderInformationDeclaredEvent extends DomainEvent<{ accountId: string }> {}

/** A host cleared its trader information, so it is a private host again (request 78). */
export class TraderInformationClearedEvent extends DomainEvent<{ accountId: string }> {}
