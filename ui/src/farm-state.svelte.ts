// The page's state: the shared queue, the fleet, the folder on screen, the
// picked file and the plan. A class, so the page and its tests hold one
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

/** Where the person is: picking a file, or reading the plan. */
export type Step = 'pick' | 'preview';

/** What the last submit did, for the page to say. */
export interface Submitted {
  readonly name: string;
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
  picked = $state<FarmFile | undefined>(undefined);
  quantity = $state(1);
  step = $state<Step>('pick');
  candidates = $state<Candidate[]>([]);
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

  /** The plan on screen: who gets a copy at once when the job is added. */
  readonly plan = $derived<Plan>(
    makePlan(this.candidates, this.model, this.quantity),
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

  pick(file: FarmFile): void {
    this.picked = file;
    this.submitted = undefined;
  }

  /**
   * Shows who would get a copy at once. The jobs already in the queue are
   * served first, so the plan is what is left for this one. Nothing of the
   * new job is queued.
   */
  async preview(): Promise<void> {
    const file = this.picked;
    if (file === undefined) {
      return;
    }

    await this.pass();
    await this.#guard(async () => {
      const board = await this.#queues.readBoard();
      this.candidates = await readCandidates(
        this.#fleet,
        board,
        this.inScope,
        {
          path: file.path,
          size: file.size,
          model: this.model,
          ...(file.estimatedSeconds === undefined
            ? {}
            : { estimatedSeconds: file.estimatedSeconds }),
        },
        { reserved: reservedIn(this.shared), askAll: true, waits: this.#waits },
      );
      this.step = 'preview';
    });
  }

  /** Adds the job to the end of the shared queue and runs a pass. */
  async submit(): Promise<void> {
    const file = this.picked;
    if (file === undefined) {
      return;
    }

    const quantity = this.quantity;
    const before = this.shared.rev;
    await this.#guard(async () => {
      this.shared = await this.#shared.addJob({
        path: file.path,
        name: file.name,
        size: file.size,
        model: this.model,
        quantity,
        ...(this.tag === '' ? {} : { tag: this.tag }),
        ...(file.estimatedSeconds === undefined
          ? {}
          : { estimated_seconds: file.estimatedSeconds }),
      });
    });
    // A refused add leaves the queue as it was, and the fault says why.
    if (this.fault !== undefined || this.shared.rev === before) {
      return;
    }

    const sent = await this.pass();
    this.submitted = { name: file.name, quantity, sent };
    this.step = 'pick';
    this.picked = undefined;
    this.candidates = [];
    this.quantity = 1;
  }

  /** Back from the plan to the file list, keeping the file. */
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
