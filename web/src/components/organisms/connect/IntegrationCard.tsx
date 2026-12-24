import { useRef, useState } from 'preact/hooks';

import { ConnectCopyButton } from '@web/components/molecules/connect/ConnectCopyButton';
import { ExternalLink } from '@web/components/molecules/connect/ExternalLink';
import {
  track,
  type ConnectConfig,
  type ConnectWords,
  type Integration,
  type IntegrationWords,
} from '@web/lib/connect';

type Context = { T: ConnectWords; config: ConnectConfig; discovery: string | null };

/** The MCP address, as a code block with its copy button. */
function McpField({ T, config, integration }: Context & { integration: Integration }) {
  const code = useRef<HTMLElement>(null);
  return (
    <div class="mcp-field">
      <code class="mcp-url" ref={code}>
        {config.mcpUrl}
      </code>
      <ConnectCopyButton
        T={T}
        text={config.mcpUrl}
        label={T.copyLabel}
        onCopied={() => track('mcp_url_copied', { integration: integration.id })}
        select={code}
      />
    </div>
  );
}

/** A step's words, with {mcp} as the address and {setup} as a link to the assistant's settings. */
function Step({ text, integration, ...context }: Context & { text: string; integration: Integration }) {
  return (
    <li>
      {text.split(/(\{mcp\}|\{setup\})/).map((part, i) => {
        if (part === '{mcp}') return <McpField key={i} {...context} integration={integration} />;
        if (part === '{setup}')
          return integration.setupUrl ? (
            <ExternalLink key={i} href={integration.setupUrl} newTab={context.T.newTab}>
              {integration.setupUrl.replace(/^https:\/\//, '')}
            </ExternalLink>
          ) : null;
        return part || null;
      })}
    </li>
  );
}

/** The manual steps, behind a disclosure; `primary` styles its toggle as the card's main action. */
function ManualSteps({
  integration,
  words,
  primary,
  ...context
}: Context & { integration: Integration; words: IntegrationWords; primary: boolean }) {
  const { T } = context;
  const [open, setOpen] = useState(false);
  return (
    <details
      class="manual"
      data-manual={integration.id}
      onToggle={event => {
        const isOpen = (event.currentTarget as HTMLDetailsElement).open;
        setOpen(isOpen);
        if (isOpen) track('integration_manual_setup_opened', { integration: integration.id });
      }}
    >
      <summary class={primary ? 'btn primary' : 'btn'}>
        <span>{primary ? (open ? T.hideSteps : T.showSteps) : T.manualSetup}</span>
      </summary>
      <div class="steps-body">
        <ol class="steps">
          {(words.steps || []).map((step, i) => (
            <Step key={i} {...context} text={step} integration={integration} />
          ))}
        </ol>
        {words.requirements && <p class="requirements">{words.requirements}</p>}
      </div>
    </details>
  );
}

/** One assistant Akoste can be connected to, as its status allows: one click, steps to follow, coming, or unavailable. */
export function IntegrationCard({ integration, ...context }: Context & { integration: Integration }) {
  const { T, discovery } = context;
  const words = T.integrations[integration.id] || {};
  const name = words.name || integration.name;
  const titleId = 'int-' + integration.id;
  const status = integration.status;
  const body = [];
  const actions = [];

  if (status === 'unavailable') {
    body.push(
      <p class="notice error" role="note">
        {T.unavailable}
      </p>,
    );
  } else if (status === 'coming_soon') {
    body.push(<p class="notice soon">{words.comingSoonNote || ''}</p>);
  } else if (integration.generic) {
    body.push(<McpField {...context} integration={integration} />);
    body.push(
      <dl class="facts">
        <dt>{T.transport}</dt>
        <dd>{T.transportValue}</dd>
        <dt>{T.auth}</dt>
        <dd>{T.authValue}</dd>
        {discovery && (
          <>
            <dt>{T.discovery}</dt>
            <dd>
              <code>{discovery}</code>
            </dd>
          </>
        )}
      </dl>,
    );
    actions.push(<ManualSteps {...context} integration={integration} words={words} primary={false} />);
  } else if (status === 'available') {
    actions.push(
      <ExternalLink
        href={integration.installUrl!}
        newTab={T.newTab}
        class="btn primary"
        data-action="install"
        aria-describedby={words.actionNote ? titleId + '-note' : undefined}
        onClick={() => track('integration_install_clicked', { integration: integration.id })}
      >
        {words.action}
      </ExternalLink>,
    );
    if (words.actionNote)
      body.push(
        <p class="action-note" id={titleId + '-note'}>
          {words.actionNote}
        </p>,
      );
    if (integration.manualSetupAvailable && words.steps)
      actions.push(<ManualSteps {...context} integration={integration} words={words} primary={false} />);
  } else if (status === 'manual_setup') {
    if (words.pendingNote) body.push(<p class="action-note">{words.pendingNote}</p>);
    if (words.steps) actions.push(<ManualSteps {...context} integration={integration} words={words} primary />);
  }

  return (
    <article class="int-card" data-integration={integration.id} data-status={status} aria-labelledby={titleId}>
      <div class="int-head">
        <span class="int-mark" aria-hidden="true" data-mark={integration.id}>
          {integration.generic ? '⌁' : integration.name.charAt(0)}
        </span>
        <h3 id={titleId}>{name}</h3>
        <span class="status" data-status={status}>
          {T.status[status]}
        </span>
      </div>
      <p class="int-desc">{words.description || ''}</p>
      {body}
      {actions.length > 0 && <div class="int-actions">{actions}</div>}
      {integration.documentationUrl && (
        <p class="docs">
          <ExternalLink href={integration.documentationUrl} newTab={T.newTab}>
            {integration.generic ? T.docsGeneric : T.docs.replace('{vendor}', integration.vendor)}
          </ExternalLink>
        </p>
      )}
    </article>
  );
}
