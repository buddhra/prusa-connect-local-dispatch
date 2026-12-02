// A farm job: one file sent to several printers, one copy each. The module
// has no process, so a job is a record in the module's store, kept for the
// person who sent it. What each copy is doing is read from the queues.

/** One copy of a job, on one printer. */
export interface JobCopy {
  readonly deviceId: string;
  readonly printer: string;
  /** The id of the queue entry, or undefined when the printer refused it. */
  readonly entryId?: string;
  /** The code the add was refused with. */
  readonly refusal?: string;
}

export interface Job {
  readonly id: string;
  /** When the job was sent, as an ISO string. */
  readonly sentAt: string;
  readonly path: string;
  readonly name: string;
  readonly size: number;
  readonly quantity: number;
  readonly copies: readonly JobCopy[];
}

/** What one copy is doing. */
export type CopyStatus =
  | 'waiting'
  | 'sending'
  | 'printing'
  | 'done'
  | 'failed'
  | 'blocked'
  | 'refused'
  | 'gone';

/** The part of a queue entry a status is read from. */
export interface EntryView {
  readonly id: string;
  readonly state: string;
  readonly note?: string;
  readonly detail?: string;
  readonly outcome?: string;
}

/** The notes that hold a waiting file until a person acts. */
const HOLDING_NOTES = new Set([
  'send_failed',
  'transfer_failed',
  'not_started',
  'owner_may_not',
  'no_storage',
  'taken_back',
]);

/**
 * What a copy is doing, from its queue entry. `entry` is undefined when
 * neither the queue nor its history names the copy any more.
 */
export const statusOf = (
  copy: JobCopy,
  entry: EntryView | undefined,
): CopyStatus => {
  if (copy.entryId === undefined) {
    return 'refused';
  }

  if (entry === undefined) {
    return 'gone';
  }

  switch (entry.state) {
    case 'sending':
      return 'sending';
    case 'printing':
      return 'printing';
    case 'ended':
      return entry.outcome === 'finished' ? 'done' : 'failed';
    default:
      return entry.note !== undefined && HOLDING_NOTES.has(entry.note)
        ? 'blocked'
        : 'waiting';
  }
};

/** How many jobs the store keeps. The oldest leave first. */
export const KEPT_JOBS = 30;

const isCopy = (value: unknown): value is JobCopy => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const copy = value as Record<string, unknown>;

  return typeof copy.deviceId === 'string' && typeof copy.printer === 'string';
};

const isJob = (value: unknown): value is Job => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const job = value as Record<string, unknown>;

  return (
    typeof job.id === 'string' &&
    typeof job.sentAt === 'string' &&
    typeof job.path === 'string' &&
    typeof job.name === 'string' &&
    typeof job.size === 'number' &&
    typeof job.quantity === 'number' &&
    Array.isArray(job.copies) &&
    job.copies.every(isCopy)
  );
};

/** The jobs a stored value holds, newest first. Anything unreadable is dropped. */
export const readJobs = (stored: string | undefined): Job[] => {
  if (stored === undefined || stored === '') {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(stored);

    return Array.isArray(parsed) ? parsed.filter(isJob) : [];
  } catch {
    return [];
  }
};

/** The stored value with `job` added or replaced, newest first. */
export const withJob = (jobs: readonly Job[], job: Job): Job[] =>
  [job, ...jobs.filter((other) => other.id !== job.id)].slice(0, KEPT_JOBS);

/** The stored value without the job of that id. */
export const withoutJob = (jobs: readonly Job[], id: string): Job[] =>
  jobs.filter((job) => job.id !== id);

/** Now, as an ISO string. */
export const nowIso = (): string => new Date().toISOString();

/** No entries: what the page holds before the queues have answered. */
export const noEntries = (): ReadonlyMap<string, EntryView> => new Map();
