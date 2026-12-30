import { GuideProgress, progressView } from './GuideProgress';
import { UnknownGuideStep } from './GuideProgressExceptions';

const steps = ['a', 'b', 'c'];
const at = new Date('2026-07-01T10:00:00Z');
const later = new Date('2026-07-01T10:20:00Z');
const begun = () => GuideProgress.begin({ tripId: 't', visitId: 'v', accountId: 'me', at });
const kinds = (p: GuideProgress) => p.pullDomainEvents().map(e => e.constructor.name);

describe('A traveller’s progress in a visit’s guide', () => {
  it('records nothing until they act, then starts at the first step', () => {
    const p = begun();
    expect(kinds(p)).toEqual([]);
    expect(p.start({ steps, at }).data).toBe('a');
    expect(kinds(p)).toEqual(['VisitGuideStartedEvent']);
    expect(p.toSnapshot()).toMatchObject({ currentStepId: 'a', startedAt: at.toISOString(), completedStepIds: [] });
  });

  it('starts where they are without a second fact, and at a step named', () => {
    const p = begun();
    p.start({ steps, at });
    p.pullDomainEvents();
    expect(p.start({ steps, at: later }).data).toBe('a');
    expect(kinds(p)).toEqual([]);
    expect(p.start({ stepId: 'c', steps, at: later }).data).toBe('c');
    expect(p.toSnapshot().startedAt).toBe(at.toISOString());
  });

  it('refuses a step the guide does not have, UnknownGuideStep', () => {
    const p = begun();
    expect(p.start({ stepId: 'z', steps, at }).error).toBeInstanceOf(UnknownGuideStep);
    expect(p.completeStep({ stepId: 'z', steps, at }).error).toBeInstanceOf(UnknownGuideStep);
    expect(kinds(p)).toEqual([]);
  });

  it('moves to the next step not finished, and finishes the guide with the last', () => {
    const p = begun();
    expect(p.completeStep({ stepId: 'a', steps, at }).data).toBe('b');
    expect(p.completeStep({ stepId: 'c', steps, at }).data).toBe('b');
    expect(p.completeStep({ stepId: 'b', steps, at: later }).data).toBeNull();
    expect(kinds(p)).toEqual([
      'VisitGuideStepCompletedEvent',
      'VisitGuideStepCompletedEvent',
      'VisitGuideStepCompletedEvent',
      'VisitGuideCompletedEvent',
    ]);
    expect(progressView(p.toSnapshot(), steps)).toMatchObject({
      completedSteps: 3,
      currentStepId: null,
      completedAt: later.toISOString(),
    });
  });

  it('finishes a step once: a second time changes nothing', () => {
    const p = begun();
    p.completeStep({ stepId: 'a', steps, at });
    p.pullDomainEvents();
    const before = p.toSnapshot();
    p.completeStep({ stepId: 'a', steps, at: later });
    expect(p.toSnapshot()).toEqual(before);
    expect(kinds(p)).toEqual([]);
  });

  it('resets to nothing, once', () => {
    const p = begun();
    p.completeStep({ stepId: 'a', steps, at });
    p.pullDomainEvents();
    p.reset({ at: later });
    expect(kinds(p)).toEqual(['VisitGuideProgressResetEvent']);
    expect(p.toSnapshot()).toMatchObject({ currentStepId: null, completedStepIds: [], startedAt: null });
    p.reset({ at: later });
    expect(kinds(p)).toEqual([]);
  });

  it('survives a revision: a removed step no longer counts, a new one is left to do', () => {
    const p = begun();
    p.completeStep({ stepId: 'a', steps, at });
    p.completeStep({ stepId: 'b', steps, at });
    p.completeStep({ stepId: 'c', steps, at });
    const revised = ['a', 'c', 'd'];
    expect(progressView(p.toSnapshot(), revised)).toMatchObject({ completedSteps: 2, completedAt: null });
    expect(p.start({ steps: revised, at: later }).data).toBe('d');
  });

  it('rebuilds from its snapshot without a fact, and refuses a corrupted one', () => {
    const p = begun();
    p.completeStep({ stepId: 'a', steps, at });
    const copy = GuideProgress.fromSnapshot(p.toSnapshot());
    expect(copy.toSnapshot()).toEqual(p.toSnapshot());
    expect(kinds(copy)).toEqual([]);
    expect(() => GuideProgress.fromSnapshot({ ...p.toSnapshot(), accountId: '' })).toThrow();
  });
});
