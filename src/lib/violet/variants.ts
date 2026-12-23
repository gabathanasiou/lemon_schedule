/**
 * Deterministic phrasing variants for Violet's default replies (RM-542).
 * The session rotates through each list so repeated greetings / thanks /
 * cancellations feel natural without random output in tests.
 */
export const VIOLET_VARIANTS: Record<string, string[]> = {
  greeting: [
    'Hi — I’m Violet, Lemon’s schedule assistant. Ask about a day, scene, cast, crew, schedule or budget, or ask for a guarded edit preview.',
    'Hello! I’m Violet. I can check the schedule, cast, crew and budget — what would you like to know?',
    'Hey — Violet here. Ask me about the open project, or say “What can you do?” for the full list.',
  ],
  thanks: [
    'You’re welcome. Ask whenever you need another check or draft.',
    'Anytime — happy to help. Ask when you need another check.',
    'No problem. I’m here whenever you want to check something else.',
    'Glad to help. Ask whenever you need another answer or draft.',
  ],
  identity: [
    'I’m Violet, Lemon’s deterministic schedule assistant — not an AI model. I read the open project, prepare drafts and guarded previews, and never change data without confirmation.',
    'No — I’m not an AI model. I’m Violet, a built-in deterministic assistant that runs locally in Lemon Schedule, reads the project and prepares guarded previews you confirm.',
    'I’m Violet, Lemon’s built-in assistant — deterministic, not AI. Everything runs on this device against the open project, and nothing changes without your OK.',
  ],
  frustration: [
    'I hear you — let’s reset. Tell me the day, scene, cast member or budget line you want to check, and I’ll show my source. Nothing was changed.',
    'Okay — fresh start. Name a day, scene, cast member or budget line and I’ll show the answer and where it came from. Nothing was changed.',
    'Understood — let’s try that again. Ask about a specific day, scene, cast member or budget line; I’ll show my work. Nothing was changed.',
  ],
  cancelled: [
    'Cancelled. Nothing changed.',
    'Cancelled — nothing was changed.',
    'Okay, cancelled. Nothing changed.',
  ],
  dismissed: [
    'Okay — nothing was changed.',
    'Got it — nothing was changed.',
    'No problem — nothing was changed.',
  ],
  waitingConfirm: [
    'Nothing is waiting for confirmation.',
    'There’s nothing to confirm right now.',
    'No pending change to confirm.',
  ],
  waitingCancel: [
    'Nothing to cancel.',
    'There’s nothing waiting to cancel.',
    'Nothing pending to cancel.',
  ],
  waitingHesitate: [
    'Take your time. Nothing is waiting for confirmation.',
    'No rush — there’s nothing waiting on confirmation.',
    'All clear — nothing needs confirming right now.',
  ],
  noMatch: [
    'I didn’t catch that. Try one of these questions.',
    'Not sure I follow — here are a few things I can answer.',
    'I couldn’t match that request. Try one of these:',
  ],
  outOfScope: [
    'I can’t help with that outside the open project. Ask about a day, scene, cast, crew, schedule or budget.',
    'That’s outside the open project — I can help with the schedule, cast, crew, days or budget.',
    'That one’s outside Lemon. Try asking about the open project: days, scenes, cast, crew, schedule or budget.',
  ],
  conditionalChange: [
    'I can’t prepare conditional, quoted or compound changes. Nothing was changed.',
    'That request mixes conditions or quotes, so I can’t prepare it. Nothing was changed.',
    'I can only preview one straightforward change at a time. Nothing was changed.',
  ],
  unknown: [
    'I don’t know “{q}” in Lemon Help. Ask about a day, scene, cast, crew, schedule or budget.',
    'I couldn’t find “{q}” in Lemon Help — try rephrasing, or ask about a day, scene, cast, crew, schedule or budget.',
    '“{q}” isn’t in Lemon Help yet. Ask about a day, scene, cast, crew, schedule or budget.',
  ],
  rephrase: [
    'Okay — try asking another way, or ask about a day, scene, cast, crew, schedule or budget.',
    'Sure — rephrase it however you like, or ask about a day, scene, cast, crew, schedule or budget.',
    'No problem — say it another way, or ask about a day, scene, cast, crew, schedule or budget.',
  ],
};
