/**
 * Provider-neutral recovery decisions. No process control, credentials, transport
 * or ADB operations belong here; adapters execute approved decisions.
 *
 * Independent design based on Agent Control lifecycle requirements.
 */
export type RecoveryCause = 'PLANNED_HANDOFF' | 'TRANSPORT_LOST' | 'USER_CANCEL' | 'POLICY_REVOKED' | 'WORKER_EXIT';
export type RecoveryPhase = 'RUNNING' | 'CHECKPOINTING' | 'RECOVERING' | 'CANCELLED' | 'COMPLETED' | 'FAILED';
export interface RecoverySnapshot {
  phase: RecoveryPhase;
  generation: number;
  cancellationRequested: boolean;
  handoffConfirmed: boolean;
  checkpointId: string | null;
  updatedAt: string;
}
export type RecoveryEvent =
  | {type: 'HANDOFF_REQUESTED'; generation: number; at: string}
  | {type: 'CHECKPOINT_CONFIRMED'; generation: number; checkpointId: string; at: string}
  | {type: 'TRANSPORT_LOST'; generation: number; at: string}
  | {type: 'RECOVERY_READY'; generation: number; checkpointId: string; authorised: boolean; at: string}
  | {type: 'CANCEL'; cause: 'USER_CANCEL' | 'POLICY_REVOKED'; generation: number; at: string}
  | {type: 'COMPLETE'; generation: number; at: string}
  | {type: 'FAIL'; generation: number; at: string};

export function initialRecoverySnapshot(at: string): RecoverySnapshot {
  return {phase: 'RUNNING', generation: 0, cancellationRequested: false,
    handoffConfirmed: false, checkpointId: null, updatedAt: at};
}

/** A stale event can never resurrect a cancelled, failed or completed job. */
export function advanceRecovery(snapshot: RecoverySnapshot, event: RecoveryEvent): RecoverySnapshot {
  if (!Number.isSafeInteger(event.generation) || event.generation < 0 || !Number.isSafeInteger(snapshot.generation))
    throw new Error('recovery_generation_invalid');
  if (!Number.isFinite(Date.parse(event.at))) throw new Error('recovery_event_time_invalid');
  if (event.generation < snapshot.generation) return snapshot;
  if (event.type === 'CANCEL') {
    if (snapshot.phase === 'COMPLETED' || snapshot.phase === 'FAILED' || snapshot.phase === 'CANCELLED') return snapshot;
    return {...snapshot, generation: Math.max(snapshot.generation, event.generation),
      phase: 'CANCELLED', cancellationRequested: true, updatedAt: event.at};
  }
  if (['CANCELLED', 'COMPLETED', 'FAILED'].includes(snapshot.phase)) return snapshot;
  if (event.generation > snapshot.generation && event.type !== 'HANDOFF_REQUESTED') return snapshot;
  switch (event.type) {
    case 'HANDOFF_REQUESTED':
      if (event.generation !== snapshot.generation + 1 || snapshot.phase !== 'RUNNING') return snapshot;
      return {...snapshot, phase: 'CHECKPOINTING', generation: event.generation,
        checkpointId: null, handoffConfirmed: false, updatedAt: event.at};
    case 'CHECKPOINT_CONFIRMED':
      if (event.generation !== snapshot.generation || snapshot.phase !== 'CHECKPOINTING' || !event.checkpointId.trim()) return snapshot;
      return {...snapshot, phase: 'RECOVERING', handoffConfirmed: true,
        checkpointId: event.checkpointId, updatedAt: event.at};
    case 'TRANSPORT_LOST':
      // A transport drop alone never proves a durable checkpoint.
      if (event.generation !== snapshot.generation || snapshot.phase !== 'RUNNING') return snapshot;
      return {...snapshot, phase: 'RECOVERING', handoffConfirmed: false, updatedAt: event.at};
    case 'RECOVERY_READY':
      if (event.generation !== snapshot.generation || snapshot.phase !== 'RECOVERING' ||
          !event.authorised || !snapshot.handoffConfirmed || !snapshot.checkpointId ||
          event.checkpointId !== snapshot.checkpointId) return snapshot;
      return {...snapshot, phase: 'RUNNING', updatedAt: event.at};
    case 'COMPLETE':
      if (event.generation !== snapshot.generation || snapshot.phase !== 'RUNNING') return snapshot;
      return {...snapshot, phase: 'COMPLETED', updatedAt: event.at};
    case 'FAIL':
      if (event.generation !== snapshot.generation) return snapshot;
      return {...snapshot, phase: 'FAILED', updatedAt: event.at};
  }
}

/**
 * An adapter must separately enforce the timeout and escalation. Planned
 * handoff is not an unbounded permission to keep waiting or restart a job.
 */
export function plannedHandoffDecision(snapshot: RecoverySnapshot, elapsedMs: number, limitMs: number):
  'WAIT_FOR_CHECKPOINT' | 'READY_FOR_REPLACEMENT' | 'ESCALATE' | 'STOP' {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || !Number.isFinite(limitMs) || limitMs <= 0)
    throw new Error('handoff_deadline_invalid');
  if (snapshot.phase === 'CANCELLED' || snapshot.phase === 'FAILED' || snapshot.phase === 'COMPLETED') return 'STOP';
  if (snapshot.handoffConfirmed && snapshot.phase === 'RECOVERING') return 'READY_FOR_REPLACEMENT';
  return elapsedMs >= limitMs ? 'ESCALATE' : 'WAIT_FOR_CHECKPOINT';
}

/** Fail closed when a cancellation races with a successful provider response. */
export function mayAcceptLiveCompletion(status: string, signalAborted: boolean): boolean {
  return status === 'RUNNING' && !signalAborted;
}

/** A reconciliation result is valid only while its original recovery is pending. */
export function mayAcceptReconciledCompletion(status: string): boolean {
  return status === 'RECONNECTING';
}
