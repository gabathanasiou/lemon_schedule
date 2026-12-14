import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccountModal } from './AccountModal';
import { ShareLinkOpeningModal } from './ShareLinkOpeningModal';
import { useDialog } from './Dialog';
import Button from './Button';
import { useProject } from '../store';
import { useSupabaseAuth } from '../lib/supabase/auth';
import { redeemShareLink } from '../lib/supabase/sharing';
import { parseShareTokenFromHash } from '../lib/shareTokens';

/**
 * Invite-link entry (roadmap 229 S2): a `#/share/<token>` URL captures the
 * token before the router sees it, strips the hash, then redeems it
 * (server-side hash check + membership) and opens the project.
 *
 * No account form when the project has anonymous sign-ins enabled: the
 * visitor gets a silent guest session (device-local; it can be converted to
 * a real account later from the avatar menu) and is let straight in. When
 * anonymous sign-ins are off (or fail), the account modal with an invite
 * notice is the fallback.
 *
 * Mounted app-level AFTER AppContent so its modals stack on top of the boot
 * Project Manager (Radix stack order = DOM order).
 */
export function ShareLinkGate() {
  const { openProject, refetchOnlineProjects, localSaveError, onlineConflict } = useProject();
  const auth = useSupabaseAuth();
  const dialog = useDialog();
  const [token, setToken] = useState<string | null>(() => parseShareTokenFromHash(window.location.hash));
  const [dismissed, setDismissed] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [guestFailed, setGuestFailed] = useState(false);
  // One redemption per captured token: provider state changes after
  // openProject re-create its callback identity, which would restart (and
  // cancel) this effect in a loop.
  const startedRef = useRef(false);
  const guestTriedRef = useRef(false);
  const providersTriedRef = useRef(false);
  const redeemedProjectIdRef = useRef<string | null>(null);

  const completeOpen = useCallback(async (projectId: string): Promise<boolean> => {
    const opened = await openProject(projectId, undefined, projectId);
    if (!opened) return false;
    refetchOnlineProjects();
    setToken(null);
    setBlocked(false);
    return true;
  }, [openProject, refetchOnlineProjects]);

  // The router must never adopt `#/share/...` — clear it as soon as captured.
  useEffect(() => {
    if (parseShareTokenFromHash(window.location.hash)) {
      window.history.replaceState(window.history.state, '', '#/');
    }
  }, []);

  // The gate needs the anonymous-sign-ins flag to pick the no-account path.
  // Always re-read the settings once per captured token: the value is cached
  // at app boot, so a toggle flipped while this tab is open must be picked up
  // without a hard reload.
  useEffect(() => {
    if (!token || !auth.isConfigured || providersTriedRef.current) return;
    providersTriedRef.current = true;
    auth.refreshProviders();
  }, [token, auth]);

  // Silent guest session (anonymous sign-in) — no form for link visitors.
  const anonymousEnabled = !!auth.providers?.anonymousEnabled;
  useEffect(() => {
    if (!token || dismissed || !auth.isReady || auth.account || !anonymousEnabled || guestTriedRef.current) return;
    guestTriedRef.current = true;
    void auth.signInAnonymously().then(err => { if (err) setGuestFailed(true); });
  }, [token, auth, dismissed, auth.isReady, auth.account, anonymousEnabled]);

  useEffect(() => {
    if (!token || !auth.isReady || !auth.account || startedRef.current) return;
    startedRef.current = true;
    setRedeeming(true);
    void (async () => {
      try {
        const projectId = await redeemShareLink(token);
        if (!projectId) throw new Error('This invite link is no longer valid — ask for a new one.');
        redeemedProjectIdRef.current = projectId;
        const opened = await completeOpen(projectId);
        if (!opened) {
          // Local flush aborted the switch (pending save failed) or the target
          // was stale/missing: keep the invite token intact and leave the
          // current project open. A non-modal recovery card keeps the
          // persistent save banner + export reachable, with an explicit retry
          // that reuses the already-redeemed project id (no token consumption).
          setBlocked(true);
          return;
        }
      } catch (e: any) {
        setToken(null);
        await dialog.alert({ title: 'Could not open the shared project', message: e?.message || 'Something went wrong.' });
      } finally {
        setRedeeming(false);
      }
    })();
  }, [token, auth.isReady, auth.account, completeOpen, dialog]);

  const retryOpen = useCallback(async () => {
    const projectId = redeemedProjectIdRef.current;
    if (!projectId || redeeming) return;
    setRedeeming(true);
    try {
      const opened = await completeOpen(projectId);
      if (!opened) setBlocked(true);
    } catch (e: any) {
      await dialog.alert({ title: 'Could not open the shared project', message: e?.message || 'Something went wrong.' });
    } finally {
      setRedeeming(false);
    }
  }, [completeOpen, dialog, redeeming]);

  if (!token || !auth.isConfigured) return null;
  if (blocked) {
    return (
      <div
        role="status"
        data-testid="share-link-blocked"
        className="fixed bottom-4 right-4 z-30 max-w-sm rounded-lg border border-[color:var(--ui-card-border)] bg-[var(--ui-panel-bg)] p-3 text-xs text-[color:var(--ui-text)] shadow-lg print:hidden"
      >
        <div className="font-semibold text-[color:var(--ui-text-strong)]">Shared project not opened yet</div>
        <p className="mt-1 leading-relaxed text-[color:var(--ui-text-muted)]">
          {onlineConflict
            ? 'Your open project has a shared-save conflict holding local-only changes. Export or load the latest copy first, then retry opening the shared project.'
            : localSaveError
              ? 'Your current project has unsaved changes in this browser. Save or export them, then retry opening the shared project.'
              : 'The shared project could not be opened — the target may be stale or missing. Your invite token is still active.'}
        </p>
        <div className="mt-2 flex justify-end">
          <Button variant="primary" size="minimal" onClick={() => { void retryOpen(); }} disabled={redeeming}>
            {redeeming ? 'Opening…' : 'Retry opening'}
          </Button>
        </div>
      </div>
    );
  }

  const waitingForGuest = !auth.account && anonymousEnabled && !guestFailed;

  if (auth.account || waitingForGuest) {
    return <ShareLinkOpeningModal redeeming={redeeming} />;
  }

  return !dismissed ? (
    <AccountModal
      open
      onClose={() => setDismissed(true)}
      notice="You've been invited to collaborate on a shared project. Sign in or create an account to open it."
    />
  ) : null;
}
