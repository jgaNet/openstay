import { Email } from '@SharedKernel/Domain';

import { Account, AccountSnapshot } from './Account';
import { AccountIsClosed } from './AccountClosureExceptions';
import { AccountRoles } from './AccountRoles';
import {
  ADDRESS_MAX,
  LEGAL_NAME_MAX,
  REGISTRATION_NUMBER_MAX,
  TraderInformation,
  TraderInformationClearedEvent,
  TraderInformationDeclaredEvent,
  TraderInformationValue,
} from './TraderInformation';
import {
  NotAHost,
  TraderAddressLength,
  TraderLegalNameLength,
  TraderRegistrationNumberLength,
} from './TraderInformationExceptions';

const GIVEN: TraderInformationValue = {
  legalName: 'Acme Lodging Ltd',
  registrationNumber: 'RC-123456',
  address: '1 Rue de la Paix, 75002 Paris',
};

const traderOf = (value: TraderInformationValue) => TraderInformation.create(value).data as TraderInformation;

/** An account as it is after its sign-up is saved: the registration is no longer pending. */
function accountWith(roles: string[]): Account {
  const account = Account.register({
    today: '2026-01-15',
    email: Email.create('trader@example.com').data as Email,
    passwordHash: 'hash',
    roles: AccountRoles.create(roles).data as AccountRoles,
  });
  account.pullDomainEvents();
  return account;
}

describe('TraderInformation', () => {
  it('keeps what it is given, trimmed, and accepts each text at its longest', () => {
    const created = TraderInformation.create({ ...GIVEN, legalName: `  ${GIVEN.legalName}  ` });
    expect(created.isSuccess()).toBe(true);
    expect(created.data?.value).toEqual(GIVEN);

    const longest = TraderInformation.create({
      legalName: 'n'.repeat(LEGAL_NAME_MAX),
      registrationNumber: 'r'.repeat(REGISTRATION_NUMBER_MAX),
      address: 'a'.repeat(ADDRESS_MAX),
    });
    expect(longest.isSuccess()).toBe(true);
  });

  it('refuses each text that is blank or one character too long, by the rule of that text', () => {
    expect(TraderInformation.create({ ...GIVEN, legalName: '   ' }).error).toBeInstanceOf(TraderLegalNameLength);
    expect(TraderInformation.create({ ...GIVEN, legalName: 'n'.repeat(LEGAL_NAME_MAX + 1) }).error).toBeInstanceOf(
      TraderLegalNameLength,
    );
    expect(TraderInformation.create({ ...GIVEN, registrationNumber: ' ' }).error).toBeInstanceOf(
      TraderRegistrationNumberLength,
    );
    expect(
      TraderInformation.create({ ...GIVEN, registrationNumber: 'r'.repeat(REGISTRATION_NUMBER_MAX + 1) }).error,
    ).toBeInstanceOf(TraderRegistrationNumberLength);
    expect(TraderInformation.create({ ...GIVEN, address: '' }).error).toBeInstanceOf(TraderAddressLength);
    expect(TraderInformation.create({ ...GIVEN, address: 'a'.repeat(ADDRESS_MAX + 1) }).error).toBeInstanceOf(
      TraderAddressLength,
    );
  });
});

describe('Account and trader information', () => {
  it('a private host has none, and a host declares it, replacing what it declared before', () => {
    const host = accountWith(['host']);
    expect(host.traderInformation).toBeNull();

    host.declareTraderInformation({ trader: traderOf(GIVEN) });
    expect(host.traderInformation?.value).toEqual(GIVEN);
    expect(host.pullDomainEvents()).toEqual([expect.any(TraderInformationDeclaredEvent)]);

    const replaced = { ...GIVEN, legalName: 'Acme Hotels SAS' };
    expect(host.declareTraderInformation({ trader: traderOf(replaced) }).isSuccess()).toBe(true);
    expect(host.traderInformation?.value).toEqual(replaced);
  });

  it('a host clears it, and is private again; clearing what is not there records nothing', () => {
    const host = accountWith(['host']);
    expect(host.clearTraderInformation().isSuccess()).toBe(true);
    expect(host.pullDomainEvents()).toEqual([]);

    host.declareTraderInformation({ trader: traderOf(GIVEN) });
    host.pullDomainEvents();
    expect(host.clearTraderInformation().isSuccess()).toBe(true);
    expect(host.traderInformation).toBeNull();
    expect(host.pullDomainEvents()).toEqual([expect.any(TraderInformationClearedEvent)]);
  });

  it('an account that is not a host is refused to declare or clear, and keeps no trader information', () => {
    const traveller = accountWith(['traveller']);
    expect(traveller.declareTraderInformation({ trader: traderOf(GIVEN) }).error).toBeInstanceOf(NotAHost);
    expect(traveller.clearTraderInformation().error).toBeInstanceOf(NotAHost);
    expect(traveller.traderInformation).toBeNull();
  });

  it('a closed account cannot declare or clear it', () => {
    const host = accountWith(['host']);
    host.close({ staysToCome: false });
    expect(host.declareTraderInformation({ trader: traderOf(GIVEN) }).error).toBeInstanceOf(AccountIsClosed);
    expect(host.clearTraderInformation().error).toBeInstanceOf(AccountIsClosed);
  });

  it('keeps the trader information through a save and a rebuild, and refuses one stored that is not valid', () => {
    const host = accountWith(['host']);
    host.declareTraderInformation({ trader: traderOf(GIVEN) });
    const snapshot: AccountSnapshot = { ...host.toSnapshot(), version: 1 };

    expect(Account.fromSnapshot(snapshot).traderInformation?.value).toEqual(GIVEN);
    expect(() => Account.fromSnapshot({ ...snapshot, trader: { ...GIVEN, legalName: ' ' } })).toThrow(
      'holds invalid trader information',
    );
  });
});
