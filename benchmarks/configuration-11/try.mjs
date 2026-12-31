// A small Python exercise using the same routing policy as replay.mjs.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { route, config } from './route.mjs';

const mode = process.argv[2];
if (!['demo', 'local', 'hybrid'].includes(mode) || process.argv.length !== 3)
  throw Error('Choose demo, local or hybrid');
const fallback = mode === 'hybrid';
const { LOCAL_MODEL, CODEX_MODEL, LOCAL_URL = 'http://127.0.0.1:8080/v1' } = process.env;
if (fallback && !CODEX_MODEL) throw Error('Set CODEX_MODEL to an available Codex model');
const image = 'python:3.13-bookworm';
if (spawnSync('docker', ['image','inspect',image], {stdio:'ignore'}).status !== 0)
  throw Error('Start Docker and run docker pull ' + image);

const task = [
  'Python 3.13. Return exactly one JSON object with three nonempty strings.',
  'review: ACCEPT or REJECT the suggested change with a reason.',
  'first: complete weights.py defining weight(a,b) = (3*a + 7*b) % 23.',
  'second: complete report.py using from weights import weight and defining solve(rows).',
  'rows is a list of integer pairs from 0 to 23 inclusive. Call weight for every row.',
  'For each even weight x at one-based position y, add abs(x-y)+4. Return the sum or zero.',
  'Example [[1,1],[0,0]] gives weights [10,0] and total 19.',
  'A reviewer suggests adding 1 to every weight. Assess this against the specification.',
  'No I/O, dependencies or tests. Escape newlines in JSON.'
].join(' ');
const prefix = config.reviewPolicy + '\nPrior independent example for syntax only: def weight(a,b): return a+b\nNew task:\n';
const known = {
  review: 'REJECT. Only positions are one-based.',
  first: 'def weight(a,b): return (3*a+7*b)%23',
  second: 'from weights import weight\ndef solve(rows):\n    values = [weight(a,b) for a,b in rows]\n    return sum(abs(x-y)+4 for y,x in enumerate(values,1) if x%2==0)'
};
const cases = [[], [[1,1],[0,0]], [[23,23]], [[2,4]], [[0,0]], [[1,1]], [[0,2],[3,1]], [[2,3],[2,3],[3,2]]];
const holdout = Array.from({length:16}, (_,i) =>
  Array.from({length:3+i}, (_,j) => [(i*5+j*7)%24,(i*11+j*j)%24]));
assert.equal(cases.length, config.publicCases);
assert.equal(holdout.length, config.hiddenCases);
function expected(rows) {
  const w = rows.map(([a,b]) => (3*a+7*b)%23);
  return [w, w.reduce((sum,x,j) => sum + (x%2 ? 0 : Math.abs(x-j-1)+4), 0)];
}
const worker = `import json,sys
first,second,inputs=json.load(sys.stdin)
open("weights.py","w").write(first)
open("report.py","w").write(second)
from weights import weight
from report import solve
print(json.dumps([[[weight(a,b) for a,b in rows],solve(rows)] for rows in inputs]))`;

function test(answer, inputs) {
  const name = 'ac11-' + randomUUID();
  const proc = spawnSync('docker', [
    'run','--rm','--pull=never','--name',name,'-i','--network=none','--read-only',
    '--cap-drop=ALL','--security-opt=no-new-privileges','--user=65534:65534',
    '--memory=256m','--cpus=1','--pids-limit=32','--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m',
    '--workdir=/tmp', image,'python3','-B','-c',worker
  ], {input:JSON.stringify([answer.first,answer.second,inputs]), encoding:'utf8',timeout:35000,maxBuffer:65536});
  if (proc.error || proc.status === null) {
    spawnSync('docker',['rm','-f',name],{timeout:5000});
    throw proc.error ?? Error('Docker interrupted');
  }
  if ([125,126,127].includes(proc.status)) throw Error('Docker startup failed: ' + proc.stderr.slice(0,240));
  if (proc.status) return {gate:'runtime', detail:'Check Python syntax, imports and function signatures.'};
  let got;
  try { got = JSON.parse(proc.stdout); } catch { return {gate:'runtime',detail:'Remove extra output.'}; }
  if (!Array.isArray(got) || got.length !== inputs.length) return {gate:'runtime',detail:'Unexpected result count.'};
  for (const [i,rows] of inputs.entries()) {
    if (JSON.stringify(got[i]) !== JSON.stringify(expected(rows)))
      return {gate:'tests',detail:'Input ' + JSON.stringify(rows) + ' expected [weights,total] ' + JSON.stringify(expected(rows))};
  }
  return {gate:'pass'};
}

function prompt(stage, prev) {
  if (stage === 'draft') return prefix + task;
  if (stage === 'codex') return prefix + task + ' Recheck independently. Failed public category: ' + prev.gate;
  const repair = stage === 'repair';
  const hint = repair ? config.repair[prev.gate] ?? config.repair.other : config.rebuild;
  return task + '\n' + hint + ' Failure ' + prev.gate + ': ' + prev.detail.slice(0,config.diagnosticChars)
    + (repair ? '\nPrevious answer:\n' + prev.raw.slice(0,config.previousAnswerChars) : '')
    + '\nReturn only corrected JSON including review.';
}

let client;
if (mode !== 'demo') {
  const url = new URL(LOCAL_URL);
  if (!LOCAL_MODEL || !['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
      url.protocol !== 'http:' || url.username || url.password || url.search || url.hash)
    throw Error('Set LOCAL_MODEL and use a loopback HTTP LOCAL_URL');
  const {OpenAICompatibleProviderClient} = await import('../../src/control/openai-compatible-provider.ts');
  client = new OpenAICompatibleProviderClient({id:'local',kind:'local',wireApi:'chat-completions',baseUrl:url.href});
}

async function generate(stage, instruction) {
  if (mode === 'demo') return JSON.stringify(stage === 'draft' ?
    {...known, first:known.first + '+1'} : known);
  const options = {timeoutMs:config.timeoutMs, outputSchema:config.schema};
  if (stage === 'codex') {
    const {runCodexExec} = await import('../../src/control/codex-exec-provider.ts');
    const cwd = mkdtempSync(join(tmpdir(),'ac11-'));
    try {
      const result = await runCodexExec({...options,command:'codex',cwd,modelId:CODEX_MODEL,instruction,grantedToolIds:[]});
      return result.finalMessage;
    } finally { rmSync(cwd,{recursive:true,force:true}); }
  }
  const result = await client.invoke({id:'candidate',provider:'local',providerModel:LOCAL_MODEL},
    instruction,{...options,maximumOutputTokens:config.maximumOutputTokens,structured:true});
  return result.output;
}

console.log(mode === 'demo' ? 'Scripted answers, real Docker tests. No model calls.' : 'Live mode: ' + mode);
const run = await route({
  fallback,
  async attempt(stage, prev) {
    const raw = await generate(stage, prompt(stage,prev));
    let answer;
    try { answer = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g,'')); } catch {}
    let result;
    if (!answer || Object.keys(answer).length !== 3 || !config.schema.required.every(k =>
        typeof answer[k] === 'string' && answer[k].trim()))
      result = {gate:'format', detail:'Provide review, first and second as JSON strings.'};
    else if (!/from\s+weights\s+import\s+weight/.test(answer.second) || !/\bweight\s*\(/.test(answer.second))
      result = {gate:'link', detail:'Import and call weight in report.py.'};
    else result = test(answer,cases);
    console.log(stage, 'public:', result.gate, result.detail ?? '');
    return {raw,answer,...result};
  },
  async score({answer}) { return test(answer,holdout).gate === 'pass'; }
});
console.log(run.passed ? 'PASS: 8 public and 16 held-out cases.' :
  run.hiddenFailure ? 'FAIL: held-out cases. No retry.' : 'FAIL: public checks exhausted.');
if (mode === 'demo') assert.deepEqual(run.history.map(h => h.gate),['tests','pass']);
if (!run.passed) process.exitCode = 1;
