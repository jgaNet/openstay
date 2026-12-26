import { BusyButton } from '@web/components/atoms/BusyButton';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { fill, words } from '@web/lib/akoste';
import { housed, idleStages, located, plural, stepsOf, uncoveredNights, type StepKey, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { PACKS, useTrip } from '@web/stores/trip';

const CHECK = 'M5 12.5 10 17.5 19 7';

/** A part of the page brought into view, and its first field (or button) given the focus. */
export function bring(id: string, focus?: string): void {
  useAlert.getState().hide();
  const box = document.getElementById(id);
  if (!box) return;
  if (box instanceof HTMLDetailsElement) box.open = true;
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  (focus ? document.getElementById(focus) : null)?.focus({ preventScroll: true });
}

/**
 * Preparing the trip, in the order it is done: the stages where the group sleeps, a stay at each, things to do at each, the
 * group invited. Each step says where it stands and offers its next gesture; the first one not done is the one to do now, and
 * a step that needs a stage waits for the first one.
 */
export function TripSteps({ trip }: { trip: Trip }) {
  const T = words();
  const steps = stepsOf(trip);
  const now = steps.find(step => !step.done)?.key ?? null;
  const some = trip.stages.length > 0;
  const gaps = uncoveredNights(trip).length;
  const unhoused = trip.stages.filter(s => !housed(s));
  const idle = idleStages(trip);
  const nextIdle = idle.find(s => located(s.place));

  const said: Record<StepKey, { title: string; line: string; go: preact.ComponentChildren }> = {
    stages: {
      title: T.stepStages,
      line: !some ? T.stepStagesTodo : gaps ? plural(gaps, T.stepStagesGap) : T.stepStagesDone,
      go:
        !some || gaps ? (
          <button type="button" class="pill-btn" data-go="stages" onClick={() => bring('add-stage', 'stage-place')}>
            {T.addStage}
          </button>
        ) : null,
    },
    stays: {
      title: T.stepStays,
      line: !some ? T.stepFirst : unhoused.length ? plural(unhoused.length, T.stepStaysTodo) : T.stepStaysDone,
      go: unhoused[0] ? (
        <button
          type="button"
          class="pill-btn"
          data-go="stays"
          onClick={() => useTrip.getState().showStays(unhoused[0].id)}
        >
          {T.stepStaysGo.replace('{place}', unhoused[0].place.name)}
        </button>
      ) : null,
    },
    activities: {
      title: T.stepActivities,
      line: !some
        ? T.stepFirst
        : idle.length
          ? T.stepActivitiesTodo.replace('{place}', idle[0].place.name)
          : T.stepActivitiesDone,
      go: nextIdle
        ? PACKS.map(pack => (
            <BusyButton
              key={pack}
              class="pill-btn"
              data-go="activities"
              data-pack={pack}
              work={() => useTrip.getState().showDeck(nextIdle.id, pack)}
            >
              {T[pack === 'events' ? 'outingsAt' : 'sightsAt'].replace('{place}', nextIdle.place.name)}
            </BusyButton>
          ))
        : null,
    },
    group: {
      title: T.stepGroup,
      line: trip.members.length > 1 ? plural(trip.members.length, T.membersCount) : T.stepGroupTodo,
      go:
        trip.members.length > 1 ? null : (
          <button type="button" class="pill-btn" data-go="group" onClick={() => bring('group', 'invitation')}>
            {T.stepGroupGo}
          </button>
        ),
    },
  };

  const done = steps.filter(step => step.done).length;
  return (
    <section class="trip-section trip-prepare" aria-labelledby="steps-title">
      <h2 id="steps-title">
        {T.stepsTitle}{' '}
        <span class="muted trip-steps-count">{fill(T.stepsCount, { n: done, total: steps.length })}</span>
      </h2>{' '}
      {!now && <p class="trip-steps-ready">{T.stepsReady}</p>}{' '}
      <ol class="trip-steps">
        {steps.map((step, i) => {
          const { title, line, go } = said[step.key];
          const state = step.done ? 'done' : step.key === now ? 'now' : 'later';
          return (
            <li key={step.key} class={`trip-step ${state}`} data-step={step.key} data-state={state}>
              <span class="trip-step-mark" aria-hidden="true">
                {step.done ? <IconSvg path={CHECK} /> : i + 1}
              </span>{' '}
              <div class="trip-step-body">
                <strong>
                  {title}
                  {step.done && <span class="sr-only"> · {T.stepDone}</span>}
                </strong>{' '}
                <span class="muted">{line}</span> {go && !step.done && <span class="trip-step-go">{go}</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
