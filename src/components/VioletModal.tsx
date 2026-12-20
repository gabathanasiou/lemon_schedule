import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { inputCls } from '@gabriel/ui-kit';
import Modal, { ModalFooter } from './Modal';
import ModalFooterButton from './ModalFooterButton';
import Button from './Button';
import { useProject } from '../store';
import { hasInFlightEdits } from '../lib/inFlightEdits';
import type { AppPlace, AppTabId } from '../lib/appNav';
import { VioletSession, VIOLET_EXAMPLES, type VioletDeps, type VioletMessage, type VioletReply, type VioletScope } from '../lib/violet';

interface VioletModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: AppTabId;
  onNavigate: (place: AppPlace) => void;
}

interface VioletThreadItem {
  id: string;
  role: 'user' | 'violet';
  text?: string;
  reply?: VioletReply;
}

const VIOLET_HINT = 'No AI · local rules and project data · edits need confirmation';

function replyLabel(kind: VioletReply['kind']): string | null {
  if (kind === 'preview') return 'Preview · nothing changed yet';
  if (kind === 'outcome') return 'Result';
  if (kind === 'clarify') return 'Needs your answer';
  if (kind === 'invalid') return 'Check that request';
  if (kind === 'unavailable') return 'Not available';
  return null;
}

/** Minimal text host for Violet — answers, calculations, previews and choices. */
export default function VioletModal({ open, onClose, activeTab, onNavigate }: VioletModalProps) {
  const { state, dispatch, canEdit, readOnly, projectList, currentProjectId } = useProject();
  const project = state.present;
  const activeVersion = project.versions.find(v => v.id === project.activeVersionId) || project.versions[0];
  const calendar = project.calendarVersions.find(v => v.id === project.activeCalendarVersionId) || project.calendarVersions[0];
  const isShared = !!projectList.find(p => p.id === currentProjectId)?.onlineId;
  const scope: VioletScope = useMemo(() => ({
    key: [project.id, activeVersion?.id || '', calendar?.id || '', activeTab, isShared ? 'shared' : 'local', readOnly ? 'ro' : 'rw', canEdit ? 'edit' : 'view'].join(':'),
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
  }), [project.id, project.title, activeVersion?.id, activeVersion?.name, calendar?.id, calendar?.name, activeTab, isShared, readOnly, canEdit]);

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
      hasInFlightEdits: () => hasInFlightEdits(),
    };
    sessionRef.current = new VioletSession(deps);
  }
  const session = sessionRef.current;

  const [input, setInput] = useState('');
  const [thread, setThread] = useState<VioletThreadItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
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
    // Scope changes invalidate pending questions and previews before any input.
    if (lastScopeKeyRef.current !== scope.key) {
      lastScopeKeyRef.current = scope.key;
      session.resetConversation();
      setThread([]);
    }
    inputRef.current?.focus();
  }, [open, scope.key, session]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [thread]);

  const submitText = useCallback((raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const reply = session.send(text);
    syncThread();
    setInput('');
    if (reply.kind === 'outcome' || reply.kind === 'preview') inputRef.current?.focus();
  }, [session, syncThread]);

  const choose = useCallback((choiceId: string) => {
    session.choose(choiceId);
    syncThread();
    inputRef.current?.focus();
  }, [session, syncThread]);

  const onCloseModal = useCallback(() => {
    session.resetConversation();
    setThread([]);
    onClose();
  }, [onClose, session]);

  const lastThreadId = thread.length > 0 ? thread[thread.length - 1].id : null;

  return (
    <Modal
      open={open}
      onClose={onCloseModal}
      title="Violet — local, no AI"
      width="max-w-xl"
      footer={(
        <ModalFooter>
          <ModalFooterButton onClick={onCloseModal}>Close</ModalFooterButton>
        </ModalFooter>
      )}
    >
      <div className="flex min-h-0 flex-col">
        <div className="border-b border-[color:var(--ui-border)] px-5 py-2 text-xs text-[color:var(--ui-text-muted)]">
          {VIOLET_HINT}
        </div>
        <div
          ref={logRef}
          role="log"
          aria-live="polite"
          aria-label={`Conversation with Violet about ${scope.projectTitle}`}
          className="max-h-[52vh] min-h-[210px] overflow-y-auto px-5 py-4 space-y-3"
        >
          {thread.length === 0 && (
            <div className="space-y-2 text-sm text-[color:var(--ui-text)]">
              <p>Ask about the open project, find an answer in Help, calculate a result, or prepare a change for confirmation.</p>
              <p className="text-xs text-[color:var(--ui-text-muted)]">Try a question below, or type “What can you do?”.</p>
            </div>
          )}
          {thread.map(item => {
            if (item.role === 'user') {
              return (
                <div key={item.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-lg bg-[var(--ui-item-hover-bg)] px-3 py-2 text-sm text-[color:var(--ui-text-strong)] whitespace-pre-wrap break-words">{item.text}</div>
                </div>
              );
            }
            const reply = item.reply!;
            const isLatest = item.id === lastThreadId;
            const label = replyLabel(reply.kind);
            return (
              <div key={item.id} className="space-y-2">
                {label && (
                  <div className={`text-[10px] font-semibold uppercase tracking-wider ${reply.kind === 'preview' ? 'text-[color:var(--ui-text-strong)]' : 'text-[color:var(--ui-text-muted)]'}`}>
                    {label}
                  </div>
                )}
                <div className="text-sm leading-6 text-[color:var(--ui-text)] whitespace-pre-wrap break-words">{reply.text}</div>
                {reply.details && reply.details.length > 0 && (
                  <ul className="space-y-1 border-l-2 border-[color:var(--ui-border)] pl-3 text-xs leading-5 text-[color:var(--ui-text-muted)]">
                    {reply.details.map((line, i) => <li key={i} className="break-words">{line}</li>)}
                  </ul>
                )}
                {reply.source && (
                  <div className="text-[11px] text-[color:var(--ui-text-faint)] break-words">Source: {reply.source}</div>
                )}
                {isLatest && reply.choices && reply.choices.length > 0 && (
                  <div role="group" aria-label="Answers to Violet’s question" className="flex flex-wrap gap-2 pt-0.5">
                    {reply.choices.map(choice => (
                      <Button key={choice.id} type="button" variant="outline" onClick={() => choose(choice.id)}>{choice.label}</Button>
                    ))}
                  </div>
                )}
                {isLatest && reply.examples && reply.examples.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {reply.examples.map(example => (
                      <button
                        key={example}
                        type="button"
                        onClick={() => submitText(example)}
                        className="rounded border border-[color:var(--ui-border)] px-2 py-1 text-left text-[11px] text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)]"
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <form
          className="border-t border-[color:var(--ui-border)] px-5 py-3 space-y-2"
          onSubmit={event => { event.preventDefault(); submitText(input); }}
        >
          <label htmlFor="violet-input" className="text-xs font-medium text-[color:var(--ui-text-strong)]">Ask Violet</label>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              id="violet-input"
              value={input}
              onChange={event => setInput(event.target.value)}
              maxLength={500}
              className={`${inputCls('md')} min-w-0 flex-1`}
              placeholder="Ask the project, Help or a calculation…"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="violet-input-hint"
            />
            <Button type="submit" variant="primary" disabled={!input.trim()}>Send</Button>
          </div>
          <div id="violet-input-hint" className="text-[11px] text-[color:var(--ui-text-faint)]">
            {isShared
              ? 'Shared project: Violet can answer and calculate, but edits are disabled.'
              : readOnly || !canEdit
                ? 'Read-only project: Violet can answer and calculate, but edits are disabled.'
                : 'Preview first; nothing changes until you reply “yes”.'}
          </div>
          {thread.length === 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {VIOLET_EXAMPLES.slice(0, 4).map(example => (
                <button
                  key={example}
                  type="button"
                  onClick={() => submitText(example)}
                  className="rounded border border-[color:var(--ui-border)] px-2 py-1 text-[11px] text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)]"
                >
                  {example}
                </button>
              ))}
            </div>
          )}
        </form>
      </div>
    </Modal>
  );
}
