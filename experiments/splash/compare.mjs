import { OpenAICompatibleProviderClient } from '../../src/control/openai-compatible-provider.ts';
import { config } from '../../benchmarks/configuration-11/route.mjs';
import { randomUUID } from 'node:crypto';

export function profiles(env) {
  const engines = ['Q6_K_XL','Q4_K_M'].map((q,i) => {
    const model = 'unsloth/Qwen4-35B-A3B-GGUF:UD-' + q;
    const port = String(18761+i);
    return {id:'splash-'+q,model,url:'http://127.0.0.1:'+port+'/v1',
      args:['serve','--model',model,'--port',port,'--max-context','64K',
        '--max-concurrent-requests','8','--language-only']};
  });
  for (const [id,port] of [['OMLX',18763],['LLAMA',18764]]) {
    const model = env[id+'_MODEL'];
    if (model) engines.push({id, model, url:'http://127.0.0.1:'+port+'/v1'});
  }
  return engines;
}

export async function identity(engine) {
  const r = await fetch(engine.url+'/models',{redirect:'error',signal:AbortSignal.timeout(3000)});
  if (r.status===503) throw Error(503);
  if (!r.ok || !(await r.json()).data.some(x=>x.id===engine.model))
    throw Error('Unexpected /models response at '+engine.url);
}

// Check generated answers without running any model-generated program.
const cases = [
  ['Python: x=[0,1,2,3,4,5]. Give sum(x[1::2]) and len(x[:-2]).','9','4'],
  ['Rust: for x: i32 = -7, give x / 3 and x % 3.','-2','-1'],
  ['JavaScript: let a=[3,1,4]; a.push(a.shift()); give a[0] and a[2].','1','3'],
  ['Python: x=[3,3,2,1]; give len(set(x)) and sum(x).','3','9'],
  ['Rust: give (255u8).wrapping_add(2) and (0u8).wrapping_sub(1).','1','255'],
  ['JavaScript: give Math.floor(-3.2) and Math.trunc(-3.2).','-4','-3'],
  ['Python: give -11 // 4 and -11 % 4.','-3','1'],
  ['JavaScript: give [2,4,6].reduce((a,b)=>a+b,1) and 7 ^ 3.','13','4']
];

export async function measure(engine,width) {
  if (![1,2,4,8].includes(width)) throw Error('Invalid concurrency');
  await identity(engine);
  const client = new OpenAICompatibleProviderClient(
    {id:'experiment',kind:'local',baseUrl:engine.url,wireApi:'chat-completions'},
    async (url,init)=>fetch(url,{...init,redirect:'error'}), ()=>undefined);
  async function invoke(prompt,options) {
    const result = await client.invoke({id:'qwen',provider:'experiment',providerModel:engine.model},
      prompt,{timeoutMs:config.timeoutMs,maximumOutputTokens:config.maximumOutputTokens,...options});
    if (result.responseModel!==engine.model || result.finishReason==='length')
      throw Error('Unexpected model or truncated response');
    return result;
  }
  const marker = randomUUID();
  const {toolCall} = await invoke('Call check_marker with marker exactly '+marker,{toolProbe:'check_marker'});
  if (toolCall?.name!=='check_marker' || JSON.parse(toolCall.arguments).marker!==marker)
    throw Error('Tool call failed');
  const samples=[];
  for (let round=0;round<3;round++) {
    const start=performance.now();
    const results=[];
    for (let i=0;i<cases.length;i+=width) {
      const batch=await Promise.allSettled(cases.slice(i,i+width).map(async ([question,a,b])=>{
        const r=await invoke('Trial '+round+'. '+question+
          ' Return JSON with review (brief explanation), first and second (decimal answers as strings only).',
          {structured:true,outputSchema:config.schema});
        const obj=JSON.parse(r.output);
        if (typeof obj.review!=='string'||!obj.review.trim()||obj.first!==a||obj.second!==b||
            Object.keys(obj).length!==3) throw Error('Wrong structured answer: '+question);
        return r;
      }));
      for (const item of batch) {
        if(item.status==='rejected') throw item.reason;
        results.push(item.value);
      }
    }
    const ms=performance.now()-start;
    const tokens=results.map(r=>r.usage.outputTokens);
    samples.push({ms,requests:results.length,
      aggregateTokensPerSecond:tokens.every(Number.isFinite)?tokens.reduce((a,b)=>a+b,0)*1000/ms:null});
  }
  return {id:engine.id,model:engine.model,samples,medianMs:samples.map(x=>x.ms).sort((a,b)=>a-b)[1]};
}

export function winner(rows) {
  return rows.filter(r=>Number.isFinite(r.medianMs)&&r.medianMs>0&&!r.error)
    .sort((a,b)=>a.medianMs-b.medianMs)[0]?.id ?? null;
}
