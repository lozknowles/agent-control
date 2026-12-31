import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {once} from 'node:events';
import {identity} from './compare.mjs';

let child;
export function handleSignals() {
for(const [signal,code] of [['SIGINT',130],['SIGTERM',143]]) {
  process.on(signal,()=>{child?.kill('SIGTERM');process.exit(code);});
}
}
export async function withServer(e,fn,command='splash') {
  if(!e.args) {await identity(e);return fn();}
  const port=Number(new URL(e.url).port);
  const socket=createServer();
  socket.listen(port,'127.0.0.1');
  await once(socket,'listening');
  await new Promise(resolve=>socket.close(resolve));
  child=spawn(command,e.args,{stdio:'inherit'});
  const closed=once(child,'close').catch(()=>[]);
  try {
    await once(child,'spawn');
    const deadline=Date.now()+3600000;
    while(true) {
      if(child.exitCode!==null||child.signalCode) throw Error('Splash exited during startup');
      try {await identity(e);break;}
      catch(err) {
        if(Date.now()>deadline||err.message.startsWith('Unexpected')) throw err;
        await delay(1500);
      }
    }
    return await fn(child);
  } finally {
    if(child.pid && child.exitCode===null && !child.signalCode) {
      child.kill('SIGTERM');
      const timer=setTimeout(()=>child?.kill('SIGKILL'),15000);
      await closed;
      clearTimeout(timer);
    }
    child=undefined;
  }
}
