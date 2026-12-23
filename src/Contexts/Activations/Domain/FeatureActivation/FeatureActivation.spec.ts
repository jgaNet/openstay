import { FeatureActivation } from './FeatureActivation';
import { beneficiaryFromKey } from './Beneficiary';
import { digestOfActivation } from './ActivationDigest';
import { featureViewOf, standingAt } from './ReadModels';

/**
 * A reservable feature's activation (the feature-reservations storm): reserved to organisations and accounts until one end, at most
 * twelve months after the decision; open to everyone at that date, or earlier by an administrator, for good; told thirty days before.
 */
const AT = new Date('2027-01-10T12:00:00.000Z');
const LATER = (days: number) => new Date(AT.getTime() + days * 86_400_000);
const ORG = { kind: 'organisation' as const, id: 'org-1' };
const ACCOUNT = { kind: 'account' as const, id: 'acc-1' };

function reserved(until = LATER(90).toISOString(), beneficiaries: unknown[] = [ORG]) {
  const made = FeatureActivation.create({ feature: 'group-quotes', beneficiaries, until, adminId: 'admin-1', at: AT });
  if (made.isFailure()) throw new Error(made.error.type);
  made.data.pullDomainEvents();
  return made.data;
}

const decision = (at = AT) => ({ adminId: 'admin-1', at });

describe('FeatureActivation', () => {
  it('is reserved to its beneficiaries until its end, each named once, and records FeatureReserved', () => {
    const made = FeatureActivation.create({
      feature: 'group-quotes',
      beneficiaries: [ORG, ACCOUNT, { ...ORG }],
      until: '2027-04-10',
      adminId: 'admin-1',
      at: AT,
    });

    expect(made.isSuccess()).toBe(true);
    const activation = made.data!;
    expect(activation.stateAt(AT)).toBe('reserved');
    expect(activation.beneficiaries).toEqual([ORG, ACCOUNT]);
    expect(activation.pullDomainEvents().map(each => [each.name, each.payload])).toEqual([
      [
        'FeatureReservedEvent',
        {
          feature: 'group-quotes',
          beneficiaries: [ORG, ACCOUNT],
          until: '2027-04-10T00:00:00.000Z',
          adminId: 'admin-1',
          at: AT.toISOString(),
        },
      ],
    ]);
  });

  it.each([
    ['a kind that is neither', [{ kind: 'person', id: 'x' }], LATER(10).toISOString(), 'InvalidBeneficiary'],
    ['no beneficiary', [], LATER(10).toISOString(), 'BeneficiaryRequired'],
    ['an end that is no date', [ORG], 'soon', 'InvalidReservationEnd'],
    ['an end that has passed', [ORG], LATER(-1).toISOString(), 'ReservationEndNotInFuture'],
    ['an end past twelve months', [ORG], '2028-01-10T12:00:00.001Z', 'ReservationTooLong'],
  ])('refuses %s by its rule', (_, beneficiaries, until, rule) => {
    const made = FeatureActivation.create({
      feature: 'group-quotes',
      beneficiaries,
      until,
      adminId: 'admin-1',
      at: AT,
    });
    expect(made.isFailure() && made.error.type).toBe(rule);
  });

  it('takes an end exactly twelve months after the decision', () => {
    expect(reserved('2028-01-10T12:00:00.000Z').stateAt(AT)).toBe('reserved');
  });

  it('is never reserved again: FeatureAlreadyReserved while it runs, FeatureAlreadyOpen once its date passed', () => {
    const activation = reserved();
    expect(activation.reserve(decision()).error?.type).toBe('FeatureAlreadyReserved');
    expect(activation.reserve(decision(LATER(90))).error?.type).toBe('FeatureAlreadyOpen');
  });

  it('adds a beneficiary that shares the end, and refuses one named already', () => {
    const activation = reserved();

    expect(activation.addBeneficiary(ACCOUNT, decision()).isSuccess()).toBe(true);
    expect(activation.beneficiaries).toEqual([ORG, ACCOUNT]);
    expect(activation.pullDomainEvents().map(each => each.name)).toEqual(['FeatureBeneficiaryAddedEvent']);
    expect(activation.addBeneficiary(ACCOUNT, decision()).error?.type).toBe('AlreadyBeneficiary');
  });

  it('takes the last beneficiary out and is then open to nobody until its date, then to everyone', () => {
    const activation = reserved();

    expect(activation.removeBeneficiary(ORG, decision()).isSuccess()).toBe(true);
    expect(activation.pullDomainEvents().map(each => each.name)).toEqual(['FeatureBeneficiaryRemovedEvent']);
    expect(activation.stateAt(AT)).toBe('reserved');
    expect(activation.beneficiaries).toEqual([]);
    expect(activation.removeBeneficiary(ORG, decision()).error?.type).toBe('NotABeneficiary');
    expect(activation.stateAt(LATER(90))).toBe('open');
  });

  it('extends to a later end held to twelve months from the extension’s own date', () => {
    const activation = reserved(LATER(300).toISOString());

    expect(activation.extend(LATER(200).toISOString(), decision()).error?.type).toBe('ReservationEndNotLater');
    expect(activation.extend(LATER(400).toISOString(), decision()).error?.type).toBe('ReservationTooLong');
    // Sixty days on, twelve months reach further.
    expect(activation.extend(LATER(400).toISOString(), decision(LATER(60))).isSuccess()).toBe(true);
    expect(activation.pullDomainEvents().map(each => each.payload)).toEqual([
      {
        feature: 'group-quotes',
        from: LATER(300).toISOString(),
        until: LATER(400).toISOString(),
        adminId: 'admin-1',
        at: LATER(60).toISOString(),
      },
    ]);
  });

  it('opens early for good, and refuses every decision once open', () => {
    const activation = reserved();

    expect(activation.open(decision()).isSuccess()).toBe(true);
    expect(activation.pullDomainEvents().map(each => each.payload)).toEqual([
      { feature: 'group-quotes', adminId: 'admin-1', at: AT.toISOString() },
    ]);
    expect(activation.stateAt(AT)).toBe('open');
    for (const refused of [
      activation.open(decision()),
      activation.addBeneficiary(ACCOUNT, decision()),
      activation.removeBeneficiary(ORG, decision()),
      activation.extend(LATER(20).toISOString(), decision()),
      activation.reserve(decision()),
    ]) {
      expect(refused.error?.type).toBe('FeatureAlreadyOpen');
    }
  });

  it('opens a feature never reserved for good', () => {
    const activation = FeatureActivation.openNeverReserved('group-quotes', decision());
    expect(activation.stateAt(AT)).toBe('open');
    expect(activation.pullDomainEvents().map(each => each.name)).toEqual(['FeatureOpenedEvent']);
  });

  it('is told once per end thirty days before it, again for an end extended, and opens at its date', () => {
    const activation = reserved(LATER(40).toISOString(), [ORG, ACCOUNT]);

    expect(activation.sweep(LATER(9))).toBe(false);
    expect(activation.sweep(LATER(10))).toBe(true);
    expect(activation.pullDomainEvents().map(each => [each.name, each.payload])).toEqual([
      [
        'FeatureReservationEndingEvent',
        {
          feature: 'group-quotes',
          beneficiaries: [ORG, ACCOUNT],
          until: LATER(40).toISOString(),
          at: LATER(10).toISOString(),
        },
      ],
    ]);
    expect(activation.sweep(LATER(11))).toBe(false);

    expect(activation.extend(LATER(70).toISOString(), decision(LATER(11))).isSuccess()).toBe(true);
    activation.pullDomainEvents();
    expect(activation.sweep(LATER(39))).toBe(false);
    expect(activation.sweep(LATER(40))).toBe(true);
    expect(activation.pullDomainEvents().map(each => each.name)).toEqual(['FeatureReservationEndingEvent']);

    expect(activation.sweep(LATER(70))).toBe(true);
    expect(activation.pullDomainEvents().map(each => [each.name, each.payload])).toEqual([
      ['FeatureOpenedEvent', { feature: 'group-quotes', adminId: null, at: LATER(70).toISOString() }],
    ]);
    expect(activation.sweep(LATER(71))).toBe(false);
  });

  it('comes back from its snapshot as it was, recording nothing, and refuses a corrupted one', () => {
    const activation = reserved();
    const again = FeatureActivation.fromSnapshot({ ...activation.toSnapshot(), version: 3 });

    expect(again.toSnapshot()).toEqual({ ...activation.toSnapshot(), version: 3 });
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() => FeatureActivation.fromSnapshot({ ...activation.toSnapshot(), until: null })).toThrow();
    expect(() => FeatureActivation.fromSnapshot({ ...activation.toSnapshot(), status: 'gone' as never })).toThrow();
  });

  it('reads a passed date as open, naming nobody, before the sweep says so', () => {
    const record = {
      feature: 'group-quotes',
      status: 'reserved' as const,
      beneficiaries: [ORG],
      until: LATER(5).toISOString(),
      openedAt: null,
    };
    expect(standingAt(record, AT)).toEqual({
      state: 'reserved',
      until: record.until,
      beneficiaries: [ORG],
      openedAt: null,
    });
    expect(standingAt(record, LATER(5))).toEqual({
      state: 'open',
      until: record.until,
      beneficiaries: [],
      openedAt: record.until,
    });
    expect(standingAt(undefined, AT).state).toBe('unreserved');
  });

  it('binds an approval to how the feature stands: a decision taken since is another digest', () => {
    const activation = reserved();
    const feature = { name: 'group-quotes', description: 'Quotes for groups' };
    const before = featureViewOf(feature, { ...activation.toSnapshot() }, AT).digest;
    activation.addBeneficiary(ACCOUNT, decision());
    const after = featureViewOf(feature, { ...activation.toSnapshot() }, AT).digest;

    expect(before).not.toBe(after);
    expect(after).toBe(
      digestOfActivation({
        feature: 'group-quotes',
        state: 'reserved',
        until: LATER(90).toISOString(),
        beneficiaries: [ACCOUNT, ORG],
      }),
    );
  });

  it('reads a beneficiary from the one string a path says it in', () => {
    expect(beneficiaryFromKey('organisation:org-1').data).toEqual(ORG);
    expect(beneficiaryFromKey('account:a:b').data).toEqual({ kind: 'account', id: 'a:b' });
    expect(beneficiaryFromKey('org-1').error?.type).toBe('InvalidBeneficiary');
  });
});
