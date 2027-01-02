import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {desk} from './sentinel.mjs'
import {routes} from './subscriptions.mjs'

const config=Object.fromEntries(['Grok','Gemini'].map(n=>[n,{model:n.toLowerCase()+'-fixture',personalLoginVerified:true,paidUsageDisabled:true}]))
function client(t){
 const home=mkdtempSync(join(tmpdir(),'ac-fixture-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const install=(name,body)=>writeFileSync(join(home,name),'#!'+process.execPath+'\n'+
 'if(process.env.XAI_API_KEY||process.env.GEMINI_API_KEY)process.exit(1)\n'+body,{mode:0o700})
 install('grok',`
 require('readline').createInterface({input:process.stdin}).on('line',s=>{
  const {id,method,params}=JSON.parse(s)
  let result={}
  if(method==='initialize')result={authMethods:[{id:'cached_token'}]}
  if(method==='authenticate'&&params.methodId!=='cached_token')process.exit(1)
  if(method==='session/new')result={sessionId:'s'}
  if(method==='session/prompt'){
   if(!params.prompt[0].text.endsWith('sample'))process.exit(1)
   for(const text of ['Gro','k!'])console.log(JSON.stringify({method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}}))
   result={stopReason:'end_turn'}
  }
  console.log(JSON.stringify({id,result}))
 })`)
 install('agy',`
 if(!process.argv.includes('{"useG1Credits":false}'))process.exit(1)
 if(process.argv.includes('--status')){console.log('Signed in');process.exit(0)}
 const body=JSON.parse(require('fs').readFileSync(0,'utf8'))
 if(!body.message.content.endsWith('sample'))process.exit(1)
 console.log(JSON.stringify({event:'init',init:{permission_mode:'request-review'}}))
 console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'Gemini!'}}))`)
 return {home,install,map:routes(config,{HOME:home,PATH:home,XAI_API_KEY:'test',GEMINI_API_KEY:'test'})}
}
test('disabled by default, no third party model or unverified plan',()=>{
 assert.deepEqual(routes(),{})
 assert.throws(()=>routes({Grok:{...config.Grok,model:'other'}}))
 assert.throws(()=>routes({Gemini:{...config.Gemini,paidUsageDisabled:false}}))
})
test('Grok requires cached login',async t=>{
 const {map,install}=client(t)
 install('grok',`console.log(JSON.stringify({id:1,result:{authMethods:[{id:'xai.api_key'}]}}))`)
 await assert.rejects(map['/grok']('sample'))
})
test('Gemini rejects enabled extra credits and API key status',async t=>{
 const {map,home,install}=client(t)
 const dir=join(home,'.gemini/antigravity-cli')
 mkdirSync(dir,{recursive:true})
 const file=join(dir,'settings.json')
 writeFileSync(file,'{"useG1Credits":true}')
 await assert.rejects(map['/gemini']('sample'))
 rmSync(file)
 install('agy',"console.log('API key')")
 await assert.rejects(map['/gemini']('sample'))
})
test('simulated browser through real loopback and stub executables, partial failure and recovery',async t=>{
 const {map}=client(t)
 const calls=[]
 const server=desk('secret',null,map)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const origin='http://127.0.0.1:'+server.address().port
 const html=await (await fetch(origin)).text()
 const ids={}
 class El{
  add(){}
  children=[]
  append(child){this.children.push(child)}
  set id(v){ids[v]=this}
  setAttribute(){}
  replaceChildren(){this.children=[]}
 }
 for(const [,id] of html.matchAll(/ id="(\w+)"/g))ids[id]=new El()
 const document={getElementById:id=>ids[id],createElement:()=>new El(),querySelectorAll:()=>ids.choices.children.map(l=>l.children[0]).filter(e=>e.checked)}
 const context={document,Option:class{},location:{hostname:'127.0.0.1',hash:'#secret'},confirm:()=>true,fetch:(url,o)=>{
  calls.push(url)
  if(calls.length===2)return {ok:false}
  return fetch(origin+url,{...o,headers:{...o.headers,origin}})
 }}
 runInNewContext(html.split('<script>')[1].split('</script>')[0],context)
 ids.mode.value='Consensus';ids.task.value='sample';ids.start.onclick()
 assert.equal(ids.run.hidden,false)
 await ids.run.onclick()
 assert.equal(ids['answer-Grok'].value,'Grok!')
 assert.ok(ids.status.textContent.includes('Gemini'))
 await ids.run.onclick()
 assert.equal(ids['answer-Gemini'].value,'Gemini!')
 assert.deepEqual(calls,['/grok','/gemini','/gemini'])
})
