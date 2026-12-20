// Run from repository root: node --import ./scripts/test-environment.mjs --import tsx scripts/qualify-dashboard-recovery.mjs
// Disposable loopback servers only. Never send a mutation or connect to a live operator session.
import {chromium} from 'playwright-core';
import {AgentControlService} from '../src/control/application-service.ts';
import {PtyRegistry} from '../src/control/pty.ts';
import {startWebDashboard} from '../src/control/web-server.ts';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import path from 'node:path';
const control=new AgentControlService({version:1,paused:true,lastRestorePoint:null,lanes:[]},new PtyRegistry(),undefined,'4.20.0');
const token=crypto.randomUUID();
let server=startWebDashboard(control,{host:'127.0.0.1',port:0,operatorToken:token,assetsDir:path.resolve('assets/dashboard')});
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch();
  const page=await browser.newPage();
  page.setDefaultTimeout(5500);
  let posts=0,errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,120)));
  await page.route('**/*',route=>{
   const req=route.request();
   if(!req.url().startsWith(base+'/'))return route.abort();
   if(req.method()!=='GET'){if(req.url()===base+'/api/parcels')posts++;return route.abort();}
   return route.continue();
  });
  await page.goto(base);
  await page.fill('#operator-token',token);
  await page.press('#operator-token','Enter');
  await page.waitForFunction(()=>!document.querySelector('#natural-task-prompt').disabled);
  await page.evaluate(()=>{const el=document.querySelector('#natural-task-prompt');el.value='synthetic draft';el.dispatchEvent(new Event('input'));});
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#natural-task-prompt').value==='synthetic draft');
  await page.waitForFunction(()=>document.querySelector('#stream-state').textContent==='LIVE' && state.snapshot?.paused===true);
  const port=server.address().port;
  const closed=once(server,'close');
  server.close();server.closeAllConnections();await closed;
  await page.waitForFunction(()=>document.querySelector('#stream-state').textContent==='RECONNECTING');
  const fresh=new AgentControlService({version:1,paused:false,lastRestorePoint:null,lanes:[]},new PtyRegistry(),undefined,'4.20.0');
  server=startWebDashboard(fresh,{host:'127.0.0.1',port,operatorToken:token,assetsDir:path.resolve('assets/dashboard')});
  await once(server,'listening');
  await page.waitForFunction(()=>document.querySelector('#stream-state').textContent==='LIVE' && state.snapshot?.paused===false);
  assert.equal(await page.inputValue('#natural-task-prompt'),'synthetic draft');
  console.log('PASS: isolated server replaced, reconnected and received changed scheduler state');
  assert.equal(posts,0);
  console.log('PASS: operator login, draft restored on reload, no automatic POST');
  assert.equal(errors.length,0);
}finally{await browser?.close();server.close();server.closeAllConnections();}
