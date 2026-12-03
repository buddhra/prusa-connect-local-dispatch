// What a production file name says about the file. EveryAmp names carry the
// file's version, such as `MK3.2`, and the slicer's print time, such as
// `_1h25m`. Neither is required: a name without them reads as unknown.

/** The print time a name ends with, in seconds, or undefined when it has none. */
export const secondsInName = (name: string): number | undefined => {
  const found = /_(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?=[_.]|$)/gu;
  let last: number | undefined;

  for (const match of name.matchAll(found)) {
    const [, days, hours, minutes] = match;
    if (days === undefined && hours === undefined && minutes === undefined) {
      continue;
    }

    last =
      Number(days ?? 0) * 86_400 +
      Number(hours ?? 0) * 3600 +
      Number(minutes ?? 0) * 60;
  }

  return last;
};

/** The version a name carries, such as `MK3.2`, or undefined when it has none. */
export const versionInName = (name: string): string | undefined =>
  VERSION.exec(name)?.[1];

/**
 * The filament a name carries: the part the slicer writes after the layer
 * height, such as `PETG` in `_0.2mm_PETG_MK4S`. Undefined when it has none.
 */
export const filamentInName = (name: string): string | undefined =>
  FILAMENT.exec(name)?.[1];

const FILAMENT = /_\d+(?:\.\d+)?mm_([A-Za-z][A-Za-z0-9+-]*)(?=[_.]|$)/u;
const VERSION = /(?:^|[^A-Za-z0-9])(MK\d+\.\d+)(?![\d.]*\d)/u;
/** The first part the slicer writes: the nozzle, such as `_0.4n`, or the layer, such as `_0.2mm`. */
const SLICER = /_\d+(?:\.\d+)?(?:n|mm)(?=[_.]|$)/u;
const TIME = /_(?:\d+d)?(?:\d+h)?(?:\d+m)?(?=[_.]|$)/gu;

/**
 * The part of a name a person calls the file by: what comes before the
 * version, or before what the slicer wrote when the name has no version.
 * `2x Gold RKAntlers MK4.9_0.4n_0.2mm_PETG_MK4S_4h7m.bgcode` is
 * `2x Gold RKAntlers`. A name with none of these is given without its ending.
 */
export const titleInName = (name: string): string => {
  const stem = name.replace(/\.(?:bgcode|gcode|gco|g)$/iu, '');
  const cuts: number[] = [];

  const version = VERSION.exec(stem);
  if (version?.[1] !== undefined) {
    cuts.push(version.index + version[0].length - version[1].length);
  }

  const slicer = SLICER.exec(stem);
  if (slicer !== null) {
    cuts.push(slicer.index);
  }

  for (const match of stem.matchAll(TIME)) {
    if (match[0].length > 1) {
      cuts.push(match.index);
    }
  }

  const title = stem
    .slice(0, Math.min(stem.length, ...cuts))
    .replace(/[\s_-]+$/u, '');

  return title === '' ? stem : title;
};

/** A duration as a person reads it: `1h 25m`, `40m`, `2d 3h`. */
export const durationText = (seconds: number): string => {
  const minutes = Math.max(0, Math.round(seconds / 60));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;

  if (days > 0) {
    return `${String(days)}d ${String(hours)}h`;
  }

  if (hours > 0) {
    return `${String(hours)}h ${String(rest)}m`;
  }

  return `${String(rest)}m`;
};

/** Orders names the way a person does, so `XL2` comes before `XL10`. */
export const byName = (a: string, b: string): number =>
  a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
