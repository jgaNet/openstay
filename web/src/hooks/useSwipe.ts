import { useEffect, useRef, type MutableRef } from 'preact/hooks';

/**
 * A card that follows the finger or the mouse (ADR 189): dragged, it leans (`data-lean`, keep to the right, pass to the left);
 * let go far enough to one side, it is kept (right) or passed (left), and comes back otherwise. A link, a button (« Voir plus »),
 * a day to choose or a label is pressed, not dragged. The trip page's deck and the assistant's cards of a stage swipe with it.
 */
export function useSwipe(element: MutableRef<HTMLElement | null>, onDecide: (keep: boolean) => void): void {
  const decide = useRef(onDecide);
  decide.current = onDecide;
  useEffect(() => {
    const el = element.current;
    if (!el) return;
    let start: { x: number; id: number } | null = null;
    const lean = (dx: number) => {
      el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      el.dataset.lean = dx > 40 ? 'keep' : dx < -40 ? 'pass' : '';
    };
    const down = (e: PointerEvent) => {
      if ((e.target as Element).closest('a, button, input, label') || (e.pointerType === 'mouse' && e.button !== 0))
        return;
      start = { x: e.clientX, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    };
    const move = (e: PointerEvent) => {
      if (start && e.pointerId === start.id) lean(e.clientX - start.x);
    };
    const release = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      start = null;
      el.classList.remove('dragging');
      if (Math.abs(dx) > Math.min(110, el.offsetWidth / 3)) return void decide.current(dx > 0);
      el.style.transform = '';
      el.dataset.lean = '';
    };
    const cancel = (e: PointerEvent) => {
      if (start && e.pointerId === start.id) {
        start = null;
        el.classList.remove('dragging');
        el.style.transform = '';
        el.dataset.lean = '';
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', cancel);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', release);
      el.removeEventListener('pointercancel', cancel);
    };
  }, []);
}
