// The plan: which printers get one copy each. Nothing here talks to the
// server, so the preview and what is queued come from one function.

import { byName } from './filename';
import {
  isRackTag,
  type Layout,
  NO_LAYOUT,
  type Place,
  placeOf,
  rackTurn,
  shelfOf,
  sideOf,
} from './rack';
import { otherFilament } from './material';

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
  | 'has_waiting'
  | 'other_filament'
  | 'not_ready';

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
  /** The filament loaded in the printer's tools. Empty when it reports none. */
  readonly materials: readonly string[];
  /** The filament the file's name asks for, when it names one. */
  readonly wanted: string | undefined;
  /** False when the person may not change this printer's queue. */
  readonly mayChange: boolean;
  /** How many files wait or run in the printer's Print queue. */
  readonly queued: number;
  /**
   * True when the printer holds a file that has not started: one waits in its
   * Print queue, or the shared queue reserved it for a copy.
   */
  readonly hasWaiting: boolean;
  /** The seconds of work ahead: the running print and the waiting files. */
  readonly loadSeconds: number;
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
        // The rack tag says where a printer stands. It is not one to pick by.
        if (!sameTag(tag, EXCLUDE_TAG) && !isRackTag(tag)) {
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

  if (candidate.errors.length > 0 || BLOCKED_STATES.has(candidate.state)) {
    return 'blocked';
  }

  if (!candidate.mayChange) {
    return 'no_permission';
  }

  // A printer takes one copy at a time. Everything else waits in the shared
  // queue, where its order and its quantity can still change.
  if (candidate.hasWaiting) {
    return 'has_waiting';
  }

  // A printer known to hold another filament would print the wrong one.
  if (otherFilament(candidate.wanted, candidate.materials)) {
    return 'other_filament';
  }

  // A print is sent only where it starts at once: the bed is marked clear,
  // the printer is free and nothing is in its queue. Until then the copy
  // stays in the shared queue, for whichever printer is ready first.
  if (!startsNow(candidate)) {
    return 'not_ready';
  }

  if (candidate.file === 'unknown') {
    return 'file_unknown';
  }

  return undefined;
};

const idle = (candidate: Candidate): boolean =>
  candidate.free && candidate.queued === 0;

/** True when a file added to this printer's queue starts at once. */
export const startsNow = (candidate: {
  readonly ready: boolean;
  readonly free: boolean;
  readonly queued: number;
}): boolean => candidate.ready && candidate.free && candidate.queued === 0;

/** Idle printers first, then the least work ahead, then the name. */
export const byRank = (a: Candidate, b: Candidate): number =>
  Number(idle(b)) - Number(idle(a)) ||
  a.loadSeconds - b.loadSeconds ||
  a.queued - b.queued ||
  byName(a.name, b.name);

/** What decides which rack's printers are taken first. */
export interface RackChoice {
  /** How the operator laid the racks out. */
  readonly layout: Layout;
  /** Where the job being planned already has copies. */
  readonly held: readonly Place[];
  /** Where other jobs have copies on printers now. */
  readonly others?: readonly Place[];
}

const NO_RACKS: RackChoice = { layout: NO_LAYOUT, held: [] };

const tally = (keys: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return counts;
};

/**
 * Printers that stand together are taken together, so their prints are
 * harvested in one visit. The plan stays as near as it can to where the job
 * already is: the same shelf first, then the same rack, then the same side
 * of the room. A job that is nowhere yet starts on a side no other job is
 * on, and of two such sides on the one whose first rack with a printer to
 * give is earliest in its order. So on an empty farm one job starts at the
 * head of one side and the next at the head of the other. On a side the racks go in the operator's order, and in a rack the
 * fuller shelf goes first. A printer with no rack comes last.
 */
const byRack = (
  eligible: readonly Candidate[],
  racks: RackChoice,
): ((a: Candidate, b: Candidate) => number) => {
  const { layout, held } = racks;
  const rackKey = (place: Place): string => place.rack.toLowerCase();
  const shelfKey = (place: Place): string =>
    `${rackKey(place)}/${String(shelfOf(place, layout))}`;

  const known = eligible
    .map((candidate) => placeOf(candidate.tags))
    .filter((place) => place !== undefined);
  const onRack = tally(known.map(rackKey));
  const onShelf = tally(known.map(shelfKey));
  const heldShelves = new Set(held.map(shelfKey));
  const heldRacks = new Set(held.map(rackKey));
  const heldSides = new Set(held.map((place) => sideOf(place.rack, layout)));
  const busySides = new Set(
    (racks.others ?? []).map((place) => sideOf(place.rack, layout)),
  );

  // The earliest turn of a rack with a printer to give, for each side.
  const nearest = new Map<number, number>();
  for (const place of known) {
    const side = sideOf(place.rack, layout);
    if (side !== undefined) {
      const turn = rackTurn(place.rack, layout);
      nearest.set(side, Math.min(nearest.get(side) ?? turn, turn));
    }
  }

  return (a, b) => {
    const at = placeOf(a.tags);
    const bt = placeOf(b.tags);
    if (at === undefined || bt === undefined) {
      return Number(at === undefined) - Number(bt === undefined);
    }

    const aSide = sideOf(at.rack, layout);
    const bSide = sideOf(bt.rack, layout);
    if (aSide === undefined || bSide === undefined) {
      // A rack no side names comes after those the sides name. Among such
      // racks the one with the most to give goes first.
      return (
        Number(heldRacks.has(rackKey(bt))) -
          Number(heldRacks.has(rackKey(at))) ||
        Number(aSide === undefined) - Number(bSide === undefined) ||
        (onRack.get(rackKey(bt)) ?? 0) - (onRack.get(rackKey(at)) ?? 0) ||
        byName(at.rack, bt.rack) ||
        byName(at.id, bt.id)
      );
    }

    return (
      Number(heldShelves.has(shelfKey(bt))) -
        Number(heldShelves.has(shelfKey(at))) ||
      Number(heldRacks.has(rackKey(bt))) - Number(heldRacks.has(rackKey(at))) ||
      Number(heldSides.has(bSide)) - Number(heldSides.has(aSide)) ||
      Number(busySides.has(aSide)) - Number(busySides.has(bSide)) ||
      (nearest.get(aSide) ?? 0) - (nearest.get(bSide) ?? 0) ||
      aSide - bSide ||
      rackTurn(at.rack, layout) - rackTurn(bt.rack, layout) ||
      (onShelf.get(shelfKey(bt)) ?? 0) - (onShelf.get(shelfKey(at)) ?? 0) ||
      shelfOf(at, layout) - shelfOf(bt, layout) ||
      (at.number ?? 0) - (bt.number ?? 0) ||
      byName(at.id, bt.id)
    );
  };
};

/**
 * One copy on each of the `quantity` best printers of `model`. A printer
 * named in `skip` is left out without a reason.
 */
export const makePlan = (
  candidates: readonly Candidate[],
  model: string,
  quantity: number,
  skip: readonly string[] = [],
  racks: RackChoice = NO_RACKS,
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

  const together = byRack(eligible, racks);
  eligible.sort(
    (a, b) =>
      Number(idle(b)) - Number(idle(a)) || together(a, b) || byRank(a, b),
  );
  refused.sort((a, b) => byName(a.candidate.name, b.candidate.name));

  const wanted = Math.max(0, Math.floor(quantity));

  return {
    chosen: eligible.slice(0, wanted),
    spare: eligible.slice(wanted),
    refused,
    shortfall: Math.max(0, wanted - eligible.length),
  };
};
