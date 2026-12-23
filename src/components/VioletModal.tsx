import VioletAnswer from './VioletAnswer';
import VioletComposer from './violet/VioletComposer';
import { snapshotSchedule } from '../lib/violet/project';
import { formatDateKey, localDateKey } from '../lib/violet/dates';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Modal from './Modal';
import VioletPortrait from './VioletPortrait';
import { useProject } from '../store';
import { hasInFlightEdits } from '../lib/inFlightEdits';
import { subscribeVioletWorkspace } from '../lib/violet/workspace';
import { useHeldItems } from '../lib/supabase/presenceContext';
import type { AppPlace, AppTabId } from '../lib/appNav';
import { violetAnnouncement, type DraftEdit } from '../lib/violet/cards';
import { VioletSession, VIOLET_EXAMPLES, type VioletDeps, type VioletMessage, type VioletReply, type VioletScope } from '../lib/violet';

interface VioletModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: AppTabId;
  onNavigate: (place: AppPlace) => void;
  /** Question to send when opened from a Help search wiki result. */
  seed?: { text: string; nonce: number } | null;
}

interface VioletThreadItem {
  id: string;
  role: 'user' | 'violet';
  text?: string;
  reply?: VioletReply;
}

export default function VioletModal({ open, onClose, activeTab, onNavigate, seed }: VioletModalProps) {
  const { state, dispatch, canEdit, readOnly, projectList, currentProjectId } = useProject();
  const project = state.present;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
  const calendar = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId) || project.calendarVersions[0];
  const isShared = !!projectList.find(p => p.id === currentProjectId)?.onlineId;
  const hostKey = [project.id, activeVersion?.id || '', calendar?.id || '', isShared ? 'shared' : 'local', readOnly ? 'ro' : 'rw', canEdit ? 'edit' : 'view'].join(':');
  const heldBy = useHeldItems();
  const heldRef = useRef<ReadonlySet<string>>(new Set());
  heldRef.current = new Set(heldBy.keys());
  const scope: VioletScope = useMemo(() => ({
    key: [hostKey, activeTab].join(':'),
    projectId: project.id || null,
    projectTitle: project.title || 'Untitled',
    scheduleVersionId: activeVersion?.id || '',
    scheduleVersionName: activeVersion?.name || 'Schedule',
    calendarVersionId: calendar?.id || '',
    calendarVersionName: calendar?.name || 'Calendar',
    activeTab,
    now: Date.now(),
    readOnly,
    canEdit,
    shared: isShared,
  }), [hostKey, project.id, project.title, activeVersion?.id, activeVersion?.name, calendar?.id, calendar?.name, activeTab, isShared, readOnly, canEdit]);

  const projectRef = useRef(project);
  projectRef.current = project;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;
  const navigateRef = useRef(onNavigate);
  navigateRef.current = onNavigate;

  const sessionRef = useRef<VioletSession | null>(null);
  if (!sessionRef.current) {
    const deps: VioletDeps = {
      now: () => new Date(),
      getProject: () => projectRef.current,
      getScope: () => ({ ...scopeRef.current, now: Date.now() }),
      dispatch: action => {
        // Flush the guarded app dispatch so the immediately following
        // read-back sees the real post-change project (not a stale closure).
        flushSync(() => dispatchRef.current(action));
      },
      navigate: place => navigateRef.current(place),
      getHeldRowIds: () => (heldRef.current.size > 0 ? heldRef.current : undefined),
      hasInFlightEdits: () => hasInFlightEdits(),
    };
    sessionRef.current = new VioletSession(deps);
  }
  const session = sessionRef.current;

  const [input, setInput] = useState('');
  const [showAbout, setShowAbout] = useState(false);
  const [thread, setThread] = useState<VioletThreadItem[]>([]);
  const [announcement, setAnnouncement] = useState({ seq: 0, text: '' });
  const inputRef = useRef<HTMLElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const lastHostKeyRef = useRef(hostKey);
  const lastScopeKeyRef = useRef(scope.key);

  const syncThread = useCallback(() => {
    const history: VioletMessage[] = session.getHistory();
    const items: VioletThreadItem[] = history.map(message => ({
      id: message.id,
      role: message.role,
      ...(message.role === 'user' ? { text: message.reply.text } : { reply: message.reply }),
    }));
    setThread(items);
  }, [session]);

  useEffect(() => {
    if (!open) return;
    // Project/version/access changes reset the conversation. A tab change only
    // invalidates pending context: keep the transcript (navigation replies
    // stay visible) and strip stale choices/examples from older replies.
    if (lastHostKeyRef.current !== hostKey) {
      lastHostKeyRef.current = hostKey;
      lastScopeKeyRef.current = scope.key;
      session.resetConversation();
      setThread([]);
      setInput('');
    } else if (lastScopeKeyRef.current !== scope.key) {
      lastScopeKeyRef.current = scope.key;
      session.clearContext();
      syncThread();
    }
    inputRef.current?.focus({ preventScroll: true });
  }, [open, hostKey, scope.key, session, syncThread]);

  useEffect(() => {
    const log = logRef.current;
    const answer = log?.lastElementChild;
    if (log && answer) log.scrollTop += answer.getBoundingClientRect().top - log.getBoundingClientRect().top - 16;
  }, [thread]);

  const announce = useCallback((reply: VioletReply) => {
    setAnnouncement(previous => ({
      seq: previous.seq + 1,
      text: `${violetAnnouncement(reply)}${previous.seq % 2 ? '\u200B' : ''}`,
    }));
  }, []);

  const submitText = useCallback((raw: string, clear = false) => {
    const text = raw.trim();
    if (!text) return;
    const reply = session.send(text);
    announce(reply);
    syncThread();
    if (clear) setInput('');
    // Keep focus in the field even when the emptied Send button becomes disabled.
    inputRef.current?.focus({ preventScroll: true });
  }, [announce, session, syncThread]);

  const runAction = useCallback((id: string) => {
    const reply = id.startsWith('act-') ? session.act(id) : session.choose(id);
    announce(reply);
    syncThread();
    inputRef.current?.focus({ preventScroll: true });
  }, [announce, session, syncThread]);

  const lastSeedNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!open || !seed || lastSeedNonceRef.current === seed.nonce) return;
    lastSeedNonceRef.current = seed.nonce;
    const reply = session.send(seed.text);
    announce(reply);
    syncThread();
  }, [open, seed, session, announce, syncThread]);

  const editCard = useCallback((messageId: string, edits: DraftEdit[]) => {
    if (!session.editDraft(messageId, edits)) return;
    syncThread();
  }, [session, syncThread]);

  const handleComposerChange = useCallback((next: string) => {
    const answer = logRef.current?.querySelector<HTMLElement>('[data-motion="on"]');
    if (answer) answer.dataset.motion = 'off';
    setInput(next);
  }, []);

  useEffect(() => {
    if (!open) return;
    const consume = () => {
      const ack = session.syncWorkspaceAck();
      if (!ack) return;
      announce(ack);
      syncThread();
    };
    consume();
    return subscribeVioletWorkspace(consume);
  }, [open, session, announce, syncThread]);

  const onCloseModal = useCallback(() => {
    session.resetConversation();
    setThread([]);
    setInput('');
    setShowAbout(false);
    setAnnouncement({ seq: 0, text: '' });
    onClose();
  }, [onClose, session]);

  const lastThreadId = thread.length > 0 ? thread[thread.length - 1].id : null;
  const starters = useMemo(() => {
    if (!open || lastThreadId) return [];
    const examples = (indices: number[]) => indices.map(i => ({
      label: VIOLET_EXAMPLES[i], request: VIOLET_EXAMPLES[i],
    }));
    if (activeTab === 'budget') return examples([3, 4, 7, 8]);
    const today = localDateKey(new Date());
    const days = snapshotSchedule(project).days.filter(day => day.date && day.chronoDay > 0);
    const day = days.find(d => d.date >= today) ?? days.at(-1);
    if (!day) return examples([2, 9, 3, 5]);
    return [
      { label: `${day.date < today ? 'Past shoot' : 'Brief'} · ${formatDateKey(day.date)}`, request: `Brief me on ${day.date}` },
      { label: `Who’s working on Day ${day.chronoDay}?`, request: `Who’s working ${day.date}?` },
      ...examples([2, 3]),
    ];
  }, [open, lastThreadId, activeTab, project]);

  return (
    <Modal
      open={open}
      onClose={onCloseModal}
      title={
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="truncate">Violet</span>
          <button
            type="button"
            onClick={() => setShowAbout(open => !open)}
            aria-label="About Violet — she is not AI"
            aria-expanded={showAbout}
            aria-controls="violet-about"
            title="About Violet — she’s not AI"
            className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--ui-modal-muted)] text-[11px] font-semibold leading-none text-[color:var(--ui-modal-muted)] transition-colors hover:border-[color:var(--ui-modal-title)] hover:text-[color:var(--ui-modal-title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-modal-title)]"
          >
            ?
          </button>
        </span>
      }
      icon={<VioletPortrait />}
      width="max-w-[min(36rem,calc(100dvw-1rem))]"
    >
      <div className="violet-thread flex min-h-0 flex-col">
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement.text}
        </div>
        {showAbout && (
          <div
            id="violet-about"
            role="note"
            className="mx-4 mt-3 rounded-lg border border-[color:var(--edge)] bg-[var(--wash)] px-3 py-2 text-xs leading-5 text-[color:var(--ui-text-strong)]"
          >
            <strong className="font-semibold">Violet isn’t AI.</strong>{' '}
            She’s a built-in, deterministic assistant that runs locally in Lemon Schedule — no language model or network connection.
          </div>
        )}
        <div
          ref={logRef}
          role="log"
          aria-live="off"
          aria-label={`Conversation with Violet about ${scope.projectTitle}`}
          className="max-h-[52dvh] min-h-[min(210px,36dvh)] overflow-y-auto px-5 py-4 space-y-3"
        >
          {thread.length === 0 && (
            <div className="space-y-3">
              <p className="break-words text-sm font-medium text-[color:var(--ui-text-strong)]">{scope.projectTitle}</p>
              <div className="flex flex-wrap gap-2">
                {starters.map(({ label, request }) => (
                  <button key={request} type="button" onClick={() => submitText(request)} className="violet-chip">{label}</button>
                ))}
              </div>
            </div>
          )}
          {thread.map(item => {
            if (item.role === 'user') {
              return (
                <div key={item.id} className="flex justify-end">
                  <div className="max-w-[85%] violet-question rounded-xl rounded-br-sm px-3 py-2 text-sm text-[color:var(--ui-text-strong)] whitespace-pre-wrap break-words">{item.text}</div>
                </div>
              );
            }
            const reviewActive = item.reply?.card?.kind === 'review' && !!item.reply.card.actions?.length;
            return <VioletAnswer key={item.id} reply={item.reply!} active={item.id === lastThreadId || reviewActive}
              run={runAction} send={submitText} edit={edits => editCard(item.id, edits)} />;
          })}
        </div>
        <VioletComposer
          project={project}
          scopeKey={scope.key}
          value={input}
          onChange={handleComposerChange}
          onSubmit={text => submitText(text, true)}
          inputRef={inputRef}
          hint={isShared
            ? 'Edits are disabled in shared projects.'
            : readOnly || !canEdit
              ? 'This project is read-only.'
              : 'You’ll review changes before confirming.'}
        />
      </div>
    </Modal>
  );
}
