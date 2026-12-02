// The plan: which printers get one copy each. Nothing here talks to the
// server, so the preview and what is queued come from one function.

import { byName } from './filename';

/** The tag that keeps a printer out of every plan. */
export const EXCLUDE_TAG = 'farm off';

/** What the server holds about the picked file on one printer. */
export type FilePresence = 'present' | 'missing' | 'differs' | 'unknown';

/** Why a printer gets no copy. */
export type Refusal =
  | 'excluded'
  | 'other_type'
  | 'offline'
  | 'blocked'
  | 'no_permission'
  | 'file_missing'
  | 'file_differs'
  | 'file_unknown'
  | 'already_queued'
  | 'queue_full';

/** One printer as the plan sees it. */
export interface Candidate {
  readonly deviceId: string;
  readonly name: string;
  readonly model: string;
  readonly tags: readonly string[];
  readonly connected: boolean;
  /** The printer's own state, such as IDLE or PRINTING. */
  readonly state: string;
  /** True when the printer can take a print now. */
  readonly free: boolean;
  /** True when the bed is marked clear, so an added file starts at once. */
  readonly ready: boolean;
  /** The reasons of the issues with the severity error. */
  readonly errors: readonly string[];
  /** False when the person may not change this printer's queue. */
  readonly mayChange: boolean;
  /** How many files wait or run in the queue. */
  readonly queued: number;
  readonly maxWaiting: number;
  /** The seconds of work ahead: the running print and the waiting files. */
  readonly loadSeconds: number;
  /** True when the queue already holds the picked file. */
  readonly alreadyQueued: boolean;
  readonly file: FilePresence;
}

export interface Refused {
  readonly candidate: Candidate;
  readonly reason: Refusal;
}

export interface Plan {
  /** The printers that get a copy, in rank order. */
  readonly chosen: readonly Candidate[];
  /** Eligible printers the quantity did not reach, in rank order. */
  readonly spare: readonly Candidate[];
  readonly refused: readonly Refused[];
  /** How many copies no eligible printer is left for. */
  readonly shortfall: number;
}

/** The states no print starts from until a person has looked at the printer. */
const BLOCKED_STATES = new Set(['ATTENTION', 'ERROR']);

const sameTag = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** True when a printer's tags keep it out of the farm. */
export const isExcluded = (tags: readonly string[]): boolean =>
  tags.some((tag) => sameTag(tag, EXCLUDE_TAG));

/** The printer types of a fleet, each with how many printers it has. */
export const modelsOf = (
  printers: readonly { readonly model: string }[],
): { model: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const printer of printers) {
    counts.set(printer.model, (counts.get(printer.model) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([model, count]) => ({ model, count }))
    .sort((a, b) => byName(a.model, b.model));
};

/** Every tag the printers of one type carry, without the excluding one. */
export const tagsOf = (
  printers: readonly {
    readonly model: string;
    readonly tags: readonly string[];
  }[],
  model: string,
): string[] => {
  const found = new Set<string>();
  for (const printer of printers) {
    if (printer.model === model) {
      for (const tag of printer.tags) {
        if (!sameTag(tag, EXCLUDE_TAG)) {
          found.add(tag);
        }
      }
    }
  }

  return [...found].sort(byName);
};

/** Why this printer gets no copy, or undefined when it may get one. */
export const refusalOf = (
  candidate: Candidate,
  model: string,
): Refusal | undefined => {
  if (isExcluded(candidate.tags)) {
    return 'excluded';
  }

  if (!candidate.connected) {
    return 'offline';
  }

  // The file is looked for on every printer, so a printer of another type
  // reads as missing the file, which is the plain truth. A printer of
  // another type that does hold the path is still refused.
  if (candidate.file === 'missing') {
    return 'file_missing';
  }

  if (candidate.model.toLowerCase() !== model.toLowerCase()) {
    return 'other_type';
  }

  if (candidate.file === 'differs') {
    return 'file_differs';
  }

  if (candidate.file === 'unknown') {
    return 'file_unknown';
  }

  if (candidate.errors.length > 0 || BLOCKED_STATES.has(candidate.state)) {
    return 'blocked';
  }

  if (!candidate.mayChange) {
    return 'no_permission';
  }

  if (candidate.alreadyQueued) {
    return 'already_queued';
  }

  if (candidate.queued >= candidate.maxWaiting) {
    return 'queue_full';
  }

  return undefined;
};

const idle = (candidate: Candidate): boolean =>
  candidate.free && candidate.queued === 0;

/** Idle printers first, then the least work ahead, then the name. */
export const byRank = (a: Candidate, b: Candidate): number =>
  Number(idle(b)) - Number(idle(a)) ||
  a.loadSeconds - b.loadSeconds ||
  a.queued - b.queued ||
  byName(a.name, b.name);

/**
 * One copy on each of the `quantity` best printers of `model`. A printer
 * named in `skip` is left out without a reason: it already has its copy.
 */
export const makePlan = (
  candidates: readonly Candidate[],
  model: string,
  quantity: number,
  skip: readonly string[] = [],
): Plan => {
  const eligible: Candidate[] = [];
  const refused: Refused[] = [];

  for (const candidate of candidates) {
    if (skip.includes(candidate.deviceId)) {
      continue;
    }

    const reason = refusalOf(candidate, model);
    if (reason === undefined) {
      eligible.push(candidate);
    } else {
      refused.push({ candidate, reason });
    }
  }

  eligible.sort(byRank);
  refused.sort((a, b) => byName(a.candidate.name, b.candidate.name));

  const wanted = Math.max(0, Math.floor(quantity));

  return {
    chosen: eligible.slice(0, wanted),
    spare: eligible.slice(wanted),
    refused,
    shortfall: Math.max(0, wanted - eligible.length),
  };
};
