import {withServer} from './server.mjs';
import {once} from 'node:events';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
import test from 'node:test';

test('refuses occupied ports and stops only its own server after failure',async()=>{
  const held=createServer();
  held.listen(0,'127.0.0.1');
  await once(held,'listening');
  const port=held.address().port;
  const engine={model:'fixture',url:'http://127.0.0.1:'+port+'/v1',
    args:['-e',`require('node:http').createServer((req,res)=>{
      res.end(JSON.stringify({data:[{id:'fixture'}]}))
    }).listen(${port},'127.0.0.1')`]};
  try {
    await assert.rejects(withServer(engine,()=>{},process.execPath),{code:'EADDRINUSE'});
    assert.equal(held.listening,true);
  } finally {await new Promise(resolve=>held.close(resolve));}
  let started;
  await assert.rejects(withServer(engine,async child=>{
    started=child;
    throw Error('fixture failure');
  },process.execPath),/fixture failure/);
  assert.equal(started.signalCode,'SIGTERM');
  await assert.rejects(withServer(engine,()=>{},'/missing-splash-cli'),{code:'ENOENT'});
});
