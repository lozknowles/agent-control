import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import assert from 'node:assert/strict';
import { root, read, hash, suiteId, tasks, prompts, reference, stages, instruction, comparison } from './suite.mjs';
import { connect } from './provider.mjs';

const {values: args} = parseArgs({options:{
  mode:{type:'string',default:'local'}, config:{type:'string',default:'11'},
  run:{type:'string'}, limit:{type:'string',default:'500'}, language:{type:'string'},
  verify:{type:'boolean'}, report:{type:'boolean'}, 'allow-cloud':{type:'boolean'}
}});
const {mode,config:version,run} = args;
const languages = [...new Set(tasks.map(t => t.lang))];
if (args.verify) {
  const totals = {};
  for (const key of ['a9_local','a9_final','a10_local','a10_final','a11_local','a11_final','acodex_final'])
    totals[key] = reference.reduce((sum,x) => sum+x[key],0);
  assert.deepEqual(Object.values(totals),[395,484,367,483,429,490,464]);
  console.log('Verified 500 assignments and 12000 cases.',languages,totals);
  process.exit(0);
}
assert.ok(/^[a-zA-Z0-9_-]{1,64}$/.test(run ?? ''), 'Supply --run NAME using letters, digits, hyphens or underscores');
const dir = root + '.runs/' + run + '/';
const load = file => JSON.parse(readFileSync(dir + file,'utf8'));
function save(file, value) {
  writeFileSync(dir+file+'.tmp', typeof value === 'string' ? value : JSON.stringify(value,null,2)+'\n',{mode:0o600});
  renameSync(dir+file+'.tmp',dir+file);
}
function summary(settings) {
  const rows = tasks.filter(t => existsSync(dir+t.id+'.done.json')).map(t => load(t.id+'.done.json'));
  if (!rows.length) {console.log('No completed assignments');return;}
  const {totals,csv} = comparison(rows,settings.mode,settings.version);
  console.table(totals);
  save('comparison.csv',csv);
  save('summary.json',{settings,totals});
  console.log(rows.length + '/500 completed. Results in ' + dir);
}
if (args.report) {
  summary(load('settings.json'));
  process.exit(0);
}
assert.ok(['9','10','11'].includes(version) && ['local','hybrid','codex'].includes(mode));
assert.ok(!args.language || languages.includes(args.language), 'Choose '+languages.join(', '));
const limit = Number(args.limit);
assert.ok(Number.isInteger(limit) && limit >= 1 && limit <= 500);
if (mode !== 'local' && !args['allow-cloud']) throw Error('Cloud mode requires --allow-cloud');
const settings = {
  suiteId, mode, version,
  runner:hash(['run.mjs','provider.mjs','suite.mjs','grader.py','../config.json'].map(read).join('\n')),
  model:mode === 'codex' ? null : process.env.LOCAL_MODEL,
  url:mode === 'codex' ? null : process.env.LOCAL_URL || 'http://127.0.0.1:8080/v1',
  codex:mode === 'local' ? null : process.env.CODEX_MODEL
};
const selected = tasks.filter(t => !args.language || t.lang === args.language).slice(0,limit);
const generate = await connect(settings);
mkdirSync(dir,{recursive:true,mode:0o700});
if (existsSync(dir+'settings.json')) assert.deepEqual(load('settings.json'),settings,'Settings changed. Use a fresh run name.');
else save('settings.json',settings);

if (selected.some(t => !existsSync(dir+t.id+'.done.json'))) {
  const check = spawnSync('python3',['smoke.py'],{cwd:root,stdio:'inherit'});
  if (check.status !== 0) throw Error('Grader preflight failed. Run bash setup.sh first.');
}
for (const task of selected) {
  const {id,lang} = task;
  if (existsSync(dir+id+'.done.json')) continue;
  const attempts = [];
  for (const stage of stages(mode,version)) {
    const prompt = instruction(prompts[id-1],version,stage,attempts.at(-1));
    const file = id+'.'+stage+'.json';
    let record;
    if (existsSync(dir+file)) {
      record = load(file);
      assert.equal(record.promptHash,hash(prompt));
    } else {
      const start = performance.now();
      const answer = await generate(stage,prompt);
      assert.equal(typeof answer,'string');
      record = {stage,promptHash:hash(prompt),answer,ms:Math.round(performance.now()-start)};
      save(file,record);
    }
    if (!record.grade) {
      const p = spawnSync('python3',['grader.py'],{cwd:root,input:JSON.stringify({task,answer:record.answer}),encoding:'utf8'});
      if (p.status !== 0) throw Error(p.stderr || 'Grader unavailable');
      record.grade = JSON.parse(p.stdout);
      save(file,record);
    }
    attempts.push(record);
    console.log(id,lang,stage,record.grade.status);
    if (record.grade.gate === 'pass') break; // hidden failures cannot trigger a retry
  }
  save(id+'.done.json',{id,attempts:attempts.map(({stage,ms,grade}) => ({stage,ms,grade:{gate:grade.gate,status:grade.status}}))});
}
summary(settings);
