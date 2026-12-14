/**
 * Serialized online whole-blob save queue (roadmap 383 follow-up).
 *
 * A shared project without a room has ONE save slot per client. Overlapping
 * `saveOnlineProject` calls from the same client used to race: the second
 * request started at the same expected revision, saw the first request's own
 * server revision, and surfaced a self-conflict. This queue guarantees:
 *  - at most ONE save step runs at a time;
 *  - requests arriving while a step is in flight coalesce into ONE follow-up
 *    step that runs AFTER the current step completes (so it reads the fresh
 *    revision and latest local snapshot);
 *  - a successful step OR a stale step (epoch/project changed while the save
 *    was in flight) continues into the queued follow-up; conflict / permission
 *    / transient / offline / terminal skipped outcomes stop the loop. A stale
 *    step is non-terminal so a follow-up queued for the NEW project/epoch is
 *    never dropped with the old request.
 *
 * Pure and timer-free so the overlap/coalescing behavior is unit-testable.
 */
export type OnlineSaveTrigger = 'auto' | 'retry' | 'manual';
export type OnlineSaveOutcome = 'saved' | 'conflict' | 'permission' | 'transient' | 'offline' | 'skipped' | 'stale';
export type OnlineSaveStep = (trigger: OnlineSaveTrigger) => Promise<OnlineSaveOutcome>;

function mergeTrigger(a: OnlineSaveTrigger | null, b: OnlineSaveTrigger): OnlineSaveTrigger {
  if (!a) return b;
  if (a === 'manual' || b === 'manual') return 'manual';
  if (a === 'retry' || b === 'retry') return 'retry';
  return 'auto';
}

interface Waiter {
  resolve: (outcome: OnlineSaveOutcome) => void;
  reject: (err: unknown) => void;
}

export class OnlineSaveQueue {
  private running: Promise<OnlineSaveOutcome> | null = null;
  private pending = false;
  private pendingTrigger: OnlineSaveTrigger | null = null;
  private waiters: Waiter[] = [];

  constructor(private readonly runStep: OnlineSaveStep) {}

  /** True while a save step is executing. */
  get busy(): boolean {
    return this.running !== null;
  }

  /** True while a coalesced follow-up step is queued behind the current one. */
  get queued(): boolean {
    return this.pending;
  }

  /** Request a save pass. An idle queue starts immediately; a busy queue
   *  coalesces the request into ONE follow-up pass after the current step.
   *  The promise resolves with the outcome of the last pass that covered it. */
  request(trigger: OnlineSaveTrigger): Promise<OnlineSaveOutcome> {
    if (this.running) {
      this.pending = true;
      this.pendingTrigger = mergeTrigger(this.pendingTrigger, trigger);
      return new Promise<OnlineSaveOutcome>((resolve, reject) => {
        this.waiters.push({ resolve, reject });
      });
    }
    return this.start(trigger);
  }

  private start(trigger: OnlineSaveTrigger): Promise<OnlineSaveOutcome> {
    const run = (async (): Promise<OnlineSaveOutcome> => {
      let currentTrigger = trigger;
      let outcome: OnlineSaveOutcome = 'skipped';
      try {
        while (true) {
          this.pending = false;
          this.pendingTrigger = null;
          outcome = await this.runStep(currentTrigger);
          // A stale outcome means the step belonged to an older epoch/project;
          // a follow-up queued meanwhile must still run against the new state.
          if ((outcome === 'saved' || outcome === 'stale') && this.pending) {
            currentTrigger = this.pendingTrigger ?? currentTrigger;
            continue;
          }
          break;
        }
        const waiters = this.waiters;
        this.waiters = [];
        for (const waiter of waiters) waiter.resolve(outcome);
        return outcome;
      } catch (err) {
        this.pending = false;
        this.pendingTrigger = null;
        const waiters = this.waiters;
        this.waiters = [];
        for (const waiter of waiters) waiter.reject(err);
        throw err;
      } finally {
        this.running = null;
        this.pending = false;
        this.pendingTrigger = null;
      }
    })();
    this.running = run;
    return run;
  }
}
