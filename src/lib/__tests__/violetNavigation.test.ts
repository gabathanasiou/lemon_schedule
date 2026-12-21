import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { interpretViolet } from '../violet/interpret';
import { createBlankScene } from '../sceneFactory';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — next and previous navigation commands (RM-525)', () => {
  it('parses explicit stepping commands without colliding with date phrases', () => {
    expect(interpretViolet('next')).toMatchObject({ intent: 'paging.next', slots: {} });
    expect(interpretViolet('next page')).toMatchObject({ intent: 'paging.next', slots: { target: 'page' } });
    expect(interpretViolet('next day')).toMatchObject({ intent: 'paging.next', slots: { target: 'day' } });
    expect(interpretViolet('previous scene')).toMatchObject({ intent: 'paging.previous', slots: { target: 'scene' } });
    expect(interpretViolet('prev items')).toMatchObject({ intent: 'paging.previous', slots: { target: 'items' } });
    expect(interpretViolet('back a page')).toMatchObject({ intent: 'paging.previous', slots: { target: 'page' } });
    expect(interpretViolet('more')).toMatchObject({ intent: 'paging.next' });
    expect(interpretViolet('next Monday').intent).not.toBe('paging.next');
    expect(interpretViolet('previous Monday').intent).not.toBe('paging.previous');
  });

  it('steps shoot days and preserves the day-scoped question', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Day 1').text).toContain('Day 1');
    const next = h.session.send('next');
    expect(next.kind).toBe('answer');
    expect(next.text).toContain('Day 2');
    expect(next.text).toContain('December 22, 2026');
    const prev = h.session.send('previous');
    expect(prev.kind).toBe('answer');
    expect(prev.text).toContain('Day 1');
    const boundary = h.session.send('previous');
    expect(boundary.kind).toBe('unavailable');
    expect(boundary.text).toContain('first shoot day');

    const calls = createCorpusHarness(makeCorpusProject());
    expect(calls.session.send('Day 2 call').text).toContain('7:30 AM');
    const nextCall = calls.session.send('next');
    expect(nextCall.kind).toBe('answer');
    expect(nextCall.text).toContain('Day 3');
    expect(nextCall.text).toContain('starts at');
    const backCall = calls.session.send('previous day');
    expect(backCall.kind).toBe('answer');
    expect(backCall.text).toContain('Day 2');
    expect(backCall.text).toContain('7:30 AM');

    const props = createCorpusHarness(makeCorpusProject());
    expect(props.session.send('which props are on Day 1?').text).toContain('GUN');
    const nextProps = props.session.send('next day');
    expect(nextProps.kind).toBe('answer');
    expect(nextProps.text).toContain('Day 2');
    expect(nextProps.text).toContain('No props');

    const last = createCorpusHarness(makeCorpusProject());
    expect(last.session.send('Day 3').kind).toBe('answer');
    const end = last.session.send('next');
    expect(end.kind).toBe('unavailable');
    expect(end.text).toContain('last shoot day');
    expect(h.dispatchCount + calls.dispatchCount + props.dispatchCount + last.dispatchCount).toBe(0);
  });

  it('pages collection results with next/previous/more and reports boundaries', () => {
    const project = makeCorpusProject();
    project.scenes = Array.from({ length: 10 }, (_, i) => createBlankScene({
      id: `p${i + 1}`,
      sceneNumber: String(i + 1),
      location: '',
      description: `Scene ${i + 1}`,
    }));
    const h = createCorpusHarness(project);
    const first = h.session.send('Which scenes have no location?');
    expect(first.kind).toBe('answer');
    expect(first.card?.kind).toBe('collection');
    if (first.card?.kind !== 'collection') return;
    expect(first.card.table.rows).toHaveLength(8);
    expect(first.card.table.next).toBeTruthy();

    const second = h.session.send('next');
    expect(second.kind).toBe('answer');
    expect(second.card?.kind).toBe('collection');
    if (second.card?.kind !== 'collection') return;
    expect(second.card.table.offset).toBe(8);
    expect(second.card.table.rows).toHaveLength(2);
    expect(second.card.table.next).toBeUndefined();
    const lastPage = h.session.send('next');
    expect(lastPage.kind).toBe('unavailable');
    expect(lastPage.text).toContain('last page');

    const back = h.session.send('previous page');
    expect(back.kind).toBe('answer');
    expect(back.card?.kind).toBe('collection');
    if (back.card?.kind === 'collection') expect(back.card.table.offset).toBe(0);

    const more = h.session.send('more');
    expect(more.kind).toBe('answer');
    expect(more.card?.kind).toBe('collection');
    if (more.card?.kind === 'collection') expect(more.card.table.offset).toBe(8);

    const firstPage = h.session.send('previous');
    expect(firstPage.kind).toBe('answer');
    if (firstPage.card?.kind === 'collection') expect(firstPage.card.table.offset).toBe(0);
    const boundary = h.session.send('previous page');
    expect(boundary.kind).toBe('unavailable');
    expect(boundary.text).toContain('first page');
    expect(h.dispatchCount).toBe(0);
  });

  it('steps scenes and cast members from the last record question', () => {
    const scenes = createCorpusHarness(makeCorpusProject());
    expect(scenes.session.send('scene 1').text).toContain('Scene 1');
    const nextScene = scenes.session.send('next');
    expect(nextScene.kind).toBe('answer');
    expect(nextScene.text).toContain('Scene 2');
    const prevScene = scenes.session.send('previous');
    expect(prevScene.kind).toBe('answer');
    expect(prevScene.text).toContain('Scene 1');
    const sceneStart = scenes.session.send('previous scene');
    expect(sceneStart.kind).toBe('unavailable');
    expect(sceneStart.text).toContain('first scene');

    expect(scenes.session.send('scene 2 location').text).toContain('STAGE B');
    const nextLocation = scenes.session.send('next scene');
    expect(nextLocation.kind).toBe('answer');
    expect(nextLocation.text).toContain('Scene 3');
    expect(nextLocation.text).toContain('STAGE C');

    const cast = createCorpusHarness(makeCorpusProject());
    expect(cast.session.send('cast 1').text).toContain('MARA');
    const nextCast = cast.session.send('next');
    expect(nextCast.kind).toBe('answer');
    expect(nextCast.text).toContain('GEORGE');
    const prevCast = cast.session.send('previous');
    expect(prevCast.kind).toBe('answer');
    expect(prevCast.text).toContain('MARA');
    const castStart = cast.session.send('previous cast');
    expect(castStart.kind).toBe('unavailable');
    expect(castStart.text).toContain('first cast member');
    expect(scenes.dispatchCount + cast.dispatchCount).toBe(0);
  });

  it('keeps an armed preview while navigating and never dispatches reads', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
    const nav = h.session.send('next page');
    expect(nav.kind).not.toBe('preview');
    expect(nav.text).toContain('preview is still waiting');
    expect(h.dispatchCount).toBe(0);
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);
  });
});
