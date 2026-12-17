import { readFileSync } from 'fs';
import { join } from 'path';

import type { Tool } from '@modelcontextprotocol/sdk/types.js';

/**
 * Akoste's guide for an assistant (ADR 170): how the application works and how to advise with it, by topic — what Akoste is, its
 * widgets, a traveller's journey, a host's, the rules of bookings and money, what to propose when, an administrator's part, and what
 * to say of a refusal. It is the server's own words about its tools, as the instructions are, so the transport serves it itself: one
 * tool every client calls (ChatGPT reads tools, not resources) and one resource, read once at start from the Markdown file below.
 * It decides nothing and reads no one's data: anyone may read it, and it answers the same to everyone.
 */
export const GUIDE_PATH = join('src', 'Bootstrap', 'Mcp', 'guide', 'akoste-guide.md');
export const GUIDE_TOOL_NAME = 'get_akoste_guide';
export const GUIDE_RESOURCE_URI = 'akoste://guide';

/** The topics, in the guide's order: each is one of its second-level headings. */
export const GUIDE_TOPICS = {
  overview: 'Overview',
  widgets: 'Widgets',
  traveller: 'Traveller journey',
  host: 'Host journey',
  rules: 'Bookings and money rules',
  suggestions: 'Proactive suggestions',
  administrators: 'Administrators',
  refusals: 'Refusals',
} as const;

export type GuideTopic = keyof typeof GUIDE_TOPICS;

export interface Guide {
  /** The whole guide, as written. */
  text: string;
  /** Each topic's section, its heading included. */
  sections: Record<GuideTopic, string>;
}

/** The guide read from its Markdown: refused at start when a topic's heading is missing, so that no topic answers empty. */
export function parseGuide(text: string): Guide {
  const parts = text.split(/^(?=## )/m);
  const sections = {} as Record<GuideTopic, string>;
  for (const [topic, heading] of Object.entries(GUIDE_TOPICS) as [GuideTopic, string][]) {
    const section = parts.find(part => part.startsWith(`## ${heading}\n`));
    if (!section) throw new Error(`The assistant's guide has no "## ${heading}" section`);
    sections[topic] = section.trim();
  }
  return { text: text.trim(), sections };
}

let read: Guide | undefined;
/** The guide, read once from its file. */
export function guide(): Guide {
  read ??= parseGuide(readFileSync(GUIDE_PATH, 'utf8'));
  return read;
}

/** The tool, as the catalogue lists it: anyone may call it, it reads and changes nothing. */
export const GUIDE_TOOL: Tool = {
  name: GUIDE_TOOL_NAME,
  title: 'get akoste guide',
  description:
    'How Akoste works and how to advise with it: read it at the start of a conversation about Akoste, and whenever unsure ' +
    'which tool to use or what to propose next. Without a topic it answers the whole guide; a topic answers one part: ' +
    'overview, widgets (which show_ view shows what), traveller (a trip from the search to the review), host (a listing ' +
    'from its creation to its payouts), rules (bookings, payments, cancellations, refunds), suggestions (what to propose ' +
    'when), administrators, refusals (what to say of a rule that refused, and what to propose instead). It is the same ' +
    'for everyone and needs no account.',
  inputSchema: {
    type: 'object',
    properties: {
      topic: {
        type: 'string',
        enum: Object.keys(GUIDE_TOPICS),
        description: 'The part of the guide to read; the whole guide when absent',
      },
    },
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    required: ['topics', 'text'],
    properties: {
      topic: { type: 'string', description: 'The part answered; absent for the whole guide' },
      topics: { type: 'array', items: { type: 'string' }, description: 'Every topic of the guide' },
      text: { type: 'string', description: 'The guide, or its part, in Markdown' },
    },
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  _meta: {
    securitySchemes: [{ type: 'noauth' }],
    'openai/toolInvocation/invoking': 'Reading the Akoste guide…',
    'openai/toolInvocation/invoked': 'Akoste guide read',
    'akoste/risk': 'L0',
    'akoste/approval': 'none',
  },
};

/** The guide's answer to a call: the topic asked, or the whole guide; null for a topic it does not have. */
export function guideAnswer(
  args: Record<string, unknown>,
): { topic?: GuideTopic; topics: string[]; text: string } | null {
  const topics = Object.keys(GUIDE_TOPICS);
  const { sections, text } = guide();
  if (args.topic === undefined) return { topics, text };
  if (typeof args.topic !== 'string' || !(args.topic in GUIDE_TOPICS)) return null;
  const topic = args.topic as GuideTopic;
  return { topic, topics, text: sections[topic] };
}
