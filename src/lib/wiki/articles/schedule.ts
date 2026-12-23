import type { WikiArticle } from '../types';

/** Schedule area — owned by the Schedule wiki worker. */
export const SCHEDULE_WIKI: WikiArticle[] = [
  {
    id: 'schedule-scene-to-day',
    area: 'schedule',
    title: 'How do I schedule a scene to a day?',
    aliases: ['add scene to day', 'schedule scene', 'boneyard to day'],
    answer: 'Drag a strip onto a day, or select Boneyard rows and type that day’s number',
    steps: [
      'Drag a scene strip from the Boneyard onto the day you want',
      'Or select Boneyard rows and type the day number (1 = Day 1), then press Enter',
      'Drop or paste anywhere on the stripboard to reorder or move between days',
    ],
    gotchas: ['Digit scheduling only works on selected Boneyard rows; out-of-range numbers are ignored'],
    terms: ['Boneyard', 'Ribbon', 'Day break'],
    destination: { tab: 'schedule' },
    sources: ['docs/SCHEDULING-STRIPBOARD-DAYBREAKS.md'],
  },
];
