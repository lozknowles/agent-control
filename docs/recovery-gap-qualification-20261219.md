# Agent Control recovery and telemetry qualification — 19 December 2026

Status: **code candidate integrated into selected runtime paths; not merged, deployed or physically qualified**.

This work is independently implemented from behavioural requirements; no rebroad source has been copied or adapted.

## Implemented on the review branch

1. **Cancellation/result races**: `ParameterizedJobEngine` now consults the provider-neutral recovery boundary before accepting an executor success or reconciliation completion. A cancelled execution cannot become a successful review because its provider call resolves late. Identity-matched authoritative cleanup is still required before marking a launched run cancelled.
2. **Independent concurrent job ownership**: running controllers are keyed by Run ID, rather than by Saved Job ID. `concurrency: allow` runs can cancel independently; a non-overlapping Saved Job still enforces one active run.
3. **Process launch failures**: an absent PID releases temporary launcher resources, and a failed process-identity capture attempts termination through the *exact owned ChildProcess object*, without claiming the process tree was verified clean.
4. **Dashboard SSE reconnect**: a clean stream EOF reconnects with bounded backoff; event IDs are replayed and deduplicated. The server sends a snapshot bearing its authoritative cursor, including after daemon restart, so a stale browser cursor can reset.
5. **Telemetry freshness**: an older observation for the same thread cannot replace newer context or cumulative usage; identity mismatch remains rejected. No usage/caching savings are inferred.
6. **Recovery boundary**: typed cancellation, checkpoint and handoff-decision invariants remain provider-neutral; selected result-acceptance helpers are now called by the real Saved Job engine.

## Existing safeguards retained

- Human-authorised actions, governed handoffs, exact execution/account route identities and newer same-account authentication requalification.
- Existing ADB commit `b45d7b9` (status/discovery, bounded reconnect and device-capability gates, 16 focused tests) and Pixel/update harness are not duplicated.
- Human-approved pairing, stdin-only PIN handling and no arbitrary ADB shell.
- Provider/platform-specific mechanisms remain inside adapters.

## Tests and evidence

- Windows isolated checkout: TypeScript typecheck passed.
- Saved Job cancellation/race and recovery-boundary tests passed, including the three newly added race scenarios.
- New out-of-order telemetry test passed after moving timestamp validation before cumulative merging.
- New SSE snapshot cursor integration test passed.
- New process-capture-failure test passed. Existing Windows suite has platform-sensitive failures requiring Linux comparison: Android procfs identity and inherited-output timing; an unrelated credential-store permissions test also failed on Windows.
- Linux qualification, full suite and physical Android/reboot tests must be recorded separately; no assertion of their success follows from this file.

## Remaining release gates / boundaries

- A provider-neutral `ServiceReplacementCoordinator` now requires an injected, fail-closed operator authorisation hook, persists approval ownership, checks durable checkpoint receipts, limits checkpoint waiting, and fences ambiguous replacement attempts from replay. Its adapter boundary is exercised by failure-injection tests. **No OS-specific restart adapter or production update launcher is wired**, so live service replacement and physical reboot remain unqualified.
- The browser now persists natural-task drafts within its tab and does not automatically retry an ambiguous POST. It preserves subsequent edits and warns to inspect Jobs before retrying. Script load order and pure state tests are exercised; end-to-end interactive reload, daemon replacement and cross-process state durability remain unqualified.
- Existing sealed route and context handoff support requires a provider-switch gap check before changing model-context transport. Opaque provider-held context must never silently cross adapters.
- Context percentages must show UNKNOWN when a source does not report occupancy. No measured cache savings or billing claims.
- No changes to Android/Termux pairing, authentication prompts, ADB permissions or production service configuration are proposed without a dedicated gap check.
- **Do not merge, deploy or publish a release** until full Linux checks, relevant review and release governance gates pass.
