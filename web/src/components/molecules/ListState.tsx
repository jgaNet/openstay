/**
 * What a list read from the API says when it holds nothing to draw (the administration's queues): still loading, a refusal or
 * a failure said as an error, or empty.
 */
export function ListState({ kind, text }: { kind: 'loading' | 'error' | 'empty'; text: string }) {
  if (kind === 'loading') return <p class="muted">{text}</p>;
  if (kind === 'error') return <p class="alert error">{text}</p>;
  return (
    <div class="empty">
      <p>{text}</p>
    </div>
  );
}
