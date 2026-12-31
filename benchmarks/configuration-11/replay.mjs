import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { route, stages } from './route.mjs';

const records = JSON.parse(readFileSync(new URL('./outcomes.json', import.meta.url)));
const labels = {B:'Blood', R:'Rust', P:'Python', J:'JavaScript', T:'TypeScript', M:'SQL + Python'};
const gates = {P:'pass', H:'pass', F:'format', T:'tests', L:'link', C:'compile/run', R:'runtime'};
const expected = {hybrid:[500,274,429,70,490,464], iq4:[100,64,83,0,83,0], dynamic:[100,38,80,0,80,0]};
console.log('Recorded outcomes only. No model calls.');
for (const [name, rows] of Object.entries(records)) {
  const groups = {};
  const hybrid = name === 'hybrid';
  for (const [index, row] of rows.entries()) {
    const [language, ...marks] = row;
    assert.ok(labels[language] && marks.length === 5);
    const {history, passed} = await route({
      fallback: hybrid,
      async attempt(stage) {
        const mark = marks[stages.indexOf(stage)];
        assert.ok(gates[mark], 'Missing or invalid grade at task ' + (index + 1));
        return {gate:gates[mark], mark};
      },
      async score(result) { return result.mark === 'P'; }
    });
    assert.equal(history.length, marks.slice(0,4).filter(m => m !== '-').length);
    assert.ok(hybrid ? Object.hasOwn(gates, marks[4]) : marks[4] === '-');
    const referred = history.at(-1).stage === 'codex';
    for (const group of ['All', labels[language]]) {
      const g = groups[group] ??= {tasks:0, first:0, local:0, referrals:0, final:0, codexAlone:0};
      g.tasks++;
      g.first += Number(marks[0] === 'P');
      g.local += Number(passed && !referred);
      g.referrals += Number(referred);
      g.final += Number(passed);
      g.codexAlone += Number(marks[4] === 'P');
    }
  }
  assert.deepEqual(Object.values(groups.All), expected[name]);
  if (!hybrid) for (const g of Object.values(groups)) delete g.codexAlone;
  console.log(name);
  console.table(groups);
}
