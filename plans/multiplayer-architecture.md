# Multiplayer reliability — proposed implementation, RM-456–461

Read [the assessment](multiplayer-assessment.md) for evidence and reproduction steps.
This is a design, not a description of deployed behavior. Preserve the shared reducer,
Supabase membership model, Durable Object per project and separate presence transport.

## Delivery and release gates

1. Start 456 (identity/order) and 457 (authority) independently. Immediately take the
   containment steps in 458–460; they don't require a new protocol.
2. Land the durable command path (458) and current-copy reader (459) against the same
   room generation. Sharing lifecycle (460) uses 457's invalidation path.
3. Run 461's scenarios throughout. Require all P0 checks before making rooms the
   only working copy. Ship lower-risk presence refinements separately.

One contract across provider, room client, protocol, token function and worker:

- `projectId` identifies the SQL project. `generation` identifies a particular room
  history; restore/recreation rotates it. `rev` orders commits **within** that history.
  SQL blob revision is never compared with room rev. Membership changes invalidate
  access independently of content revisions. Bind identity from verified auth only.
- Welcome carries generation, compatible protocol/reducer versions, role, snapshot
  revision, contiguous tail and head. Validate before publishing one baseline. On a
  gap, incompatible build, corrupt tail or wrong generation, stop applying deltas,
  preserve drafts and offer retry/update. Never silently switch to SQL editing.
- Treat socket callbacks, async reads, exports and dialogs as belonging to one
  `(account, project, generation, connection attempt)`; ignore stale results. Portals
  share the main provider. Independent browser windows have independent writers.
- Keep `readOnly` probe-only. `canEdit` requires verified owner/editor on shared
  projects; add a separate shared-write readiness gate to UI **and** dispatch.
  Offline probe, stale access, pending join, unavailable storage and rejected edits
  need different messages. Local/Drive persistence stays on its existing paths.

## 456 · Deterministic application and ordered display (H1, H3, M5, M6)

**First failing fixture:** two independent projects from one baseline, ADD_SCENE,
then UPDATE_ROW to 55 minutes using the first copy's row ID. Compare all versions,
not just scene IDs. Repeat through serialized replay, snapshot restart and undo.

1. At the existing normalization point in `src/store/provider.tsx`, prepare one
   serializable action before either fold. In `src/store/actions/schedule.ts`, consume
   row IDs keyed by version and source scene/row. Cover restore, import, version
   creation/clone and pinned rows. Give creations stable IDs and timestamps, use
   explicit sorted IDs or a fixed comparator, normalize optional clears. Inventory
   reducer defaults including design/report creation and load-time repair. Never
   generate missing IDs independently during shared replay. Reject stale structural
   prerequisites (e.g. new version absent from prepared row map) with refresh/retry.
2. `src/lib/rooms/protocol.ts` owns versioned envelopes; `policy.ts` checks registry,
   role and permitted command. Validate payload shape, IDs, limits and domain
   preconditions before mutation. Keep reducer guards as final authority. Distinguish
   already-applied receipt, harmless no-change, stale target, denied and unsupported.
   Never accept client LOAD. Include budget exclusion, ribbon, daily report and pay
   actions in the compatibility fixture; registry parity alone misses semantic drift.
3. Replace echo deletion with a pure room state transition used by `roomClient.ts`:

   ```
   receive contiguous commit → fold canonical action into acknowledged project
                             → retire matching local operation, if any
                             → fold remaining intents in local order for display
   ```

   Maintain only one acknowledged project plus pending intents; derive visible state
   with structural sharing. No pending work → ordinary incremental dispatch. For
   overlap publish one reconciled state, not multiple user-visible LOADs. Preserve
   editing buffers, selection, bridge events and peer flashes; never re-send during
   replay. Publish each logical event once. Local undo stacks never own room edits.
   A missing/deleted target stops dependent intents for review, never recreates it.
   Last accepted scalar update wins; require expected revisions for whole-body
   replacements and frozen reports. No automatic script text merge.
4. Keep server per-user undo. Treat undo snapshots as ordered commits. Preflight
   **every** redo row including no-op refusals, then commit all or none. Peek before
   popping. One eligibility check feeds both buttons and execution. On invalidation
   tell all tabs why (peer change, expired history, restart); preserve report barriers.
   Route keyboard and popout shortcuts identically. Distinguish stale data from an
   outdated build in `RoomNote`; failed edits stay recoverable beyond a toast.

**Upgrade:** drain legacy writers, checkpoint authoritative old head under old code,
retain original log/snapshots and verify row references. Historical random IDs cannot
be reconstructed reliably; quarantine discrepancies for recovery. Start a new replay
boundary and disclose truncated undo. Gate old clients at handshake. Rollback after
new writes means read-only plus compatible forward recovery, never rewind accepted edits.

## 457 · Authority that follows membership (H2, H6, H7, M1)

- Add a forward SQL migration restricting profile inserts/updates to needed cosmetic
  fields; keep identity creation trigger-owned. Repair flags from auth. Guest checks
  and link eviction use authoritative identity/grants, never mutable display profiles.
  Preserve structural owner and delegated invitation limits. Test direct SQL and RPC.
- In the membership transaction enqueue invalidation for role change, removal,
  link revocation, account/project deletion and restoration. A trusted dispatcher
  delivers idempotent invalidations to the worker; retry until acknowledged. Project
  deletion fences its generation. Re-read current authority rather than applying an
  out-of-order event role. Never put privileged credentials in the browser.
- `supabase/functions/room-token` issues short project/user/generation-bound leases.
  Require current membership at join, including a still-unexpired old token. Store
  expiry in socket attachments. On invalidation suspend relevant sockets immediately,
  refresh authority or close. Check expiry before each mutation, undo, sync, snapshot
  and outbound fanout; alarms close idle receivers after hibernation. No renewal on
  failed validation. Suggested maximum stale window **60s** including missed pushes;
  measure issuance cost. If immediate revocation is required, use synchronous
  authorization at the protected operation; push plus a lease cannot promise zero lag.
- Treat member broadcasts as hints. Coalesce, verify membership and target after
  await, never close/unlock on payload alone. Rejoin private presence on role change;
  check cached receive permissions separately. Suppress sensitive signals on expiry.
  On removal discard remote display/cache, isolate pending work per 458, prevent
  replay/export without authority. Promotion requires fresh welcome before editing.
- Include caller role in the paged Shared list. `ProjectCard` shows Owner/Editor/View
  only; owner deletes, writers rename. Verify returned mutation IDs before changing
  local metadata. Unknown role gets Retry, not optimistic editor. Refetch on mismatch.

## 458 · Receipts, reconnect and exit safety (H5, L2)

**Contain now:** guard close, project/link switch, sign-out and unload using queued
**and sent-unconfirmed** work; stop before capacity, never shift oldest. Before unload
is a last resort, not persistence. Keep counts visible when offline and after reconnect.

- Add a single IndexedDB outbox per account/project/generation, partitioned by writer.
  Persist operation ID, sequence, base rev, prepared payload and batch membership
  before send; show “saving locally” until transaction commits. If storage fails,
  retain a volatile recovery state, block further shared edits and offer authorized
  export. Cap bytes and count; reserve an entire batch or refuse it. No auth tokens.
- One writer drains its partition; tab takeover uses a lease and server dedupe.
  Order edits and history commands together. Commit a complete batch atomically;
  never stream half of a disconnected batch. History requires live eligibility and
  target unit ID, never retry “undo whatever is latest”. Fence concurrent histories.
- In `workers/rooms/src/room.ts`, transactionally store outcome keyed by generation,
  authenticated user, writer and operation ID with payload digest, log and new head.
  Duplicate same payload returns original result; mismatched reuse refuses. Retain
  receipts independently of undo pruning until acknowledged; compact with contiguous
  writer watermarks. Unknown expired writer → recovery, never blind resend.
- On reconnect reconcile outstanding IDs against welcome **at the same head** before
  displaying overlays. Accepted already included → retire; missing → revalidate and
  resend in order; stale/denied → isolate and explain. Crash between commit and local
  deletion is safe. Never replay after identity/generation change. Set retention and
  purge rules for shared devices; if persistent storage is disallowed, fail closed
  when disconnected rather than promising recovery.
- Remove client optimistic init: bootstrap once from the verified clean server copy
  (459), including viewer-first join. Until available, prevent edits before welcome.
  Concurrent first connections get the same baseline, never clear a queue on init send.
- `SaveIndicator` exposes pending/failed count, accessible name, expanded state,
  polite status and touch recovery panel. “Saved” requires durable acceptance.
  Distinguish network loss, worker outage, denied access, expired session and known
  quota/pause. Don't infer a pause from timeout. Retain bounded reconnect backoff.

## 459 · One current copy and safe reload (H4, M2)

- Immediately disable non-current export and all shared duplication when freshness
  cannot be proven. Keep authorized current-screen export explicitly labelled local
  with unsynced count. Never substitute a staging blob for a failed room read.
- Persist project mode and generation server-side. For room projects gate SQL content
  updates even from builds without rooms; preserve allowed metadata. Bootstrap via
  trusted server read of immutable initial content, matching project and generation.
  Missing room after initialization is recovery, not permission to seed from stale SQL.
- One authorized head reader returns project + generation/rev at a single serialized
  point. Use for open, Shared card export, duplicate and backup; duplicate mints fresh
  project/history and existing ID remaps, not membership or receipts. Wait for local
  receipts or clearly offer last accepted copy. Verify permissions again on delivery.
- Checkpoint with monotonic generation/revision guards and checksum. Record checkpoint
  lag; archive content and SQL footprint consistently before destructive recovery.
  Restore into a fresh generation after verifying counts, references and access.
  Coordinate retention/deletion with 279. Never restore previously revoked grants by
  accident. Exercise missing/corrupt snapshot and delayed older checkpoint.
- SQL-only mode: retain revision conflict pause. `applyPeerSave` and explicit Reload
  share a generation/dirty/in-flight check before and after fetch, including focus
  changes and newly typed text. Confirm replacement of the exact reviewed draft,
  allow export/cancel, retry visibly on error. A changed draft invalidates confirmation.

## 460 · Sharing and invitation lifecycle (M3, M4)

- Track explicit project grant separately from link-derived viewer access. Effective
  role = structural owner, explicit grant, otherwise any valid link grant. Existing
  memberships lack provenance: preserve ambiguous named access, list for owner review;
  identify legacy anonymous guests from auth. Never downgrade an invited editor.
- Proposed default: expiry/revoke ends only that link's grants, including converted
  guests. Enforce validity on reads, mint and renewal; cap lease by expiry. Invalidate
  active sessions through 457. Show actual cutoff/timezone, affected people and
  surviving grants. Preserve finite duration on renewal. Confirm this policy first.
- Serialize redeem/revoke/renew/Stop Sharing with the same project lock. One owner
  RPC disables delegation, removes links, pending invites and non-owner grants, emits
  invalidations and returns counts. Roll back together. Keep delegated link management
  distinct. Redact tokens and hashes; preserve inviter-only re-copy unless owner opts
  for one-time display and rotation.
- One verified-email claim path for signup, confirmation and guest upgrade. Normalize,
  lock, check expiry/cancellation and inviter authority, consume once, preserve existing
  explicit roles. Team grants never imply project access. Removing a teammate states
  which project grants remain. Keep suggestions restricted to known collaborators.
- Uniform RPC replies alone don't hide registration. Proposed privacy-first option:
  pending for all typed emails, recipient inbox accept/decline, owner sees pending
  until accepted. Rate-limit, expire and permit cancellation. Known-ID grants remain
  explicit. If immediate grants stay, document residual roster disclosure and avoid
  “email sent” without delivery. Reuse 280 for mail transport.

## 461 · Presence, verification and operational handoff (L1, L2; all release gates)

- Reproduce before changing follow: select leader by user, bind view and scroll to
  the same active client ID, reset sequence on takeover, ignore late samples. Preserve
  manual exit, scroll exploration, document/version gates, overlay suppression, drag
  TTL and main-window-only publication. Test overflow peers, keyboard focus and iPad
  sleep/pen. Measure stale hints and pointer traffic before changing rates.
- Extend existing fake-socket tests, isolated SQL fixtures and local worker probes.
  Add opt-in independent browser contexts against disposable services. Barrier writes
  and inject disconnects at send/commit/ack; compare normalized content including IDs
  across actor, peer, late join, restarted worker and exported copy. Run the five
  assessment scenarios plus old-client/new-worker and reverse compatibility. Map
  checks in smart selection; don't put account-dependent tests in default Playwright.
- Record release evidence: client/worker/function/schema versions, convergence and
  recovery results, worst revocation delay, checkpoint age, blocked operations and
  failure reasons. No project bodies, tokens, emails or cursor payloads in telemetry.
  Route missed invalidations and stalled backups through 286. Require staged rehearsal
  (287), stop writes on incompatibility, then roll forward with verified snapshots.

**Owner decisions before rollout:** revocation bound, local draft retention on shared
devices, link expiry semantics, recipient consent vs immediate grants, invite TTL and
recovery objectives. Keep subscription seats/lapse under 230. No billing dependency
for integrity fixes. Keep script conflict review until text merging is separately chosen.
