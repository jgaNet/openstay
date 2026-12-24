import { useRef } from 'preact/hooks';

import { ConnectCopyButton } from '@web/components/molecules/connect/ConnectCopyButton';
import { track, type ConnectWords, type Prompt } from '@web/lib/connect';

function PromptItem({ T, prompt }: { T: ConnectWords; prompt: Prompt }) {
  const text = T.prompts[prompt.id];
  const quote = useRef<HTMLParagraphElement>(null);
  return (
    <li class="prompt" data-prompt={prompt.id}>
      <div class="prompt-body">
        <p class="prompt-text" ref={quote}>
          {text}
        </p>
        {prompt.signIn && <span class="tag">{T.signIn}</span>}
      </div>
      <ConnectCopyButton
        T={T}
        text={text}
        label={T.copyPromptLabel + text}
        onCopied={() => track('example_prompt_copied', { prompt: prompt.id })}
        select={quote}
      />
    </li>
  );
}

/** The example prompts the server's tools answer, for travellers then for hosts, each copied in one click. */
export function PromptGroups({ T, prompts }: { T: ConnectWords; prompts: Prompt[] }) {
  return (
    <>
      {(['traveller', 'host'] as const).map(audience => {
        const mine = prompts.filter(p => p.audience === audience && T.prompts[p.id]);
        if (!mine.length) return null;
        const headingId = 'prompts-' + audience;
        return (
          <div class="prompt-group" role="group" aria-labelledby={headingId} key={audience}>
            <h3 id={headingId}>{T.audiences[audience]}</h3>
            <ul class="prompt-list">
              {mine.map(p => (
                <PromptItem key={p.id} T={T} prompt={p} />
              ))}
            </ul>
          </div>
        );
      })}
      <p class="sign-in-note">{T.signInNote}</p>
    </>
  );
}
