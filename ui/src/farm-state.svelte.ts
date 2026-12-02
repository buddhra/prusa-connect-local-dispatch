// The page's state: the fleet, the folder on screen, the picked file, the
// plan and the jobs. A class, so the page and its tests hold one object
// (svelte-5.md). Nothing is queued until `confirm` is called.
import {
  codeOf,
  DEFAULT_WAITS,
  type FarmFile,
  type FleetApi,
  type Printer,
  readCandidates,
  readEntries,
  readTree,
  send,
  type Tree,
  type Waits,
} from './data/farm';
import type { QueueApi } from './data/queue';
import {
  type EntryView,
  type Job,
  type JobCopy,
  noEntries,
  nowIso,
  readJobs,
  withJob,
  withoutJob,
} from './domain/jobs';
import {
  type Candidate,
  isExcluded,
  makePlan,
  modelsOf,
  type Plan,
  tagsOf,
} from './domain/plan';

/** What the page needs of the module's store. */
export interface JobStore {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  /**
   * Resolves once the store has read what the server keeps. The host's store
   * has it. Until then `get` answers only what this browser cached.
   */
  ready?(): Promise<void>;
}

const NO_ENTRIES: ReadonlyMap<string, EntryView> = noEntries();
const JOBS_KEY = 'jobs';
const ROOT = 'usb';

export interface FarmOptions {
  readonly fleet: FleetApi;
  readonly queues: QueueApi;
  readonly store: JobStore;
  readonly waits?: Waits;
  /** The moment a job is sent, as an ISO string. */
  readonly now?: () => string;
  readonly newId?: () => string;
}

/** Where the person is: picking a file, reading the plan, or reading what was sent. */
export type Step = 'pick' | 'preview' | 'sent';

const randomId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export class FarmState {
  readonly #fleet: FleetApi;
  readonly #queues: QueueApi;
  readonly #store: JobStore;
  readonly #waits: Waits;
  readonly #now: () => string;
  readonly #newId: () => string;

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
  /** The printers that already got their copy of the job on screen. */
  served = $state<string[]>([]);
  job = $state<Job | undefined>(undefined);
  jobs = $state<Job[]>([]);
  entries = $state.raw<ReadonlyMap<string, EntryView>>(NO_ENTRIES);
  busy = $state(false);
  /** The code of the last failure, for the page to show. */
  fault = $state<string | undefined>(undefined);

  constructor(options: FarmOptions) {
    this.#fleet = options.fleet;
    this.#queues = options.queues;
    this.#store = options.store;
    this.#waits = options.waits ?? DEFAULT_WAITS;
    this.#now = options.now ?? nowIso;
    this.#newId = options.newId ?? randomId;
  }

  /** The printer types of the fleet, each with how many printers it has. */
  readonly models = $derived(modelsOf(this.printers));

  /** Every tag a printer of the picked type carries, without the excluding one. */
  readonly tags = $derived(tagsOf(this.printers, this.model));

  /** The printers a plan may reach: every printer, narrowed by the tag when one is picked. */
  readonly inScope = $derived(
    this.tag === ''
      ? this.printers
      : this.printers.filter((printer) => printer.tags.includes(this.tag)),
  );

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

  /** The plan on screen. What `confirm` sends is its `chosen`, and nothing else. */
  readonly plan = $derived<Plan>(
    makePlan(this.candidates, this.model, this.quantity, this.served),
  );

  /** How many copies of the job on screen a printer refused. */
  readonly unsent = $derived(
    (this.job?.copies ?? []).filter((copy) => copy.entryId === undefined)
      .length,
  );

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

  /** Reads the fleet, the stored jobs and the first folder. */
  async load(): Promise<void> {
    // A job written before the store has answered would replace the jobs
    // the server keeps, so the first read is waited for.
    try {
      await this.#store.ready?.();
    } catch {
      // The store keeps its own refusal. The jobs this browser cached still show.
    }

    this.jobs = readJobs(this.#store.get(JOBS_KEY));
    await this.#guard(async () => {
      this.printers = await this.#fleet.printers();
      if (!this.models.some((entry) => entry.model === this.model)) {
        this.model = this.models[0]?.model ?? '';
      }

      await this.#read(false);
    });
    await this.refreshJobs();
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

  /** The folders from the top of the tree to the one on screen. */
  readonly trail = $derived.by(() => {
    const parts = this.path.split('/');

    return parts.map((name, index) => ({
      name,
      path: parts.slice(0, index + 1).join('/'),
    }));
  });

  pick(file: FarmFile): void {
    this.picked = file;
    this.quantity = Math.max(1, Math.min(this.quantity, file.holders.length));
  }

  /** Asks every printer about the picked file and shows the plan. Nothing is queued. */
  async preview(): Promise<void> {
    const file = this.picked;
    if (file === undefined) {
      return;
    }

    await this.#guard(async () => {
      this.candidates = await readCandidates(
        this.#fleet,
        this.#queues,
        this.inScope,
        file,
        this.#waits,
      );
      this.step = 'preview';
    });
  }

  /** Queues one copy on each printer the plan on screen chose. */
  async confirm(): Promise<void> {
    const file = this.picked;
    const chosen = this.plan.chosen;
    if (file === undefined || chosen.length === 0) {
      return;
    }

    await this.#guard(async () => {
      const copies = await send(this.#queues, chosen, file.path);
      const earlier = this.job;
      // Filling the rest replaces the refused copies with the new answers.
      const kept: readonly JobCopy[] =
        earlier?.copies.filter((copy) => copy.entryId !== undefined) ?? [];
      const job: Job = {
        id: earlier?.id ?? this.#newId(),
        sentAt: earlier?.sentAt ?? this.#now(),
        path: file.path,
        name: file.name,
        size: file.size,
        quantity: earlier?.quantity ?? this.quantity,
        copies: [...kept, ...copies],
      };

      this.job = job;
      this.served = job.copies.map((copy) => copy.deviceId);
      this.jobs = withJob(this.jobs, job);
      this.#store.set(JOBS_KEY, JSON.stringify(this.jobs));
      this.step = 'sent';
    });
    await this.refreshJobs();
  }

  /** Plans the copies that were refused on other printers. Nothing is queued. */
  async fillRest(): Promise<void> {
    const missing = this.unsent;
    if (missing === 0) {
      return;
    }

    this.quantity = missing;
    await this.preview();
  }

  /** Back to the file list, with nothing picked. */
  startOver(): void {
    this.step = 'pick';
    this.picked = undefined;
    this.job = undefined;
    this.served = [];
    this.candidates = [];
    this.quantity = 1;
  }

  /** Back from the plan to the file list, keeping the file. */
  back(): void {
    this.step = this.job === undefined ? 'pick' : 'sent';
  }

  /** Reads what every copy of every stored job is doing. */
  async refreshJobs(): Promise<void> {
    const copies = this.jobs.flatMap((job) => job.copies);
    if (copies.length === 0) {
      this.entries = NO_ENTRIES;

      return;
    }

    try {
      this.entries = await readEntries(this.#queues, copies);
    } catch (err) {
      this.fault = codeOf(err);
    }
  }

  /** Takes one waiting copy off its printer's queue. */
  async removeCopy(copy: JobCopy): Promise<void> {
    const entry = copy.entryId;
    if (entry === undefined) {
      return;
    }

    await this.#guard(async () => {
      await this.#queues.removeEntry(copy.deviceId, entry);
    });
    await this.refreshJobs();
  }

  /** Forgets a job. The queues keep whatever it queued. */
  forget(id: string): void {
    this.jobs = withoutJob(this.jobs, id);
    this.#store.set(JOBS_KEY, JSON.stringify(this.jobs));
  }
}
