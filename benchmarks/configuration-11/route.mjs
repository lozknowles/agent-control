import { readFileSync } from 'node:fs';

export const config = JSON.parse(readFileSync(new URL('./config.json', import.meta.url)));
export const stages = [...config.localStages, 'codex'];

// Only the public result controls retries. Never pass the holdout result to a provider.
export async function route({ attempt, score, fallback = config.codexFallback }) {
  const history = [];
  for (const stage of stages) {
    if (stage === 'codex' && !fallback) break;
    const result = await attempt(stage, history.at(-1));
    history.push({ stage, ...result });
    if (result.gate === 'pass') {
      const passed = await score(result);
      return { history, passed, hiddenFailure: !passed };
    }
  }
  return { history, passed: false, hiddenFailure: false };
}
