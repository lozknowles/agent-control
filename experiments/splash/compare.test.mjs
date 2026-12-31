import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {measure,profiles,winner} from './compare.mjs';

test('only explicit local profiles, distinct ports, bounded concurrency',()=>{
  const p=profiles({OMLX_MODEL:'qwen',LLAMA_MODEL:'qwen'});
  assert.equal(p.length,4);
  assert.equal(new Set(p.map(e=>e.url)).size,4);
  assert.ok(p.every(e=>e.url.startsWith('http://127.0.0.1:1876')));
  assert.equal(profiles({}).length,2);
  assert.ok(p[0].args.includes('64K'));
});

test('fast failures never win, no implicit fallback',()=>{
  const rows=[{id:'bad',medianMs:1,error:'wrong'},{id:'missing'}];
  assert.equal(winner(rows),null);
  assert.equal(winner([...rows,{id:'slow',medianMs:44},{id:'fast',medianMs:30}]),'fast');
});

test('real Agent Control client against loopback fixtures',async t=>{
  let fault='',count=0;
  const answers=[['9','4'],['-2','-1'],['1','3'],['3','9'],['1','255'],['-4','-3'],['-3','1'],['13','4']];
  const server=createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    const send=data=>res.end(JSON.stringify(data));
    if(req.url==='/v1/models') return send({data:[{id:fault==='identity'?'other':'qwen'}]});
    assert.equal(req.url,'/v1/chat/completions');
    let text='';
    for await(const chunk of req) text+=chunk;
    const body=JSON.parse(text);
    const message={role:'assistant'};
    if(body.tools){
      const marker=fault==='tool'?'bad':body.messages[0].content.split(' ').at(-1);
      message.tool_calls=[{type:'function',id:'mock',function:{name:'check_marker',arguments:JSON.stringify({marker})}}];
    } else {
      assert.equal(body.response_format.type,'json_schema');
      const prompt=body.messages[0].content;
      const i=['x=[0','x: i32','let a=','x=[3','255u8','Math.floor','-11 //','reduce'].findIndex(x=>prompt.includes(x));
      const [first,second]=answers[i];
      count++;
      message.content=JSON.stringify({review:'ok',first:fault==='wrong'?'0':first,second});
    }
    send({model:'qwen',choices:[{message,finish_reason:'stop'}],usage:{completion_tokens:32,prompt_tokens:21}});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const e={id:'mock',model:'qwen',url:'http://127.0.0.1:'+server.address().port+'/v1'};
  const result=await measure(e,4);
  assert.equal(count,24);
  assert.equal(result.samples.length,3);
  assert.ok(result.samples.every(s=>s.aggregateTokensPerSecond>0));
  for (fault of ['identity','tool','wrong']) await assert.rejects(measure(e,1),/Unexpected|Tool call|Wrong structured/);
  await assert.rejects(measure(e,9),/Invalid concurrency/);
});
