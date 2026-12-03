// The page's state: the shared queue, the fleet, the folder on screen, the
// files the person wants copies of and their plans. A class, so the page and its tests hold one
// object (svelte-5.md). Nothing is queued until `submit` is called.
import {
  dispatch,
  type DispatchDeps,
  entriesOf,
  isBlocked,
  placesOf,
  reservedIn,
  scopeOf,
} from './data/dispatch';
import {
  codeOf,
  DEFAULT_WAITS,
  type FarmFile,
  type FarmFolder,
  type FleetApi,
  type Printer,
  readCandidates,
  readDeep,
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
import { type Layout, NO_LAYOUT } from './domain/rack';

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
  readonly remembered?: Remembered;
}

/** One folder of the way from the top of a printer type to the folder on screen. */
export interface Crumb {
  readonly name: string;
  readonly path: string;
}

/** A file on screen: the file, the printer type it is for, and how many printers of that type were asked. */
export interface ShownFile extends FarmFile {
  readonly model: string;
  readonly asked: number;
}

/** What the list shows: a folder, or what a search found. */
export interface Shown {
  readonly folders: readonly FarmFolder[];
  readonly files: readonly ShownFile[];
  /** The names of the printers that did not answer. */
  readonly silent: readonly string[];
}

/** Keeps the printer type the person looked at last, between visits. */
export interface Remembered {
  get(): string | undefined;
  set(model: string): void;
}

/** A file as the person points at it: with its printer type when it was found by a search over every type. */
type Pointed = Pick<FarmFile, 'path' | 'size'> & { readonly model?: string };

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

/**
 * The file the person opened, with how many copies they ask for and what
 * every printer said about it. The printers are asked once, when the file is
 * opened, and are undefined until they have answered.
 */
export interface Picked extends Wanted {
  readonly file: ShownFile;
  readonly candidates: readonly Candidate[] | undefined;
}

/** The most copies of one file a person may ask for at once. */
export const MAX_COPIES = 999;

const keyOf = (model: string, file: Pick<FarmFile, 'path' | 'size'>): string =>
  `${model}:${file.path}:${String(file.size)}`;

const itemKey = (item: Wanted): string => keyOf(item.model, item.file);

const NOTHING: Shown = { folders: [], files: [], silent: [] };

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
  #crawl: AbortController | undefined;
  readonly #remembered: Remembered | undefined;

  printers = $state<Printer[]>([]);
  /** The printer type on screen. Empty for every type, where files are found by search alone. */
  model = $state('');
  tag = $state('');
  path = $state(ROOT);
  tree = $state<Tree | undefined>(undefined);
  search = $state('');
  /** The folder on screen with every folder below it, read for a search. */
  deep = $state.raw<Shown | undefined>(undefined);
  /** True while the folders below the one on screen are read for a search. */
  searching = $state(false);
  /** The files the person wants copies of, in the order they were asked for. It outlives a change of folder. */
  basket = $state.raw<readonly Wanted[]>([]);
  /** The plans on screen, one for each wanted file, in the order they were asked for. */
  plans = $state.raw<readonly PlannedJob[]>([]);
  step = $state<Step>('pick');
  /** The file the person opened from the list, or undefined on the list. */
  picked = $state.raw<Picked | undefined>(undefined);
  /** Who gets a copy of the opened file at once, for the quantity asked. */
  readonly pickedPlan = $derived.by((): Plan | undefined => {
    const picked = this.picked;

    return picked?.candidates === undefined
      ? undefined
      : makePlan(picked.candidates, picked.model, picked.quantity, [], {
          layout: this.layout,
          held: [],
          others: this.shared.jobs.flatMap((job) =>
            placesOf(job, this.printers, true),
          ),
        });
  });
  /** How the operator laid the racks out. */
  layout = $state.raw<Layout>(NO_LAYOUT);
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
    this.#remembered = options.remembered;
    this.#deps = {
      fleet: options.fleet,
      queues: options.queues,
      shared: options.shared,
      waits: this.#waits,
      layout: () => this.layout,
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
  readonly browsed = $derived(this.#holders(this.model));

  /** The connected printers of one type that a plan may reach. */
  #holders(model: string): Printer[] {
    return this.inScope.filter(
      (printer) =>
        printer.model === model &&
        printer.connected &&
        !isExcluded(printer.tags),
    );
  }

  /**
   * The folder on screen. With a search, the files and folders of that name
   * in it and in every folder below it, once those are read. With every
   * printer type on screen there is no folder, and only a search shows files.
   */
  readonly shown = $derived.by((): Shown => {
    const needle = this.search.trim().toLowerCase();
    const tree = this.tree;
    const here: Shown =
      tree === undefined
        ? NOTHING
        : {
            folders: tree.folders,
            files: tree.files.map((file) => ({
              ...file,
              model: this.model,
              asked: tree.asked,
            })),
            silent: tree.silent,
          };
    if (needle === '') {
      return here;
    }

    const found = this.deep ?? here;

    return {
      ...found,
      folders: found.folders.filter((folder) =>
        folder.name.toLowerCase().includes(needle),
      ),
      files: found.files.filter((file) =>
        file.name.toLowerCase().includes(needle),
      ),
    };
  });

  /** The copies of every wanted file together. */
  readonly total = $derived(
    this.basket.reduce((sum, item) => sum + item.quantity, 0),
  );

  /** The folders from the top of the printer type down to the one on screen. The top itself is not one. */
  readonly trail = $derived.by((): Crumb[] => {
    const parts = this.path.split('/');

    return parts.slice(1).map((name, index) => ({
      name,
      path: parts.slice(0, index + 2).join('/'),
    }));
  });

  /** The folder above the one on screen, or nothing at the top. */
  readonly parent = $derived(
    this.path.includes('/')
      ? this.path.slice(0, this.path.lastIndexOf('/'))
      : undefined,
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

  /** Reads the fleet and the first folder, and runs one pass over the queue. */
  async load(): Promise<void> {
    await this.#guard(async () => {
      this.printers = await this.#fleet.printers();
      // The page opens on the type the person looked at last, or the first.
      const known = (model: string | undefined): model is string =>
        this.models.some((entry) => entry.model === model);
      if (!known(this.model)) {
        const last = this.#remembered?.get();
        this.model = known(last) ? last : (this.models[0]?.model ?? '');
      }

      await this.#read(false);
    });
    try {
      const settings = await this.#shared.settings();
      this.layout = {
        sides: settings.rack_sides,
        shelfSize: settings.shelf_size,
      };
    } catch {
      // A process from before the settings has no such route. No layout then.
    }

    await this.pass();
  }

  async #read(refresh: boolean): Promise<void> {
    if (this.model === '') {
      this.tree = undefined;

      return;
    }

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
      await this.#clear();

      return done.sent;
    } catch (err) {
      this.fault = codeOf(err);

      return 0;
    } finally {
      this.#passing = false;
    }
  }

  /**
   * Takes the jobs that have nothing left to show off the list: a cancelled
   * one, and one whose every copy printed. One with a failed copy stays, so
   * the failure is seen.
   */
  async #clear(): Promise<void> {
    for (const job of this.shared.jobs.filter((each) => this.isSettled(each))) {
      try {
        this.shared = await this.#shared.remove(job.id);
      } catch {
        // Another page removed it first. The next read shows the list as it is.
      }
    }
  }

  /** Shows another printer type, from the top of its tree. Empty shows every type. */
  async setModel(model: string): Promise<void> {
    this.model = model;
    this.tag = '';
    if (model !== '') {
      this.#remembered?.set(model);
    }

    // What was typed is kept, and is looked for under the new type.
    const search = this.search;
    await this.open(ROOT);
    await this.find(search);
  }

  async setTag(tag: string): Promise<void> {
    this.tag = tag;
    await this.open(ROOT);
  }

  /** Opens a folder. */
  async open(path: string): Promise<void> {
    this.#forget();
    this.path = path;
    this.search = '';
    this.tree = undefined;
    await this.#guard(() => this.#read(false));
  }

  /**
   * Has every printer read the folder on screen again, and the folders below
   * it when a search is on screen. With every type on screen, reads the
   * fleet again.
   */
  async reread(): Promise<void> {
    this.#forget();
    await this.#guard(async () => {
      if (this.model === '') {
        this.printers = await this.#fleet.printers();

        return;
      }

      await this.#read(true);
    });
    await this.#deepen(true);
  }

  /** Drops what a search read, and stops one that still reads. */
  #forget(): void {
    this.#crawl?.abort();
    this.#crawl = undefined;
    this.deep = undefined;
    this.searching = false;
  }

  /**
   * Narrows the list to the files and folders of a name, in the folder on
   * screen and in every folder below it. With every printer type on screen,
   * it looks through the whole tree of each type. The folders below are read once,
   * at the first search, and kept until another folder is opened.
   */
  async find(text: string): Promise<void> {
    this.search = text;
    await this.#deepen(false);
  }

  async #deepen(refresh: boolean): Promise<void> {
    if (
      this.search.trim() === '' ||
      this.deep !== undefined ||
      this.#crawl !== undefined
    ) {
      return;
    }

    const crawl = new AbortController();
    this.#crawl = crawl;
    this.searching = true;
    try {
      const every = this.model === '';
      const models = every
        ? this.models.map((entry) => entry.model)
        : [this.model];
      const folders: FarmFolder[] = [];
      const files: ShownFile[] = [];
      const silent: string[] = [];

      for (const model of models) {
        const tree = await readDeep(
          this.#fleet,
          this.#holders(model),
          every ? ROOT : this.path,
          refresh,
          this.#waits,
          crawl.signal,
        );

        files.push(
          ...tree.files.map((file) => ({ ...file, model, asked: tree.asked })),
        );
        silent.push(...tree.silent);
        // A folder belongs to one type's tree, so none is offered across types.
        if (!every) {
          folders.push(...tree.folders);
        }
      }

      if (this.#crawl === crawl) {
        this.deep = { folders, files, silent };
      }
    } catch (err) {
      if (this.#crawl === crawl) {
        this.fault = codeOf(err);
      }
    } finally {
      if (this.#crawl === crawl) {
        this.#crawl = undefined;
        this.searching = false;
      }
    }
  }

  #key(file: Pointed): string {
    return keyOf(file.model ?? this.model, file);
  }

  /** How many copies of a file the person wants. Zero when it was not asked for. */
  wantedOf(file: Pointed): number {
    const key = this.#key(file);

    return this.basket.find((item) => itemKey(item) === key)?.quantity ?? 0;
  }

  /**
   * Sets how many copies of a file the person wants, under the printer type
   * and the tag on screen. Zero takes the file out. Nothing is queued.
   */
  setWanted(
    file: FarmFile & { readonly model?: string },
    quantity: number,
  ): void {
    const copies = Number.isFinite(quantity)
      ? Math.min(MAX_COPIES, Math.max(0, Math.floor(quantity)))
      : 0;
    const key = this.#key(file);
    const item: Wanted = {
      file,
      quantity: copies,
      model: file.model ?? this.model,
      tag: this.tag,
    };
    const held = this.basket.some((other) => itemKey(other) === key);
    const next = held
      ? this.basket.map((other) => (itemKey(other) === key ? item : other))
      : [...this.basket, item];

    this.basket = next.filter((other) => other.quantity > 0);
    this.submitted = undefined;
  }

  /** Adds to, or takes from, the copies wanted of a file. */
  bump(file: FarmFile & { readonly model?: string }, by: number): void {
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
   * an earlier file of this plan takes is not offered to a later one. Given
   * one file, only that file is planned and the others stay wanted. Nothing
   * is queued.
   */
  async preview(only?: Pointed): Promise<void> {
    const key = only === undefined ? undefined : this.#key(only);
    const items =
      key === undefined
        ? this.basket
        : this.basket.filter((item) => itemKey(item) === key);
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
   * Opens one file: the list gives way to the file, with no quantity yet
   * and, once every printer of its type has answered about it, who would get
   * a copy at once. A printer of another type cannot print the file, so it
   * is not asked and not shown. Nothing is queued.
   */
  async pick(file: ShownFile): Promise<void> {
    const wanted = {
      file,
      quantity: 0,
      model: file.model,
      tag: this.tag,
    };
    const key = itemKey(wanted);
    this.picked = { ...wanted, candidates: undefined };
    this.submitted = undefined;
    this.step = 'preview';

    await this.pass();
    await this.#guard(async () => {
      const candidates = await this.#ask(wanted);
      // The person may have gone back, or opened another file, meanwhile.
      const now = this.picked;
      if (now !== undefined && itemKey(now) === key) {
        this.picked = { ...now, candidates };
      }
    });
  }

  /**
   * The printers of a file's type as the plan sees them now. What is known
   * about the file on a printer is kept, so only its state is read again.
   */
  async #ask(
    wanted: Wanted,
    known?: readonly Candidate[],
  ): Promise<Candidate[]> {
    const board = await this.#queues.readBoard();

    return readCandidates(
      this.#fleet,
      board,
      scopeOf(this.printers, wanted.tag).filter(
        (printer) => printer.model.toLowerCase() === wanted.model.toLowerCase(),
      ),
      {
        path: wanted.file.path,
        size: wanted.file.size,
        model: wanted.model,
        ...(wanted.file.estimatedSeconds === undefined
          ? {}
          : { estimatedSeconds: wanted.file.estimatedSeconds }),
      },
      {
        reserved: reservedIn(this.shared),
        askAll: true,
        waits: this.#waits,
        ...(known === undefined
          ? {}
          : {
              known: Object.fromEntries(
                known.map((candidate) => [candidate.deviceId, candidate.file]),
              ),
            }),
      },
    );
  }

  /**
   * Reads again what the printers of the opened file are doing, so a printer
   * marked ready shows as ready without opening the file again. Which
   * printers hold the file is kept from when it was opened. A failure
   * leaves the list as it was.
   */
  async refreshPicked(): Promise<void> {
    const before = this.picked;
    if (before?.candidates === undefined || this.busy) {
      return;
    }

    try {
      this.printers = await this.#fleet.printers();
      const candidates = await this.#ask(before, before.candidates);
      const now = this.picked;
      if (now?.candidates !== undefined && itemKey(now) === itemKey(before)) {
        this.picked = { ...now, candidates };
      }
    } catch {
      // The next turn reads again.
    }
  }

  /** Sets how many copies of the opened file the person asks for. */
  setPicked(quantity: number): void {
    const picked = this.picked;
    if (picked === undefined) {
      return;
    }

    const copies = Number.isFinite(quantity)
      ? Math.min(MAX_COPIES, Math.max(0, Math.floor(quantity)))
      : 0;
    this.picked = { ...picked, quantity: copies };
  }

  /**
   * Adds the opened file to the shared queue as one job, runs a pass and
   * goes back to the list. A refused add keeps the file open.
   */
  async dispatch(): Promise<void> {
    const picked = this.picked;
    const plan = this.pickedPlan;
    if (picked === undefined || plan === undefined || picked.quantity === 0) {
      return;
    }

    this.plans = [
      {
        file: picked.file,
        quantity: picked.quantity,
        model: picked.model,
        tag: picked.tag,
        plan,
      },
    ];
    await this.submit();
    if (this.submitted === undefined) {
      this.plans = [];
    } else {
      this.picked = undefined;
    }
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

    const gone = added.map(itemKey);
    this.basket = this.basket.filter((item) => !gone.includes(itemKey(item)));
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
    this.picked = undefined;
    this.plans = [];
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

  /**
   * True when a finished job has nothing a person still needs to see: it was
   * cancelled, or none of its copies failed.
   */
  isSettled(job: SharedJob): boolean {
    return (
      this.isFinished(job) &&
      (job.state === 'cancelled' ||
        !job.copies.some((copy) => copy.state === 'failed'))
    );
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
