import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { PriceExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandEvent';
import { PriceExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { checkDescription } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { TranslateExperienceCommandEvent } from './TranslateExperienceCommandEvent';
import { TranslateExperienceCommandHandler } from './TranslateExperienceCommandHandler';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const clock = () => NOW;
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

/** The handlers over one store holding an experience of alice's, described in French; Accounts answering `permissions`. */
async function handlers(permissions: Record<string, Permission> = {}) {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const alice = { id: new Id('alice'), permission: null };
  const experience = Experience.draft({ by: alice, organisationId: null, at: NOW }).data!;
  experience.describe(
    alice,
    checkDescription({
      defaultLanguage: 'fr',
      title: 'Balade en kayak',
      description: 'Deux heures autour du Vieux-Port',
      categories: ['nature'],
    }).data!,
    NOW,
  );
  await experiences.save(experience);
  return {
    id: experience._id.value,
    experiences,
    translate: new TranslateExperienceCommandHandler(experiences, organisers, clock),
    price: new PriceExperienceCommandHandler(experiences, organisers, clock),
  };
}

describe('TranslateExperienceCommandHandler and PriceExperienceCommandHandler (the experience-catalog storm)', () => {
  it('translates an experience for its organiser at the clock’s now, replacing a translation in the same language', async () => {
    const h = await handlers();
    const translate = (language: string, title: string, by = 'alice') =>
      h.translate.execute(
        TranslateExperienceCommandEvent.set({ experienceId: h.id, language, title, description: 'Two hours' }),
        context(by),
      );
    expect((await translate('en', 'Kayak tour')).data).toEqual({ id: h.id });
    expect((await translate('EN', 'Kayaking')).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)?.translations).toEqual([
      { language: 'en', title: 'Kayaking', description: 'Two hours' },
    ]);

    expect(typeOf((await translate('fr', 'Kayak')).error)).toBe('TranslationInDefaultLanguage');
    expect(typeOf((await translate('english', 'Kayak')).error)).toBe('InvalidLanguage');
    expect(typeOf((await translate('de', ' ')).error)).toBe('InvalidTitle');
    expect(typeOf((await translate('de', 'Kajak', 'bob')).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf((await translate('de', 'Kajak', '')).error)).toBe('NotAllowed');
    expect(h.experiences.kept.get(h.id)?.translations).toHaveLength(1);
  });

  it('prices an experience for its organiser, free or per person in a known currency, refusing each wrong value by name', async () => {
    const h = await handlers({ manager: 'manager' });
    const price = (body: Record<string, unknown>, by = 'alice') =>
      h.price.execute(PriceExperienceCommandEvent.set({ experienceId: h.id, free: false, ...body }), context(by));
    expect((await price({ perAdult: 2500, perChild: 1200, currency: 'EUR' })).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)?.price).toEqual({
      free: false,
      perAdult: 2500,
      perChild: 1200,
      currency: 'EUR',
    });
    expect((await price({ free: true })).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)?.price).toEqual({ free: true });

    expect(typeOf((await price({ perAdult: 0, currency: 'EUR' })).error)).toBe('InvalidPrice');
    expect(typeOf((await price({ perAdult: 2500, currency: 'USD' })).error)).toBe('UnknownCurrency');
    expect(typeOf((await price({ free: true }, 'bob')).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf((await price({ free: true }, 'manager')).error)).toBe('NotAnExperienceOrganiser');
    expect(h.experiences.kept.get(h.id)?.price).toEqual({ free: true });
  });
});
