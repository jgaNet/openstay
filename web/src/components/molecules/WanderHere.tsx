import { IconSvg } from '@web/components/atoms/IconSvg';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useAlert } from '@web/stores/alert';
import { pageLink } from '@web/stores/travellerToday';

const PIN = 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z';

/**
 * With no trip under way, wandering where the traveller is: their position, asked of the device when they touch it, opens the
 * search for things to do around it today (calendar/?near=lat,lng). A position refused or not known sends them to the search by a
 * place's name, saying why.
 */
export function wanderHere() {
  const W = todayWords();
  const byName = pageLink('calendar/', {}, 'find-activities');
  if (!('geolocation' in navigator)) {
    useAlert.getState().show('error', W.wanderHere.denied);
    return void (location.href = byName);
  }
  navigator.geolocation.getCurrentPosition(
    at =>
      void (location.href = pageLink('calendar/', {
        near: `${at.coords.latitude.toFixed(4)},${at.coords.longitude.toFixed(4)}`,
      })),
    () => {
      useAlert.getState().show('error', W.wanderHere.denied);
      location.href = byName;
    },
    { maximumAge: 10 * 60 * 1000, timeout: 10000 },
  );
}

/** The card of it, for a page with no thread: what it is and the one button. */
export function WanderHere() {
  const W = todayWords();
  return (
    <section class="today-card tt-wander" id="wander-here" aria-labelledby="wander-title">
      <h2 id="wander-title">{W.wanderHere.title}</h2>
      <p class="muted">{W.wanderHere.text}</p>
      <button type="button" class="pill-btn primary" data-action="wander-here" onClick={wanderHere}>
        <IconSvg path={PIN} /> {W.wanderHere.go}
      </button>
    </section>
  );
}
