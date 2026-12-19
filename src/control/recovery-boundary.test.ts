import assert from 'node:assert/strict';
import test from 'node:test';
import {advanceRecovery, initialRecoverySnapshot, plannedHandoffDecision} from './recovery-boundary.js';

const at = '2026-12-19T07:00:00.000Z';

test('confirmed handoff can recover only with matching checkpoint and explicit authorisation', () => {
  const start = initialRecoverySnapshot(at);
  const requested = advanceRecovery(start, {type:'HANDOFF_REQUESTED', generation:1, at});
  assert.equal(requested.phase, 'CHECKPOINTING');
  assert.equal(plannedHandoffDecision(requested, 9_999, 10_000), 'WAIT_FOR_CHECKPOINT');
  assert.equal(plannedHandoffDecision(requested, 10_000, 10_000), 'ESCALATE');
  const confirmed = advanceRecovery(requested, {type:'CHECKPOINT_CONFIRMED', generation:1, checkpointId:'receipt-1', at});
  assert.equal(plannedHandoffDecision(confirmed, 10_000, 10_000), 'READY_FOR_REPLACEMENT');
  assert.equal(advanceRecovery(confirmed, {type:'RECOVERY_READY', generation:1, checkpointId:'wrong', authorised:true, at}).phase, 'RECOVERING');
  assert.equal(advanceRecovery(confirmed, {type:'RECOVERY_READY', generation:1, checkpointId:'receipt-1', authorised:false, at}).phase, 'RECOVERING');
  const running = advanceRecovery(confirmed, {type:'RECOVERY_READY', generation:1, checkpointId:'receipt-1', authorised:true, at});
  assert.equal(running.phase, 'RUNNING');
});

test('transport loss is not mistaken for a durable checkpoint', () => {
  const lost = advanceRecovery(initialRecoverySnapshot(at), {type:'TRANSPORT_LOST', generation:0, at});
  assert.equal(lost.phase, 'RECOVERING');
  assert.equal(lost.handoffConfirmed, false);
  assert.equal(plannedHandoffDecision(lost, 10_000, 10_000), 'ESCALATE');
  assert.equal(advanceRecovery(lost, {type:'RECOVERY_READY', generation:0, checkpointId:'fabricated', authorised:true, at}), lost);
});

test('user cancellation wins over late recovery, completion and old-generation callbacks', () => {
  const requested = advanceRecovery(initialRecoverySnapshot(at), {type:'HANDOFF_REQUESTED', generation:1, at});
  const cancelled = advanceRecovery(requested, {type:'CANCEL', generation:1, cause:'USER_CANCEL', at});
  assert.equal(cancelled.phase, 'CANCELLED');
  assert.equal(plannedHandoffDecision(cancelled, 0, 1000), 'STOP');
  assert.equal(advanceRecovery(cancelled, {type:'CHECKPOINT_CONFIRMED', generation:1, checkpointId:'late', at}), cancelled);
  assert.equal(advanceRecovery(cancelled, {type:'RECOVERY_READY', generation:1, checkpointId:'late', authorised:true, at}), cancelled);
  assert.equal(advanceRecovery(cancelled, {type:'COMPLETE', generation:1, at}), cancelled);
  assert.equal(advanceRecovery(cancelled, {type:'HANDOFF_REQUESTED', generation:2, at}), cancelled);
});

test('stale generations cannot overwrite active lifecycle state', () => {
  const requested = advanceRecovery(initialRecoverySnapshot(at), {type:'HANDOFF_REQUESTED', generation:1, at});
  assert.equal(advanceRecovery(requested, {type:'FAIL', generation:0, at}), requested);
  assert.equal(advanceRecovery(requested, {type:'RECOVERY_READY', generation:2, checkpointId:'x', authorised:true, at}), requested);
});

test('completed work cannot be resurrected or cancelled after the fact', () => {
  const done = advanceRecovery(initialRecoverySnapshot(at), {type:'COMPLETE', generation:0, at});
  assert.equal(done.phase, 'COMPLETED');
  assert.equal(advanceRecovery(done, {type:'CANCEL', generation:0, cause:'POLICY_REVOKED', at}), done);
});
