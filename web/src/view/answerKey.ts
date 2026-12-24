const keys = new WeakMap<object, number>();
let next = 0;

/**
 * A key of its own for each answer a view is given: a component keyed by it is drawn anew for a new answer, as a vanilla view
 * drew everything again, so that what the person did on the last one (a removal waiting for its second tap, a value typed in a
 * form, a refusal shown) does not outlive it, while a drawing of the same answer (the host's theme, a read under way) keeps it.
 */
export function answerKey(answer: unknown): number {
  if (!answer || typeof answer !== 'object') return 0;
  let key = keys.get(answer);
  if (key === undefined) {
    key = ++next;
    keys.set(answer, key);
  }
  return key;
}
