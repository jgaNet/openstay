/** A wish the sentence carries beyond its blanks (pets, a setting), and its × that takes it out. */
export function AskExtra({ text, removeLabel, onRemove }: { text: string; removeLabel: string; onRemove: () => void }) {
  return (
    <span class="extra">
      {text.charAt(0).toLowerCase() + text.slice(1)}
      <button type="button" aria-label={removeLabel} onClick={onRemove}>
        ×
      </button>
    </span>
  );
}
