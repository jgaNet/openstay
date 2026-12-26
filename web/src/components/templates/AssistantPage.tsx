import { CopiedAnnouncer, CopyPhraseButton } from '@web/components/atoms/CopyPhraseButton';
import { lang } from '@web/lib/akoste';

import { COPY, type AssistantCopy, type ChatLine } from './AssistantPage.copy';

const MCP = 'https://api.akoste.exostic.com/mcp';

/** The lake and the mountains of the sample listing in the conversation (drawn, not a photo). */
function LakeView() {
  return (
    <svg viewBox="0 0 92 70" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#7cc8e8" />
          <stop offset="1" stop-color="#cdeefa" />
        </linearGradient>
      </defs>
      <rect width="92" height="70" fill="url(#sky)" />
      <path d="M0 44 22 20l14 14 16-20 40 30v26H0Z" fill="#5b8a7a" />
      <path d="M0 50 30 34l20 10 18-8 24 12v22H0Z" fill="#3f6e60" />
      <rect y="56" width="92" height="14" fill="#2f86a8" />
      <path d="M0 58h92" stroke="#bfe7f5" stroke-width="1.5" stroke-dasharray="6 5" />
    </svg>
  );
}

function Line({ line }: { line: ChatLine }) {
  if ('me' in line) return <p class="msg me">{line.me}</p>;
  if ('ai' in line)
    return (
      <div class="msg ai">
        {line.ai}
        {line.list && ' '}
        {line.list && (
          <ul>
            {line.list.map(item => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </div>
    );
  if ('listing' in line)
    return (
      <div class="listing">
        <LakeView />
        <div>
          <b>{line.listing.title}</b>
          <small>{line.listing.small}</small>
        </div>
      </div>
    );
  return (
    <div class="approve">
      <span>{line.approve.text}</span>
      <i>{line.approve.action}</i>
    </div>
  );
}

/**
 * The assistant's page, for hosts or for travellers (web/static/assistant/, the site's former assistant.js): what it does, the phrases to copy, what
 * waits for the person's approval, what it never does, how to connect it. A phrase and the MCP address are copied in one click,
 * and the page's live region says so; the page is whole without it.
 */
export function AssistantPage({ audience }: { audience: 'hosts' | 'travellers' }) {
  const copy: AssistantCopy = COPY[audience][lang()];
  const announce = lang() === 'en' ? 'Copied: ' : 'Copié : ';
  return (
    <>
      <header class="band hero">
        <div class="in">
          <div>
            <nav class="crumbs" aria-label={copy.crumbsLabel}>
              <a href={copy.crumb.href}>{copy.crumb.text}</a>
            </nav>
            <h1>{copy.title}</h1>
            <p class="lead">{copy.lead}</p>
            <div class="facts">
              {copy.facts.map(fact => (
                <span key={fact}>{fact}</span>
              ))}
            </div>
            <a class="cta" href={copy.cta.href}>
              {copy.cta.text}
            </a>
          </div>

          <div>
            <div class="chat" role="group" aria-label={copy.chatLabel}>
              <div class="chat-bar">
                <span class="dot" />
                <b>Akoste</b>
                {copy.chatBar}
              </div>
              {copy.chat.map((line, i) => (
                <Line key={i} line={line} />
              ))}
            </div>
            <p class="note">{copy.chatNote}</p>
          </div>
        </div>
      </header>

      <section class="band alt" id={copy.askId}>
        <div class="in">
          <h2>{copy.askTitle}</h2>
          <p class="lead">{copy.askLead}</p>
          <div class="grid" id="asks">
            {copy.groups.map(group => (
              <article class="g" key={group.title}>
                <h3>{group.title}</h3>
                <p>{group.text}</p>
                <ul>
                  {group.phrases.map(phrase => (
                    <li key={phrase.copy}>
                      <CopyPhraseButton class="say" copy={phrase.copy} label={phrase.label} announce={announce} />
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <p class="small">{copy.askSmall}</p>
        </div>
      </section>

      <section class="band" id={copy.approvalId}>
        <div class="in">
          <h2>{copy.approvalTitle}</h2>
          <div class="two">
            <ol class="steps">
              {copy.steps.map(step => (
                <li key={step.title}>
                  <div>
                    <b>{step.title}</b>
                    <span>{step.text}</span>
                  </div>
                </li>
              ))}
            </ol>
            <div>
              <h3>{copy.opsTitle}</h3>
              <div class="ops" id="ops">
                {copy.ops.map(op => (
                  <span key={op}>{op}</span>
                ))}
              </div>
              <p class="free">{copy.free}</p>
            </div>
          </div>
        </div>
      </section>

      <section class="band alt" id={copy.neverId}>
        <div class="in">
          <h2>{copy.neverTitle}</h2>
          <ul class="never" id="never">
            {copy.never.map(item => (
              <li key={item.title}>
                <b>{item.title}</b>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section class="band connect" id={copy.connectId}>
        <div class="in">
          <h2>{copy.connectTitle}</h2>
          <p class="lead">{copy.connectLead}</p>
          <ol class="flow">
            {copy.flow.map(step => (
              <li key={step.title}>
                <b>{step.title}</b>
                <span>
                  {typeof step.text === 'string'
                    ? step.text
                    : step.text.map((part, i) =>
                        typeof part === 'string' ? (
                          part
                        ) : (
                          <a key={i} href={part.href}>
                            {part.text}
                          </a>
                        ),
                      )}
                </span>
              </li>
            ))}
          </ol>
          <div class="mcp">
            <code id="mcp-url">{MCP}</code>
            <CopyPhraseButton
              class="copy"
              id="copy-mcp"
              copy={MCP}
              label={copy.copyAddress}
              done={copy.copied}
              announce={announce}
            />
          </div>
          <p class="note">{copy.mcpNote}</p>
        </div>
      </section>
      <CopiedAnnouncer />
    </>
  );
}
