/** What a step of a visit's guide says aloud: its title, and its narration, or its history when it has none. */
export type Told = { title: string; narration?: string | null; history: string };

/** A piece of a step read in one breath: where it starts in what the step says, the pause after it, whether it asks. */
export type Phrase = { text: string; start: number; pause: number; asks: boolean };
// The pauses a narration's writing asks for (ADR 239): after the step's title, between its paragraphs, after an ellipsis.
export const PAUSES = { title: 500, paragraph: 700, ellipsis: 1000 } as const;

/**
 * What a step says, in the pieces a device's voice reads one after the other (ADR 239): its title, then each paragraph, cut again
 * after an ellipsis (« … » or « ... »), each followed by its pause; a piece that ends on a question is said a little higher. A voice
 * of the browser reads no intonation markup, but it reads punctuation: the pauses are the reader's, the rest the text's.
 */
export function phrasing(step: Told): Phrase[] {
  const whole = `${step.title}. ${step.narration ?? step.history}`;
  const phrases: Phrase[] = [];
  const title = `${step.title}.`;
  phrases.push({ text: title, start: 0, pause: PAUSES.title, asks: false });
  let from = title.length;
  for (const paragraph of (step.narration ?? step.history).split(/\n+/)) {
    const pieces = paragraph.split(/(?<=…|\.\.\.)\s+/);
    pieces.forEach((piece, k) => {
      const text = piece.trim();
      if (!text) return;
      const start = whole.indexOf(text, from);
      from = start + text.length;
      phrases.push({
        text,
        start,
        pause: k < pieces.length - 1 ? PAUSES.ellipsis : PAUSES.paragraph,
        asks: /\?\s*[»"”]?$/.test(text),
      });
    });
  }
  return phrases;
}
