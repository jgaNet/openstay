import { Id, IResult, Result } from '@Architecture/Domain';

import {
  GUIDE_LIMITS,
  GuideContent,
  GuidePoint,
  GuideSource,
  GuideStep,
  GuideStepInput,
  SOURCE_TYPES,
  SourceType,
  VisitGuideInput,
  GuidePhoto,
  PHOTO_ORIGIN,
} from './DTOs';
import { InvalidGuide } from './VisitGuideExceptions';

/** A language as BCP 47 writes its common cases: fr, en, fr-FR, pt-BR. */
const LANGUAGE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
/** A source's id, as the guide's steps name it: s1, vauban-site. */
const SOURCE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** How fast a guide is read aloud, to say how long it takes when its writer did not. */
const WORDS_PER_MINUTE = 130;

/** Text trimmed, its line ends made one, empty as null. */
function clean(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n?/g, '\n').trim();
  return text === '' ? null : text;
}

function isHttp(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function points(values: string[] | null | undefined, what: string, step: number): IResult<string[]> {
  const list = (values ?? []).map(clean).filter((p): p is string => p !== null);
  if (list.length > GUIDE_LIMITS.points) return fail(`step ${step} has more than ${GUIDE_LIMITS.points} ${what}`);
  if (list.some(p => p.length > GUIDE_LIMITS.point))
    return fail(`a point of ${what} of step ${step} is longer than ${GUIDE_LIMITS.point} characters`);
  return Result.ok(list);
}

function fail<T>(reason: string): IResult<T> {
  return Result.fail(new InvalidGuide(reason));
}

function checkSources(input: VisitGuideInput['sources']): IResult<GuideSource[]> {
  if (!Array.isArray(input) || input.length === 0) return fail('it names at least one source it was written from');
  if (input.length > GUIDE_LIMITS.sources) return fail(`it names at most ${GUIDE_LIMITS.sources} sources`);
  const sources: GuideSource[] = [];
  for (const [i, s] of input.entries()) {
    const n = i + 1;
    const id = clean(s.id);
    if (!id || !SOURCE_ID.test(id)) return fail(`source ${n} has an id of 1 to 40 letters, digits, - or _`);
    if (sources.some(other => other.id === id)) return fail(`two sources have the id ${id}`);
    const title = clean(s.title);
    if (!title || title.length > GUIDE_LIMITS.sourceTitle)
      return fail(`source ${id} has a title of 1 to ${GUIDE_LIMITS.sourceTitle} characters`);
    const publisher = clean(s.publisher);
    if (publisher && publisher.length > GUIDE_LIMITS.publisher)
      return fail(`the publisher of source ${id} is longer than ${GUIDE_LIMITS.publisher} characters`);
    const url = clean(s.url);
    if (!url || url.length > GUIDE_LIMITS.url || !isHttp(url)) return fail(`source ${id} has an http(s) address`);
    const type = s.type ?? 'other';
    if (!SOURCE_TYPES.includes(type as SourceType))
      return fail(`source ${id} has a type of ${SOURCE_TYPES.join(', ')}`);
    const accessedAt = clean(s.accessedAt);
    if (accessedAt && (!DAY.test(accessedAt) || Number.isNaN(Date.parse(accessedAt))))
      return fail(`source ${id} was read on a day written YYYY-MM-DD`);
    sources.push({ id, title, publisher, url, type: type as SourceType, accessedAt });
  }
  return Result.ok(sources);
}

/** A step's photo (ADR 239): a file of Wikimedia Commons, its credit, its page; refused from anywhere else. */
function checkPhoto(photo: GuideStepInput['photo'], step: number): IResult<GuidePhoto | null> {
  if (photo === null || photo === undefined) return Result.ok(null);
  const url = clean(photo.url);
  if (!url || url.length > GUIDE_LIMITS.url || !url.startsWith(PHOTO_ORIGIN))
    return fail(`the photo of step ${step} is a file of Wikimedia Commons (${PHOTO_ORIGIN}…)`);
  const credit = clean(photo.credit);
  if (!credit || credit.length > GUIDE_LIMITS.credit)
    return fail(`the photo of step ${step} credits its author and licence in 1 to ${GUIDE_LIMITS.credit} characters`);
  const page = clean(photo.page);
  if (page && (page.length > GUIDE_LIMITS.url || !isHttp(page)))
    return fail(`the page of the photo of step ${step} is an http(s) address`);
  return Result.ok({ url, credit, page });
}

function checkPoint(location: GuidePoint | null | undefined, step: number): IResult<GuidePoint | null> {
  if (location === null || location === undefined) return Result.ok(null);
  const { lat, lng } = location;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return fail(`the location of step ${step} is a latitude and a longitude`);
  return Result.ok({ lat, lng });
}

/**
 * The id a step keeps (ADR 238): the one it gives, which must be one of the guide's; else that of the guide's step of the same title
 * no other step took; else a new one. A guide written again without its ids keeps them, and with them where a traveller is.
 */
function idsOf(input: GuideStepInput[], current: GuideStep[]): IResult<string[]> {
  const known = new Set(current.map(s => s.id));
  const taken = new Set<string>();
  for (const [i, s] of input.entries()) {
    const id = clean(s.id ?? null);
    if (id === null) continue;
    if (!known.has(id)) return fail(`step ${i + 1} gives the id ${id}, which is none of the guide's steps`);
    if (taken.has(id)) return fail(`two steps give the id ${id}`);
    taken.add(id);
  }
  return Result.ok(
    input.map(s => {
      const given = clean(s.id ?? null);
      if (given) return given;
      const title = clean(s.title);
      const same = current.find(c => !taken.has(c.id) && c.title === title);
      if (same) {
        taken.add(same.id);
        return same.id;
      }
      return Id.generate().value;
    }),
  );
}

function wordsOf(text: string | null): number {
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}

/**
 * A guide as it is kept, from what its writer gave (ADR 238): every part checked, its steps in the order given, each keeping its id
 * from the guide it revises, each citing only the guide's sources; how long it takes as said, else the sum of its steps' minutes,
 * else as long as reading it aloud takes. Refused InvalidGuide, saying which part is not.
 */
export function checkGuide(input: VisitGuideInput, current: GuideStep[] = []): IResult<GuideContent> {
  const language = clean(input.language);
  if (!language || !LANGUAGE.test(language)) return fail('its language is a code such as fr, en or fr-FR');
  const title = clean(input.title);
  if (!title || title.length > GUIDE_LIMITS.title) return fail(`its title is 1 to ${GUIDE_LIMITS.title} characters`);
  const introduction = clean(input.introduction);
  if (introduction && introduction.length > GUIDE_LIMITS.introduction)
    return fail(`its introduction is at most ${GUIDE_LIMITS.introduction} characters`);
  const sources = checkSources(input.sources);
  if (sources.isFailure()) return sources;
  if (!Array.isArray(input.steps) || input.steps.length === 0) return fail('it has at least one step');
  if (input.steps.length > GUIDE_LIMITS.steps) return fail(`it has at most ${GUIDE_LIMITS.steps} steps`);
  const ids = idsOf(input.steps, current);
  if (ids.isFailure()) return ids;
  const sourceIds = new Set(sources.data.map(s => s.id));

  const steps: GuideStep[] = [];
  for (const [i, s] of input.steps.entries()) {
    const n = i + 1;
    const stepTitle = clean(s.title);
    if (!stepTitle || stepTitle.length > GUIDE_LIMITS.title)
      return fail(`step ${n} has a title of 1 to ${GUIDE_LIMITS.title} characters`);
    const history = clean(s.history);
    if (!history || history.length > GUIDE_LIMITS.history)
      return fail(`step ${n} tells its history in 1 to ${GUIDE_LIMITS.history} characters`);
    const narration = clean(s.narration);
    if (narration && narration.length > GUIDE_LIMITS.narration)
      return fail(`the narration of step ${n} is at most ${GUIDE_LIMITS.narration} characters`);
    const whatToSee = points(s.whatToSee, 'things to see', n);
    if (whatToSee.isFailure()) return whatToSee;
    const whatToKnow = points(s.whatToKnow, 'things to know', n);
    if (whatToKnow.isFailure()) return whatToKnow;
    const minutes = s.minutes ?? null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > GUIDE_LIMITS.stepMinutes))
      return fail(`step ${n} takes 1 to ${GUIDE_LIMITS.stepMinutes} minutes`);
    const location = checkPoint(s.location, n);
    if (location.isFailure()) return location;
    const photo = checkPhoto(s.photo, n);
    if (photo.isFailure()) return photo;
    const cited = [...new Set((s.sourceIds ?? []).map(id => String(id).trim()))];
    const unknown = cited.find(id => !sourceIds.has(id));
    if (unknown !== undefined) return fail(`step ${n} cites ${unknown}, which is none of the guide's sources`);
    steps.push({
      id: ids.data[i],
      title: stepTitle,
      history,
      whatToSee: whatToSee.data,
      whatToKnow: whatToKnow.data,
      narration,
      minutes,
      location: location.data,
      photo: photo.data,
      sourceIds: cited,
    });
  }

  const given = input.minutes ?? null;
  if (given !== null && (!Number.isInteger(given) || given < 1 || given > GUIDE_LIMITS.minutes))
    return fail(`it takes 1 to ${GUIDE_LIMITS.minutes} minutes`);
  const stepMinutes = steps.every(s => s.minutes !== null) ? steps.reduce((sum, s) => sum + (s.minutes ?? 0), 0) : null;
  const words = wordsOf(introduction) + steps.reduce((sum, s) => sum + wordsOf(s.narration ?? s.history), 0);
  const minutes = given ?? stepMinutes ?? Math.max(1, Math.round(words / WORDS_PER_MINUTE));

  const content: GuideContent = { language, title, introduction, minutes, steps, sources: sources.data };
  if (JSON.stringify(content).length > GUIDE_LIMITS.total)
    return fail(`it says at most ${GUIDE_LIMITS.total} characters in all`);
  return Result.ok(content);
}

/** A guide's content in one order of its fields, whatever order storage gave them back in. */
function canonical(c: GuideContent): unknown[] {
  return [
    c.language,
    c.title,
    c.introduction,
    c.minutes,
    c.steps.map(s => [
      s.id,
      s.title,
      s.history,
      s.whatToSee,
      s.whatToKnow,
      s.narration,
      s.minutes,
      s.location ? [s.location.lat, s.location.lng] : null,
      s.photo ? [s.photo.url, s.photo.credit, s.photo.page] : null,
      s.sourceIds,
    ]),
    c.sources.map(s => [s.id, s.title, s.publisher, s.url, s.type, s.accessedAt]),
  ];
}

/** Whether two guides say the same thing, ids of their steps included. */
export function sameContent(a: GuideContent, b: GuideContent): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** The languages the server's voice tells (ADR 240): French and English; every other is left to the device's voice. */
export const VOICE_LANGUAGES = ['fr', 'en'] as const;
/** How many times one narration is asked of the voice before its step is left to the device's (the storm visit-guide-voice). */
export const VOICE_ATTEMPTS = 3;

/** Whether the server's voice tells a guide in this language: its primary subtag, fr-FR as fr. */
export function voiced(language: string): boolean {
  return (VOICE_LANGUAGES as readonly string[]).includes(language.split('-')[0].toLowerCase());
}

/**
 * What a step says aloud, as the player reads it (ADR 239): its title on a line of its own, then its narration, or its history when it
 * has none, a paragraph a line; the voice pauses after the title and after each paragraph, as the player does.
 */
export function toldOf(step: Pick<GuideStep, 'title' | 'narration' | 'history'>): string {
  return `${step.title}.\n${step.narration ?? step.history}`;
}

/**
 * The key of what a step says in a language: two FNV-1a hashes of 32 bits over its text, in hexadecimal. A step whose sound was made
 * under another key says something else now: its sound is no longer its own.
 */
/**
 * How the voice reads a narration: raised when it reads one differently (2: its numbers written for the ear, the owner, 30 December
 * 2026), which makes every narration owed again, said anew, and the sounds read the old way removed.
 */
export const VOICE_READING = 2;

export function narrationKey(language: string, told: string): string {
  const text = `${language.split('-')[0].toLowerCase()}\n${VOICE_READING}\n${told}`;
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
