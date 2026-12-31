/**
 * Two taps close together, on a phone as with a mouse (the owner, 31 December 2026): the browser's double click does not come on
 * every touch screen, and a phone may keep the second tap to zoom. Each tap is a click; the second within `within` milliseconds of
 * the first acts. A tap on a button or a link inside is that control's, never half of a double tap.
 */
export function onDoubleTap(act: () => void, within = 350) {
  return (event: MouseEvent) => {
    const zone = event.currentTarget as HTMLElement | null;
    if (!zone || (event.target as Element | null)?.closest?.('button, a, select, input')) return;
    const last = Number(zone.dataset.tappedAt || 0);
    if (last && event.timeStamp - last < within) {
      delete zone.dataset.tappedAt;
      act();
    } else zone.dataset.tappedAt = String(event.timeStamp);
  };
}
