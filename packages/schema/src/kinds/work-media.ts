// What a work is (#10, item 1), as a list alone: Studio's fields offer it as a
// field's suggestions, which needn't load zod and the records' schemas with
// it. records.ts's WorkMediumSchema checks a work's medium against it.

/** What a work is. A content extension may add its own, as `<namespace>/<name>`. */
export const WORK_MEDIA = [
  'interface',
  'system',
  'software',
  'photography',
  'image-series',
  'writing',
  'research',
  'music',
  'audio-video',
  'object',
] as const;
export type CoreWorkMedium = (typeof WORK_MEDIA)[number];
export type WorkMedium = CoreWorkMedium | `${string}/${string}`;
