# Recovery boundary qualification — 19 December 2026

Status: **isolated candidate only; not integrated, not tested on a physical device, not deployed**.

## Added in this branch

- `src/control/recovery-boundary.ts`: pure, provider-neutral lifecycle decisions separating planned handoff, checkpoint confirmation, reconnect and explicit cancellation.
- `src/control/recovery-boundary.test.ts`: tests for cancellation precedence, stale generations, checkpoint mismatch, unauthorised resume, missing checkpoint and escalation thresholds.

These files are independently authored from general behavioural requirements; no rebroad code has been copied or adapted.

## Integration gates — not claimed complete

1. Identify Agent Control's authoritative persistent job/lane store. Map all writer paths to the typed recovery states. Persist the generation and checkpoint receipt **before** acknowledging restart. Keep terminal status monotonic.
2. Wire cancellation and process-launch reservation release into the existing job runner; verify before-PID cancellation, disconnect while spawning, and no unrelated process termination.
3. Map daemon/client reconnection into an adapter with event-sequence replay and deduplication; retain browser drafts and lane IDs but never auto-submit an unacknowledged instruction without an idempotency key and operator authority.
4. Add a bounded update-harness scenario for slow checkpoints, failed checkpoints and operator escalation; never replace an unconfirmed worker. Prove that a browser/phone exit cannot abort the authorised lifecycle controller.
5. Reject re-use of old account or provider telemetry after identity generation changes. Distinguish reported/estimated/missing token usage. Never report cache savings from an estimate.
6. Preserve human-approved pairing, stdin-only PIN handling, verified device capability gating and the ban on arbitrary ADB shell. Existing ADB commit `b45d7b9` (status/discovery, bounded reconnect and 16 tests) and Pixel/update-harness work are **baseline**, not new deliverables.

## Evidence required before merge

- Clean `npm run typecheck` and focused recovery tests, then full `npm test` and `npm run check`.
- Replay tests for crash between checkpoint and persistence; user cancellation competing with handoff; provider switching and stale usage results; no duplicate execution.
- Multi-process writer/cross-process durability qualification, with authoritative receipt IDs and account/provider/session provenance.
- A separate physical Android/Termux qualification receipt when real hardware is available. No physical qualification is claimed here.

The proposal deliberately does not confer new ADB privileges, bypass policy revocation or infer savings. Changes must be integrated and qualified before any release.
