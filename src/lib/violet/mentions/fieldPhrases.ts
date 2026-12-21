/** Approved mention `.` field completions and their plain-read phrases
 * (RM-518/522). One map shared by the composer and the read parser. */

const FIELD_PHRASES: Record<string, string> = {
  // Scenes
  'scene:location': 'location',
  'scene:set': 'set',
  'scene:pageCount': 'pages',
  'scene:cast': 'cast',
  'scene:props': 'props',
  'scene:description': 'description',
  'scene:day': 'day',
  'scene:date': 'date',
  'scene:callTime': 'call',
  'scene:intExt': 'int/ext',
  'scene:dayNight': 'day/night',
  // Days
  'day:dayCallTime': 'call',
  'day:callTime': 'call',
  'day:dayEnd': 'wrap',
  'day:dayTotalPages': 'pages',
  'day:daySceneCount': 'scenes',
  'day:location': 'location',
  'day:dayWarnings': 'warnings',
  'day:conflicts': 'conflicts',
  'day:shootTime': 'hours',
  'day:hours': 'hours',
  'day:dateLabel': 'date',
  'day:dayDate': 'date',
  // Cast records
  'cast:castPerformer': 'performer',
  'cast:sceneCount': 'scenes',
  'cast:scenes': 'scenes',
  // Elements
  'prop:sceneCount': 'scenes',
  'set:sceneCount': 'scenes',
  'element:sceneCount': 'scenes',
  'prop:attachedScenes': 'scenes',
  'set:attachedScenes': 'scenes',
  'element:attachedScenes': 'scenes',
};

export type MentionTokenNamespace = 'day' | 'scene' | 'cast' | 'prop' | 'set' | 'element';

/** Plain-language attribute phrase for a bound subject token + field key. */
export function fieldPhraseForToken(namespace: string, key: string): string | null {
  return FIELD_PHRASES[`${namespace.toLowerCase()}:${key}`] || null;
}

/** Field key approved for `.` completion on a mention subject kind. */
export function approvedFieldKey(kind: string, category: string | undefined, fieldKey: string): string | null {
  const ns = kind === 'day' ? 'day'
    : kind === 'scene' ? 'scene'
      : kind === 'cast' ? 'cast'
        : kind === 'element' ? (category === 'props' ? 'prop' : category === 'set' ? 'set' : category === 'cast' ? 'cast' : 'element')
          : null;
  if (!ns) return null;
  return FIELD_PHRASES[`${ns}:${fieldKey}`] ? fieldKey : null;
}

/** Attribute keys offered after `.` for a bound subject (ordered, unique). */
export function approvedFieldKeysForKind(kind: string, category?: string): string[] {
  const ns = kind === 'day' ? 'day'
    : kind === 'scene' ? 'scene'
      : kind === 'cast' ? 'cast'
        : kind === 'element' ? (category === 'props' ? 'prop' : category === 'set' ? 'set' : category === 'cast' ? 'cast' : 'element')
          : null;
  if (!ns) return [];
  const prefix = `${ns}:`;
  return [...new Set(Object.keys(FIELD_PHRASES).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)))];
}

export function mentionTokenNamespace(kind: string, category?: string): MentionTokenNamespace | null {
  if (kind === 'day') return 'day';
  if (kind === 'scene') return 'scene';
  if (kind === 'cast') return 'cast';
  if (kind === 'element') {
    if (category === 'props') return 'prop';
    if (category === 'set') return 'set';
    if (category === 'cast') return 'cast';
    return 'element';
  }
  return null;
}
