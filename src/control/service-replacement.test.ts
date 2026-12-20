import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {ServiceReplacementCoordinator,type ReplacementAdapter} from './service-replacement.js';

function fixture(t:import('node:test').TestContext) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ac-service-replacement-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  let current=Date.parse('2026-12-20T06:00:00Z'), calls=0, checkpointProven=true, replacementProven=true, throwReplace=false;
  const adapter:ReplacementAdapter={
    proveCheckpoint:async receipt=>checkpointProven && receipt==='receipt:confirmed',
    replace:async()=>{calls++;if(throwReplace)throw new Error('connection_lost_after_send');},
    proveReplacement:async()=>replacementProven
  };
  const file=path.join(root,'lifecycle.json'), clock=()=>new Date(current);
  return {file,adapter,clock,advance:(ms:number)=>{current+=ms;},get calls(){return calls;},setCheckpoint:(v:boolean)=>{checkpointProven=v;},setReplacement:(v:boolean)=>{replacementProven=v;},failReplace:(v:boolean)=>{throwReplace=v;}};
}

test('approved checkpoint is verified before invoking replacement and survives controller restart',async t=>{
  const f=fixture(t),start=new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock,actor=>actor==='operator'),job=start.begin('operator');
  await assert.rejects(start.replace(job.id,'operator'),/not_ready/);
  await assert.rejects(start.confirmCheckpoint(job.id,'fabricated'),/unverified/);
  const ready=await start.confirmCheckpoint(job.id,'receipt:confirmed');
  assert.equal(ready.phase,'READY');assert.equal(f.calls,0);
  const restarted=new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock,actor=>actor==='operator');
  assert.equal(restarted.get(job.id).checkpointReceipt,'receipt:confirmed');
  assert.equal((await restarted.replace(job.id,'operator')).phase,'COMPLETE');
  assert.equal(f.calls,1);
  assert.equal((await new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock,actor=>actor==='operator').reconcile(job.id)).phase,'COMPLETE');
  assert.equal(f.calls,1);
});

test('checkpoint expiry escalates instead of force-replacing an unverified worker',async t=>{
  const f=fixture(t),coordinator=new ServiceReplacementCoordinator(f.file,f.adapter,500,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  f.advance(500);assert.equal(coordinator.expire(job.id).phase,'ESCALATED');
  await assert.rejects(coordinator.replace(job.id,'operator'),/not_ready/);assert.equal(f.calls,0);
});

test('cancel before replacement is terminal and cannot resurrect the handoff',async t=>{
  const f=fixture(t),coordinator=new ServiceReplacementCoordinator(f.file,f.adapter,500,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  assert.throws(()=>coordinator.cancel(job.id,'another'),/identity_mismatch/);
  assert.equal(coordinator.cancel(job.id,'operator').phase,'CANCELLED');
  await assert.rejects(coordinator.confirmCheckpoint(job.id,'receipt:confirmed'),/not_checkpointing/);
  assert.equal(f.calls,0);
});

test('ambiguous replacement failure never retries a potentially destructive replacement',async t=>{
  const f=fixture(t),coordinator=new ServiceReplacementCoordinator(f.file,f.adapter,500,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  await coordinator.confirmCheckpoint(job.id,'receipt:confirmed');f.failReplace(true);
  assert.equal((await coordinator.replace(job.id,'operator')).phase,'RECONCILIATION_REQUIRED');
  assert.equal(f.calls,1);f.setReplacement(false);
  const restarted=new ServiceReplacementCoordinator(f.file,f.adapter,500,f.clock,actor=>actor==='operator');
  assert.equal((await restarted.reconcile(job.id)).phase,'RECONCILIATION_REQUIRED');
  f.advance(500);
  assert.equal((await restarted.reconcile(job.id)).phase,'ESCALATED');assert.equal(f.calls,1);
});

test('startup fences in-flight replacement and only permits read-only proof',async t=>{
  const f=fixture(t),coordinator=new ServiceReplacementCoordinator(f.file,f.adapter,500,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  await coordinator.confirmCheckpoint(job.id,'receipt:confirmed');
  // Force the same on-disk state that exists after a process exits just after invocation.
  const snapshot=JSON.parse(fs.readFileSync(f.file,'utf8'));
  snapshot.records[0].phase='REPLACING';fs.writeFileSync(f.file,JSON.stringify(snapshot));
  const restarted=new ServiceReplacementCoordinator(f.file,f.adapter,500,f.clock,actor=>actor==='operator');
  assert.equal(restarted.get(job.id).phase,'RECONCILIATION_REQUIRED');
  assert.equal((await restarted.reconcile(job.id)).phase,'COMPLETE');assert.equal(f.calls,0);
});

test('slow checkpoint verification cannot override cancellation or an expired checkpoint deadline',async t=>{
  const f=fixture(t);let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const adapter:ReplacementAdapter={...f.adapter,proveCheckpoint:async () => {await gate;return true;}};
  const coordinator=new ServiceReplacementCoordinator(f.file,adapter,100,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  const pending=coordinator.confirmCheckpoint(job.id,'receipt:confirmed');
  coordinator.cancel(job.id,'operator');release();
  await assert.rejects(pending,/result_stale/);
  assert.equal(coordinator.get(job.id).phase,'CANCELLED');assert.equal(f.calls,0);
});

test('operator abort while replacement is in flight cannot be overwritten by late completion',async t=>{
  const f=fixture(t);let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const adapter:ReplacementAdapter={...f.adapter,replace:async()=>{await gate;}};
  const coordinator=new ServiceReplacementCoordinator(f.file,adapter,1000,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  await coordinator.confirmCheckpoint(job.id,'receipt:confirmed');
  const pending=coordinator.replace(job.id,'operator');
  await new Promise(resolve=>setImmediate(resolve)); // checkpoint proof is asynchronous
  assert.equal(coordinator.get(job.id).phase,'REPLACING');
  coordinator.cancel(job.id,'operator');release();
  assert.equal((await pending).phase,'ESCALATED');
  assert.equal(coordinator.get(job.id).phase,'ESCALATED');
});

test('late readiness proof cannot supersede an operator abort',async t=>{
  const f=fixture(t);let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const adapter:ReplacementAdapter={...f.adapter,proveReplacement:async()=>{await gate;return true;}};
  const coordinator=new ServiceReplacementCoordinator(f.file,adapter,1000,f.clock,actor=>actor==='operator'),job=coordinator.begin('operator');
  await coordinator.confirmCheckpoint(job.id,'receipt:confirmed');
  const pending=coordinator.replace(job.id,'operator');
  // The replacement was issued; the independent readiness probe is pending.
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(coordinator.get(job.id).phase,'AWAITING_READINESS');
  coordinator.cancel(job.id,'operator');release();
  assert.equal((await pending).phase,'ESCALATED');
});

test('replacement operations fail closed without a trusted operator authorisation hook',t=>{
  const f=fixture(t),unconfigured=new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock);
  assert.throws(()=>unconfigured.begin('operator'),/operator_approval_required/);
});

test('slow replacement readiness is retried by read-only proof and bounded by the original deadline',async t=>{
  const f=fixture(t);f.setReplacement(false);
  const coordinator=new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock,actor=>actor==='operator');
  const job=coordinator.begin('operator');await coordinator.confirmCheckpoint(job.id,'receipt:confirmed');
  assert.equal((await coordinator.replace(job.id,'operator')).phase,'AWAITING_READINESS');
  assert.equal(f.calls,1);
  f.advance(750);
  assert.equal((await coordinator.reconcile(job.id)).phase,'AWAITING_READINESS');
  f.setReplacement(true);
  assert.equal((await coordinator.reconcile(job.id)).phase,'COMPLETE');
  assert.equal(f.calls,1);
});

test('restored READY state is not sufficient without fresh checkpoint proof',async t=>{
  const f=fixture(t);
  const first=new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock,actor=>actor==='operator');
  const job=first.begin('operator');await first.confirmCheckpoint(job.id,'receipt:confirmed');
  f.setCheckpoint(false);
  const restored=new ServiceReplacementCoordinator(f.file,f.adapter,1000,f.clock,actor=>actor==='operator');
  await assert.rejects(restored.replace(job.id,'operator'),/checkpoint_unverified/);
  assert.equal(f.calls,0);assert.equal(restored.get(job.id).phase,'READY');
});

test('cancellation during final checkpoint proof fences the irreversible replacement',async t=>{
  const f=fixture(t);let release!:()=>void,probes=0;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const adapter:ReplacementAdapter={...f.adapter,proveCheckpoint:async()=>{probes++;if(probes>1)await gate;return true;}};
  const coordinator=new ServiceReplacementCoordinator(f.file,adapter,1000,f.clock,actor=>actor==='operator');
  const job=coordinator.begin('operator');await coordinator.confirmCheckpoint(job.id,'receipt:confirmed');
  const replacing=coordinator.replace(job.id,'operator');
  coordinator.cancel(job.id,'operator');release();
  await assert.rejects(replacing,/checkpoint_result_stale/);
  assert.equal(coordinator.get(job.id).phase,'CANCELLED');assert.equal(f.calls,0);
});
