import { Email } from '@SharedKernel/Domain';

import { Account, AccountSnapshot } from './Account';
import { AccountIsClosed } from './AccountClosureExceptions';
import { AccountRoles } from './AccountRoles';
import {
  ADDRESS_MAX,
  LEGAL_NAME_MAX,
  MEDIATOR_NAME_MAX,
  MEDIATOR_WEBSITE_MAX,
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
  TraderMediatorNameLength,
  TraderMediatorWebsite,
  TraderRegistrationNumberLength,
} from './TraderInformationExceptions';

const GIVEN: TraderInformationValue = {
  legalName: 'Acme Lodging Ltd',
  registrationNumber: 'RC-123456',
  address: '1 Rue de la Paix, 75002 Paris',
  mediator: null,
};

const MEDIATOR = { name: 'Médiateur du tourisme et du voyage', website: 'https://www.mtv.travel' };

const traderOf = (value: TraderInformationValue) => TraderInformation.create(value).data as TraderInformation;

/** An account as it is after its sign-up is saved: the registration is no longer pending. */
function accountWith(roles: string[]): Account {
  const account = Account.register({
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

describe('TraderInformation and its consumer mediator (terms, article 6.9)', () => {
  it('has none when it is left out or null, and keeps one given, trimmed', () => {
    const without = {
      legalName: GIVEN.legalName,
      registrationNumber: GIVEN.registrationNumber,
      address: GIVEN.address,
    };
    expect(TraderInformation.create(without).data?.value.mediator).toBeNull();
    expect(TraderInformation.create({ ...GIVEN, mediator: null }).data?.value.mediator).toBeNull();

    const given = TraderInformation.create({
      ...GIVEN,
      mediator: { name: `  ${MEDIATOR.name} `, website: ` ${MEDIATOR.website}  ` },
    });
    expect(given.data?.value.mediator).toEqual(MEDIATOR);
  });

  it('accepts a name and a website at their longest', () => {
    const website = 'https://m.example/' + 'p'.repeat(MEDIATOR_WEBSITE_MAX - 'https://m.example/'.length);
    const longest = TraderInformation.create({ ...GIVEN, mediator: { name: 'n'.repeat(MEDIATOR_NAME_MAX), website } });
    expect(longest.isSuccess()).toBe(true);
  });

  it('refuses a blank or too long name by TraderMediatorNameLength', () => {
    expect(TraderInformation.create({ ...GIVEN, mediator: { ...MEDIATOR, name: '  ' } }).error).toBeInstanceOf(
      TraderMediatorNameLength,
    );
    expect(
      TraderInformation.create({ ...GIVEN, mediator: { ...MEDIATOR, name: 'n'.repeat(MEDIATOR_NAME_MAX + 1) } }).error,
    ).toBeInstanceOf(TraderMediatorNameLength);
  });

  it('refuses a website that is not an https address of at most 300 characters by TraderMediatorWebsite', () => {
    const tooLong = 'https://m.example/' + 'p'.repeat(MEDIATOR_WEBSITE_MAX + 1 - 'https://m.example/'.length);
    for (const website of [
      '',
      'www.mtv.travel',
      'http://www.mtv.travel',
      'javascript:alert(1)',
      'https://',
      'https://user:pass@mtv.travel',
      'https://mtv .travel',
      tooLong,
    ]) {
      expect(TraderInformation.create({ ...GIVEN, mediator: { ...MEDIATOR, website } }).error).toBeInstanceOf(
        TraderMediatorWebsite,
      );
    }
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
    const mediated = { ...snapshot, trader: { ...GIVEN, mediator: MEDIATOR } };
    expect(Account.fromSnapshot(mediated).traderInformation?.value.mediator).toEqual(MEDIATOR);
    expect(() =>
      Account.fromSnapshot({ ...snapshot, trader: { ...GIVEN, mediator: { ...MEDIATOR, website: 'http://x' } } }),
    ).toThrow('holds invalid trader information');
    expect(() => Account.fromSnapshot({ ...snapshot, trader: { ...GIVEN, legalName: ' ' } })).toThrow(
      'holds invalid trader information',
    );
  });
});
