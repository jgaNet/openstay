import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { DescribeExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandEvent';
import { DescribeExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/DescribeExperience/DescribeExperienceCommandHandler';
import { DraftExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandEvent';
import { DraftExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/DraftExperience/DraftExperienceCommandHandler';
import { LocateExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandEvent';
import { LocateExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/LocateExperience/LocateExperienceCommandHandler';
import { PriceExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandEvent';
import { PriceExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandHandler';
import { SetExperienceAccessCommandEvent } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandEvent';
import { SetExperienceAccessCommandHandler } from '@Contexts/Experiences/Application/Commands/SetExperienceAccess/SetExperienceAccessCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IApprovals } from '@Contexts/Experiences/Application/Ports/IApprovals';
import { TermsStanding } from '@Contexts/Experiences/Domain/Experience/AcceptedTerms';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { PublishExperienceCommandEvent } from './PublishExperienceCommandEvent';
import { PublishExperienceCommandHandler } from './PublishExperienceCommandHandler';

const NOW = new Date('2026-12-16T10:00:00.000Z');
const clock = () => NOW;
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;
/** Experiences' approvals, never asked here: these commands are sent without one. */
const noApprovals: IApprovals = {
  use: async () => Result.ok(),
  giveBack: async () => Result.ok(),
  settle: async () => Result.ok(),
};

/** The handlers over one store, Accounts answering `permissions` (account → permission in org-1) and `terms`. */
function handlers(
  permissions: Record<string, Permission> = {},
  terms: TermsStanding = { current: null, accepted: null },
) {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => terms,
    isAdministrator: async () => false,
  };
  return {
    experiences,
    draft: new DraftExperienceCommandHandler(experiences, organisers, clock),
    describe: new DescribeExperienceCommandHandler(experiences, organisers, clock),
    locate: new LocateExperienceCommandHandler(experiences, organisers, clock),
    access: new SetExperienceAccessCommandHandler(experiences, organisers, clock),
    price: new PriceExperienceCommandHandler(experiences, organisers, clock),
    publish: new PublishExperienceCommandHandler(experiences, organisers, clock, noApprovals),
  };
}

const describeBody = {
  defaultLanguage: 'fr',
  title: 'Balade en kayak',
  description: 'Deux heures autour du Vieux-Port',
  categories: ['nature', 'sport'],
};
const placeBody = {
  latitude: 46.1591,
  longitude: -1.1517,
  address: 'Quai Duperré',
  city: 'La Rochelle',
  country: 'FR',
  timeZone: 'Europe/Paris',
};

async function drafted(h: ReturnType<typeof handlers>, by: string, organisationId?: string): Promise<string> {
  const result = await h.draft.execute(
    DraftExperienceCommandEvent.set(organisationId ? { organisationId } : {}),
    context(by),
  );
  expect(result.isSuccess()).toBe(true);
  return (result.data as { id: string }).id;
}

async function readied(h: ReturnType<typeof handlers>, id: string, by: string) {
  expect(
    (await h.describe.execute(DescribeExperienceCommandEvent.set({ experienceId: id, ...describeBody }), context(by)))
      .data,
  ).toEqual({ id });
  expect(
    (await h.locate.execute(LocateExperienceCommandEvent.set({ experienceId: id, ...placeBody }), context(by))).data,
  ).toEqual({ id });
  expect(
    (
      await h.access.execute(
        SetExperienceAccessCommandEvent.set({ experienceId: id, mode: 'external', bookingUrl: 'https://k.example' }),
        context(by),
      )
    ).data,
  ).toEqual({ id });
  expect(
    (
      await h.price.execute(
        PriceExperienceCommandEvent.set({ experienceId: id, free: false, perAdult: 2500, currency: 'EUR' }),
        context(by),
      )
    ).data,
  ).toEqual({ id });
}

describe('The experience commands (the experience-catalog storm)', () => {
  it('drafts, describes, places, sets the access of and publishes an experience of its account, at the clock’s now', async () => {
    const h = handlers();
    const id = await drafted(h, 'alice');
    await readied(h, id, 'alice');
    expect(
      (await h.publish.execute(PublishExperienceCommandEvent.set({ experienceId: id }), context('alice'))).data,
    ).toEqual({
      id,
    });
    expect(h.experiences.kept.get(id)).toMatchObject({
      accountId: 'alice',
      organisationId: null,
      status: 'published',
      draftedAt: NOW.toISOString(),
      publishedAt: NOW.toISOString(),
      access: { mode: 'external', bookingUrl: 'https://k.example' },
      price: { free: false, perAdult: 2500, perChild: null, currency: 'EUR' },
      version: 6,
    });
  });

  it('refuses a caller nobody signed in, an experience that is not there and an account that is not its organiser', async () => {
    const h = handlers();
    expect(typeOf((await h.draft.execute(DraftExperienceCommandEvent.set({}), context())).error)).toBe('NotAllowed');
    expect(
      typeOf(
        (await h.publish.execute(PublishExperienceCommandEvent.set({ experienceId: 'nope' }), context('alice'))).error,
      ),
    ).toBe('NotFound');
    const id = await drafted(h, 'alice');
    expect(
      typeOf(
        (
          await h.describe.execute(
            DescribeExperienceCommandEvent.set({ experienceId: id, ...describeBody }),
            context('bob'),
          )
        ).error,
      ),
    ).toBe('NotAnExperienceOrganiser');
    expect(h.experiences.kept.get(id)?.description).toBeNull();
  });

  it('lets an owner or a manager of the organisation act, never a viewer', async () => {
    const h = handlers({ owner: 'owner', manager: 'manager', viewer: 'viewer' });
    expect(
      typeOf(
        (await h.draft.execute(DraftExperienceCommandEvent.set({ organisationId: 'org-1' }), context('viewer'))).error,
      ),
    ).toBe('NotAnExperienceOrganiser');
    const id = await drafted(h, 'owner', 'org-1');
    await readied(h, id, 'manager');
    expect(
      typeOf(
        (await h.publish.execute(PublishExperienceCommandEvent.set({ experienceId: id }), context('viewer'))).error,
      ),
    ).toBe('NotAnExperienceOrganiser');
    expect(
      (
        await h.publish.execute(PublishExperienceCommandEvent.set({ experienceId: id }), context('manager'))
      ).isSuccess(),
    ).toBe(true);
    expect(h.experiences.kept.get(id)).toMatchObject({
      accountId: 'owner',
      organisationId: 'org-1',
      status: 'published',
    });
  });

  it('refuses each value by its rule, as the operation’s error, and changes nothing', async () => {
    const h = handlers();
    const id = await drafted(h, 'alice');
    const describe = (change: Record<string, unknown>) =>
      h.describe.execute(
        DescribeExperienceCommandEvent.set({ experienceId: id, ...describeBody, ...change }),
        context('alice'),
      );
    expect(typeOf((await describe({ categories: ['beaches'] })).error)).toBe('InvalidCategories');
    expect(typeOf((await describe({ title: '' })).error)).toBe('InvalidTitle');
    const locate = (change: Record<string, unknown>) =>
      h.locate.execute(
        LocateExperienceCommandEvent.set({ experienceId: id, ...placeBody, ...change }),
        context('alice'),
      );
    expect(typeOf((await locate({ timeZone: 'Somewhere' })).error)).toBe('InvalidTimeZone');
    expect(typeOf((await locate({ country: 'ZZ' })).error)).toBe('InvalidCountry');
    const access = (mode: string, bookingUrl?: string) =>
      h.access.execute(SetExperienceAccessCommandEvent.set({ experienceId: id, mode, bookingUrl }), context('alice'));
    expect(typeOf((await access('akoste')).error)).toBe('UnknownAccessMode');
    expect(typeOf((await access('external')).error)).toBe('BookingAddressMissing');
    expect(typeOf((await access('external', 'http://k.example')).error)).toBe('InvalidBookingAddress');
    expect(h.experiences.kept.get(id)).toMatchObject({ description: null, place: null, access: null, version: 1 });
  });

  it('publishes only a complete draft, for a caller who accepted the terms in force, and only once', async () => {
    const refusing = handlers({}, { current: 'v2', accepted: 'v1' });
    const id = await drafted(refusing, 'alice');
    const publish = () =>
      refusing.publish.execute(PublishExperienceCommandEvent.set({ experienceId: id }), context('alice'));
    expect(typeOf((await publish()).error)).toBe('ExperienceDescriptionMissing');
    await readied(refusing, id, 'alice');
    expect(typeOf((await publish()).error)).toBe('TermsNotAccepted');

    const h = handlers({}, { current: 'v2', accepted: 'v2' });
    const other = await drafted(h, 'alice');
    await readied(h, other, 'alice');
    const again = () => h.publish.execute(PublishExperienceCommandEvent.set({ experienceId: other }), context('alice'));
    expect((await again()).isSuccess()).toBe(true);
    expect(typeOf((await again()).error)).toBe('ExperienceCannotBePublished');
  });
});
