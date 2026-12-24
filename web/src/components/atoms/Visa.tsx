/**
 * A visa of the passport (ADR 145): what Akoste checked of its traveller (the email, the second factor), ticked when it is, said
 * missing when it is not. The site's page marks a missing one with a class and a dot (`.visa.missing`, « · E-mail vérifié — à
 * obtenir »); the assistant's views with an attribute their styles read (`.visa[data-missing]`, « E-mail vérifié — à obtenir »).
 */
export function Visa({
  on,
  label,
  missing,
  marked = 'class',
}: {
  on: boolean;
  label: string;
  /** The words after a visa not yet obtained (« à obtenir », « pas encore »). */
  missing: string;
  /** How a missing visa is marked: the site's class and dot, or the views' attribute. */
  marked?: 'class' | 'attribute';
}) {
  if (marked === 'attribute')
    return (
      <span class="visa" data-missing={on ? undefined : ''}>
        {on ? `✓ ${label}` : `${label} — ${missing}`}
      </span>
    );
  return (
    <span class={'visa' + (on ? '' : ' missing')}>
      {on ? '✓' : '·'} {label}
      {on ? '' : ' — ' + missing}
    </span>
  );
}
