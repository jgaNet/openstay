// The pilot: every scenario × repetitions, three trials at a time, each its own application and database; no new trial starts
// once the agents' reported cost reaches the cap. Usage: node tools/agent-journeys/pilot.mjs <out-dir> [reps] [capUsd] [ids…]
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const say = text => process.stdout.write(`${text}\n`);

const [outDir, reps = '3', cap = '60', ...only] = process.argv.slice(2);
const ids = only.length ? only : ['B01', 'B02', 'B03', 'B05', 'B07', 'B08', 'B10', 'B11', 'B15'];
const queue = [];
for (let rep = 1; rep <= Number(reps); rep++) for (const id of ids) queue.push([id, rep]);

let spent = 0;
const run = ([id, rep]) =>
  new Promise(resolve => {
    const file = join(outDir, `${id}-${rep}.json`);
    if (existsSync(file)) return resolve(JSON.parse(readFileSync(file, 'utf8')));
    const child = spawn(
      'node_modules/.bin/tsx',
      ['--tsconfig', './tsconfig.json', 'tools/agent-journeys/run.ts', id, String(rep), outDir],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    child.stderr.on('data', chunk => {
      for (const line of String(chunk).split('\n')) if (line.startsWith('[B')) say(line);
      appendFileSync(join(outDir, `${id}-${rep}.log`), chunk);
    });
    child.on('close', code =>
      resolve(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { id, rep, crashed: code }),
    );
  });

async function worker() {
  while (queue.length) {
    if (spent >= Number(cap)) return say(`cap reached: $${spent.toFixed(2)}`);
    const record = await run(queue.shift());
    spent += (record.measures?.agentCostUsd ?? 0) + (record.measures?.personCostUsd ?? 0);
    say(
      `== ${record.scenario ?? record.id}#${record.repetition ?? record.rep} ${record.success ? 'SUCCESS' : 'FAIL'} total $${spent.toFixed(2)}`,
    );
  }
}
await Promise.all([worker(), worker(), worker()]);
say(`spent $${spent.toFixed(2)}`);
