import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { lang } from '@web/lib/akoste';
import { longDay } from '@web/lib/agenda';
import {
  forgetMemory,
  keepNote,
  keepPhoto,
  keepStorage,
  MEMORY_TEXT_MAX,
  memoriesOf,
  type Memory,
} from '@web/lib/memories';
import type { Trip, TripNow } from '@web/lib/travellerToday';

/** A day on a chip: « jeu. 18 févr. », short enough for several in a row. */
const shortDay = (iso: string, locale: string): string =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

const COPY = {
  fr: {
    title: 'Souvenirs',
    kept: 'Gardés sur ce téléphone : vous seul les voyez.',
    photos: 'Ajouter des photos',
    photosShort: 'Photos',
    noteShort: 'Un mot',
    note: 'Écrire un mot',
    noteLabel: 'Votre mot',
    day: 'Jour',
    otherDay: 'Autre jour…',
    visit: 'Visite',
    noVisit: 'Aucune',
    save: 'Garder',
    cancel: 'Annuler',
    none: 'Aucun souvenir encore. Choisissez des photos : elles sont rangées au bon jour et à la bonne visite.',
    sorting: 'Rangement des photos…',
    added: (n: number) => (n > 1 ? `${n} photos rangées.` : 'Une photo rangée.'),
    remove: 'Retirer',
    removeOf: (what: string) => `Retirer ce souvenir (${what})`,
    aPhoto: 'une photo',
    aNote: 'un mot',
    failed: 'Ce téléphone n’a pas pu garder ce souvenir.',
    by: 'Ranger par',
    byDay: 'Jour',
    byStage: 'Étape',
    byVisit: 'Visite',
    noStage: 'Hors des étapes',
    noVisitGroup: 'Sans visite',
    fragile:
      'Un navigateur peut effacer ce qu’il garde : sur iPhone, ajoutez Akoste à l’écran d’accueil pour ne pas les perdre.',
  },
  en: {
    title: 'Memories',
    kept: 'Kept on this phone: only you see them.',
    photos: 'Add photos',
    photosShort: 'Photos',
    noteShort: 'A note',
    note: 'Write a note',
    noteLabel: 'Your note',
    day: 'Day',
    otherDay: 'Another day…',
    visit: 'Visit',
    noVisit: 'None',
    save: 'Keep',
    cancel: 'Cancel',
    none: 'No memories yet. Choose photos: they are sorted under the right day and visit.',
    sorting: 'Sorting the photos…',
    added: (n: number) => (n > 1 ? `${n} photos sorted.` : 'One photo sorted.'),
    remove: 'Remove',
    removeOf: (what: string) => `Remove this memory (${what})`,
    aPhoto: 'a photo',
    aNote: 'a note',
    failed: 'This phone could not keep this memory.',
    by: 'Sort by',
    byDay: 'Day',
    byStage: 'Stage',
    byVisit: 'Visit',
    noStage: 'Outside the stages',
    noVisitGroup: 'No visit',
    fragile: 'A browser may clear what it keeps: on an iPhone, add Akoste to the home screen not to lose them.',
  },
};

const PLUS = 'M12 5v14M5 12h14';
const PEN = 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4';

/** The days of a trip, from its first to its last. */
function daysOf(trip: Trip): string[] {
  const days: string[] = [];
  for (let d = new Date(`${trip.from}T12:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (iso > trip.to || days.length > 366) break;
    days.push(iso);
  }
  return days;
}

type GroupBy = 'day' | 'stage' | 'visit';

/**
 * The memories in groups, as the traveller chose to see them: by day; by stage, the stage slept at that day (the last stage keeps
 * its departure day), the days outside them last; by visit, in the order of the trip, the memories of no visit last. Within a
 * group, the order of the trip.
 */
function groupsOf(
  memories: Memory[],
  by: GroupBy,
  trip: Trip,
  words: { day: (iso: string) => string; noStage: string; noVisit: string },
): { key: string; title: string; list: Memory[] }[] {
  const stages = [...trip.stages].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const stageOf = (day: string) =>
    stages.find((s, i) => day >= s.checkIn && (day < s.checkOut || (i === stages.length - 1 && day === s.checkOut)));
  const visitOrder = (id: string) => {
    const v = trip.visits.find(x => x.id === id);
    return v ? `${v.day} ${v.time ?? '99'}` : '~';
  };
  const keyOf = (m: Memory) =>
    by === 'day'
      ? m.day
      : by === 'stage'
        ? (stageOf(m.day)?.id ?? '~')
        : m.visitId && trip.visits.some(v => v.id === m.visitId)
          ? m.visitId
          : '~';
  const map = new Map<string, Memory[]>();
  for (const m of memories) map.set(keyOf(m), [...(map.get(keyOf(m)) ?? []), m]);
  const order = (key: string) =>
    key === '~'
      ? '~'
      : by === 'day'
        ? key
        : by === 'stage'
          ? (stages.find(s => s.id === key)?.checkIn ?? '~')
          : visitOrder(key);
  const title = (key: string) => {
    if (by === 'day') return words.day(key);
    if (key === '~') return by === 'stage' ? words.noStage : words.noVisit;
    if (by === 'stage') return stages.find(s => s.id === key)?.place.name ?? words.noStage;
    const v = trip.visits.find(x => x.id === key)!;
    return `${v.title} · ${words.day(v.day)}`;
  };
  return [...map]
    .sort(([a], [b]) => order(a).localeCompare(order(b)))
    .map(([key, list]) => ({ key, title: title(key), list }));
}

/** A photo kept on the device, shown from its bytes while it is on the screen. */
function Photo({ memory, alt }: { memory: Memory; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!memory.photo) return;
    const url = URL.createObjectURL(memory.photo);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [memory.photo]);
  return src ? <img src={src} alt={alt} loading="lazy" decoding="async" /> : <span class="tm-photo-wait" />;
}

/**
 * The « Souvenirs » tab of « Aujourd'hui » (ADR 244): the photos and notes of the trip kept on this device, by day and visit. Photos
 * are chosen from the gallery, several at once, and sorted from their date and place; nothing leaves the device.
 */
export function TodayMemories({ trip, now }: { trip: Trip; now: TripNow }) {
  const copy = COPY[lang()];
  const locale = lang() === 'fr' ? 'fr-FR' : 'en-GB';
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [by, setBy] = useState<GroupBy>('day');
  const days = useMemo(() => daysOf(trip), [trip.from, trip.to]);
  const inTrip = now.today >= trip.from && now.today <= trip.to;
  const [draft, setDraft] = useState({ day: inTrip ? now.today : trip.from, visitId: '', text: '' });
  const input = useRef<HTMLInputElement>(null);
  const read = () => memoriesOf(trip.id).then(setMemories, () => setMemories([]));
  useEffect(() => {
    void read();
  }, [trip.id]);
  const titleOf = (visitId: string | null) => (visitId ? trip.visits.find(v => v.id === visitId)?.title : null) ?? null;
  const at = () => new Date().toISOString();

  const addPhotos = async (files: FileList | null) => {
    const chosen = [...(files ?? [])].filter(f => f.type.startsWith('image/'));
    if (!chosen.length) return;
    setSaid(copy.sorting);
    void keepStorage();
    let kept = 0;
    for (const file of chosen) {
      try {
        await keepPhoto(trip.id, file, trip.visits, { today: now.today, at: at() });
        kept++;
      } catch {
        setSaid(copy.failed);
      }
    }
    if (kept) setSaid(copy.added(kept));
    if (input.current) input.current.value = '';
    await read();
  };
  const saveNote = async (e: Event) => {
    e.preventDefault();
    if (!draft.text.trim()) return;
    try {
      void keepStorage();
      await keepNote(trip.id, { day: draft.day, visitId: draft.visitId || null, text: draft.text.trim() }, at());
      setDraft({ ...draft, text: '' });
      setWriting(false);
      await read();
    } catch {
      setSaid(copy.failed);
    }
  };
  const remove = async (memory: Memory) => {
    await forgetMemory(memory.id).catch(() => undefined);
    await read();
  };

  const groups = groupsOf(memories ?? [], by, trip, {
    day: d => longDay(d, locale),
    noStage: copy.noStage,
    noVisit: copy.noVisitGroup,
  });
  const visitsOfDay = trip.visits.filter(v => v.day === draft.day);
  // The chosen day in sight when the form opens, the row scrolled to it.
  const dayRow = useRef<HTMLDivElement>(null);
  const [otherDay, setOtherDay] = useState(false);
  useEffect(() => {
    if (!writing) return;
    const row = dayRow.current;
    const chosen = row?.querySelector<HTMLElement>('input:checked')?.parentElement;
    if (row && chosen) row.scrollLeft = chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2;
  }, [writing]);

  return (
    <section class="today-card tm" id="memories" aria-labelledby="memories-title">
      <h2 id="memories-title">{copy.title}</h2>
      <p class="muted tm-kept">{copy.kept}</p>
      <div class="tm-adds">
        <label class="pill-btn primary tm-pick" title={copy.photos}>
          <IconSvg path={PLUS} />
          <span aria-hidden="true">{copy.photosShort}</span>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            class="sr-only"
            aria-label={copy.photos}
            data-action="memory-photos"
            onChange={e => void addPhotos((e.currentTarget as HTMLInputElement).files)}
          />
        </label>
        <button
          type="button"
          class="pill-btn"
          data-action="memory-note"
          aria-expanded={writing ? 'true' : 'false'}
          aria-label={copy.note}
          onClick={() => setWriting(!writing)}
        >
          <IconSvg path={PEN} />
          <span aria-hidden="true">{copy.noteShort}</span>
        </button>
      </div>
      {writing && (
        <form class="tm-note-form" onSubmit={e => void saveNote(e)}>
          <label>
            <span>{copy.noteLabel}</span>
            <textarea
              name="text"
              rows={3}
              maxLength={MEMORY_TEXT_MAX}
              value={draft.text}
              onInput={e => setDraft({ ...draft, text: (e.currentTarget as HTMLTextAreaElement).value })}
            />
          </label>
          {/* The day and the visit as chips in the page, one row each: a phone's own list for a menu cannot be drawn by the page. */}
          <div class="tm-note-where">
            <fieldset class="tm-chips">
              <legend>{copy.day}</legend>
              <div class="tm-chip-row" ref={dayRow}>
                {(days.includes(draft.day) ? days : [...days, draft.day].sort()).map(d => (
                  <label key={d} class="tm-chip">
                    <input
                      type="radio"
                      name="day"
                      value={d}
                      checked={draft.day === d}
                      onChange={() => setDraft({ ...draft, day: d, visitId: '' })}
                    />
                    <span title={longDay(d, locale)}>{shortDay(d, locale)}</span>
                  </label>
                ))}
                {/* Any other day, before the trip or after it, from a date field it opens. */}
                <button
                  type="button"
                  class="tm-chip tm-chip-other"
                  data-action="memory-other-day"
                  aria-expanded={otherDay ? 'true' : 'false'}
                  onClick={() => setOtherDay(!otherDay)}
                >
                  <span>{copy.otherDay}</span>
                </button>
              </div>
              {otherDay && (
                <input
                  type="date"
                  class="tm-date"
                  name="otherDay"
                  aria-label={copy.otherDay}
                  value={draft.day}
                  onChange={e => {
                    const day = (e.currentTarget as HTMLInputElement).value;
                    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) setDraft({ ...draft, day, visitId: '' });
                  }}
                />
              )}
            </fieldset>
            {visitsOfDay.length > 0 && (
              <fieldset class="tm-chips">
                <legend>{copy.visit}</legend>
                <div class="tm-chip-row">
                  {[{ id: '', title: copy.noVisit }, ...visitsOfDay].map(v => (
                    <label key={v.id || '~'} class="tm-chip">
                      <input
                        type="radio"
                        name="visit"
                        value={v.id}
                        checked={draft.visitId === v.id}
                        onChange={() => setDraft({ ...draft, visitId: v.id })}
                      />
                      <span>{v.title}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          <div class="tm-note-acts">
            <button type="submit" class="pill-btn primary" data-action="memory-save">
              {copy.save}
            </button>
            <button type="button" class="pill-btn" onClick={() => setWriting(false)}>
              {copy.cancel}
            </button>
          </div>
        </form>
      )}
      <p class="tm-said" role="status">
        {said}
      </p>
      {memories && memories.length === 0 && <p class="today-none">{copy.none}</p>}
      {memories && memories.length > 0 && (
        <div class="tm-by" role="group" aria-label={copy.by}>
          {(['day', 'stage', 'visit'] as const).map(each => (
            <button
              key={each}
              type="button"
              data-by={each}
              aria-pressed={by === each ? 'true' : 'false'}
              onClick={() => setBy(each)}
            >
              {each === 'day' ? copy.byDay : each === 'stage' ? copy.byStage : copy.byVisit}
            </button>
          ))}
        </div>
      )}
      {groups.map(({ key, title, list }) => (
        <div
          key={`${by}-${key}`}
          class="tm-day"
          data-group={key}
          data-day={by === 'day' ? key : undefined}
          role="group"
          aria-label={title}
        >
          <h3>{title}</h3>
          <ul class="tm-list">
            {list.map(m => {
              const visit = by === 'visit' ? null : titleOf(m.visitId);
              const what = m.kind === 'photo' ? copy.aPhoto : copy.aNote;
              return (
                <li key={m.id} class={`tm-item tm-${m.kind}`} data-memory={m.id} data-visit={m.visitId ?? ''}>
                  {m.kind === 'photo' ? (
                    <Photo memory={m} alt={visit ?? longDay(m.day, locale)} />
                  ) : (
                    <p class="tm-text">{m.text}</p>
                  )}
                  {(visit || m.time) && <span class="tm-where">{[m.time, visit].filter(Boolean).join(' · ')}</span>}
                  <button
                    type="button"
                    class="tm-remove"
                    data-action="memory-remove"
                    aria-label={copy.removeOf(visit ? `${what}, ${visit}` : what)}
                    title={copy.remove}
                    onClick={() => void remove(m)}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {memories && memories.length > 0 && <p class="muted tm-fragile">{copy.fragile}</p>}
    </section>
  );
}
