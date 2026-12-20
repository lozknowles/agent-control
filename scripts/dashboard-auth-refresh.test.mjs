import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../assets/dashboard/dashboard.js',import.meta.url),'utf8');
function setup(){const events=[],button={classList:{toggle(){}}};const context=vm.createContext({fetch:()=>{},sessionStorage:{getItem:()=>''},document:{addEventListener(){},querySelector:selector=>selector==='#operator-button'?button:null,dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(type,init){this.type=type;this.detail=init.detail;}},setTimeout,clearTimeout});vm.runInContext(source,context);return {context,events};}
test('an older in-flight unauthenticated refresh cannot overwrite a newly authenticated session',async()=>{
 const {context}=setup();let finish;context.fetch=()=>new Promise(resolve=>{finish=resolve;});vm.runInContext("operatorAuthentication=async()=> 'authentication_required';render=()=>{};",context);
 const pending=vm.runInContext('refresh()',context);vm.runInContext("state.token='new-session';state.operatorAuth='authenticated'",context);
 finish({ok:true,json:async()=>({lanes:[]})});await pending;
 assert.equal(vm.runInContext('state.operatorAuth',context),'authenticated');
});
test('authentication changes publish state without the credential and avoid redundant events',()=>{
 const {context,events}=setup();vm.runInContext("state.token='private-test-token';state.operatorAuth='authenticated';renderOperatorAuth();renderOperatorAuth();state.operatorAuth='authentication_required';renderOperatorAuth()",context);
 assert.equal(events.length,2);assert.equal(events[0].type,'agent-control:authentication-changed');assert.equal(events[0].detail.state,'authenticated');assert.ok(!JSON.stringify(events).includes('private-test-token'));
});
test('slow JSON from an older refresh cannot replace a newer lane',async()=>{
 const {context}=setup();
 vm.runInContext("operatorAuthentication=async()=> 'authenticated';render=()=>{}",context);
 let finish,ready;
 const started=new Promise(resolve=>{ready=resolve;});
 context.fetch=async()=>({ok:true,json:()=>new Promise(resolve=>{finish=resolve;ready();})});
 const pending=vm.runInContext('refresh()',context);
 await started;
 context.fetch=async()=>({ok:true,json:async()=>({lanes:[{id:'new'}]})});
 await vm.runInContext('refresh()',context);
 finish({lanes:[{id:'old'}]});await pending;
 assert.equal(vm.runInContext('state.selected',context),'new');
 assert.equal(vm.runInContext('state.snapshot.lanes[0].id',context),'new');
});
const enhancements=fs.readFileSync(new URL('../assets/dashboard/dashboard-enhancements.js',import.meta.url),'utf8');
test('POST acknowledgement survives refresh failure and never repeats submission',async()=>{
 const {context}=setup();let posts=0;
 context.toast=()=>{};
 context.fetch=async()=>{posts++;return {ok:true,status:201,json:async()=>({id:'accepted'})};};
 vm.runInContext(enhancements.slice(enhancements.indexOf('async function jobCommand'),enhancements.indexOf('window.AgentControlArtifacts=')),context);
 vm.runInContext("state.operatorAuth='authenticated';refresh=async()=>{throw Error('offline')}",context);
 assert.equal((await vm.runInContext("jobCommand('/api/parcels',{})",context)).id,'accepted');
 assert.equal(posts,1);
});
test('draft hidden before auth and old submission cannot overwrite next operator',async()=>{
 const {context}=setup();let saved='private',submit,sync,reject;
 context.window=context;
 context.sessionStorage={getItem:()=>saved,setItem:(_,v)=>{saved=v;},removeItem:()=>{saved='';}};
 const prompt={value:'',addEventListener(){}};
 context.document.querySelector=id=>id==='#natural-task-prompt'?prompt:{addEventListener:(_,fn)=>{submit=fn;}};
 context.document.addEventListener=(_,fn)=>{sync=fn;};
 context.jobCommand=()=>new Promise((_,fail)=>{reject=fail;});
 vm.runInContext(fs.readFileSync(new URL('../assets/dashboard/dashboard-draft.js',import.meta.url),'utf8'),context);
 vm.runInContext("state.token='first'",context);
 const start=enhancements.indexOf('  const naturalPrompt =');
 vm.runInContext(enhancements.slice(start,enhancements.indexOf("  document.querySelectorAll('[data-view]')",start)),context);
 assert.equal(prompt.value,'');assert.equal(prompt.disabled,true);
 vm.runInContext("state.operatorAuth='authenticated'",context);sync();
 assert.equal(prompt.value,'private');
 const pending=submit({preventDefault(){}});
 vm.runInContext("state.token='second'",context);sync();
 assert.equal(prompt.value,'');assert.equal(saved,'');
 prompt.value='second draft';reject(Error('late'));await pending;
 assert.equal(prompt.value,'second draft');assert.equal(saved,'');
});
