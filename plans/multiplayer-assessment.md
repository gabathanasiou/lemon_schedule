# Multiplayer assessment — lemon_schedule

## Verdict

**Suitable for a supervised pilot with recoverable copies; not ready as the only working
copy for a multi-user shoot.** Keep the room sequencer, per-user history, Supabase
membership model and semantic presence. The weak points are between those systems.

1. Reconcile optimistic edits against room order. Two connected editors can see different final values.
2. Make access changes authoritative on existing sockets, including reads after removal.
3. Protect unacknowledged work through disconnection, project switch and competing first joins.
4. Establish one current source for duplicate/recovery and verify worker compatibility at release.
5. Exercise these boundaries with independent identities before expanding seats or presence features.

Static review of `feature/361-wave3-pay` (kit v0.2.31). No UI rendered, accounts used,
live service queried, suite run or deployment inspected. “Confirmed” means the code path
exists; scenarios below are reproducible schedules to test, not observed production incidents.
Runtime frequency, hosted configuration, latency and deployed versions are unknown.

## High — release gates

### H1 · Correct revisions can still give different screens — confirmed, high confidence / large fix

- `src/store/provider.tsx:1099-1108,419-431`, `src/lib/rooms/roomClient.ts:367-386`,
  `workers/rooms/src/room.ts:523-543`. A and B both change the same scene description
  before either receives a remote. Room orders A then B. B has already applied B,
  applies A, then discards its own B echo. A and a late joiner see B; B sees A.
- No revision gap triggers repair. Only a remote LOAD gets pending actions reapplied.
  A subsequent edit based on B's screen can propagate stale content. This differs
  from accepting last-writer-wins, which still requires everyone to see the winner.
- Maintain an acknowledged baseline in room order and derive the displayed project
  with outstanding intents folded once. Alternatively force a reconciled sync on
  overlap as a short-term guard. Never blindly reapply ADD to optimistic state.
  Include edit/delete and move/move; don't assume a tombstone or text merge.

### H2 · Membership changes don't update connected room authority — confirmed, high / large

- `supabase/functions/room-token/index.ts:74-90` checks membership at mint.
  `workers/rooms/src/room.ts:360-396,467-478` authenticates at hello and saves
  user/role on the socket. The attachment has no expiry or membership generation.
  `src/lib/rooms/useRoomTransport.ts:48-55,90-101` keys lifetime by URL/project/user.
- Downgrade an editor while connected: the ordinary UI can lock, but the worker
  still treats that connection as editor. Removal doesn't itself stop broadcasts.
  Promotion has the inverse failure: a newly enabled editor can still be refused.
  Test project deletion and guest revocation too. A short token lifetime only
  bounds new joins. Client access notifications aren't server enforcement.
- Invalidate live connections on committed access changes, enforce a bounded
  reauthorization deadline including idle receivers, and require fresh membership
  before reconnect/replay. Separate recoverable local edits from permission to send.

### H3 · Replay invents different row IDs — reproduced locally, high / medium

- `src/store/actions/schedule.ts:83-104,235-247,260-290`, `src/lib/ids.ts:1-8`,
  `workers/rooms/src/room.ts:188-199,507`. ADD_SCENE carries a scene, not its
  per-version row IDs. Every reducer generates fresh random IDs. A's next UPDATE_ROW
  addresses a row B and the worker don't have. Replay after restart can miss it too.
- Tiny in-memory Node/tsx probe: run `caseAddScene` twice from the same empty
  version, same scene ID, identity apply callback; equality of row IDs printed **false**.
  Applying A's UPDATE_ROW to both copies gave **55 vs 30 minutes**. This is
  reducer evidence, not a two-window result. Check restore/import and cloned
  versions too. Materialize derived IDs once before dispatch or derive from stable
  operation/version keys. Checkpoint existing rooms before changing replay semantics.

### H4 · Shared backup can silently omit accepted work — confirmed, high / medium

- `src/store/provider.tsx:453-460,1769-1778,2007-2011`, `src/components/ProjectManager.tsx:240-244,258-263`,
  `docs/STORE-AND-SYNC.md:255-271`. Edit in a live room, then export a **non-current**
  Shared card or duplicate even the current one. Both read the Supabase staging blob;
  neither waits for room head. Current-card export uses local `state.present`.
  The room can be durable and the resulting backup still be old. A disconnected
  reopen can also show that old base before welcome. A metadata rename isn't a checkpoint.
- Read an authorized, revision-stamped room snapshot for these operations, or block
  with a freshness explanation. Offer a separately labelled local recovery copy.
  Scope any future mirror by generation/revision; never resume competing blob writers.
  Account recovery archives SQL project data (`supabase/migrations/20261016142825_account_recovery_archive.sql:65-77,242-248`);
  verify room retention, deletion and restore separately before promising recovery.

### H5 · “Queued” isn't durable or acknowledged — confirmed, high / large

- `src/lib/rooms/roomClient.ts:36,166-172,198-208,293-297,425-464`. Drop the socket
  after send succeeds but before server receipt. The action is neither queued nor
  retained across close. Welcome replaces it. A drained queue means sent, not saved.
  `src/lib/__tests__/roomClient.test.ts:498-567` deliberately avoids ambiguous replay.
- With network probe green but worker down, command 1,001 evicts the oldest, potentially
  splitting a batch. Drain resets the drop counter. Switching projects/signing out
  stops the client; browser reload loses memory. `src/components/AppHeader.tsx:208`
  checks pending on one path; `src/store/provider.tsx:1459-1469` unload checks local
  failure/conflict, not room receipts. `src/lib/rooms/roomBadge.ts:31-51` hides on
  full offline/open. The tooltip cannot be the only notice of lost work.
- First join also loses edits: send init, edit **after serialization** before welcome,
  or lose the seed race. `src/lib/rooms/roomClient.ts:350-364` clears the entire queue
  based on sending init, not acceptance; `workers/rooms/src/room.ts:433-435,464` can
  welcome a loser. Seed a clean base; acknowledge winner and included command boundary.
- First guard every exit, stop before overflow, show persistent unsynced/failed counts
  and recovery export. Then persist scoped intents with stable IDs and transactional
  worker dedupe/receipts (`workers/rooms/src/room.ts:524-536` logs no action ID).
  Never retry ambiguous adds blindly or replay across accounts. Test partial batches.

### H6 · Guest classification is user-writable in the migration chain — high confidence / small

- SQL references below are under `supabase/migrations/`. `20261012112752_init_collab_memberships.sql:68-74,142-143`
  grants self-profile updates at table scope. `20261012140525_s2_guest_identity.sql:16-24`
  adds `is_anonymous`; `20261012112925_harden_rls_helpers.sql:44-49` still allows
  self-update. Auth triggers mirror it, but the supplied migrations don't
  restrict self-updates to cosmetic columns. `20261012140827_s2_revoke_share_links.sql:19-27`
  trusts that flag for eviction; `20261015175732_s254_teams.sql:71-74,87-94` trusts it
  for real accounts. A mismatched profile can survive revocation or pass a team gate.
- Restrict writable columns, derive trust from auth, repair discrepancies and test
  self-update denial plus genuine conversion in isolated SQL. Verify actual grants.

### H7 · Access notifications share a member-writable channel — high confidence / medium

- `20261012142846_s3_realtime_presence.sql:40-54` allows all members to broadcast.
  `20261012161243_s3_access_events.sql:18-31` uses that topic too.
  `src/lib/supabase/presenceChannel.ts:336-341` checks shape and target, not origin;
  `presenceContext.tsx:484-490` changes the gate and closes on acknowledged removal.
- A spurious or stale removal can force a close with queued edits. A false promotion
  alone does **not** grant SQL permissions. Treat messages as invalidations, re-read
  authoritative membership for the same project/account before closing or unlocking,
  and isolate server-only events. Verify channel behavior in a disposable environment.

## What works and who owns what

- `src/App.tsx:1751-1761` mounts presence and link handling. Supabase Auth owns
  identity (persisted session by decision); `src/lib/supabase/auth.tsx:183-201,284-300`
  supports guest upgrade and distinguishes device/other/global sign-out.
  `src/components/ShareLinkGate.tsx:68-98,126-153` handles anonymous fallback,
  invalid links and retry after a blocked switch without hiding the recovery path.
- Shared list is server-derived (`src/lib/supabase/onlineProjectList.ts:5-29`);
  `src/components/ProjectManager.tsx:629-707` separates account/loading/error states.
  SQL owns owner identity, memberships and invite delegation (`20261012130425_s2_sharing_roles_invites.sql:26-30,134-159`).
  No ordinary ownership transfer. Team suggestions include owners and filter by reach
  (`20261015175947_s254_team_owner_in_team.sql:13-55`); team membership isn't a project grant.
- `src/store/provider.tsx:383-431,1072-1108,2281-2283`: connectivity and permission
  combine for UI lock. Full probe outage differs from room-only outage. Configured
  rooms use token → hello → welcome/replay or editor init. SQLite log + bounded
  snapshots own shared history (`workers/rooms/src/room.ts:174-235`). Without rooms,
  revision-checked SQL saves and peer pings apply; no shared local-history fallback.
- `src/lib/supabase/presenceChannel.ts:235-263,525-535` throttles transient signals
  separately from membership tracking, untracks and removes the channel. Identity
  changes clear peers/heartbeat (`presenceContext.tsx:527-537`). Keep fast pointers
  out of project state and per-row subscriptions (`docs/STORE-AND-SYNC.md:380-390`).
- Semantic grid hits (`src/lib/presenceAnchors.ts:106-111`), document gates, smoothing,
  overlay freeze and collision fade (`src/components/PresenceOverlay.tsx:23-52,101-113`)
  are useful. Selection outlines and drag ghosts are advisory, not data locks.
  Follow via avatar or pointer; pill/Esc/navigation exits; scroll explores locally.

## Medium — correctness and UX

**M1 · Editing and destructive controls misstate authority (confirmed, high / medium).**
`src/store/provider.tsx:337-341,401,1769-1778` treats failed role reads as editable;
welcome role goes to diagnostics. A viewer may type then lose work on rejection.
`src/components/ProjectCard.tsx:100-106,147-153` offers Rename/Delete regardless of role.
`src/lib/supabase/onlineProjects.ts:254-261` checks errors, not affected rows;
RLS-filtered deletes can look successful and locally remove the card until refetch
(`src/store/provider.tsx:1907-1912`; `20261012112925_harden_rls_helpers.sql:55-59`).
Show role on Shared cards, gate actions, require affected IDs, and hold unknown shared
roles read-only with retry. Keep connectivity distinct.

**M2 · Reload can discard edits (confirmed, high / small).** Without a room, type
during a peer save. `src/store/provider.tsx:493-548` correctly protects dirty or
in-flight edits from auto-load, but `src/components/SaveIndicator.tsx:81-98` offers
plain Reload. Explicit reload replaces the project even after edits during fetch.
Recheck edit generation after await, confirm discard with export, surface fetch errors.
Keep the separate unresolved-conflict flow and its paused retries.

**M3 · Link expiry isn't membership expiry (confirmed, high / medium).**
`20261012130425_s2_sharing_roles_invites.sql:262-280` checks expiry only at redemption,
preserving existing higher roles. Signed-in or converted viewers remain after guest
revocation (H6); anonymous members can outlast expiry. `src/components/sharing/SharingModal.tsx:167-187,332-356`
renews expired links with no expiry. Name the cutoff and surviving audience explicitly;
track grant source if access should expire. Raw token **and** hash persist by decision
(`20261012140651_s2_share_link_tokens.sql:1-12`, `src/lib/supabase/sharing.ts:252-263,317-320`);
the hash itself redeems. Treat both as bearer secrets despite `docs/COLLABORATION.md:387-389`.

**M4 · Invite lifecycle gaps (confirmed paths, high / medium).**
`20261016163400_invite_response_uniform.sql:41-59,81-94` grants now or stores pending;
uniform replies help but membership vs pending lists still reveal registration.
No mail, accept or decline step. Project/team claims run on INSERT only
(`20261012130425_s2_sharing_roles_invites.sql:286-301`, `20261015175732_s254_teams.sql:161-176`);
in-place guest conversion can strand pending grants. Claim idempotently on verified
email transition, test pre-existing viewer vs pending editor, allow cancellation and
define stale-invite TTL. Don't promise account privacy solely from uniform RPC replies.
`src/lib/supabase/sharing.ts:294-312` Stop Sharing spans four writes: interrupt after
links and members may remain. Make one owner transaction with resulting counts.

**M5 · Release drift and misleading refusals (risk, high confidence in source / medium).**
`src/store/reducer.ts:379-380,402-410,680-683,752-768` includes ribbon, budget exclusion,
report and pay cases. `src/lib/rooms/policy.ts:17-26` uses the same registry minus
LOAD/UNDO/REDO; `protocol.ts:103-108` checks envelopes, not each payload. Init only
checks basic arrays (`workers/rooms/src/room.ts:437-447`). Validate critical payloads.
No demonstrated hosted mismatch. `docs/STORE-AND-SYNC.md:208-217` records prior drift.
Compare reducer/protocol build IDs before editing and smoke-test supported actions.
`src/store/provider.tsx:440-444` recommends updating the worker even for viewer or
stale-report refusals (`workers/rooms/src/room.ts:469-485,510-521`). Give distinct
retry, refresh-role, conflict and incompatible-version notes; retain failed intent.

**M6 · Undo availability is approximate (confirmed, high / small).** Keep per-user
routing (`src/store/provider.tsx:1120-1160`), replay-loss/report guards and blocked
notes (`workers/rooms/src/room.ts:595-622`, `src/components/RoomNote.tsx:23-24`).
Undo then peer edit: redo is advertised by stack length but popped before baseline
check (`room.ts:678-685,743`); restart also loses redo (`:128-132`). Explain invalidation,
align enablement with eligibility and notify every same-user tab. Don't force redo.

## Low — validate before polishing

- **L1 · Follow ambiguity (hypothesis, medium / small).** Two tabs for one leader
  can send competing scroll samples: `src/lib/supabase/presenceContext.tsx:468-482,642-663`
  follows by user while view clocks are per client. Test active-tab switching; bind
  scroll to the chosen client if jumping. Popouts share state but main-window pointer
  capture excludes them (`:539-553`). Drag TTL is 12s (`presenceDrag.ts:25-29`);
  test stale hints after tablet sleep before tuning. No measured performance issue.
- **L2 · Touch/keyboard status (source gap, high / small).** `src/components/SaveIndicator.tsx:228-244`
  supports tap-to-pin but button text is “!”; expose meaningful label, expanded
  state and live count. `UserPresenceCluster.tsx:76-84` caps bubbles; verify overflow
  follow and keyboard reach. Keep kit picker and labelled role/remove controls
  (`sharing/PeoplePicker.tsx:23-46`, `sharing/sharingParts.tsx:49,96,129`).

## Roadmap and owner decisions

- **P0:** H3 + H1 convergence fixtures first; H2/H6/H7 and unknown-role gate in
  parallel. Guard H4/H5 immediately; require receipt/recovery evidence before rollout.
- **P1:** version handshake, transactional stop, invite conversion/expiry, honest
  reload/undo/error states. Distinguish auth denied, paused service, quota and network
  only where known. Check keep-alive alerts and restoration ownership before pilots
  (`docs/COLLABORATION.md:96-111`); don't label every timeout a pause.
- **P2:** tablet and multi-window refinements, measured pointer tuning, S5 only after
  pricing. `docs/ROADMAP-ARCHIVE.md:215-236,240,249` covers shipped work; `docs/ROADMAP.md:798-804`
  and `docs/LICENSING.md:94-102` describe future gating, not active seat enforcement.
- **Owner (§11, `docs/COLLABORATION.md:418-435`):** decide seat counting/pending
  reservations, lapse read-only + export, guest cleanup and link lifetime, automatic
  grants vs acceptance/mail, text conflict policy and required revocation deadline.
- **Leave alone:** no platform rewrite, universal CRDT, hard cursor locks, additional
  pointer effects, per-keystroke saves, local shared undo or fallback blob writes.

## Evidence and verification plan

- Inspected, not run: `src/lib/__tests__/roomClient.test.ts:131-755` fake sockets,
  roomPolicy/Protocol/Token/TokenClient/Badge, shareTokens, inviteTargets, activeDesign,
  presence/AutoAnchors/Scroll. `roomUndo.test.ts:11-69` compares values and notes,
  not full server history. SQL fixtures `supabase/tests/rls_{s1,s2,s3,s254,delete_account,account_recovery}.sql`
  need isolated execution; include profile tampering and conversion, not just signup.
- `workers/rooms/test/`: `room-probe.ts`, `room-client-probe.ts`, `daily-report-room-probe.ts`
  (pay registry/viewer cases `:253-254,297-299`), `deployed-probe.ts`, `rename-repro.mjs`,
  `two-window-repro.mjs` (manual, `:2-37`), `ensure-test-accounts.mjs`. No dedicated
  two-window daily-report file or named collab/sharing/presence e2e found. Default
  Playwright disables Supabase (`docs/COLLABORATION.md:406-416`). Add opt-in isolated
  contexts; compare actor, peer, new join and restarted worker, not just visible text.

1. Owner/editor/viewer/guest: toggle invite delegation; test team visibility, remove
   teammate vs project access, revoke during edit, downgrade/promote, delete/restore,
   sign out one device. Assert server reads/writes and UI agree after missed pushes.
2. Existing/new/converted email, cancel pending, invalid/expired/revoked link before
   and after join. Verify no implied email or decline flow; check guest fallback.
3. Barrier two same-field writes, add→duration, move/delete, budget exclusion, ribbon,
   pay capture/confirmation. Undo own batch, peer dependency, redo after intervening
   edit. Compare IDs and values through snapshot rollover and duplicate/export.
4. Separate probe offline, worker down, failed token, lost receipt, two initializers,
   post-init edit, queue saturation, refresh/switch and reconnect. Require exactly
   once or explicit recovery. Disable rooms separately to test dirty Reload.
5. Desktop + iPad touch/pen: follow, scroll, Escape/navigation, modal, differing
   versions, selection/drag cancel, blur, popout, killed tab and rejoin. Check
   cleanup, focus, screen-reader announcements and badge readability under latency.
