// Run as a dedicated, unprivileged user with an isolated ChatGPT CLI login.
import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {writeFileSync,renameSync,readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {execFile} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {hostname} from 'node:os'
import {pathToFileURL} from 'node:url'

const html=readFileSync(new URL('./Agent-Control-Chat.html',import.meta.url))
function cli(args,cwd,input=''){
 return new Promise((resolve,reject)=>{
  const env={HOME:process.env.HOME,PATH:process.env.PATH,LANG:'C.UTF-8'}
  const child=execFile('codex',args,{env,cwd,timeout:120000,killSignal:'SIGKILL',maxBuffer:1048576},(err,out,log)=>{
   if(err)reject(new Error('CLI unavailable'))
   else resolve(out+'\n'+log)
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(input)
 })
}
export async function answer(prompt,invoke=cli){
 const cwd=mkdtempSync(join(tmpdir(),'ac-chat-'))
 try{
  const status=(await invoke(['login','status'],cwd)).trim()
  if(!/^Logged in using ChatGPT$/i.test(status))throw Error('ChatGPT login required')
  const file=join(cwd,'answer.txt')
  await invoke(['exec','--skip-git-repo-check','--ephemeral','--ignore-user-config','--sandbox','read-only',
    '-c','forced_login_method="chatgpt"','-c','model_provider="openai"','-c','web_search="disabled"',
    '-c','features.shell_tool=false','--output-last-message',file,'-'],cwd,
    'Answer in text only. Do not use tools or access files.\n'+prompt)
  const text=readFileSync(file,'utf8').trim()
  if(!text)throw Error('Empty response')
  return {text,source:'Codex CLI / ChatGPT',host:hostname(),updated:new Date().toISOString(),billing:'unknown'}
 }finally{rmSync(cwd,{recursive:true,force:true})}
}
import {routes} from './subscriptions.mjs'
export function desk(token,send=answer,additional={}){
 const handlers=new Map(Object.entries(additional))
 if(send)handlers.set('/codex',send)
 let busy=false
 const server=createServer(async(req,res)=>{
  const host='127.0.0.1:'+server.address().port
  const finish=(code,data='')=>{res.statusCode=code;res.end(data)}
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'")
  if(req.headers.host!==host)return finish(403)
  if(req.method==='GET'&&req.url==='/'){
   res.setHeader('Content-Type','text/html; charset=utf-8');return finish(200,html.toString().replace('const enabled=[]','const enabled='+JSON.stringify([...handlers.keys()])))
  }
  if(req.method!=='POST'||!handlers.has(req.url)||req.headers.origin!=='http://'+host||
     !token||req.headers['x-desk']!==token||req.headers['content-type']!=='text/plain')return finish(403)
  if(busy)return finish(409)
  busy=true
  try{
   let body=''
   req.setEncoding('utf8')
   for await(const chunk of req){body+=chunk;if(body.length>48000)return finish(413)}
   if(!body.trim())return finish(400)
   const result=await handlers.get(req.url)(body)
   res.setHeader('Content-Type','application/json')
   finish(200,JSON.stringify(result))
  }catch{finish(503)}finally{busy=false}
 })
 return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.getuid?.()===0||!['--allow-chatgpt','--subscriptions'].includes(process.argv[2]))throw Error('Use an unprivileged account and choose a launch mode')
 const token=randomBytes(32).toString('hex')
 const codex=process.argv[2]==='--allow-chatgpt'
 const enabled=codex?{}:routes(JSON.parse(readFileSync(process.argv[3],'utf8')))
 desk(token,codex?answer:null,enabled).listen(8741,'127.0.0.1',()=>{
  const url='http://127.0.0.1:8741/#'+token
  if(!process.env.AC_SESSION_FILE)return console.log('Private session '+url)
  const path=process.env.AC_SESSION_FILE
  writeFileSync(path+'.'+process.pid,url+'\n',{mode:0o600,flag:'wx'})
  renameSync(path+'.'+process.pid,path)
 })
}
