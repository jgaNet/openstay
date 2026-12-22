import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { INSTRUCTIONS } from './AkosteMcpServer';
import { GUIDE_TOOL, GUIDE_TOPICS, guide, guideAnswer, parseGuide } from './guide';
import { COMPOSED_TOOLS } from './composed';

const servedTools = () =>
  new Set([
    ...readdirSync('exposure')
      .filter(file => file.endsWith('.yaml'))
      .map(file => /\n {2}name: (\S+)/.exec(readFileSync(join('exposure', file), 'utf8'))![1]),
    GUIDE_TOOL.name,
    ...COMPOSED_TOOLS.map(composed => composed.tool.name),
    'get_assistant_journal',
  ]);

describe('Akoste’s guide for an assistant (ADR 170)', () => {
  it('has every topic, each a section of its own', () => {
    const { sections } = guide();
    for (const [topic, heading] of Object.entries(GUIDE_TOPICS))
      expect(sections[topic as keyof typeof GUIDE_TOPICS].startsWith(`## ${heading}\n`)).toBe(true);
    expect(() => parseGuide('## Overview\nonly one part')).toThrow('has no "## Widgets" section');
  });

  it('names only tools the server serves', () => {
    const tools = servedTools();
    const named = [...guide().text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(match => match[1]);
    expect(named.length).toBeGreaterThan(100);
    expect([...new Set(named)].filter(name => !tools.has(name))).toEqual([]);
  });

  it('answers the whole guide, or one topic, and nothing for a topic it does not have', () => {
    expect(guideAnswer({})).toMatchObject({ text: guide().text, topics: Object.keys(GUIDE_TOPICS) });
    expect(guideAnswer({ topic: 'suggestions' })).toMatchObject({
      topic: 'suggestions',
      text: expect.stringContaining('| When you see… | Propose… |'),
    });
    expect(guideAnswer({ topic: 'weather' })).toBeNull();
  });

  it('gives the assistant its part in the first 512 characters of the instructions, which a client weighs most', () => {
    const first = INSTRUCTIONS.slice(0, 512);
    expect(first).toContain("You are Akoste's travel assistant and advisor");
    expect(first).toContain('show_ widgets');
    expect(first).toContain('propose two or three next steps');
    expect(first).toContain('ask before anything that engages them');
    expect(first).toContain('get_akoste_guide');
    // The first sentences end within the 512 characters, so that they read whole where a client keeps only these.
    expect(first.lastIndexOf('get_akoste_guide whenever unsure how Akoste works. ')).toBeGreaterThan(0);
  });

  it('holds the instructions in 4000 characters, the rules of approvals and payment among them, and the rest in the guide (ADR 208)', () => {
    // A client may keep only the first few thousand characters: Claude Code cut them near 4100 in the booking benchmark.
    expect(INSTRUCTIONS.length).toBeLessThanOrEqual(4000);
    expect(INSTRUCTIONS).toContain('before asking again; a quote books once');
    expect(INSTRUCTIONS).toContain('call wait_for_approval');
    for (const topic of ['widgets', 'traveller', 'host', 'rules', 'administrators']) {
      expect(GUIDE_TOPICS).toHaveProperty(topic);
      expect(INSTRUCTIONS).toContain(`${topic} (`);
    }
  });

  it('names only tools the server serves in the instructions', () => {
    const tools = servedTools();
    const named = [
      ...INSTRUCTIONS.matchAll(/\b((?:get|show|set|search|request|wait|confirm|pay|cancel)_[a-z_]+)\b/g),
    ].map(match => match[1]);
    expect([...new Set(named)].filter(name => !tools.has(name))).toEqual([]);
  });
});
