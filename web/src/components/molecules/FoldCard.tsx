import type { ComponentChildren } from 'preact';

type Props = {
  fold: string;
  titleId: string;
  title: ComponentChildren;
  /** What the title says beside it (`.tag`: verified, declared, on). */
  tag?: ComponentChildren;
  open?: boolean;
  when?: string;
  children: ComponentChildren;
};

/** A card of the account page that folds under its title (`details.fold`), opened by the person, the address or what is left to do. */
export function FoldCard({ fold, titleId, title, tag, open, when, children }: Props) {
  return (
    <section class="auth-card fold-card" aria-labelledby={titleId} data-when={when}>
      <details class="fold" data-fold={fold} open={open}>
        <summary>
          <h2 id={titleId}>
            {title}
            {tag && <> {tag}</>}
          </h2>
        </summary>
        <div class="fold-body">{children}</div>
      </details>
    </section>
  );
}
