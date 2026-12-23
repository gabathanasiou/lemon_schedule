import VioletAnswer from './VioletAnswer';
import VioletComposer from './violet/VioletComposer';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import Modal, { ModalFooter } from './Modal';
import ModalFooterButton from './ModalFooterButton';
import VioletPortrait from './VioletPortrait';
import { useProject } from '../store';
import type { Project } from '../types';
import { splitMentionDisplay } from '../lib/violet/mentions/display';
import { hasInFlightEdits } from '../lib/inFlightEdits';
import { overlayMorphOptIn } from '../lib/overlayMotion';
import { playVioletCard, playVioletMessage } from '../lib/glideSound';
import { subscribeVioletWorkspace } from '../lib/violet/workspace';
import { useHeldItems } from '../lib/supabase/presenceContext';
import type { AppPlace, AppTabId } from '../lib/appNav';
import { violetAnnouncement, type DraftEdit } from '../lib/violet/cards';
import { VioletSession, type VioletDeps, type VioletMessage, type VioletReply, type VioletScope } from '../lib/violet';
import { violetSuggestions } from '../lib/violet/suggestions';
import { getVioletSelection, subscribeVioletSelection } from '../lib/violet/selection';
import { actionTemplatesFor, type VioletActionTemplate } from '../lib/violet/actionTemplates';
import { capabilitiesForScope } from '../lib/violet/capabilities';
import { QUESTION_FLIGHT_MS, typingDelay } from './violet/chatTiming';
import { violetMotionOn } from './violet/portraitFlight';

interface VioletModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: AppTabId;
  onNavigate: (place: AppPlace) => void;
  /** Question to send when opened from a Help search wiki result. */
  seed?: { text: string; nonce: number } | null;
  /** Active sub-tab (and sub-sub mode) for contextual starter prompts. */
  subTab?: string;
  subMode?: string;
}

interface VioletThreadItem {
  id: string;
  role: 'user' | 'violet';
  text?: string;
  reply?: VioletReply;
}

interface VioletFlight {
  start: DOMRect;
  color: string;
  scrollTop: number;
  started?: boolean;
  cancel?: () => void;
}

const FLIGHT_EASE = 'cubic-bezier(.2,.8,.2,1)';

function VioletQuestionText({ text, project }: { text: string; project: Project }) {
  const parts = useMemo(() => splitMentionDisplay(text, project), [text, project]);
  return (
    <>
      {parts.map((part, index) => part.kind === 'text'
        ? <span key={index}>{part.text}</span>
        : <span key={index} className={`violet-question-chip${part.nested ? ' is-nested' : ''}`}>{part.label}</span>)}
    </>
  );
}

export default function VioletModal({ open, onClose, activeTab, onNavigate, seed, subTab, subMode }: VioletModalProps) {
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
    ...(subTab ? { activeSubTab: subTab } : {}),
    ...(subMode ? { activeSubMode: subMode } : {}),
    now: Date.now(),
    readOnly,
    canEdit,
    shared: isShared,
  }), [hostKey, project.id, project.title, activeVersion?.id, activeVersion?.name, calendar?.id, calendar?.name, activeTab, subTab, subMode, isShared, readOnly, canEdit]);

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
  const [pending, setPending] = useState(false);
  const [flightActive, setFlightActive] = useState(false);
  const [announcement, setAnnouncement] = useState({ seq: 0, text: '' });
  const pendingRef = useRef<{ id: string; timer: number; reply: VioletReply } | null>(null);
  const cardSoundRef = useRef<number | null>(null);
  const flightRef = useRef<VioletFlight | null>(null);
  const inputRef = useRef<HTMLElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const lastHostKeyRef = useRef(hostKey);
  const lastScopeKeyRef = useRef(scope.key);

  /** Project the session history into the thread, leaving the withheld reply
   *  out until its typing beat finishes. */
  const syncThread = useCallback(() => {
    const heldId = pendingRef.current?.id;
    const history: VioletMessage[] = session.getHistory();
    const items: VioletThreadItem[] = history
      .filter(message => message.id !== heldId)
      .map(message => ({
        id: message.id,
        role: message.role,
        ...(message.role === 'user' ? { text: message.reply.text } : { reply: message.reply }),
      }));
    setThread(items);
  }, [session]);

  const announce = useCallback((reply: VioletReply) => {
    setAnnouncement(previous => ({
      seq: previous.seq + 1,
      text: `${violetAnnouncement(reply)}${previous.seq % 2 ? '\u200B' : ''}`,
    }));
  }, []);

  const cancelFlight = useCallback(() => {
    const flight = flightRef.current;
    if (!flight) return;
    flightRef.current = null;
    flight.cancel?.();
    setFlightActive(false);
  }, []);

  const cancelPending = useCallback((announceHeld = false) => {
    cancelFlight();
    if (cardSoundRef.current != null) {
      window.clearTimeout(cardSoundRef.current);
      cardSoundRef.current = null;
    }
    const held = pendingRef.current;
    if (!held) return;
    window.clearTimeout(held.timer);
    pendingRef.current = null;
    setPending(false);
    if (announceHeld) announce(held.reply);
  }, [announce, cancelFlight]);

  /** Session replies arrive synchronously; the UI holds the newest one behind a
   *  short typing beat, then mounts + announces it. No engine changes. */
  const presentReply = useCallback((reply: VioletReply, extraDelay = 0) => {
    const history = session.getHistory();
    const latest = history[history.length - 1];
    if (!latest || latest.role !== 'violet') {
      syncThread();
      announce(reply);
      playVioletMessage();
      return;
    }
    const timer = window.setTimeout(() => {
      pendingRef.current = null;
      setPending(false);
      syncThread();
      announce(reply);
      playVioletMessage();
      if (reply.card) {
        if (cardSoundRef.current != null) window.clearTimeout(cardSoundRef.current);
        cardSoundRef.current = window.setTimeout(() => {
          cardSoundRef.current = null;
          playVioletCard();
        }, violetMotionOn() ? 190 : 60);
      }
    }, typingDelay(reply) + extraDelay);
    pendingRef.current = { id: latest.id, timer, reply };
    setPending(true);
    syncThread();
  }, [announce, session, syncThread]);

  useEffect(() => () => {
    if (pendingRef.current) window.clearTimeout(pendingRef.current.timer);
    if (cardSoundRef.current != null) window.clearTimeout(cardSoundRef.current);
    cardSoundRef.current = null;
    flightRef.current?.cancel?.();
    flightRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) return;
    // Project/version/access changes reset the conversation. A tab change only
    // invalidates pending context: keep the transcript (navigation replies
    // stay visible) and strip stale choices/examples from older replies.
    if (lastHostKeyRef.current !== hostKey) {
      lastHostKeyRef.current = hostKey;
      lastScopeKeyRef.current = scope.key;
      cancelPending();
      session.resetConversation();
      setThread([]);
      setInput('');
    } else if (lastScopeKeyRef.current !== scope.key) {
      lastScopeKeyRef.current = scope.key;
      cancelPending(true);
      session.clearContext();
      syncThread();
    }
    inputRef.current?.focus({ preventScroll: true });
  }, [open, hostKey, scope.key, session, syncThread, cancelPending]);

  // Keep the chat moving smoothly: pin to the newest bubble/typing row, and
  // ease Violet's answer into view (bottom if it fits, top if it's taller than
  // the log) — no extra jump when the text flight hands over, because the
  // typing row already reserves its space while waiting.
  useLayoutEffect(() => {
    const log = logRef.current;
    const last = log?.lastElementChild as HTMLElement | null;
    if (!log || !last) return;
    if (last.matches('.violet-question-row, .violet-typing-row')) {
      log.scrollTop = log.scrollHeight;
    } else if (last.matches('.violet-answer')) {
      // Bring the top of Violet's reply into view, then let the card/details
      // settle in behind the words.
      const rect = last.getBoundingClientRect();
      const logRect = log.getBoundingClientRect();
      // Layout offsets, never getBoundingClientRect: the answer's own entry
      // transform (scale/translate) would otherwise skew the target on tall
      // cards and scroll the beginning of her reply out of view.
      const top = last.offsetParent === log.offsetParent
        ? last.offsetTop - log.offsetTop
        : log.scrollTop + rect.top - logRect.top;
      log.scrollTo({ top: Math.max(0, top - 14), behavior: violetMotionOn() ? 'smooth' : 'auto' });
    }
  }, [thread, pending]);

  // Typed question → bubble flight: a ghost of the exact text lifts out of the
  // composer, moves to the real bubble's rect and blooms violet, then hands over.
  useLayoutEffect(() => {
    const flight = flightRef.current;
    if (!flight || !flightActive || flight.started) return;
    const log = logRef.current;
    const threadEl = log?.closest('.violet-thread') as HTMLElement | null;
    const bubbles = log?.querySelectorAll<HTMLElement>('.violet-question');
    const bubble = bubbles?.length ? bubbles[bubbles.length - 1] : null;
    if (!log || !threadEl || !bubble) {
      flightRef.current = null;
      setFlightActive(false);
      return;
    }
    const ghost = document.createElement('div');
    if (typeof ghost.animate !== 'function') {
      flightRef.current = null;
      setFlightActive(false);
      return;
    }
    flight.started = true;
    const start = flight.start;
    const cs = window.getComputedStyle(threadEl);
    ghost.className = 'violet-flight';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.fontFamily = cs.fontFamily;
    ghost.style.setProperty('--flight-a', cs.getPropertyValue('--v-user-a').trim());
    ghost.style.setProperty('--flight-b', cs.getPropertyValue('--v-user-b').trim());
    const bloom = document.createElement('span');
    bloom.className = 'violet-flight-bg';
    const label = document.createElement('span');
    label.className = 'violet-flight-text';
    label.append(...Array.from(bubble.childNodes, node => node.cloneNode(true)));
    ghost.append(bloom, label);
    // The hidden bubble's own entry animation (scale/translate) would shrink
    // the measured target by ~17px on long text. Disable it first so the ghost
    // lands on the real layout box 1:1.
    bubble.style.visibility = 'hidden';
    bubble.style.animation = 'none';
    const end = bubble.getBoundingClientRect();
    document.body.appendChild(ghost);
    const timing: KeyframeAnimationOptions = { duration: QUESTION_FLIGHT_MS, easing: FLIGHT_EASE, fill: 'both' };
    // The ghost shares the bubble's box metrics; only its outer rect travels.
    // Start with its text exactly on the composer's text position, end exactly
    // on the real bubble's border box.
    const move = ghost.animate([
      {
        left: `${start.left - 9}px`, top: `${start.top - 3}px`,
        width: `${start.width + 18}px`, height: `${start.height + 6}px`, color: flight.color,
      },
      {
        left: `${end.left}px`, top: `${end.top}px`,
        width: `${end.width}px`, height: `${end.height}px`, color: '#ffffff',
      },
    ], timing);
    const fade = bloom.animate([
      { opacity: 0, offset: 0 },
      { opacity: 1, offset: .55 },
      { opacity: 1, offset: 1 },
    ], timing);
    // A composer at its max height scrolls internally: start the label at the
    // same scroll offset the user saw, then ease it to 0 as the ghost expands.
    const nudge = flight.scrollTop > 0
      ? label.animate([
          { transform: `translateY(-${flight.scrollTop}px)` },
          { transform: 'translateY(0px)' },
        ], timing)
      : null;
    const land = () => {
      if (flightRef.current !== flight) return;
      flightRef.current = null;
      bubble.style.visibility = '';
      ghost.remove();
      setFlightActive(false);
    };
    const flightTimer = window.setTimeout(land, QUESTION_FLIGHT_MS);
    flight.cancel = () => {
      window.clearTimeout(flightTimer);
      move.cancel();
      fade.cancel();
      nudge?.cancel();
      ghost.remove();
      if (bubble.isConnected) bubble.style.visibility = '';
    };
  }, [flightActive, thread]);

  const submitText = useCallback((raw: string, clear = false) => {
    const text = raw.trim();
    if (!text || pendingRef.current) return;
    let flightMs = 0;
    const inputEl = inputRef.current;
    if (clear && inputEl && violetMotionOn()) {
      const start = inputEl.getBoundingClientRect();
      if (start.width > 0 && start.height > 0) {
        flightRef.current = { start, color: window.getComputedStyle(inputEl).color, scrollTop: inputEl.scrollTop || 0 };
        setFlightActive(true);
        flightMs = QUESTION_FLIGHT_MS;
      }
    }
    const reply = session.send(text);
    presentReply(reply, flightMs);
    if (clear) setInput('');
    // Keep focus in the field even when the emptied Send button becomes disabled.
    inputRef.current?.focus({ preventScroll: true });
  }, [presentReply, session]);

  const runAction = useCallback((id: string) => {
    if (pendingRef.current) return;
    const reply = id.startsWith('act-') ? session.act(id) : session.choose(id);
    presentReply(reply);
    inputRef.current?.focus({ preventScroll: true });
  }, [presentReply, session]);

  const lastSeedNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!open || !seed || lastSeedNonceRef.current === seed.nonce || pendingRef.current) return;
    lastSeedNonceRef.current = seed.nonce;
    presentReply(session.send(seed.text));
  }, [open, seed, session, presentReply]);

  const editCard = useCallback((messageId: string, edits: DraftEdit[]) => {
    if (!session.editDraft(messageId, edits)) return;
    syncThread();
  }, [session, syncThread]);

  const handleComposerChange = useCallback((next: string) => {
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

  // The shell stays mounted while App plays the radial close animation; clear
  // the conversation only once it has actually closed.
  useEffect(() => {
    if (open) return;
    cancelPending();
    session.resetConversation();
    setThread([]);
    setInput('');
    setShowAbout(false);
    setAnnouncement({ seq: 0, text: '' });
  }, [open, cancelPending, session]);

  const onCloseModal = useCallback(() => {
    cancelPending();
    onClose();
  }, [cancelPending, onClose]);

  const lastThreadId = thread.length > 0 ? thread[thread.length - 1].id : null;
  const starterRotationRef = useRef(0);
  useEffect(() => {
    if (open) starterRotationRef.current += 1;
  }, [open]);
  const selection = useSyncExternalStore(subscribeVioletSelection, getVioletSelection, getVioletSelection);
  const starters = useMemo(() => {
    if (!open || lastThreadId) return [];
    return violetSuggestions(activeTab, project, new Date(), subTab, subMode, Math.max(0, starterRotationRef.current), selection);
  }, [open, lastThreadId, activeTab, project, subTab, subMode, selection]);

  const actionTemplates = useMemo(() => {
    const availability = new Map(capabilitiesForScope(scope).map(entry => [entry.capability.id, entry.enabled]));
    return actionTemplatesFor(activeTab, id => availability.get(id) ?? false);
  }, [activeTab, scope]);
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, []);
  const runTemplate = useCallback((template: VioletActionTemplate) => {
    setInput('');
    if (template.prefill) {
      setInput(template.prompt);
      focusComposer();
      return;
    }
    submitText(template.prompt);
  }, [focusComposer, submitText]);

  return (
    <>
    <Modal
      open={open}
      onClose={onCloseModal}
      morph={false}
      // While the About dialog is stacked on top, Violet must not close as
      // "interacted outside" or on Esc — only About handles the dialog input.
      closable={!showAbout}
      dismissOnBackdrop={!showAbout}
      title={
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="truncate">Violet</span>
          <button
            type="button"
            onClick={() => setShowAbout(true)}
            aria-label="About Violet"
            aria-haspopup="dialog"
            aria-expanded={showAbout}
            title="About Violet"
            className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[color:var(--ui-modal-muted)] text-[11px] font-semibold leading-none text-[color:var(--ui-modal-muted)] transition-colors hover:border-[color:var(--ui-modal-title)] hover:text-[color:var(--ui-modal-title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-modal-title)]"
          >
            ?
          </button>
        </span>
      }
      icon={<span data-violet-modal-portrait className="flex items-center"><VioletPortrait size={24} state={pending ? 'thinking' : 'idle'} /></span>}
      width="max-w-[min(35rem,calc(100dvw-1rem))]"
    >
      <div className="violet-thread flex min-h-0 flex-col" data-motion={overlayMorphOptIn() ? 'on' : 'off'}>
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement.text}
        </div>
        <div
          ref={logRef}
          role="log"
          aria-live="off"
          aria-label={`Conversation with Violet about ${scope.projectTitle}`}
          className="violet-log"
        >
          {thread.length === 0 && (
            <div className="violet-empty">
              <div className="violet-empty-orb" data-violet-hero-portrait><VioletPortrait size={62} /></div>
              <div>
                <p className="violet-empty-title">Hi — I’m Violet.</p>
                <p className="violet-empty-sub">
                  Ask me about <strong>{scope.projectTitle}</strong>. I answer from this project, right here.
                </p>
              </div>
              <div className="violet-starters">
                {starters.map(suggestion => (
                  <button
                    key={suggestion.request}
                    type="button"
                    onClick={() => {
                      if (suggestion.prefill) {
                        setInput(suggestion.request);
                        focusComposer();
                      } else {
                        submitText(suggestion.request);
                      }
                    }}
                    className="violet-chip violet-starter"
                  >{suggestion.label}</button>
                ))}
              </div>
            </div>
          )}
          {thread.map(item => {
            if (item.role === 'user') {
              return (
                <div key={item.id} className="violet-question-row">
                  <div className="violet-question"><VioletQuestionText text={item.text || ''} project={project} /></div>
                </div>
              );
            }
            const reviewActive = item.reply?.card?.kind === 'review' && !!item.reply.card.actions?.length;
            return <VioletAnswer key={item.id} reply={item.reply!} active={item.id === lastThreadId || reviewActive}
              run={runAction} send={submitText} edit={edits => editCard(item.id, edits)} />;
          })}
          {pending && (
            <div className={`violet-typing-row${flightActive ? ' is-waiting' : ''}`} aria-hidden="true">
              <VioletPortrait size={24} state="thinking" />
              <div className="violet-bubble violet-bubble--typing">
                <span className="violet-typing-dot" />
                <span className="violet-typing-dot" />
                <span className="violet-typing-dot" />
              </div>
            </div>
          )}
        </div>
        <VioletComposer
          project={project}
          scopeKey={scope.key}
          value={input}
          onChange={handleComposerChange}
          onSubmit={text => { if (!text.startsWith('/')) submitText(text, true); }}
          inputRef={inputRef}
          flying={flightActive}
          disabled={pending}
          actionTemplates={actionTemplates}
          onSelectAction={runTemplate}
        />
      </div>
    </Modal>
    <Modal
      open={showAbout}
      onClose={() => setShowAbout(false)}
      title="About Violet"
      width="max-w-sm"
      flat
      dismissOnBackdrop={false}
      footer={<ModalFooter><ModalFooterButton onClick={() => setShowAbout(false)}>OK</ModalFooterButton></ModalFooter>}
    >
      <div className="flex flex-col">
        <p className="text-sm leading-relaxed text-[color:var(--ui-text-muted)]">
          <strong className="font-semibold text-[color:var(--ui-text)]">Violet is built in, not AI.</strong>{' '}
          She’s Lemon’s deterministic assistant — no language model and no network calls. She answers only from the open project and the app’s Help and wiki content, runs locally on this device, and prepares changes as previews you confirm before anything is applied.
        </p>
      </div>
    </Modal>
    </>
  );
}
