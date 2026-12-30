import { ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { GuideProgress, GuideProgressView, progressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';
import { IGuideProgressRepository } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressRepository';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/** What a traveller's command on their progress needs: the trip, the guide, the progress, and the clock. */
export type ProgressPorts = {
  trips: ITripRepository;
  guides: IVisitGuideRepository;
  taken: ITakenGuideRepository;
  progress: IGuideProgressRepository;
  clock: Clock;
};

/**
 * One step of a signed-in traveller on their own progress in a visit's guide (ADR 239): they are a member of the trip, the visit has a
 * guide; their progress is read, or begun, the step is taken on the guide's steps as they are now, saved and its facts published.
 * Answers the progress as they read it. Refused NotATripMember, a guide not found, and what the step refuses.
 */
export async function onProgress(
  ports: ProgressPorts,
  input: { tripId: string; visitId: string; accountId: string },
  context: ExecutionContext,
  act: (progress: GuideProgress, steps: string[], at: Date) => IResult<unknown>,
): Promise<IResult<GuideProgressView>> {
  const accountId = input.accountId;
  const trip = await ports.trips.findById(input.tripId);
  if (!trip || trip.deleted) return Result.fail(tripNotFound());
  if (!trip.isMember(accountId)) return Result.fail(new NotATripMember());
  // The visit's own guide, or the shared guide it took (ADR 242).
  const own = await ports.guides.findByVisit(input.visitId);
  const followed = own && own.tripId === trip.id ? null : await ports.taken.findByVisit(input.visitId);
  const guide =
    own && own.tripId === trip.id
      ? own
      : followed && followed.tripId === trip.id
        ? await ports.guides.findById(followed.guideId)
        : null;
  if (!guide) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
  const steps = guide.toSnapshot().steps.map(s => s.id);
  const at = ports.clock();
  const progress =
    (await ports.progress.find(input.visitId, accountId)) ??
    GuideProgress.begin({ tripId: trip.id, visitId: input.visitId, accountId, at });
  const before = JSON.stringify(progress.toSnapshot());
  const done = act(progress, steps, at);
  if (done.isFailure()) return Result.fail(done.error);
  if (JSON.stringify(progress.toSnapshot()) !== before) {
    const saved = await ports.progress.save(progress);
    if (saved.isFailure()) return Result.fail(saved.error);
    publishDomainEvents(progress, context);
  }
  return Result.ok(progressView(progress.toSnapshot(), steps));
}
