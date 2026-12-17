import { Id } from '@Architecture/Domain';

import { Experience } from './Experience';
import { checkAccess, checkDescription, checkPlace, checkPrice } from './ExperienceRules';
import { ExperienceActor } from './Organiser';
import { ReinstatementNote } from './ReinstatementNote';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const LATER = new Date('2026-12-18T10:00:00.000Z');
const ACCEPTED = { current: 'v1', accepted: 'v1' };
const typeOf = (error: unknown) => (error as { type?: string }).type;
const recorded = (experience: Experience) => experience.pullDomainEvents().map(event => event.constructor.name);
const alice: ExperienceActor = { id: new Id('alice'), permission: null };
const admin = new Id('admin');
const note = (text = 'The organiser fixed the description') => ReinstatementNote.create(text).data!;

/** A published experience of alice's, its facts pulled. */
function published(): Experience {
  const experience = Experience.draft({ by: alice, organisationId: null, at: NOW }).data!;
  experience.describe(
    alice,
    checkDescription({ defaultLanguage: 'fr', title: 'Kayak', description: 'Le port', categories: ['sport'] }).data!,
    NOW,
  );
  experience.locate(
    alice,
    checkPlace({
      latitude: 46.1591,
      longitude: -1.1517,
      address: 'Quai Duperré',
      city: 'La Rochelle',
      country: 'FR',
      timeZone: 'Europe/Paris',
    }).data!,
    NOW,
  );
  experience.setAccess(alice, checkAccess({ mode: 'free' }).data!, NOW);
  experience.price(alice, checkPrice({ free: true }).data!, NOW);
  experience.publish(alice, ACCEPTED, NOW);
  recorded(experience);
  return experience;
}

describe('Experience: moderation (the experience-catalog storm)', () => {
  it('is suspended by moderation apart from its status, once: a second suspension changes and records nothing', () => {
    const experience = published();
    expect(experience.suspendByModeration('rep-1', NOW)).toBe(true);
    expect(experience.toSnapshot()).toMatchObject({ status: 'published', suspendedAt: NOW.toISOString() });
    expect(experience.suspended).toBe(true);
    const events = experience.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['ExperienceSuspendedEvent']);
    expect(events[0].payload).toEqual({
      experienceId: experience._id.value,
      reportId: 'rep-1',
      at: NOW.toISOString(),
    });

    expect(experience.suspendByModeration('rep-2', LATER)).toBe(false);
    expect(experience.toSnapshot().suspendedAt).toBe(NOW.toISOString());
    expect(recorded(experience)).toEqual([]);
  });

  it('leaves an archived experience as it is', () => {
    const experience = published();
    experience.archive(alice, NOW);
    recorded(experience);
    expect(experience.suspendByModeration('rep-1', LATER)).toBe(false);
    expect(experience.toSnapshot().suspendedAt).toBeNull();
    expect(recorded(experience)).toEqual([]);
  });

  it('is not published by its organiser while suspended (ExperienceIsSuspendedByModeration), but is unpublished and archived', () => {
    const experience = published();
    experience.suspendByModeration('rep-1', NOW);
    expect(experience.unpublish(alice, NOW).isSuccess()).toBe(true);
    recorded(experience);
    expect(typeOf(experience.publish(alice, ACCEPTED, LATER).error)).toBe('ExperienceIsSuspendedByModeration');
    expect(recorded(experience)).toEqual([]);
    expect(experience.archive(alice, LATER).isSuccess()).toBe(true);
  });

  it('is reinstated by an administrator with a note: shown again as its status says, the fact kept for the audit log', () => {
    const experience = published();
    experience.suspendByModeration('rep-1', NOW);
    recorded(experience);

    const reinstated = experience.reinstate(note(), admin, LATER);
    expect(reinstated.data).toBe(experience._id.value);
    expect(experience.toSnapshot()).toMatchObject({ status: 'published', suspendedAt: null });
    const events = experience.pullDomainEvents();
    expect(events.map(event => event.constructor.name)).toEqual(['ExperienceReinstatedEvent']);
    expect(events[0].payload).toEqual({
      experienceId: experience._id.value,
      note: 'The organiser fixed the description',
      adminId: 'admin',
      at: LATER.toISOString(),
    });
    // Its organiser publishes it again, once reinstated, after unpublishing it.
    experience.unpublish(alice, LATER);
    expect(experience.publish(alice, ACCEPTED, LATER).isSuccess()).toBe(true);
  });

  it('refuses to reinstate one moderation did not suspend (ExperienceNotSuspendedByModeration), or an archived one', () => {
    const experience = published();
    expect(typeOf(experience.reinstate(note(), admin, LATER).error)).toBe('ExperienceNotSuspendedByModeration');
    experience.suspendByModeration('rep-1', NOW);
    experience.reinstate(note(), admin, LATER);
    expect(typeOf(experience.reinstate(note(), admin, LATER).error)).toBe('ExperienceNotSuspendedByModeration');

    const archived = published();
    archived.suspendByModeration('rep-1', NOW);
    archived.archive(alice, NOW);
    recorded(archived);
    expect(typeOf(archived.reinstate(note(), admin, LATER).error)).toBe('ExperienceIsArchived');
    expect(recorded(archived)).toEqual([]);
  });

  it('refuses a note outside 1 to 500 characters by name (InvalidReinstatementNote)', () => {
    expect(typeOf(ReinstatementNote.create('').error)).toBe('InvalidReinstatementNote');
    expect(typeOf(ReinstatementNote.create('x'.repeat(501)).error)).toBe('InvalidReinstatementNote');
    expect(typeOf(ReinstatementNote.create(undefined).error)).toBe('InvalidReinstatementNote');
    expect(ReinstatementNote.create('x'.repeat(500)).isSuccess()).toBe(true);
  });

  it('is rebuilt with its suspension, and refuses a suspension that is not a time', () => {
    const experience = published();
    experience.suspendByModeration('rep-1', NOW);
    const snapshot = experience.toSnapshot();
    expect(Experience.fromSnapshot(snapshot).suspended).toBe(true);
    expect(() => Experience.fromSnapshot({ ...snapshot, suspendedAt: 'never' })).toThrow('Corrupted experience');
  });
});
