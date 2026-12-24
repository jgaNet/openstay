import type { ComponentChildren } from 'preact';

export interface Todo {
  kind: string;
  role: 'traveller' | 'host';
  title: string;
  detail?: string;
  dueBy?: string | null;
}

/**
 * One thing that is due, as the server answered it (show_my_todo): what it is, what it is about, by when, and the gesture that
 * asks for it. Its kind is its `data-kind`; an urgent one (`urgent`) is drawn as such.
 */
export function TodoItem({
  item,
  kindLabel,
  due,
  urgent,
  children,
}: {
  item: Todo;
  kindLabel: string;
  due: string | null;
  urgent: boolean;
  children: ComponentChildren;
}) {
  return (
    <li class="item" data-kind={item.kind} data-urgent={String(urgent)}>
      <span class="badge">{kindLabel}</span>
      <h3>{item.title}</h3>
      {due ? <p class="muted">{due}</p> : null}
      <div class="row">
        <span />
        {children}
      </div>
    </li>
  );
}
