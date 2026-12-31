import { profiles, identity, measure, winner } from './compare.mjs';
import { spawn } from 'node:child_process';
import {withServer,handleSignals} from './server.mjs';
import { writeFileSync, renameSync } from 'node:fs';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const engines=profiles(process.env);
const width=Number(process.env.AC_WIDTH??1);
const mode=process.argv[2];
const path=fileURLToPath(new URL('./result.json',import.meta.url));
if(mode==='plan') {
  console.dir({width,engines},{depth:null});
  process.exit(0);
}
if(!['compare','serve','demo'].includes(mode)||![1,2,4,8].includes(width))
  throw Error('Use plan, compare, serve or demo with AC_WIDTH=1,2,4,8');
if(process.platform!=='darwin'||process.arch!=='arm64')
  throw Error('Run live trials on Apple Silicon only');

handleSignals();
async function codingCheck(settings) {
  const script=fileURLToPath(new URL('../../benchmarks/configuration-11/try.mjs',import.meta.url));
  const demo=spawn(process.execPath,['--import','tsx',script,'local'],
    {stdio:'inherit',env:{...process.env,...settings}});
  const [code]=await once(demo,'exit');
  if(code!==0) throw Error('Local AC11 coding demo failed');
}

const requireCoding=process.env.AC_REQUIRE_CODING==='1';
const rows=[];
for(const e of engines) {
  console.log('Qualifying',e.id);
  try {
    rows.push(await withServer(e,async()=>{
      const row=await measure(e,width);
      if(requireCoding) {
        const start=performance.now();
        await codingCheck({LOCAL_URL:e.url,LOCAL_MODEL:e.model});
        row.codingMs=performance.now()-start;
      }
      return row;
    }));
  }
  catch(err) {rows.push({id:e.id,model:e.model,error:err.message});}
}
const selected=winner(rows);
const report={created:new Date().toISOString(),width,requireCoding,rows,selected};
writeFileSync(path+'.'+process.pid,JSON.stringify(report,null,2)+'\n',{mode:0o600});
renameSync(path+'.'+process.pid,path);
console.table(rows.map(({id,medianMs,error})=>({id,medianMs,error})));
if(!selected) throw Error('No qualifying engine');
const e=engines.find(x=>x.id===selected);
console.log('Selected',selected,e.url,e.model);
if(mode!=='compare') await withServer(e,async(child)=>{
  await identity(e);
  const settings={LOCAL_URL:e.url,LOCAL_MODEL:e.model};
  console.log(JSON.stringify(settings));
  if(mode==='serve') {
    if(child) {
      const [code]=await once(child,'close');
      if(code!==0) throw Error('Splash exited unexpectedly');
    } else console.log('Selected external server remains under its owner’s control.');
    return;
  }
  await codingCheck(settings);
});
