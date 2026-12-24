import { words } from '@web/lib/akoste';

/** The five marks of a rating, as chips (`.chips-pick`): the value is the API's to refuse if out of range. */
export function StarsPick({ name, label }: { name: string; label: string }) {
  return (
    <fieldset class="setting-family">
      <legend>{label}</legend>
      <div class="chips-pick">
        {[1, 2, 3, 4, 5].map(n => (
          <label class="chip-pick" key={n}>
            <input type="radio" name={name} value={String(n)} required />
            <span>{'★'.repeat(n)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A rating given, as five stars, read out as « n out of 5 ». */
export function StarsShown({ n }: { n: number }) {
  return <span aria-label={words().outOf.replace('{n}', String(n))}>{'★'.repeat(n) + '☆'.repeat(5 - n)}</span>;
}
