import { Id } from '@Architecture/Domain';

import { UnknownSetting } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';

import { SettingCatalogue } from './SettingCatalogue';
import { SettingProposal } from './SettingProposal';
import {
  InvalidSettingLabel,
  InvalidSettingName,
  InvalidSettingRefusalReason,
  InvalidSettingWording,
  SettingAlreadyListed,
  SettingAlreadyProposed,
  SettingProposalAlreadyDecided,
  SettingRefused,
  TooManySettingProposals,
  UnknownSettingFamily,
} from './SettingProposalExceptions';
import { settingKeyOf, SettingWording } from './SettingWording';

const AT = new Date('2026-12-06T10:00:00Z');
const admin = new Id('admin-1');
const catalogue = new SettingCatalogue(
  new Set(['seaside', 'lakeside']),
  new Map([
    ['borddemer', { listed: 'seaside' }],
    ['seaside', { listed: 'seaside' }],
    ['igloo', { refused: true as const }],
  ]),
);

const wording = (text: string) => SettingWording.from(text).data as SettingWording;
const opened = () => SettingProposal.open(wording('Maison sur pilotis'), 'place', AT);

describe('SettingWording (ADR 124)', () => {
  it('reads two wordings as one, case, accents, spaces and hyphens aside', () => {
    expect(settingKeyOf('Maison sur pilotis')).toBe(settingKeyOf('maison-sur-pilotis'));
    expect(settingKeyOf('Été  indien')).toBe(settingKeyOf('ETE-INDIEN'));
    expect(settingKeyOf("Bord d'eau")).toBe('borddeau');
  });

  it('is 1 to 40 characters, trimmed, and not only spaces or punctuation', () => {
    expect(wording('  Lac   gelé ').text).toBe('Lac gelé');
    for (const raw of ['', '   ', '--', 'x'.repeat(41), 42, null]) {
      expect(SettingWording.from(raw).error).toBeInstanceOf(InvalidSettingWording);
    }
  });
});

describe('SettingProposal (ADR 124)', () => {
  it('is opened by the first listing that proposes the words, and records it', () => {
    const proposal = opened();
    expect(proposal.key).toBe('maisonsurpilotis');
    expect(proposal.decision).toBeNull();
    expect(proposal.setting).toBeNull();
    expect(proposal.pullDomainEvents().map(event => event.name)).toEqual(['SettingProposalOpenedEvent']);
  });

  it('is accepted under a name, a family and two labels, once', () => {
    const proposal = opened();
    proposal.pullDomainEvents();
    const accepted = proposal.accept(
      { name: 'stilt-house', family: 'place', labels: { fr: 'Maison sur pilotis', en: 'Stilt house' } },
      catalogue,
      admin,
      AT,
    );
    expect(accepted.isSuccess()).toBe(true);
    expect(proposal.setting).toBe('stilt-house');
    expect(proposal.pullDomainEvents().map(event => event.name)).toEqual(['SettingProposalAcceptedEvent']);

    expect(proposal.refuse('Too late', admin, AT).error).toBeInstanceOf(SettingProposalAlreadyDecided);
    expect(proposal.merge('seaside', catalogue, admin, AT).error).toBeInstanceOf(SettingProposalAlreadyDecided);
  });

  it('refuses an acceptance with a bad name, a listed name, an unknown family or a missing label', () => {
    const labels = { fr: 'Pilotis', en: 'Stilts' };
    const accept = (name: unknown, family: unknown, given = labels) =>
      opened().accept({ name, family, labels: given }, catalogue, admin, AT).error;
    expect(accept('Stilt House', 'place')).toBeInstanceOf(InvalidSettingName);
    expect(accept('s', 'place')).toBeInstanceOf(InvalidSettingName);
    expect(accept('seaside', 'place')).toBeInstanceOf(SettingAlreadyListed);
    expect(accept('stilts', 'moon')).toBeInstanceOf(UnknownSettingFamily);
    expect(accept('stilts', 'place', { fr: ' ', en: 'Stilts' })).toBeInstanceOf(InvalidSettingLabel);
    expect(accept('stilts', 'place', { fr: 'Pilotis', en: 'x'.repeat(41) })).toBeInstanceOf(InvalidSettingLabel);
  });

  it('is merged into a setting of the list only', () => {
    const proposal = opened();
    expect(proposal.merge('volcano', catalogue, admin, AT).error).toBeInstanceOf(UnknownSetting);
    expect(proposal.merge('lakeside', catalogue, admin, AT).isSuccess()).toBe(true);
    expect(proposal.setting).toBe('lakeside');
  });

  it('is refused with a reason of 1 to 500 characters, and gives no setting', () => {
    const proposal = opened();
    expect(proposal.refuse(' ', admin, AT).error).toBeInstanceOf(InvalidSettingRefusalReason);
    expect(proposal.refuse('x'.repeat(501), admin, AT).error).toBeInstanceOf(InvalidSettingRefusalReason);
    expect(proposal.refuse('Not a setting', admin, AT).isSuccess()).toBe(true);
    expect(proposal.setting).toBeNull();
  });

  it('is rebuilt from its snapshot as it was, and records nothing', () => {
    const proposal = opened();
    proposal.merge('lakeside', catalogue, admin, AT);
    const rebuilt = SettingProposal.fromSnapshot(proposal.toSnapshot());
    expect(rebuilt.toSnapshot()).toEqual(proposal.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => SettingProposal.fromSnapshot({ ...proposal.toSnapshot(), family: 'moon' })).toThrow();
  });
});

describe('Listing proposes a setting (ADR 124)', () => {
  const host = new Id('host-1');
  const asHost = { id: host, managesOrganisation: false };
  const description = ListingDescription.create({
    title: 'A hut on the lagoon',
    city: 'Arcachon',
    capacity: 2,
    nightlyPrice: 9000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  }).data as ListingDescription;

  function listing(): Listing {
    const made = Listing.create({ hostId: host, description });
    made.pullDomainEvents();
    return made;
  }

  it('shows the proposal at once, and refuses the same words twice and a fourth one', () => {
    const made = listing();
    expect(made.proposeSetting(asHost, wording('Maison sur pilotis'), 'place', catalogue, AT).isSuccess()).toBe(true);
    expect(made.pullDomainEvents().map(event => event.name)).toEqual(['SettingProposedEvent']);
    expect(made.toSnapshot().proposedSettings).toHaveLength(1);

    expect(made.proposeSetting(asHost, wording('maison-sur-pilotis'), 'place', catalogue, AT).error).toBeInstanceOf(
      SettingAlreadyProposed,
    );
    made.proposeSetting(asHost, wording('Cabane de pêcheur'), 'place', catalogue, AT);
    made.proposeSetting(asHost, wording('Vue sur le bassin'), 'view', catalogue, AT);
    expect(made.proposeSetting(asHost, wording('Parc à huîtres'), 'nearby', catalogue, AT).error).toBeInstanceOf(
      TooManySettingProposals,
    );
  });

  it('refuses words already listed or already refused, and a caller who is not its host', () => {
    const made = listing();
    expect(made.proposeSetting(asHost, wording('Bord de mer'), 'surroundings', catalogue, AT).error).toBeInstanceOf(
      SettingAlreadyListed,
    );
    expect(made.proposeSetting(asHost, wording('Igloo'), 'place', catalogue, AT).error).toBeInstanceOf(SettingRefused);
    const stranger = { id: new Id('someone-else'), managesOrganisation: false };
    expect(made.proposeSetting(stranger, wording('Pilotis'), 'place', catalogue, AT).isFailure()).toBe(true);
  });

  it('is settled by the decision: the proposal leaves, an accepted or merged setting joins its settings', () => {
    const made = listing();
    made.proposeSetting(asHost, wording('Maison sur pilotis'), 'place', catalogue, AT);
    made.proposeSetting(asHost, wording('Igloo de luxe'), 'place', catalogue, AT);
    made.pullDomainEvents();

    const decision = {
      proposalId: 'p-1',
      outcome: 'accepted' as const,
      labels: { fr: 'Pilotis', en: 'Stilts' },
      reason: null,
    };
    expect(made.settleProposedSetting('maisonsurpilotis', { ...decision, setting: 'stilt-house' })).toBe(true);
    expect(made.settleProposedSetting('maisonsurpilotis', { ...decision, setting: 'stilt-house' })).toBe(false);
    expect(
      made.settleProposedSetting('igloodeluxe', {
        proposalId: 'p-2',
        outcome: 'refused',
        setting: null,
        labels: null,
        reason: 'No',
      }),
    ).toBe(true);

    const snapshot = made.toSnapshot();
    expect(snapshot.proposedSettings).toEqual([]);
    expect(snapshot.settings).toEqual(['stilt-house']);
    expect(made.pullDomainEvents().map(event => event.name)).toEqual([
      'ProposedSettingSettledEvent',
      'ProposedSettingSettledEvent',
    ]);
  });
});
