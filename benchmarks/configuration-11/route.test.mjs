import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from './route.mjs';

for (const [title, fallback, success, hidden, expected] of [
  ['first pass', true, 'draft', true, ['draft']],
  ['repair', false, 'repair', true, ['draft','repair']],
  ['rebuild', true, 'rebuild', true, ['draft','repair','rebuild']],
  ['local limit', false, null, false, ['draft','repair','rebuild']],
  ['fallback', true, 'codex', true, ['draft','repair','rebuild','codex']],
  ['hidden failure stops retries', true, 'repair', false, ['draft','repair']],
  ['cloud limit', true, null, false, ['draft','repair','rebuild','codex']]
]) {
  test(title, async () => {
    let scores = 0;
    const result = await route({
      fallback,
      attempt: stage => ({gate:stage === success ? 'pass' : 'tests'}),
      score: () => { scores++; return hidden; }
    });
    assert.deepEqual(result.history.map(h => h.stage), expected);
    assert.equal(scores, Number(success !== null));
    assert.equal(result.hiddenFailure, success !== null && !hidden);
    assert.equal(result.passed, hidden);
  });
}
