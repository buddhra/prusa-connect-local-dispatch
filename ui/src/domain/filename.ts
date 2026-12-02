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
  /(?:^|[^A-Za-z0-9])(MK\d+\.\d+)(?![\d.]*\d)/u.exec(name)?.[1];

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
