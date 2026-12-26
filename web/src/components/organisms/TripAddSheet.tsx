import { useEffect, useRef } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { TripAddVisitForm } from '@web/components/organisms/TripAddVisitForm';
import { AddStageForm } from '@web/components/organisms/TripStages';
import { longDay } from '@web/lib/agenda';
import { fill, S, words } from '@web/lib/akoste';
import {
  idleStages,
  located,
  nextStageDates,
  plural,
  stageOn,
  uncoveredNights,
  type Stage,
  type Trip,
} from '@web/lib/trip';
import { useTrip, type Pack } from '@web/stores/trip';

const ICONS = {
  events: 'M4 20 9 7l8 8-13 5ZM14 4l1 2M19 6l-2 1M18 11l2 1',
  sights: 'M3 10 12 4l9 6M5 10v9M9 10v9M15 10v9M19 10v9M3 20h18',
  write: 'M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4',
  stage: 'M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
} as const;

/** The stage the sheet adds to: the one it was opened on, the one of its day, else the first with nothing planned, else the first. */
function stageOf(trip: Trip, day: string | null, stageId: string | null): Stage | null {
  return (
    trip.stages.find(s => s.id === stageId) ||
    (day ? stageOn(trip, day) : null) ||
    idleStages(trip)[0] ||
    trip.stages[0] ||
    null
  );
}

/**
 * The one way to add to a trip, a sheet over the page: on a day or a stage, the outings and the places to visit around it (its
 * decks of cards, already on its days), a visit written by hand (a title is enough), or a new stage with its dates already said.
 * Escape, the backdrop or « Fermer » closes it.
 */
export function TripAddSheet({ trip }: { trip: Trip }) {
  const T = words();
  const sheet = useTrip(state => state.sheet);
  const waitingFor = useTrip(state => state.waitingFor);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (sheet && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
    }
    if (!sheet && box.open) {
      if (box.close) box.close();
      else box.removeAttribute('open');
    }
    // What is to be said first is asked at once: the visit's title, the stage's place.
    const first = sheet?.mode === 'write' ? 'visit-title' : sheet?.mode === 'stage' ? 'stage-place' : null;
    if (first) setTimeout(() => document.getElementById(first)?.focus());
  }, [sheet?.mode, !!sheet]);
  const stage = sheet ? stageOf(trip, sheet.day, sheet.stageId) : null;
  const close = () => useTrip.getState().closeSheet();
  const to = (mode: 'menu' | 'write' | 'stage') => useTrip.getState().openSheet({ ...sheet!, mode });
  const title = !sheet
    ? ''
    : sheet.mode === 'stage'
      ? T.addStage
      : sheet.day
        ? T.addToDay.replace('{day}', longDay(sheet.day, T.locale))
        : stage
          ? T.addToPlace.replace('{place}', stage.place.name)
          : T.add;
  const next = nextStageDates(trip);
  const pack = (each: Pack) => {
    const waiting = stage ? waitingFor(stage.id, each).length : 0;
    if (!stage || (!located(stage.place) && !waiting)) return null;
    return (
      <li key={each}>
        <BusyButton
          class="trip-choice"
          data-action="deck"
          data-pack={each}
          data-id={stage.id}
          work={() => useTrip.getState().showDeck(stage.id, each)}
        >
          <span class={`trip-choice-icon ${each}`}>
            <IconSvg path={ICONS[each]} />
          </span>
          <span class="trip-choice-text">
            <b>{T[each === 'events' ? 'outingsAt' : 'sightsAt'].replace('{place}', stage.place.name)}</b>
            <span class="muted">
              {T[each === 'events' ? 'outingsHint' : 'sightsHint']}
              {waiting ? ` · ${plural(waiting, T.waitingCount)}` : ''}
            </span>
          </span>
        </BusyButton>
      </li>
    );
  };
  return (
    <dialog
      ref={dialog}
      class="trip-sheet"
      aria-labelledby="sheet-title"
      onClose={() => useTrip.getState().sheet && close()}
      onClick={e => e.target === dialog.current && close()}
    >
      {sheet && (
        <div class="trip-sheet-body">
          <div class="trip-sheet-head">
            <div>
              <h2 id="sheet-title">{title}</h2>
              {sheet.mode !== 'stage' && stage && <p class="muted">{fill(T.atPlace, { place: stage.place.name })}</p>}
            </div>
            <button type="button" class="link-btn" data-action="close-sheet" onClick={close}>
              {T.close}
            </button>
          </div>
          {sheet.mode === 'menu' && (
            <ul class="trip-choices">
              {pack('events')}
              {pack('sights')}
              <li>
                <button type="button" class="trip-choice" data-action="write" onClick={() => to('write')}>
                  <span class="trip-choice-icon write">
                    <IconSvg path={ICONS.write} />
                  </span>
                  <span class="trip-choice-text">
                    <b>{T.writeMyself}</b>
                    <span class="muted">{T.writeMyselfHint}</span>
                  </span>
                </button>
              </li>
              <li>
                <button type="button" class="trip-choice" data-action="new-stage" onClick={() => to('stage')}>
                  <span class="trip-choice-icon stage">
                    <IconSvg path={ICONS.stage} />
                  </span>
                  <span class="trip-choice-text">
                    <b>{T.newStage}</b>
                    <span class="muted">
                      {uncoveredNights(trip).length
                        ? fill(T.newStageDates, {
                            from: S().day(next.checkIn, T.locale),
                            to: S().day(next.checkOut, T.locale),
                          })
                        : T.newStageHint}
                    </span>
                  </span>
                </button>
              </li>
            </ul>
          )}
          {sheet.mode === 'write' && <TripAddVisitForm trip={trip} day={sheet.day ?? stage?.checkIn ?? null} />}
          {sheet.mode === 'stage' && <AddStageForm trip={trip} />}
        </div>
      )}
    </dialog>
  );
}
