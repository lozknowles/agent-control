import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {plannedHandoffDecision, type RecoverySnapshot} from './recovery-boundary.js';

export type ReplacementPhase = 'CHECKPOINTING' | 'READY' | 'REPLACING' | 'AWAITING_READINESS' | 'RECONCILIATION_REQUIRED' | 'COMPLETE' | 'ESCALATED' | 'CANCELLED';
export interface ReplacementRecord {
  schema: 'agent-control.service-replacement/v1';
  id: string;
  generation: number;
  phase: ReplacementPhase;
  approvedBy: string;
  requestedAt: string;
  updatedAt: string;
  checkpointReceipt: string | null;
  replacementStartedAt?: string;
  detail: string;
}
export interface ReplacementAdapter {
  /** Read-only independent proof of a previously completed durable checkpoint. */
  proveCheckpoint(receipt: string): Promise<boolean>;
  /** Called at most once for this generation. Must be implemented by the platform adapter. */
  replace(record: Readonly<ReplacementRecord>): Promise<void>;
  /** Read-only proof of the replacement identity, not just an open port. */
  proveReplacement(record: Readonly<ReplacementRecord>): Promise<boolean>;
}
interface ReplacementStore {schema: 'agent-control.service-replacements/v1'; records: ReplacementRecord[];}
const clone = <T>(x:T):T => structuredClone(x);

/**
 * Durable operator-authorised lifecycle. A browser or initiating client never
 * owns this controller. A crash after replacement was requested must NOT
 * silently repeat it; only read-only reconciliation is allowed.
 */
export class ServiceReplacementCoordinator {
  private records = new Map<string,ReplacementRecord>();
  constructor(
    readonly file: string,
    private readonly adapter: ReplacementAdapter,
    private readonly deadlineMs = 30_000,
    private readonly clock: () => Date = () => new Date(),
    private readonly isAuthorisedOperator: (actorId:string) => boolean = () => false
  ) {
    if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1) throw new Error('replacement_deadline_invalid');
    if (fs.existsSync(file)) {
      const snapshot=JSON.parse(fs.readFileSync(file,'utf8')) as ReplacementStore;
      if(snapshot.schema!=='agent-control.service-replacements/v1' || !Array.isArray(snapshot.records)) throw new Error('replacement_snapshot_invalid');
      for(const record of snapshot.records) {
        // A restarted controller cannot assume a prior replacement RPC completed.
        this.records.set(record.id, record.phase==='REPLACING' || record.phase==='AWAITING_READINESS'
          ? {...record,phase:'RECONCILIATION_REQUIRED',detail:'controller_restarted_verify_replacement_identity'} : record);
      }
      this.save();
    }
  }
  get(id:string) { const record=this.records.get(id); if(!record) throw new Error('replacement_missing'); return clone(record); }
  list(){return [...this.records.values()].map(clone);}
  begin(approvedBy:string){
    if(!approvedBy.trim() || !this.isAuthorisedOperator(approvedBy)) throw new Error('replacement_operator_approval_required');
    const active=this.list().find(v=>!['COMPLETE','ESCALATED','CANCELLED'].includes(v.phase));
    if(active) throw new Error('replacement_already_in_progress');
    const at=this.clock().toISOString(),id=`replacement:${randomUUID()}`;
    const record:ReplacementRecord={schema:'agent-control.service-replacement/v1',id,generation:1,phase:'CHECKPOINTING',approvedBy,requestedAt:at,updatedAt:at,checkpointReceipt:null,detail:'awaiting_verified_checkpoint'};
    this.records.set(id,record);this.save();return this.get(id);
  }
  async confirmCheckpoint(id:string,receipt:string){
    const record=this.expire(id);
    if(record.phase!=='CHECKPOINTING') throw new Error('replacement_not_checkpointing');
    if(!receipt.trim() || !await this.adapter.proveCheckpoint(receipt)) throw new Error('replacement_checkpoint_unverified');
    // A late adapter result must not override cancellation, deadline escalation,
    // or a checkpoint already committed by another observer.
    if(this.expire(id).phase!=='CHECKPOINTING') throw new Error('replacement_checkpoint_result_stale');
    record.checkpointReceipt=receipt;record.phase='READY';record.detail='checkpoint_verified';
    this.update(record);return this.get(id);
  }
  expire(id:string){
    const record=this.get(id);
    if(record.phase!=='CHECKPOINTING') return record;
    const snapshot:RecoverySnapshot={phase:'CHECKPOINTING',generation:record.generation,cancellationRequested:false,handoffConfirmed:false,checkpointId:null,updatedAt:record.updatedAt};
    if(plannedHandoffDecision(snapshot,this.clock().getTime()-Date.parse(record.requestedAt),this.deadlineMs)==='ESCALATE'){
      record.phase='ESCALATED';record.detail='checkpoint_deadline_exhausted';this.update(record);
    }
    return this.get(id);
  }
  async replace(id:string,actor:string){
    const record=this.expire(id);
    if(record.phase!=='READY') throw new Error('replacement_not_ready');
    if(actor!==record.approvedBy || !this.isAuthorisedOperator(actor)) throw new Error('replacement_operator_identity_mismatch');
    // Revalidate the durable receipt immediately before the irreversible action.
    // A stale, forged or revoked checkpoint cannot be promoted by a reload.
    if(!record.checkpointReceipt || !await this.adapter.proveCheckpoint(record.checkpointReceipt)) throw new Error('replacement_checkpoint_unverified');
    if(this.get(id).phase!=='READY' || !this.isAuthorisedOperator(actor)) throw new Error('replacement_checkpoint_result_stale');
    // Persist before invoking a potentially irreversible adapter. Never retry
    // the replacement operation after a crash or an ambiguous adapter failure.
    record.phase='REPLACING';record.replacementStartedAt=this.clock().toISOString();record.detail='replacement_invocation_may_be_in_flight';this.update(record);
    try {await this.adapter.replace(this.get(id));}
    catch {
      if(this.get(id).phase!=='REPLACING') return this.get(id);
      record.phase='RECONCILIATION_REQUIRED';record.detail='replacement_outcome_unproven';this.update(record);return this.get(id);
    }
    if(this.get(id).phase!=='REPLACING') return this.get(id);
    record.phase='AWAITING_READINESS';record.detail='awaiting_authoritative_replacement_identity';this.update(record);
    return this.reconcile(id);
  }
  async reconcile(id:string) {
    const record=this.get(id);
    if(!['RECONCILIATION_REQUIRED','AWAITING_READINESS'].includes(record.phase)) return record;
    const proven=await this.adapter.proveReplacement(record);
    if(this.get(id).phase!==record.phase) return this.get(id);
    if(proven) {
      record.phase='COMPLETE';record.detail='replacement_identity_verified';
    } else if (this.clock().getTime()-Date.parse(record.replacementStartedAt ?? record.updatedAt)>=this.deadlineMs) {
      record.phase='ESCALATED';record.detail='replacement_readiness_deadline_exhausted';
    } else {
      // No duplicate replacement: the external lifecycle owner can re-probe
      // asynchronously without treating a slow startup as a terminal failure.
      record.detail='replacement_readiness_not_yet_proven';
    }
    this.update(record);return this.get(id);
  }
  cancel(id:string,actor:string){
    const record=this.get(id);
    if(actor!==record.approvedBy || !this.isAuthorisedOperator(actor)) throw new Error('replacement_operator_identity_mismatch');
    if(record.phase==='CHECKPOINTING'||record.phase==='READY') {
      record.phase='CANCELLED';record.detail='operator_cancelled_before_replacement';this.update(record);
    } else if(!['COMPLETE','ESCALATED','CANCELLED'].includes(record.phase)) {
      record.phase='ESCALATED';record.detail='operator_abort_after_replacement_may_have_started';this.update(record);
    }
    return this.get(id);
  }
  private update(record:ReplacementRecord){record.updatedAt=this.clock().toISOString();this.records.set(record.id,clone(record));this.save();}
  private save(){
    fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});
    const tmp=`${this.file}.${process.pid}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tmp,JSON.stringify({schema:'agent-control.service-replacements/v1',records:this.list()} satisfies ReplacementStore)+'\n',{mode:0o600,flush:true});
      fs.renameSync(tmp,this.file);
      if(process.platform!=='win32'){const fd=fs.openSync(path.dirname(this.file),'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
    }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  }
}
