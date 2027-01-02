import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,writeFileSync} from 'node:fs'
import {answer,desk} from './sentinel.mjs'
for(const status of ['Logged in using API key','Unknown','','Logged in using ChatGPT\nAPI key']){
 test('fail closed '+JSON.stringify(status),async()=>{
  let calls=0
  await assert.rejects(answer('sample',async()=>{calls++;return status}))
  assert.equal(calls,1)
 })
}
test('stdin only and clean up',async()=>{
 let dir
 const r=await answer('test; echo 1',async(args,cwd,input)=>{
  dir=cwd
  if(args[0]==='login')return 'Logged in using ChatGPT\n'
  assert.ok(args.includes('--ignore-user-config')&&args.includes('read-only'))
  assert.ok(input.endsWith('test; echo 1')&&!args.join(' ').includes('echo'))
  writeFileSync(args.at(-2),'ok')
 })
 assert.equal(r.text,'ok');assert.equal(r.billing,'unknown');assert.ok(!existsSync(dir))
})
test('server requires token, origin and bounded input, no retry',async t=>{
 let calls=0
 const s=desk('test',async text=>{calls++;if(text==='fail')throw Error('private');return {text}})
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve))
 t.after(()=>s.close())
 const origin='http://127.0.0.1:'+s.address().port
 const post=(body,token='test',from=origin)=>fetch(origin+'/codex',{method:'POST',headers:{origin:from,'x-desk':token,'content-type':'text/plain'},body})
 assert.equal((await post('hi','wrong')).status,403)
 assert.equal((await post('hi','test','https://example.com')).status,403)
 assert.equal((await post('x'.repeat(48001))).status,413)
 assert.equal((await post('')).status,400)
 assert.equal((await post('fail')).status,503)
 assert.deepEqual(await (await post('hello')).json(),{text:'hello'})
 assert.equal(calls,2)
})
