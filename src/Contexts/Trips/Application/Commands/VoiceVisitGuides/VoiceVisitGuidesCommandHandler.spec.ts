import { EventEmitter } from 'events';
import { expect, jest } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';

import { INarrationSounds } from '@Contexts/Trips/Application/Ports/INarrationSounds';
import {
  INarrationVoice,
  NarrationSaid,
  NarrationVoiceAbsent,
  NarrationVoiceUnavailable,
} from '@Contexts/Trips/Application/Ports/INarrationVoice';
import { VisitGuideInput } from '@Contexts/Trips/Domain/VisitGuide/DTOs';
import { VisitGuideVoicedEvent } from '@Contexts/Trips/Domain/VisitGuide/VisitGuideEvents';
import { VisitGuide } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';
import { VISIT_GUIDES_FORGET_UNHEARD_ATTEMPTS } from '@Contexts/Trips/Infrastructure/TripsSchema';
import { PostgresTrips } from '@Contexts/Trips/Infrastructure/PostgresTrips';
import { PostgresVisitGuides } from '@Contexts/Trips/Infrastructure/PostgresVisitGuides';
import { RemoveGuideSoundsOnGuideRemovedHandler } from '@Contexts/Trips/Application/Events/RemoveGuideSoundsOnGuideRemovedHandler';

import { VoiceVisitGuidesCommandEvent } from './VoiceVisitGuidesCommandEvent';
import { VoiceVisitGuidesCommandHandler } from './VoiceVisitGuidesCommandHandler';

/**
 * The sweep of ADR 240 on a real database, a voice and a store of its own: each narration a guide owes is said once and its sound kept
 * and recorded; a voice that does not answer is asked again at the next run, three times at most; a revised narration's old sound and
 * a removed guide's sounds leave the store; a server with no voice asks nothing.
 */
const AT = new Date('2027-07-01T10:00:00Z');

const input = (narration = 'Levez les yeux… Voyez-vous les arcades ?', language = 'fr'): VisitGuideInput => ({
  language,
  title: 'Fort Vauban',
  steps: [
    { title: 'L’esplanade', history: 'Le fort domine l’estuaire.', sourceIds: ['s1'] },
    { title: 'Le donjon', history: 'Un donjon carré.', narration, sourceIds: ['s1'] },
  ],
  sources: [{ id: 's1', title: 'Fort Vauban', url: 'https://example.org/fort' }],
});

/** A voice that says what it is asked, or that does not answer while `down`. */
class TestVoice implements INarrationVoice {
  configured = true;
  down = false;
  absent = false;
  said: { text: string; language: string }[] = [];
  async say(text: string, language: string): Promise<IResult<NarrationSaid>> {
    if (this.absent) return Result.fail(new NarrationVoiceAbsent('ENOTFOUND'));
    this.said.push({ text, language });
    if (this.down) return Result.fail(new NarrationVoiceUnavailable('down'));
    return Result.ok({ bytes: new TextEncoder().encode(text), seconds: text.length / 10 });
  }
}

/** A store in memory. */
class TestSounds implements INarrationSounds {
  files = new Map<string, Uint8Array>();
  async keepSound(file: string, bytes: Uint8Array) {
    this.files.set(file, bytes);
    return Result.ok({ url: `https://store.test/${file}` });
  }
  async dropSound(file: string) {
    this.files.delete(file);
    return Result.ok(undefined);
  }
}

describe('VoiceVisitGuidesCommandHandler (ADR 240)', () => {
  let database: PostgresDatabase;
  let guides: PostgresVisitGuides;
  let bus: InMemoryEventBus;
  let voice: TestVoice;
  let sounds: TestSounds;

  const context = () =>
    new ExecutionContext({
      traceId: 'voice',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });
  const run = async (handler = new VoiceVisitGuidesCommandHandler(guides, voice, sounds, () => AT)) => {
    const done = await handler.handle(bus.publish(VoiceVisitGuidesCommandEvent.set({}), context()));
    return done.result?.isSuccess() ? done.result.data : done.result?.error;
  };
  const saved = async (guide: VisitGuideInput = input()) => {
    const written = VisitGuide.write({ tripId: 'T1', visitId: 'V1', by: 'owner', guide, at: AT });
    if (written.isFailure()) throw written.error;
    written.data.pullDomainEvents();
    expect((await guides.save(written.data)).isSuccess()).toBe(true);
    return (await guides.findByVisit('V1'))!;
  };

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    // The guides' migrations read the trips' table: it is declared first, as the module does.
    new PostgresTrips(database);
    guides = new PostgresVisitGuides(database);
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => AT });
    voice = new TestVoice();
    sounds = new TestSounds();
    await database.migrate();
  });

  afterEach(() => database.close());

  it('says each narration owed once, keeps its sound, records it on the guide, and owes nothing more', async () => {
    const guide = await saved();
    expect(await run()).toEqual({ voiced: 2, missed: 0 });
    expect(voice.said).toEqual([
      { text: 'L’esplanade.\nLe fort domine l’estuaire.', language: 'fr' },
      { text: 'Le donjon.\nLevez les yeux… Voyez-vous les arcades ?', language: 'fr' },
    ]);
    const sound = (await guides.findByVisit('V1'))!.sounds();
    expect([...sound.values()].map(s => s.url)).toEqual([...sounds.files.keys()].map(f => `https://store.test/${f}`));
    expect([...sounds.files.keys()].every(f => f.startsWith(`guides/${guide.id}/`) && f.endsWith('.mp3'))).toBe(true);
    // Nothing is owed any more: the next run reads no guide and asks nothing.
    expect(await guides.owingVoices(10)).toEqual([]);
    expect(await run()).toEqual({ voiced: 0, missed: 0 });
    expect(voice.said).toHaveLength(2);
  });

  it('tells who saved the guide once its every step is said (ADR 241), with the guide it is about', async () => {
    const guide = await saved();
    const told: VisitGuideVoicedEvent[] = [];
    const pull = VisitGuide.prototype.pullDomainEvents;
    const spy = jest.spyOn(VisitGuide.prototype, 'pullDomainEvents').mockImplementation(function (this: VisitGuide) {
      const events = pull.call(this);
      told.push(...events.filter((e): e is VisitGuideVoicedEvent => e instanceof VisitGuideVoicedEvent));
      return events;
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    expect(told.map(e => e.payload)).toEqual([
      expect.objectContaining({ guideId: guide.id, accountId: 'owner', tripId: 'T1', visitId: 'V1', steps: 2 }),
    ]);
  });

  it('asks a narration the voice did not say again at the next run, three times at most', async () => {
    await saved();
    voice.down = true;
    for (let i = 0; i < 3; i++) expect(await run()).toEqual({ voiced: 0, missed: 1 });
    // The first narration was given up: the next run asks the second, then the first is the device's for good.
    expect(await run()).toEqual({ voiced: 0, missed: 1 });
    voice.down = false;
    expect(await run()).toEqual({ voiced: 1, missed: 0 });
    expect(voice.said.map(s => s.text.split('\n')[0])).toEqual([
      'L’esplanade.',
      'L’esplanade.',
      'L’esplanade.',
      'Le donjon.',
      'Le donjon.',
    ]);
    expect((await guides.findByVisit('V1'))!.sounds().size).toBe(1);
    expect(await guides.owingVoices(10)).toEqual([]);
  });

  it('counts no attempt while there is no voice to ask, and says every narration once there is one', async () => {
    await saved();
    voice.absent = true;
    for (let i = 0; i < 5; i++) expect(await run()).toEqual({ voiced: 0, missed: 0 });
    voice.absent = false;
    expect(await run()).toEqual({ voiced: 2, missed: 0 });
    expect((await guides.findByVisit('V1'))!.sounds().size).toBe(2);
  });

  it('forgets once the attempts counted while no voice could be asked', async () => {
    await saved();
    voice.down = true;
    for (let i = 0; i < 3; i++) await run();
    expect(await guides.owingVoices(10)).toHaveLength(1);
    // The migration as the server runs it, on the guides' table of the context's schema.
    await database.exec(
      VISIT_GUIDES_FORGET_UNHEARD_ATTEMPTS[1].replace('UPDATE visit_guides', 'UPDATE trips.visit_guides'),
    );
    voice.down = false;
    expect(await run()).toEqual({ voiced: 2, missed: 0 });
  });

  it('clears the flag of a guide read as owing a sound that owes none', async () => {
    await saved();
    await run();
    await database.exec(`UPDATE trips.visit_guides SET voice_owed = true`);
    expect(await guides.owingVoices(10)).toHaveLength(1);
    await run();
    expect(await guides.owingVoices(10)).toEqual([]);
  });

  it('says a revised narration again, and its old sound leaves the store once the new one is kept', async () => {
    await saved();
    await run();
    const before = new Set(sounds.files.keys());
    const guide = (await guides.findByVisit('V1'))!;
    const steps = guide.toSnapshot().steps;
    guide.revise({
      by: 'owner',
      guide: {
        ...input('Regardez en haut.'),
        steps: input('Regardez en haut.').steps.map((s, i) => ({ ...s, id: steps[i].id })),
      },
      at: AT,
    });
    expect((await guides.save(guide)).isSuccess()).toBe(true);
    expect(await run()).toEqual({ voiced: 1, missed: 0 });
    expect(voice.said.at(-1)!.text).toBe('Le donjon.\nRegardez en haut.');
    const after = new Set(sounds.files.keys());
    expect(after.size).toBe(2);
    expect([...before].filter(f => !after.has(f))).toHaveLength(1);
  });

  it('removes a removed guide’s sounds from the store', async () => {
    await saved();
    await run();
    const guide = (await guides.findByVisit('V1'))!;
    guide.remove({ by: 'owner', at: AT });
    const [removed] = guide.pullDomainEvents();
    await new RemoveGuideSoundsOnGuideRemovedHandler(sounds).execute(removed as never);
    expect(sounds.files.size).toBe(0);
  });

  it('asks nothing in a language the voice does not tell, nor on a server with no voice', async () => {
    await saved(input(undefined, 'de'));
    expect(await guides.owingVoices(10)).toEqual([]);
    voice.configured = false;
    expect(await run()).toEqual({ voiced: 0, missed: 0 });
    expect(voice.said).toEqual([]);
  });
});
