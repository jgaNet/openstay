/**
 * The nights an outside calendar holds, asked of the calendar itself at its address (feature 96): the body of its answer, as
 * a plain text the listing's calendar reads and may refuse, or null when it could not be read — an error, no answer within
 * 10 seconds. It decides nothing: the calendar reads the events from the text (DOMAIN-NON-DETERMINISM).
 *
 * The two answers are the two reasons a fetch fails (the calendar-sync-health storm): null is a calendar that did not answer, or not
 * with a success (`unreachable`); a text the calendar cannot read is one that answered something else (`notACalendar`).
 */
export interface IOutsideCalendars {
  nightsHeldAt(url: string): Promise<string | null>;
}
