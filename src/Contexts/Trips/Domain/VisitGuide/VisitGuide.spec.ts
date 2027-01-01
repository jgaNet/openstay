import { VisitGuideInput } from './DTOs';
import { VisitGuide } from './VisitGuide';
import {
  VisitGuideMovedEvent,
  VisitGuideRemovedEvent,
  VisitGuideRevisedEvent,
  VisitGuideSavedEvent,
  VisitGuideSharedEvent,
  VisitGuideStepVoicedEvent,
  VisitGuideUnsharedEvent,
  VisitGuideVoicedEvent,
} from './VisitGuideEvents';

const AT = new Date('2026-12-30T08:00:00Z');
const LATER = new Date('2026-12-30T09:00:00Z');
const OWNER = 'account-1';

const guide = (over: Partial<VisitGuideInput> = {}): VisitGuideInput => ({
  language: 'fr',
  title: 'Fort Vauban',
  introduction: 'Un fort au bord de l’océan.',
  steps: [
    { title: 'L’esplanade', history: 'Le fort domine l’estuaire.', sourceIds: ['s1'] },
    {
      title: 'Le donjon',
      history: 'Un donjon carré du XVe siècle.',
      narration: 'Levez les yeux.',
      sourceIds: ['s1', 's2'],
    },
  ],
  sources: [
    { id: 's1', title: 'Fort Vauban', publisher: 'Ville de Fouras', url: 'https://example.org/fort', type: 'monument' },
    { id: 's2', title: 'Fouras', url: 'https://fr.wikipedia.org/wiki/Fouras', type: 'encyclopedia' },
  ],
  ...over,
});

const written = (input: VisitGuideInput = guide()) => {
  const result = VisitGuide.write({ tripId: 'T1', visitId: 'V1', by: OWNER, guide: input, at: AT });
  if (result.isFailure()) throw new Error(result.error.message);
  return result.data;
};

const refusal = (input: VisitGuideInput) => {
  const result = VisitGuide.write({ tripId: 'T1', visitId: 'V1', by: OWNER, guide: input, at: AT });
  return result.isFailure() ? result.error : null;
};

describe('VisitGuide: a visit’s guide, written all at once', () => {
  it('is written with its steps in their order, each with an id of its own, and records that it was saved', () => {
    const g = written();
    const s = g.toSnapshot();
    expect(s.steps.map(x => x.title)).toEqual(['L’esplanade', 'Le donjon']);
    expect(new Set(s.steps.map(x => x.id)).size).toBe(2);
    expect(s.steps[1]).toMatchObject({ narration: 'Levez les yeux.', whatToSee: [], whatToKnow: [], location: null });
    expect(s.sources[1]).toMatchObject({ publisher: null, accessedAt: null, type: 'encyclopedia' });
    expect(s.steps[0].photo).toBeNull();
    expect(g.pullDomainEvents().map(e => e.constructor)).toEqual([VisitGuideSavedEvent]);
  });

  it('says how long it takes as given, else as its steps add up, else as reading it aloud takes', () => {
    expect(written(guide({ minutes: 60 })).toSnapshot().minutes).toBe(60);
    const steps = guide().steps.map(s => ({ ...s, minutes: 10 }));
    expect(written(guide({ steps })).toSnapshot().minutes).toBe(20);
    expect(written().toSnapshot().minutes).toBe(1);
  });

  it('keeps far more than a visit’s note: six steps of long text, over 2,000 characters', () => {
    const long = 'Une phrase vérifiée dans la source citée. '.repeat(40);
    const steps = Array.from({ length: 6 }, (_, i) => ({ title: `Étape ${i + 1}`, history: long, sourceIds: ['s1'] }));
    const g = written(guide({ steps }));
    expect(JSON.stringify(g.toSnapshot()).length).toBeGreaterThan(6 * 1600);
    expect(g.toSnapshot().steps).toHaveLength(6);
  });

  it.each([
    ['no step', guide({ steps: [] }), 'at least one step'],
    ['no source', guide({ sources: [] }), 'at least one source'],
    [
      'a step citing a source the guide lacks',
      guide({ steps: [{ title: 'A', history: 'B', sourceIds: ['s9'] }] }),
      's9',
    ],
    ['two sources of one id', guide({ sources: [guide().sources[0], guide().sources[0]] }), 'two sources'],
    [
      'a source that is no http(s) address',
      guide({ sources: [{ id: 's1', title: 'x', url: 'javascript:alert(1)' }] }),
      'http',
    ],
    ['a language that is none', guide({ language: 'français' }), 'language'],
    ['a step without history', guide({ steps: [{ title: 'A', history: ' ', sourceIds: [] }] }), 'history'],
    ['a duration of no minutes', guide({ minutes: 0 }), 'minutes'],
    [
      'a location off the earth',
      guide({ steps: [{ title: 'A', history: 'B', location: { lat: 91, lng: 0 } }] }),
      'location',
    ],
    [
      'a photo from elsewhere than Wikimedia Commons',
      guide({ steps: [{ title: 'A', history: 'B', photo: { url: 'https://example.org/a.jpg', credit: 'Me' } }] }),
      'Wikimedia Commons',
    ],
    [
      'a photo without its credit',
      guide({
        steps: [{ title: 'A', history: 'B', photo: { url: 'https://upload.wikimedia.org/a.jpg', credit: ' ' } }],
      }),
      'credits',
    ],
    ['a step id the guide does not have', guide({ steps: [{ id: 'nope', title: 'A', history: 'B' }] }), 'nope'],
    ['21 steps', guide({ steps: Array.from({ length: 21 }, () => ({ title: 'A', history: 'B' })) }), 'at most 20'],
  ])('is refused InvalidGuide with %s', (_, input, reason) => {
    const error = refusal(input);
    expect(error?.type).toBe('InvalidGuide');
    expect(error?.message).toContain(reason);
  });

  it('is refused InvalidGuide past 80,000 characters in all', () => {
    const history = 'x'.repeat(4900);
    const steps = Array.from({ length: 20 }, (_, i) => ({ title: `S${i}`, history, narration: history }));
    expect(refusal(guide({ steps }))?.type).toBe('InvalidGuide');
  });
});

describe('VisitGuide: revised', () => {
  it('keeps the ids of the steps it keeps, by their id or by their title, and gives a new one to a new step', () => {
    const g = written();
    const [first, second] = g.toSnapshot().steps;
    g.pullDomainEvents();
    const revised = g.revise({
      by: 'account-2',
      guide: guide({
        steps: [
          { id: second.id, title: 'Le donjon médiéval', history: 'Revu.', sourceIds: ['s2'] },
          { title: 'L’esplanade', history: 'Revue aussi.' },
          { title: 'Les remparts', history: 'Nouveaux.' },
        ],
      }),
      expectedVersion: 0,
      at: LATER,
    });
    expect(revised.isSuccess() && revised.data).toEqual({ id: g.id, version: 1, changed: true });
    const ids = g.toSnapshot().steps.map(s => s.id);
    expect(ids.slice(0, 2)).toEqual([second.id, first.id]);
    expect([first.id, second.id]).not.toContain(ids[2]);
    expect(g.toSnapshot()).toMatchObject({ updatedBy: 'account-2', updatedAt: LATER.toISOString(), createdBy: OWNER });
    expect(g.pullDomainEvents().map(e => e.constructor)).toEqual([VisitGuideRevisedEvent]);
  });

  it('given the same guide again, changes nothing and records nothing: a save sent twice is one save', () => {
    const g = written();
    g.pullDomainEvents();
    const again = g.revise({ by: OWNER, guide: guide(), expectedVersion: 7, at: LATER });
    expect(again.isSuccess() && again.data).toEqual({ id: g.id, version: 0, changed: false });
    expect(g.pullDomainEvents()).toEqual([]);
  });

  it('is refused GuideChanged when it was saved by someone else since the version its writer read', () => {
    const g = VisitGuide.fromSnapshot({ ...written().toSnapshot(), version: 3 });
    const stale = g.revise({ by: OWNER, guide: guide({ title: 'Autre' }), expectedVersion: 2, at: LATER });
    expect(stale.isFailure() && stale.error.type).toBe('GuideChanged');
    const first = VisitGuide.write({
      tripId: 'T1',
      visitId: 'V1',
      by: OWNER,
      guide: guide(),
      expectedVersion: 2,
      at: AT,
    });
    expect(first.isFailure() && first.error.type).toBe('GuideChanged');
  });
});

describe('VisitGuide: removed and rebuilt', () => {
  it('records its removal once', () => {
    const g = written();
    g.pullDomainEvents();
    g.remove({ by: OWNER, at: LATER });
    g.remove({ by: OWNER, at: LATER });
    expect(g.removed).toBe(true);
    expect(g.pullDomainEvents().map(e => e.constructor)).toEqual([VisitGuideRemovedEvent]);
  });

  it('is rebuilt from storage recording nothing, and refuses corrupted data', () => {
    const s = { ...written().toSnapshot(), version: 2 };
    const g = VisitGuide.fromSnapshot(s);
    expect(g.toSnapshot()).toEqual(s);
    expect(g.pullDomainEvents()).toEqual([]);
    expect(() => VisitGuide.fromSnapshot({ ...s, steps: undefined as never })).toThrow('Corrupted');
  });

  it('keeps a step’s photo from Wikimedia Commons with its credit and its page', () => {
    const photo = {
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Fort.jpg',
      credit: 'Jean Dupont, CC BY-SA 4.0',
      page: 'https://commons.wikimedia.org/wiki/File:Fort.jpg',
    };
    const g = VisitGuide.write({
      tripId: 't',
      visitId: 'v',
      by: 'me',
      guide: guide({ steps: [{ title: 'A', history: 'B', photo }] }),
      at: new Date('2026-07-01T10:00:00Z'),
    });
    expect(g.isSuccess() && g.data.toSnapshot().steps[0].photo).toEqual(photo);
  });
});

describe('VisitGuide: its steps told by the server’s voice (ADR 240)', () => {
  const sound = (n: number) => ({
    file: `guides/G/${n}.mp3`,
    url: `https://store.test/guides/G/${n}.mp3`,
    seconds: 12 + n,
  });

  it('owes each step’s narration, said as the player says it, and keeps the sound the voice answers', () => {
    const g = written();
    g.pullDomainEvents();
    const owed = g.owedNarrations();
    expect(owed.map(o => o.text)).toEqual(['L’esplanade.\nLe fort domine l’estuaire.', 'Le donjon.\nLevez les yeux.']);
    expect(owed[0].language).toBe('fr');
    expect(g.keepNarration({ ...owed[0], answer: sound(1), at: LATER })).toEqual([]);
    expect(g.owedNarrations().map(o => o.stepId)).toEqual([owed[1].stepId]);
    expect(g.sounds().get(owed[0].stepId)).toEqual({ url: sound(1).url, seconds: 13 });
    const [voiced] = g.pullDomainEvents();
    expect(voiced).toBeInstanceOf(VisitGuideStepVoicedEvent);
    expect(voiced.payload).toMatchObject({ stepId: owed[0].stepId, seconds: 13, at: LATER.toISOString() });
  });

  it('asks a narration the voice did not say three times at most, then leaves the step to the device’s voice', () => {
    const g = written();
    const [first] = g.owedNarrations();
    for (let i = 0; i < 3; i++) {
      expect(g.owedNarrations().map(o => o.stepId)).toContain(first.stepId);
      g.keepNarration({ ...first, answer: null, at: LATER });
    }
    expect(g.owedNarrations().map(o => o.stepId)).not.toContain(first.stepId);
    expect(g.sounds().has(first.stepId)).toBe(false);
  });

  it('owes a revised narration again, and answers the old sound’s file to remove once the new one is kept', () => {
    const g = written();
    const [, donjon] = g.owedNarrations();
    g.keepNarration({ ...donjon, answer: sound(1), at: LATER });
    const steps = g.toSnapshot().steps;
    g.revise({
      by: OWNER,
      guide: guide({
        steps: [
          { id: steps[0].id, title: 'L’esplanade', history: 'Le fort domine l’estuaire.', sourceIds: ['s1'] },
          {
            id: steps[1].id,
            title: 'Le donjon',
            history: 'Un donjon.',
            narration: 'Regardez en haut.',
            sourceIds: ['s1'],
          },
        ],
      }),
      at: LATER,
    });
    // The sound said the old narration: it is no longer the step's, and the step owes a new one.
    expect(g.sounds().has(donjon.stepId)).toBe(false);
    const again = g.owedNarrations().find(o => o.stepId === donjon.stepId)!;
    expect(again.text).toBe('Le donjon.\nRegardez en haut.');
    expect(g.keepNarration({ ...again, answer: sound(2), at: LATER })).toEqual([sound(1).file]);
    // An answer for a narration the step no longer says changes nothing, and its own file is to remove.
    expect(g.keepNarration({ ...donjon, answer: sound(3), at: LATER })).toEqual([sound(3).file]);
    expect(g.sounds().get(donjon.stepId)?.url).toBe(sound(2).url);
  });

  it('forgets the sounds of the steps a revision removed, and a guide removed names every sound’s file', () => {
    const g = written();
    const [esplanade, donjon] = g.owedNarrations();
    g.keepNarration({ ...esplanade, answer: sound(1), at: LATER });
    g.keepNarration({ ...donjon, answer: sound(2), at: LATER });
    const first = g.toSnapshot().steps[0];
    g.revise({
      by: OWNER,
      guide: guide({ steps: [{ id: first.id, title: first.title, history: first.history, sourceIds: ['s1'] }] }),
      at: LATER,
    });
    expect(g.forgetUntoldSounds()).toEqual([sound(2).file]);
    g.pullDomainEvents();
    g.remove({ by: OWNER, at: LATER });
    expect(g.pullDomainEvents()[0].payload).toMatchObject({ soundFiles: [sound(1).file] });
  });

  it('owes nothing in a language the voice does not tell', () => {
    expect(written(guide({ language: 'de' })).owedNarrations()).toEqual([]);
    expect(written(guide({ language: 'en-GB' })).owedNarrations()).toHaveLength(2);
  });

  describe('the member told once every step is said (the guide-voice-ready storm)', () => {
    const told = (g: VisitGuide) => g.pullDomainEvents().filter(e => e instanceof VisitGuideVoicedEvent);

    it('tells who wrote it once, when the last step is said, and not before', () => {
      const g = written();
      const [esplanade, donjon] = g.owedNarrations();
      g.keepNarration({ ...esplanade, answer: sound(1), at: LATER });
      expect(told(g)).toEqual([]);
      g.keepNarration({ ...donjon, answer: sound(2), at: LATER });
      const [event] = told(g);
      expect(event.payload).toMatchObject({ guideId: g.id, tripId: 'T1', visitId: 'V1', accountId: OWNER, steps: 2 });
      expect(event.payload.id).toEqual(expect.any(String));
      // A late answer, or the same step kept again, tells nobody a second time.
      g.keepNarration({ ...donjon, answer: sound(3), at: LATER });
      expect(told(g)).toEqual([]);
    });

    it('tells, once the voice gave up on a step, how many the voice tells; and nobody when it told none', () => {
      const g = written();
      const [esplanade, donjon] = g.owedNarrations();
      g.keepNarration({ ...esplanade, answer: sound(1), at: LATER });
      for (let i = 0; i < 3; i++) g.keepNarration({ ...donjon, answer: null, at: LATER });
      expect(told(g)[0].payload).toMatchObject({ steps: 1 });

      const none = written();
      for (const owed of none.owedNarrations())
        for (let i = 0; i < 3; i++) none.keepNarration({ ...owed, answer: null, at: LATER });
      expect(told(none)).toEqual([]);
    });

    it('tells who revised it, after a revision; and nobody when the sounds are made again by the server alone', () => {
      const g = written();
      for (const [n, owed] of g.owedNarrations().entries()) g.keepNarration({ ...owed, answer: sound(n), at: LATER });
      g.pullDomainEvents();
      // Rebuilt from storage with its told sounds forgotten (as a new way of reading does): nobody asked, nobody is told.
      const again = VisitGuide.fromSnapshot({ ...g.toSnapshot(), voices: [] });
      for (const [n, owed] of again.owedNarrations().entries())
        again.keepNarration({ ...owed, answer: sound(n + 5), at: LATER });
      expect(told(again)).toEqual([]);

      const steps = g.toSnapshot().steps;
      g.revise({
        by: 'account-2',
        guide: guide({
          steps: [
            { id: steps[0].id, title: 'L’esplanade', history: 'Le fort domine la mer.', sourceIds: ['s1'] },
            { id: steps[1].id, title: 'Le donjon', history: 'Levez les yeux.', sourceIds: ['s1'] },
          ],
        }),
        at: LATER,
      });
      const [esplanade] = g.owedNarrations();
      g.keepNarration({ ...esplanade, answer: sound(9), at: LATER });
      expect(told(g)[0].payload).toMatchObject({ accountId: 'account-2', steps: 2 });
    });
  });

  describe('shared with the travellers who keep the same card (ADR 242)', () => {
    const ofCard = (sourceId: string | null = 'card-1') => {
      const result = VisitGuide.write({ tripId: 'T1', visitId: 'V1', by: OWNER, guide: guide(), sourceId, at: AT });
      if (result.isFailure()) throw new Error(result.error.message);
      result.data.pullDomainEvents();
      return result.data;
    };

    it('is shared by who wrote it, once, and stops being shared at their word', () => {
      const g = ofCard();
      expect(g.share({ by: OWNER, at: LATER }).isSuccess()).toBe(true);
      expect(g.share({ by: OWNER, at: LATER }).isSuccess()).toBe(true);
      expect(g.toSnapshot()).toMatchObject({ sourceId: 'card-1', sharedAt: LATER.toISOString() });
      expect(g.unshare({ by: OWNER, at: LATER }).isSuccess()).toBe(true);
      expect(g.toSnapshot().sharedAt).toBeNull();
      expect(g.pullDomainEvents().map(e => e.constructor)).toEqual([VisitGuideSharedEvent, VisitGuideUnsharedEvent]);
    });

    it('is refused NotGuideAuthor to another member, and GuideWithoutCard for a visit kept from no card', () => {
      expect(ofCard().share({ by: 'account-2', at: LATER }).error?.type).toBe('NotGuideAuthor');
      expect(ofCard().unshare({ by: 'account-2', at: LATER }).error?.type).toBe('NotGuideAuthor');
      expect(ofCard(null).share({ by: OWNER, at: LATER }).error?.type).toBe('GuideWithoutCard');
    });

    it('removed while travellers took it, leaves its visit and stays for them, sounds and all, no longer shared', () => {
      const g = ofCard();
      g.share({ by: OWNER, at: AT });
      g.pullDomainEvents();
      g.remove({ by: OWNER, at: LATER, taken: true });
      expect(g.removed).toBe(false);
      expect(g.retired).toBe(true);
      expect(g.toSnapshot()).toMatchObject({ sharedAt: null, retiredAt: LATER.toISOString() });
      const [removed] = g.pullDomainEvents();
      expect(removed).toBeInstanceOf(VisitGuideRemovedEvent);
      expect((removed as VisitGuideRemovedEvent).payload.soundFiles).toEqual([]);
      g.remove({ by: OWNER, at: LATER, taken: true });
      expect(g.pullDomainEvents()).toEqual([]);
    });
  });

  describe('of an entry of an agenda (ADR 243)', () => {
    it('is written for its owner with no trip, follows its entry into a trip and back, and records each move once', () => {
      const result = VisitGuide.write({ ownerId: OWNER, visitId: 'E1', by: OWNER, guide: guide(), at: AT });
      if (result.isFailure()) throw new Error(result.error.message);
      const g = result.data;
      expect(g.toSnapshot()).toMatchObject({ tripId: null, ownerId: OWNER, visitId: 'E1' });
      g.pullDomainEvents();
      g.moveTo({ tripId: 'T1', at: LATER });
      g.moveTo({ tripId: 'T1', at: LATER });
      expect(g.toSnapshot()).toMatchObject({ tripId: 'T1', ownerId: null });
      g.moveTo({ ownerId: OWNER, at: LATER });
      expect(g.toSnapshot()).toMatchObject({ tripId: null, ownerId: OWNER });
      expect(g.pullDomainEvents().map(e => [e.constructor, (e as VisitGuideMovedEvent).payload.tripId])).toEqual([
        [VisitGuideMovedEvent, 'T1'],
        [VisitGuideMovedEvent, null],
      ]);
    });

    it('is shared from a trip only, and stops being shared when it comes back to an agenda', () => {
      const result = VisitGuide.write({
        ownerId: OWNER,
        visitId: 'E1',
        by: OWNER,
        guide: guide(),
        sourceId: 'card-1',
        at: AT,
      });
      if (result.isFailure()) throw new Error(result.error.message);
      const g = result.data;
      expect(g.share({ by: OWNER, at: LATER }).error?.type).toBe('GuideWithoutCard');
      g.moveTo({ tripId: 'T1', at: LATER });
      expect(g.share({ by: OWNER, at: LATER }).isSuccess()).toBe(true);
      g.moveTo({ ownerId: OWNER, at: LATER });
      expect(g.shared).toBe(false);
    });

    it('rebuilt from storage with neither a trip nor an owner, is corrupted', () => {
      const s = written().toSnapshot();
      expect(() => VisitGuide.fromSnapshot({ ...s, tripId: null, ownerId: null })).toThrow('Corrupted visit guide');
    });
  });
});
