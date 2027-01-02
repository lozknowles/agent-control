import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const html=readFileSync(new URL('./Agent-Control-Chat.html',import.meta.url),'utf8')
const script=html.split('<script>')[1].split('</script>')[0]
class Element{
 children=[]
 append(child){this.children.push(child)}
 replaceChildren(){this.children=[]}
 add(o){this.value??=o.value}
 querySelectorAll(){return []}
 scrollIntoView(){}
 setAttribute(){}
 remove(){}
}
for(const [mode,count] of Object.entries({Individual:1,Consensus:2,Debate:3,Competition:1})){
 test(mode+' with simulated DOM and replies',()=>{
  const ids=Object.fromEntries([...html.matchAll(/ id="(\w+)"/g)].map(m=>[m[1],new Element()]))
  const document={getElementById:id=>ids[id],createElement:()=>new Element(),
   querySelectorAll:()=>ids.choices.children.map(l=>l.children[0]).filter(e=>e.checked)}
  const context={document,location:{protocol:'file:'},Option:class{constructor(name,value){this.value=value}}}
  runInNewContext(script,context)
  ids.mode.value=mode
  ids.task.value='sample'
  if(mode==='Individual')document.querySelectorAll()[1].checked=false
  ids.start.onclick()
  assert.ok(ids.run.hidden)
  for(let i=0;i<count;i++){
   if(i)assert.match(ids.prompt.value,/reply 0/)
   ids.cards.children.forEach((card,j)=>{
    const area=card.children[2]
    area.value='reply '+j
    area.oninput()
    if(mode==='Competition'){
     const score=card.children[3].children[0]
     score.valueAsNumber=j*50
     score.oninput()
    }
   })
   ids.next.onclick()
  }
  assert.equal(ids.result.hidden,false)
  assert.ok(ids.out.textContent.startsWith(mode==='Competition'?'Gemini · 50':'reply 0'))
  assert.equal(runInNewContext('job.rounds.length',context),count)
 })
}
