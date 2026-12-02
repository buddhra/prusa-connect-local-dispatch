// The page's state: the shared queue, the fleet, the folder on screen, the
// files the person wants copies of and their plans. A class, so the page and its tests hold one
// object (svelte-5.md). Nothing is queued until `submit` is called.
import {
  dispatch,
  type DispatchDeps,
  entriesOf,
  isBlocked,
  reservedIn,
  scopeOf,
} from './data/dispatch';
import {
  codeOf,
  DEFAULT_WAITS,
  type FarmFile,
  type FleetApi,
  type Printer,
  readCandidates,
  readTree,
  type Tree,
  type Waits,
} from './data/farm';
import type { QueueApi, QueueEntry } from './data/queue';
import type {
  SharedApi,
  SharedCopy,
  SharedJob,
  SharedQueue,
} from './data/shared';
import {
  type Candidate,
  isExcluded,
  makePlan,
  modelsOf,
  type Plan,
  tagsOf,
} from './domain/plan';

const ROOT = 'usb';
const NO_ENTRIES: ReadonlyMap<string, QueueEntry> = noEntries();

function noEntries(): ReadonlyMap<string, QueueEntry> {
  return new Map();
}

export interface FarmOptions {
  readonly fleet: FleetApi;
  readonly queues: QueueApi;
  readonly shared: SharedApi;
  readonly waits?: Waits;
  /** Now, in milliseconds. */
  readonly now?: () => number;
}

/** Where the person is: picking files, or reading the plan. */
export type Step = 'pick' | 'preview';

/** One file the person wants copies of, with the type and tag it was picked under. */
export interface Wanted {
  readonly file: FarmFile;
  readonly quantity: number;
  readonly model: string;
  /** The tag the printers were narrowed to, or empty for every printer. */
  readonly tag: string;
}

/** One wanted file with who would get a copy at once. */
export interface PlannedJob extends Wanted {
  readonly plan: Plan;
}

/** The most copies of one file a person may ask for at once. */
export const MAX_COPIES = 999;

const keyOf = (file: Pick<FarmFile, 'path' | 'size'>): string =>
  `${file.path}:${String(file.size)}`;

/** What the last submit did, for the page to say. */
export interface Submitted {
  /** How many jobs were added. */
  readonly jobs: number;
  /** The name of the first file. */
  readonly name: string;
  /** The copies of every added job together. */
  readonly quantity: number;
  /** How many copies went to a printer at once. */
  readonly sent: number;
}

/** What a copy shows as: its state, or blocked when its printer's queue is stopped at it. */
export type CopyView = SharedCopy['state'] | 'blocked';

export class FarmState {
  readonly #fleet: FleetApi;
  readonly #queues: QueueApi;
  readonly #shared: SharedApi;
  readonly #waits: Waits;
  readonly #deps: DispatchDeps;
  #passing = false;

  printers = $state<Printer[]>([]);
  model = $state('');
  tag = $state('');
  path = $state(ROOT);
  tree = $state<Tree | undefined>(undefined);
  search = $state('');
  /** The files the person wants copies of, in the order they were asked for. It outlives a change of folder. */
  basket = $state.raw<readonly Wanted[]>([]);
  /** The plans on screen, one for each wanted file, in the order they were asked for. */
  plans = $state.raw<readonly PlannedJob[]>([]);
  step = $state<Step>('pick');
  /** The queue every person shares. */
  shared = $state.raw<SharedQueue>({ rev: 0, jobs: [] });
  /** The Print queue entries the last pass read, by id. */
  entries = $state.raw<ReadonlyMap<string, QueueEntry>>(NO_ENTRIES);
  submitted = $state<Submitted | undefined>(undefined);
  busy = $state(false);
  /** The code of the last failure, for the page to show. */
  fault = $state<string | undefined>(undefined);

  constructor(options: FarmOptions) {
    this.#fleet = options.fleet;
    this.#queues = options.queues;
    this.#shared = options.shared;
    this.#waits = options.waits ?? DEFAULT_WAITS;
    this.#deps = {
      fleet: options.fleet,
      queues: options.queues,
      shared: options.shared,
      waits: this.#waits,
      ...(options.now === undefined ? {} : { now: options.now }),
    };
  }

  /** The printer types of the fleet, each with how many printers it has. */
  readonly models = $derived(modelsOf(this.printers));

  /** Every tag a printer of the picked type carries, without the excluding one. */
  readonly tags = $derived(tagsOf(this.printers, this.model));

  /** The printers a plan may reach: every printer, narrowed by the tag when one is picked. */
  readonly inScope = $derived(scopeOf(this.printers, this.tag));

  /** The printers whose files the tree is read from. */
  readonly browsed = $derived(
    this.inScope.filter(
      (printer) =>
        printer.model === this.model &&
        printer.connected &&
        !isExcluded(printer.tags),
    ),
  );

  /** The folder on screen, narrowed by the search. */
  readonly shown = $derived.by(() => {
    const needle = this.search.trim().toLowerCase();
    const tree = this.tree ?? { folders: [], files: [], asked: 0, silent: [] };
    if (needle === '') {
      return tree;
    }

    return {
      ...tree,
      folders: tree.folders.filter((folder) =>
        folder.name.toLowerCase().includes(needle),
      ),
      files: tree.files.filter((file) =>
        file.name.toLowerCase().includes(needle),
      ),
    };
  });

  /** The copies of every wanted file together. */
  readonly total = $derived(
    this.basket.reduce((sum, item) => sum + item.quantity, 0),
  );

  /** The folders from the top of the tree to the one on screen. */
  readonly trail = $derived.by(() => {
    const parts = this.path.split('/');

    return parts.map((name, index) => ({
      name,
      path: parts.slice(0, index + 1).join('/'),
    }));
  });

  async #guard(work: () => Promise<void>): Promise<void> {
    this.busy = true;
    this.fault = undefined;
    try {
      await work();
    } catch (err) {
      this.fault = codeOf(err);
    } finally {
      this.busy = false;
    }
  }

  /** Reads the fleet and the first folder, and runs one pass over the queue. */
  async load(): Promise<void> {
    await this.#guard(async () => {
      this.printers = await this.#fleet.printers();
      if (!this.models.some((entry) => entry.model === this.model)) {
        this.model = this.models[0]?.model ?? '';
      }

      await this.#read(false);
    });
    await this.pass();
  }

  async #read(refresh: boolean): Promise<void> {
    this.tree = await readTree(
      this.#fleet,
      this.browsed,
      this.path,
      refresh,
      this.#waits,
    );
  }

  /**
   * One pass of the dispatcher: what the copies are doing is recorded, and
   * the copies that wait go to the printers that can take one now. Passes do
   * not overlap: one asked for while another runs is dropped.
   */
  async pass(): Promise<number> {
    if (this.#passing) {
      return 0;
    }

    this.#passing = true;
    try {
      this.printers = await this.#fleet.printers();
      const done = await dispatch(this.#deps, this.printers);
      this.shared = done.queue;
      this.entries = done.entries;

      return done.sent;
    } catch (err) {
      this.fault = codeOf(err);

      return 0;
    } finally {
      this.#passing = false;
    }
  }

  /** Shows another printer type, from the top of its tree. */
  async setModel(model: string): Promise<void> {
    this.model = model;
    this.tag = '';
    await this.open(ROOT);
  }

  async setTag(tag: string): Promise<void> {
    this.tag = tag;
    await this.open(ROOT);
  }

  /** Opens a folder. */
  async open(path: string): Promise<void> {
    this.path = path;
    this.search = '';
    this.tree = undefined;
    await this.#guard(() => this.#read(false));
  }

  /** Has every printer read the folder on screen again. */
  async reread(): Promise<void> {
    await this.#guard(() => this.#read(true));
  }

  /** How many copies of a file the person wants. Zero when it was not asked for. */
  wantedOf(file: Pick<FarmFile, 'path' | 'size'>): number {
    const key = keyOf(file);

    return this.basket.find((item) => keyOf(item.file) === key)?.quantity ?? 0;
  }

  /**
   * Sets how many copies of a file the person wants, under the printer type
   * and the tag on screen. Zero takes the file out. Nothing is queued.
   */
  setWanted(file: FarmFile, quantity: number): void {
    const copies = Number.isFinite(quantity)
      ? Math.min(MAX_COPIES, Math.max(0, Math.floor(quantity)))
      : 0;
    const key = keyOf(file);
    const item: Wanted = {
      file,
      quantity: copies,
      model: this.model,
      tag: this.tag,
    };
    const held = this.basket.some((other) => keyOf(other.file) === key);
    const next = held
      ? this.basket.map((other) => (keyOf(other.file) === key ? item : other))
      : [...this.basket, item];

    this.basket = next.filter((other) => other.quantity > 0);
    this.submitted = undefined;
  }

  /** Adds to, or takes from, the copies wanted of a file. */
  bump(file: FarmFile, by: number): void {
    this.setWanted(file, this.wantedOf(file) + by);
  }

  /** Takes every file out. */
  clear(): void {
    this.basket = [];
    this.plans = [];
    this.step = 'pick';
  }

  /**
   * Shows who would get a copy at once, file by file in the order they were
   * asked for. The jobs already in the queue are served first, and a printer
   * an earlier file of this plan takes is not offered to a later one. Nothing
   * is queued.
   */
  async preview(): Promise<void> {
    const items = this.basket;
    if (items.length === 0) {
      return;
    }

    await this.pass();
    await this.#guard(async () => {
      const board = await this.#queues.readBoard();
      const taken = reservedIn(this.shared);
      const plans: PlannedJob[] = [];

      for (const item of items) {
        const candidates: Candidate[] = await readCandidates(
          this.#fleet,
          board,
          scopeOf(this.printers, item.tag),
          {
            path: item.file.path,
            size: item.file.size,
            model: item.model,
            ...(item.file.estimatedSeconds === undefined
              ? {}
              : { estimatedSeconds: item.file.estimatedSeconds }),
          },
          { reserved: taken, askAll: true, waits: this.#waits },
        );
        const plan = makePlan(candidates, item.model, item.quantity);
        for (const chosen of plan.chosen) {
          taken.add(chosen.deviceId);
        }

        plans.push({ ...item, plan });
      }

      this.plans = plans;
      this.step = 'preview';
    });
  }

  /**
   * Adds one job for each planned file to the end of the shared queue, in
   * order, and runs a pass. A refused add stops there: the files before it
   * are added, and the rest stay wanted.
   */
  async submit(): Promise<void> {
    const added: PlannedJob[] = [];
    await this.#guard(async () => {
      for (const item of this.plans) {
        const before = this.shared.rev;
        this.shared = await this.#shared.addJob({
          path: item.file.path,
          name: item.file.name,
          size: item.file.size,
          model: item.model,
          quantity: item.quantity,
          ...(item.tag === '' ? {} : { tag: item.tag }),
          ...(item.file.estimatedSeconds === undefined
            ? {}
            : { estimated_seconds: item.file.estimatedSeconds }),
        });
        // A refused add leaves the queue as it was.
        if (this.shared.rev === before) {
          break;
        }

        added.push(item);
      }
    });

    const [first] = added;
    if (first === undefined) {
      return;
    }

    const gone = added.map((item) => keyOf(item.file));
    this.basket = this.basket.filter(
      (item) => !gone.includes(keyOf(item.file)),
    );
    // The fault of a refused add is kept for the page to show.
    const fault = this.fault;
    const sent = await this.pass();
    this.fault = fault ?? this.fault;
    this.submitted = {
      jobs: added.length,
      name: first.file.name,
      quantity: added.reduce((sum, item) => sum + item.quantity, 0),
      sent,
    };
    this.step = 'pick';
    this.plans = [];
  }

  /** Back from the plan to the file list, keeping what is wanted. */
  back(): void {
    this.step = 'pick';
  }

  async #change(work: () => Promise<SharedQueue>): Promise<void> {
    await this.#guard(async () => {
      this.shared = await work();
    });
    await this.pass();
  }

  /** Changes how many copies a job is for. */
  async setQuantity(job: SharedJob, quantity: number): Promise<void> {
    await this.#change(() => this.#shared.setQuantity(job.id, quantity));
  }

  /** Moves a job one place up or down the queue. */
  async move(job: SharedJob, by: -1 | 1): Promise<void> {
    const at = this.shared.jobs.findIndex((other) => other.id === job.id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= this.shared.jobs.length) {
      return;
    }

    await this.#change(() => this.#shared.move(job.id, to));
  }

  /**
   * Cancels a job: no further copy gets a printer, and the copies that still
   * wait are taken off their printers' queues. A copy that prints is left to
   * print.
   */
  async cancel(job: SharedJob): Promise<void> {
    await this.#guard(async () => {
      let queue = await this.#shared.cancel(job.id);
      const held = queue.jobs.find((other) => other.id === job.id);
      // What the printers hold now decides, not what the last pass recorded:
      // a copy that started meanwhile is left to print.
      const entries = entriesOf(await this.#queues.readBoard());

      for (const copy of held?.copies ?? []) {
        const entry = entries.get(copy.entry_id ?? '');
        if (copy.state === 'queued' && entry?.state === 'waiting') {
          try {
            await this.#queues.removeEntry(copy.device, entry.id);
            queue = await this.#shared.setCopy(job.id, copy.id, {
              state: 'gone',
            });
          } catch {
            // The printer started the file meanwhile. The next pass records it.
          }
        }
      }

      this.shared = queue;
    });
    await this.pass();
  }

  /** Takes a finished or cancelled job off the list. */
  async remove(job: SharedJob): Promise<void> {
    await this.#change(() => this.#shared.remove(job.id));
  }

  /**
   * Takes one waiting copy off its printer's queue. The copy then needs a
   * printer again, and the next pass gives it one.
   */
  async removeCopy(job: SharedJob, copy: SharedCopy): Promise<void> {
    const entry = copy.entry_id;
    if (entry === undefined) {
      return;
    }

    await this.#guard(async () => {
      await this.#queues.removeEntry(copy.device, entry);
      this.shared = await this.#shared.setCopy(job.id, copy.id, {
        state: 'gone',
      });
    });
    await this.pass();
  }

  /** What a copy shows as. */
  viewOf(copy: SharedCopy): CopyView {
    return copy.state === 'queued' &&
      isBlocked(this.entries.get(copy.entry_id ?? ''))
      ? 'blocked'
      : copy.state;
  }

  /** True when a job has no copy left to print and none on a printer. */
  isFinished(job: SharedJob): boolean {
    return (
      (job.state === 'cancelled' || job.remaining === 0) &&
      !job.copies.some(
        (copy) =>
          copy.state === 'claimed' ||
          copy.state === 'queued' ||
          copy.state === 'printing',
      )
    );
  }
}
