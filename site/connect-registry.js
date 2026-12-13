/* The assistants Port Ouvert can be connected to, as data: the /connect page renders whatever this file lists, so a new
   assistant is an entry here and a few strings in connect-i18n.js, never a change to the page. Everything that is
   decided outside the page's code lives here too: the MCP endpoint, the ChatGPT app's address once it is published,
   the documentation each assistant publishes, what the server asks of a client (transport, sign-in), and which tools
   each example prompt relies on.

   Two values may be overridden by the page at deploy time, without touching this file, by a meta tag (the site's
   convention, as `openstay-api` and `openstay-chatgpt-app` on the home page):
     <meta name="openstay-mcp" content="https://…/mcp" />
     <meta name="openstay-chatgpt-app" content="https://chatgpt.com/apps/…" />   (empty: not published yet)

   Loaded as a plain script by the page (window.OpenStayConnectRegistry) and read by the unit tests in Node. */
(function (root) {
  'use strict';

  /** What the page knows of Port Ouvert's MCP server. Nothing here is a secret: it is what any client is told. */
  const CONFIG = {
    // The production endpoint (deployments/k8s/production/config.env, MCP_RESOURCE; plugins/openstay/mcp.json).
    mcpUrl: 'https://api.portouvert.exostic.com/mcp',
    // Port Ouvert's page in ChatGPT's app directory; empty until the app is reviewed and published (plugins/openstay).
    chatgptAppUrl: '',
    connectorName: 'Port Ouvert',
    // Streamable HTTP, stateless, POST only (ADR 105).
    transport: 'streamable-http',
    // OAuth 2.1, Port Ouvert as its own authorization server (ADR 137); public reads answer anonymously (mixed access).
    auth: 'oauth-optional',
    protectedResourcePath: '/.well-known/oauth-protected-resource',
    // A feature flag per assistant whose integration is not built: true would mean someone built and verified it.
    features: { gemini: false },
  };

  /** The three statuses a card shows, and the one it falls back to when the configuration cannot serve it. */
  const STATUSES = ['available', 'manual_setup', 'coming_soon', 'unavailable'];

  /** A URL a person may be sent to: https, no credentials in it. */
  function isSafeHttpsUrl(value) {
    if (typeof value !== 'string' || !value) return false;
    try {
      const u = new URL(value);
      return u.protocol === 'https:' && !u.username && !u.password;
    } catch {
      return false;
    }
  }

  /** An MCP endpoint every remote client can reach: https on the default port (Claude refuses any other port). */
  function isValidMcpUrl(value) {
    if (!isSafeHttpsUrl(value)) return false;
    const u = new URL(value);
    return (u.port === '' || u.port === '443') && !u.hash;
  }

  /**
   * Claude's custom connector install link, as Anthropic documents it ("Custom connector install link",
   * claude.com/docs/connectors/building/directory-vs-custom): it opens Customize › Connectors with the
   * "Add custom connector" dialog prefilled; the person reviews it and confirms. It grants nothing by itself.
   */
  function claudeInstallUrl(mcpUrl, name) {
    if (!isValidMcpUrl(mcpUrl)) return null;
    return (
      'https://claude.ai/customize/connectors?modal=add-custom-connector' +
      '&connectorName=' +
      encodeURIComponent(name || 'Port Ouvert') +
      '&connectorUrl=' +
      encodeURIComponent(mcpUrl)
    );
  }

  /** The metadata document a client discovers the authorization server from (RFC 9728, at the resource's path). */
  function protectedResourceUrl(mcpUrl) {
    if (!isValidMcpUrl(mcpUrl)) return null;
    const u = new URL(mcpUrl);
    return u.origin + CONFIG.protectedResourcePath + u.pathname.replace(/\/$/, '');
  }

  /**
   * The integrations, in the order the page shows them. Each says how it is installed given a configuration:
   * `resolve(config)` answers { status, installUrl } and nothing else; the words are in connect-i18n.js under the id.
   */
  const INTEGRATIONS = [
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      vendor: 'OpenAI',
      documentationUrl: 'https://developers.openai.com/api/docs/guides/custom-mcp-server',
      setupUrl: 'https://chatgpt.com/plugins',
      manualSetupAvailable: true,
      // The published app is one click; until then, the custom MCP server steps OpenAI documents.
      resolve(config) {
        if (isSafeHttpsUrl(config.chatgptAppUrl)) return { status: 'available', installUrl: config.chatgptAppUrl };
        if (!isValidMcpUrl(config.mcpUrl)) return { status: 'unavailable' };
        return { status: 'manual_setup' };
      },
    },
    {
      id: 'claude',
      name: 'Claude',
      vendor: 'Anthropic',
      documentationUrl:
        'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
      setupUrl: 'https://claude.ai/customize/connectors',
      manualSetupAvailable: true,
      resolve(config) {
        const installUrl = claudeInstallUrl(config.mcpUrl, config.connectorName);
        return installUrl ? { status: 'available', installUrl } : { status: 'unavailable' };
      },
    },
    {
      id: 'gemini',
      name: 'Gemini',
      vendor: 'Google',
      manualSetupAvailable: false,
      // Nothing is built or verified for Gemini: the card says so and offers no install flow.
      resolve(config) {
        return config.features && config.features.gemini === true
          ? { status: 'manual_setup' }
          : { status: 'coming_soon' };
      },
    },
    {
      id: 'mcp',
      name: 'MCP',
      vendor: '',
      documentationUrl: 'https://modelcontextprotocol.io/',
      manualSetupAvailable: true,
      generic: true,
      resolve(config) {
        return isValidMcpUrl(config.mcpUrl) ? { status: 'manual_setup' } : { status: 'unavailable' };
      },
    },
  ];

  /**
   * The example prompts, each with the MCP tools that answer it (plugins/openstay/tools.json): the page shows a prompt
   * only when every tool it names is in `TOOLS`, the catalogue the server publishes.
   */
  const PROMPTS = [
    { id: 'seaside-la-rochelle', audience: 'traveller', tools: ['search_accommodations'] },
    { id: 'barcelona-under-100', audience: 'traveller', tools: ['search_accommodations'] },
    { id: 'chatelaillon', audience: 'traveller', tools: ['search_accommodations', 'check_availability'] },
    { id: 'family', audience: 'traveller', tools: ['search_accommodations'] },
    { id: 'my-bookings', audience: 'traveller', tools: ['get_my_bookings'], signIn: true },
    { id: 'host-upcoming', audience: 'host', tools: ['get_host_bookings'], signIn: true },
    { id: 'host-requests', audience: 'host', tools: ['get_host_bookings'], signIn: true },
    { id: 'host-availability', audience: 'host', tools: ['get_my_listings', 'check_availability'], signIn: true },
  ];

  /** The tools the prompts may rely on, as the server publishes them; the unit test holds it to tools.json. */
  const TOOLS = [
    'search_accommodations',
    'check_availability',
    'get_my_bookings',
    'get_host_bookings',
    'get_my_listings',
  ];

  /** The configuration of a page: this file's, with the page's meta tags over it. */
  function configFrom(doc) {
    const config = Object.assign({}, CONFIG, { features: Object.assign({}, CONFIG.features) });
    if (!doc || typeof doc.querySelector !== 'function') return config;
    const meta = name => {
      const el = doc.querySelector('meta[name="' + name + '"]');
      return el ? (el.getAttribute('content') || '').trim() : null;
    };
    const mcp = meta('openstay-mcp');
    if (mcp !== null) config.mcpUrl = mcp;
    const app = meta('openstay-chatgpt-app');
    if (app !== null) config.chatgptAppUrl = app;
    return config;
  }

  /** Every integration as the page shows it under a configuration: its data and its resolved status. */
  function resolveAll(config, integrations) {
    return (integrations || INTEGRATIONS).map(i => {
      let resolved;
      try {
        resolved = i.resolve(config) || { status: 'unavailable' };
      } catch {
        resolved = { status: 'unavailable' };
      }
      if (!STATUSES.includes(resolved.status)) resolved = { status: 'unavailable' };
      if (resolved.status === 'available' && !isSafeHttpsUrl(resolved.installUrl)) resolved = { status: 'unavailable' };
      return Object.assign({}, i, resolved);
    });
  }

  /** The prompts whose every tool the server publishes. */
  function availablePrompts(tools, prompts) {
    const have = new Set(tools || TOOLS);
    return (prompts || PROMPTS).filter(p => p.tools.length > 0 && p.tools.every(t => have.has(t)));
  }

  /** What is wrong with a registry, as sentences; empty when it is sound. */
  function validate(integrations, config) {
    const errors = [];
    const seen = new Set();
    (integrations || INTEGRATIONS).forEach((i, n) => {
      const at = i && i.id ? i.id : '#' + n;
      if (!i || typeof i.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(i.id)) errors.push(at + ': id must be a slug');
      else if (seen.has(i.id)) errors.push(at + ': id is listed twice');
      else seen.add(i.id);
      if (!i || typeof i.name !== 'string' || !i.name) errors.push(at + ': name is missing');
      if (!i || typeof i.resolve !== 'function') errors.push(at + ': resolve(config) is missing');
      if (i && typeof i.manualSetupAvailable !== 'boolean')
        errors.push(at + ': manualSetupAvailable must be a boolean');
      ['documentationUrl', 'setupUrl'].forEach(k => {
        if (i && i[k] !== undefined && !isSafeHttpsUrl(i[k])) errors.push(at + ': ' + k + ' must be an https URL');
      });
    });
    const cfg = config || CONFIG;
    if (!isValidMcpUrl(cfg.mcpUrl)) errors.push('config: mcpUrl must be an https URL on the default port');
    if (cfg.chatgptAppUrl && !isSafeHttpsUrl(cfg.chatgptAppUrl)) errors.push('config: chatgptAppUrl must be https');
    return errors;
  }

  const api = {
    CONFIG,
    STATUSES,
    INTEGRATIONS,
    PROMPTS,
    TOOLS,
    isSafeHttpsUrl,
    isValidMcpUrl,
    claudeInstallUrl,
    protectedResourceUrl,
    configFrom,
    resolveAll,
    availablePrompts,
    validate,
  };
  root.OpenStayConnectRegistry = api;
})(typeof window !== 'undefined' ? window : globalThis);
