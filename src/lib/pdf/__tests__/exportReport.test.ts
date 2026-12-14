import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReportBlock, ReportDesign } from '../../../types';
import { assertPdfEngineSupported, UnsupportedReportContentError } from '../exportReport';

vi.mock('../serialize', () => ({
  serializeReportHtmlForExport: vi.fn(async () => '<!doctype html>'),
}));

const design = (...blocks: ReportBlock[]): ReportDesign => ({ blocks } as ReportDesign);

describe('assertPdfEngineSupported', () => {
  it('allows text, tables, ribbons and embedded data-URI images', () => {
    expect(() => assertPdfEngineSupported(design(
      { id: 't', type: 'text', text: 'Hello' },
      { id: 'img', type: 'image', imageDataUrl: 'data:image/png;base64,AAAA' },
    ))).not.toThrow();
  });

  it('rejects live maps', () => {
    expect(() => assertPdfEngineSupported(design({ id: 'm', type: 'map' })))
      .toThrow(UnsupportedReportContentError);
  });

  it('rejects images without an embedded supported data URL', () => {
    expect(() => assertPdfEngineSupported(design({ id: 'i', type: 'image', imageDataUrl: 'https://example.com/a.png' })))
      .toThrow(/image format/);
  });

  it('checks nested repeat children', () => {
    expect(() => assertPdfEngineSupported(design({
      id: 'r', type: 'repeat', children: [{ id: 'm', type: 'map' }],
    }))).toThrow(UnsupportedReportContentError);
  });

  it('checks columns cols[].blocks nested map and unsupported image rejection', () => {
    const columns = (...blocks: ReportBlock[]): ReportBlock => ({
      id: 'cols', type: 'columns', cols: [{ id: 'c1', width: 100, blocks }],
    });
    expect(() => assertPdfEngineSupported(design(columns({ id: 'm', type: 'map' }))))
      .toThrow(UnsupportedReportContentError);
    expect(() => assertPdfEngineSupported(design(
      columns({ id: 'i', type: 'image', imageDataUrl: 'data:image/webp;base64,AAAA' }),
    ))).toThrow(/image format/);
  });

  it('checks table titleBlock map and unsupported image rejection', () => {
    expect(() => assertPdfEngineSupported(design({
      id: 't', type: 'table', titleBlock: { id: 'm', type: 'map' },
    }))).toThrow(UnsupportedReportContentError);
    expect(() => assertPdfEngineSupported(design({
      id: 't', type: 'table', titleBlock: { id: 'i', type: 'image', imageDataUrl: 'data:image/webp;base64,AAAA' },
    }))).toThrow(/image format/);
  });
});

const workerState = {
  instances: [] as FakeWorker[],
  postError: null as Error | null,
  waiters: [] as Array<() => void>,
};

function notifyWorkerWaiters(): void {
  for (const waiter of workerState.waiters.splice(0)) waiter();
}

function waitForWorker(index: number): Promise<FakeWorker> {
  const existing = workerState.instances[index];
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const attempt = () => {
      const worker = workerState.instances[index];
      if (worker) resolve(worker);
      else workerState.waiters.push(attempt);
    };
    workerState.waiters.push(attempt);
  });
}

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: unknown[] = [];
  terminated = false;
  private postWaiters: Array<() => void> = [];

  constructor(..._args: unknown[]) {
    workerState.instances.push(this);
    notifyWorkerWaiters();
  }

  postMessage(message: unknown): void {
    if (workerState.postError) throw workerState.postError;
    this.posted.push(message);
    for (const waiter of this.postWaiters.splice(0)) waiter();
  }

  waitForPost(count: number): Promise<void> {
    if (this.posted.length >= count) return Promise.resolve();
    return new Promise((resolve) => {
      const attempt = () => {
        if (this.posted.length >= count) resolve();
        else this.postWaiters.push(attempt);
      };
      this.postWaiters.push(attempt);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

async function loadExportReport(): Promise<typeof import('../exportReport')> {
  vi.resetModules();
  return import('../exportReport');
}

function exportRoot(): HTMLElement {
  const page = { textContent: 'Hello', innerText: 'Hello' };
  return {
    querySelectorAll: (selector: string) => (selector === '.report-page' ? [page] : []),
  } as unknown as HTMLElement;
}

describe('renderReportPdf worker boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    workerState.instances = [];
    workerState.postError = null;
    workerState.waiters = [];
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('document', {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('rejects a concurrent render without disturbing the active job and releases afterwards', async () => {
    const { renderReportPdf } = await loadExportReport();
    const root = exportRoot();
    const reportDesign = design();

    const first = renderReportPdf(root, reportDesign);
    const worker = await waitForWorker(0);
    await worker.waitForPost(1);
    expect(workerState.instances).toHaveLength(1);
    expect(worker.posted).toHaveLength(1);

    await expect(renderReportPdf(root, reportDesign)).rejects.toThrow(/already in progress/);
    expect(worker.posted).toHaveLength(1);

    worker.emit({ type: 'done', bytes: new Uint8Array([1, 2, 3]).buffer });
    await expect(first).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    const next = renderReportPdf(root, reportDesign);
    await worker.waitForPost(2);
    expect(worker.posted).toHaveLength(2);
    worker.emit({ type: 'done', bytes: new Uint8Array([4]).buffer });
    await expect(next).resolves.toEqual(new Uint8Array([4]));
  });

  it('cleans up on timeout and ignores late events from the old worker', async () => {
    const { renderReportPdf } = await loadExportReport();
    const root = exportRoot();
    const reportDesign = design();

    const first = renderReportPdf(root, reportDesign);
    const oldWorker = await waitForWorker(0);
    await oldWorker.waitForPost(1);
    const staleMessage = oldWorker.onmessage!;
    const staleError = oldWorker.onerror!;

    const firstOutcome = expect(first).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(60_000);
    await firstOutcome;

    expect(oldWorker.terminated).toBe(true);
    expect(oldWorker.onmessage).toBeNull();
    expect(oldWorker.onerror).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    const second = renderReportPdf(root, reportDesign);
    const freshWorker = await waitForWorker(1);
    await freshWorker.waitForPost(1);
    expect(workerState.instances).toHaveLength(2);

    staleMessage({ data: { type: 'error', message: 'late error' } } as MessageEvent);
    staleError({ message: 'late worker failure' } as ErrorEvent);
    staleMessage({ data: { type: 'done', bytes: new Uint8Array([7]).buffer } } as MessageEvent);
    expect(freshWorker.terminated).toBe(false);
    expect(workerState.instances).toHaveLength(2);

    freshWorker.emit({ type: 'done', bytes: new Uint8Array([8]).buffer });
    await expect(second).resolves.toEqual(new Uint8Array([8]));
  });

  it('clears handlers and timer when postMessage throws synchronously, then allows retry', async () => {
    const { renderReportPdf } = await loadExportReport();
    const root = exportRoot();
    const reportDesign = design();
    workerState.postError = new Error('post failed');

    await expect(renderReportPdf(root, reportDesign)).rejects.toThrow('post failed');
    const failedWorker = workerState.instances[0];
    expect(failedWorker.terminated).toBe(true);
    expect(failedWorker.onmessage).toBeNull();
    expect(failedWorker.onerror).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    workerState.postError = null;
    const retry = renderReportPdf(root, reportDesign);
    const freshWorker = await waitForWorker(1);
    await freshWorker.waitForPost(1);
    expect(workerState.instances).toHaveLength(2);
    freshWorker.emit({ type: 'done', bytes: new Uint8Array([5]).buffer });
    await expect(retry).resolves.toEqual(new Uint8Array([5]));
  });
});
