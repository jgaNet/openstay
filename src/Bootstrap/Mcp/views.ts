import { VIEWS, loadViewHtml } from './apps';

/**
 * The MCP Apps views as the server serves them (ADR 135), what every view shares inlined: `{ "<name>": { "uri", "html" } }` on
 * standard output, for a suite that renders them in a browser (`tests/site/mcp-app.browser.mjs`) or a person who wants to look at
 * one outside a host: `yarn plugin:views`.
 */
process.stdout.write(
  JSON.stringify(Object.fromEntries(VIEWS.map(view => [view.name, { uri: view.uri, html: loadViewHtml(view) }]))),
);
