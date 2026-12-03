<script lang="ts">
  import {
    Alert,
    AlertDescription,
    AlertTitle,
    Badge,
    type BadgeVariant,
    Button,
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    EmptyState,
    FolderTrail,
    Input,
    ListingNoMatch,
    ListingSearch,
    ListingSearchSummary,
    ListingSkeleton,
    PageHeader,
    Progress,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
    Tile,
    ToggleGroup,
    ToggleGroupItem,
  } from '@prusa/connect-ui/primitives';
  import {
    PRINTER_STATE_TONE,
    type PrinterStateTone,
    printerStateOf,
  } from '@prusa/connect-ui/domain';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import FolderIcon from '@lucide/svelte/icons/folder';
  import RefreshIcon from '@lucide/svelte/icons/refresh-cw';
  import { onMount } from 'svelte';

  import { fleetOn } from './data/farm';
  import { queueOn } from './data/queue';
  import { sharedOn, type SharedJob } from './data/shared';
  import {
    durationText,
    filamentInName,
    titleInName,
    versionInName,
  } from './domain/filename';
  import type { Candidate } from './domain/plan';
  import { placeOf } from './domain/rack';
  import {
    type CopyView,
    FarmState,
    MAX_COPIES,
    type ShownFile,
  } from './farm-state.svelte';
  import { heldHost } from './host';
  import QuantityStepper from './quantity-stepper.svelte';

  const host = heldHost();
  const t = host.t;

  // The printer type looked at last, kept in this browser. A browser that
  // keeps nothing opens on the first type.
  const LAST_TYPE = 'dispatch.type';
  const remembered = {
    get: (): string | undefined => {
      try {
        return localStorage.getItem(LAST_TYPE) ?? undefined;
      } catch {
        return undefined;
      }
    },
    set: (model: string): void => {
      try {
        localStorage.setItem(LAST_TYPE, model);
      } catch {
        // Nothing is kept, and the page works without it.
      }
    },
  };

  const farm = new FarmState({
    fleet: fleetOn(host.client),
    queues: queueOn(host.client.transport),
    shared: sharedOn(host.client.transport, host.namespace),
    remembered,
  });

  // The dispatcher runs while this page is open: it records what the copies
  // are doing and gives waiting copies to printers that became free.
  const PASS_MS = 20_000;
  const WATCH_MS = 5000;

  onMount(() => {
    void farm.load();
    const timer = setInterval(() => void farm.pass(), PASS_MS);
    // An opened file follows its printers more closely than the queue does.
    const watch = setInterval(() => void farm.refreshPicked(), WATCH_MS);

    return () => {
      clearInterval(timer);
      clearInterval(watch);
    };
  });

  // A copy wears the chip the dashboard gives a printer in the same state.
  const TONE: Record<CopyView, BadgeVariant> = {
    claimed: 'stateBusy',
    queued: 'stateIdle',
    printing: 'stateActive',
    done: 'stateFinished',
    failed: 'stateFault',
    blocked: 'stateAttention',
    refused: 'stateFault',
    gone: 'stateQuiet',
  };

  const count = (job: SharedJob, ...states: string[]): number =>
    job.copies.filter((copy) => states.includes(copy.state)).length;

  const person = (subject: string): string => subject.replace(/^user:/u, '');

  type InputEvent = Event & { currentTarget: HTMLInputElement };

  // The value of the choice that names no tag. A tag is never empty.
  const ALL = '';

  const typeLabel = (entry: { model: string; count: number }): string =>
    t('dispatch.pick.type_option', { model: entry.model, count: entry.count });

  // Why the list is empty: every type is on screen and nothing was typed,
  // no printer to ask, or an empty folder.
  const nothingHere = (): string => {
    if (farm.model === '') {
      return farm.models.length === 0
        ? 'dispatch.pick.no_types'
        : 'dispatch.pick.all_hint';
    }

    return farm.browsed.length === 0
      ? 'dispatch.pick.no_printers'
      : 'dispatch.pick.empty';
  };

  // The top folder of a printer's drive, and the toggle that stands for
  // every printer type. A printer type is never named like the second.
  const ROOT = 'usb';
  const EVERY = '*';

  // What the search covers, said in the box itself.
  const searchLabel = (): string => {
    if (farm.model === '') {
      return t('dispatch.pick.search_all');
    }

    const folder = farm.trail.at(-1)?.name;

    return folder === undefined
      ? t('dispatch.pick.search_type', { model: farm.model })
      : t('dispatch.pick.search', { folder });
  };

  // The quiet line of a file's card: its version, print time and size.
  const lineOf = (file: ShownFile): string =>
    [
      versionInName(file.name),
      file.estimatedSeconds === undefined
        ? undefined
        : durationText(file.estimatedSeconds),
      sizeText(file.size),
    ]
      .filter((part) => part !== undefined)
      .join(' · ');

  // What a file is, as labelled columns. A name that does not say a thing
  // shows a dash there.
  const NONE = '–';
  const detailsOf = (file: ShownFile): { label: string; value: string }[] => [
    { label: t('dispatch.col.type'), value: file.model },
    {
      label: t('dispatch.col.filament'),
      value: filamentInName(file.name) ?? NONE,
    },
    {
      label: t('dispatch.col.version'),
      value: versionInName(file.name) ?? NONE,
    },
    {
      label: t('dispatch.col.time'),
      value:
        file.estimatedSeconds === undefined
          ? NONE
          : durationText(file.estimatedSeconds),
    },
    { label: t('dispatch.col.size'), value: sizeText(file.size) },
    {
      label: t('dispatch.col.availability'),
      value: t('dispatch.pick.holders', {
        have: file.holders.length,
        of: file.asked,
      }),
    },
  ];

  const STATE_VARIANT: Record<PrinterStateTone, BadgeVariant> = {
    active: 'stateActive',
    busy: 'stateBusy',
    moving: 'stateMoving',
    ready: 'stateReady',
    finished: 'stateFinished',
    stopped: 'stateStopped',
    paused: 'statePaused',
    attention: 'stateAttention',
    fault: 'stateFault',
    idle: 'stateIdle',
    quiet: 'stateQuiet',
    offline: 'stateOffline',
  };

  const stateVariant = (state: string): BadgeVariant =>
    STATE_VARIANT[PRINTER_STATE_TONE[printerStateOf(state)]];

  const folderOf = (path: string): string =>
    path.slice(0, Math.max(0, path.lastIndexOf('/')));

  // A folder as the person reads it: without the drive's own name in front.
  const below = (path: string): string => path.split('/').slice(1).join('/');

  const sizeText = (bytes: number): string =>
    `${(bytes / 1_048_576).toFixed(1)} MB`;
</script>

<!-- A file in the list, drawn as the dashboard draws a printer: the type
     small and grey with the filament chip beside it, the name in bold, one
     quiet line of what the file is, and a thin bar of how many printers
     hold it. The name is what a person looks for, so nothing else is bold. -->
{#snippet fileCard(file: ShownFile)}
  {@const folder = below(folderOf(file.path))}
  {@const filament = filamentInName(file.name)}
  <span class="flex w-full flex-col gap-1">
    <span class="flex items-center justify-between gap-2">
      <span class="font-mono text-xs text-muted-foreground">{file.model}</span>
      {#if filament !== undefined}
        <Badge variant="outline" mono>{filament}</Badge>
      {/if}
    </span>
    <span class="text-sm font-semibold break-words" title={file.name}>
      {titleInName(file.name)}
    </span>
    {#if folderOf(file.path) !== farm.path}
      <span class="text-xs break-words text-muted-foreground">
        {folder.replaceAll('/', ' / ')}
      </span>
    {/if}
    <span class="font-mono text-xs break-words text-muted-foreground">
      {lineOf(file)}
    </span>
    <span
      class="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground"
    >
      <span>{t('dispatch.col.availability')}</span>
      <span class="font-mono tabular-nums">
        {t('dispatch.pick.holders_short', {
          have: file.holders.length,
          of: file.asked,
        })}
      </span>
    </span>
    <Progress
      size="sm"
      tone={file.holders.length === file.asked ? 'success' : 'muted'}
      value={file.asked === 0 ? 0 : (file.holders.length / file.asked) * 100}
      aria-label={t('dispatch.pick.holders', {
        have: file.holders.length,
        of: file.asked,
      })}
    />
  </span>
{/snippet}

<!-- What a file is: its name, where it lies when that is not the folder on
     screen, and under it six labelled columns. -->
{#snippet fileFacts(file: ShownFile, arrow: boolean)}
  {@const folder = below(folderOf(file.path))}
  <span class="flex items-start justify-between gap-2">
    <span class="flex min-w-0 flex-col gap-1">
      <span class="text-sm font-medium break-words" title={file.name}>
        {titleInName(file.name)}
      </span>
      {#if folderOf(file.path) !== farm.path}
        <span class="text-xs break-words text-muted-foreground">
          {folder.replaceAll('/', ' / ')}
        </span>
      {/if}
    </span>
    {#if arrow}
      <span aria-hidden="true" class="text-muted-foreground">›</span>
    {/if}
  </span>
  <span
    class="mt-auto grid grid-cols-3 gap-x-3 gap-y-2 border-t border-border pt-2 lg:grid-cols-2"
  >
    {#each detailsOf(file) as part (part.label)}
      <span class="flex min-w-0 flex-col">
        <span class="text-xs text-muted-foreground">
          {part.label}
        </span>
        <span class="text-xs break-words">{part.value}</span>
      </span>
    {/each}
  </span>
{/snippet}

<!-- One printer of the plan: its name and loaded filament, then the chip of its state, as the
     dashboard draws it, and what the plan does with it. -->
{#snippet planRow(printer: Candidate, tone: BadgeVariant, verdict: string)}
  {@const place = placeOf(printer.tags)}
  <li
    class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-border px-3 py-2"
  >
    <div class="flex min-w-0 flex-col">
      <span class="text-sm">{printer.name}</span>
      <span class="text-xs text-muted-foreground">
        {#if place !== undefined}
          {t('dispatch.plan.rack', { id: place.id })} ·
        {/if}
        {printer.materials.length === 0
          ? t('dispatch.plan.loaded_none')
          : t('dispatch.plan.loaded', {
              materials: printer.materials.join(', '),
            })}
      </span>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-1">
      <Badge variant={stateVariant(printer.state)}>{printer.state}</Badge>
      {#if verdict !== ''}
        <Badge variant={tone}>{verdict}</Badge>
      {/if}
    </div>
  </li>
{/snippet}

<div class="flex flex-col gap-4">
  <PageHeader title={t('dispatch.page.title')} />

  {#if farm.fault !== undefined}
    <Alert variant="destructive">
      <AlertTitle>{t('dispatch.fault.title')}</AlertTitle>
      <AlertDescription>
        {t('dispatch.fault.body', { code: farm.fault })}
      </AlertDescription>
    </Alert>
  {/if}

  {#if farm.shared.jobs.length > 0}
    <Card>
      <CardContent class="flex flex-col gap-4">
        {#each farm.shared.jobs as job, index (job.id)}
          {@const finished = farm.isFinished(job)}
          <section
            class="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0"
          >
            <!-- On a phone the name and counts take the full width, and the
                 controls stand in a row of their own under them. -->
            <div
              class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <div class="flex min-w-0 flex-1 flex-col">
                <p class="text-sm font-medium break-words">
                  {t('dispatch.queue.heading', {
                    place: index + 1,
                    name: job.name,
                  })}
                  {#if job.state === 'cancelled'}
                    <Badge variant="outline"
                      >{t('dispatch.queue.cancelled')}</Badge
                    >
                  {:else if finished && count(job, 'failed') > 0}
                    <Badge variant="stateFault"
                      >{t('dispatch.queue.failed')}</Badge
                    >
                  {:else if finished}
                    <Badge variant="success"
                      >{t('dispatch.queue.finished')}</Badge
                    >
                  {/if}
                </p>
                <p class="text-xs text-muted-foreground">
                  {t(
                    job.quantity === 1
                      ? 'dispatch.queue.counts_one'
                      : 'dispatch.queue.counts',
                    {
                      model:
                        job.tag === undefined
                          ? job.model
                          : `${job.model}, ${job.tag}`,
                      quantity: job.quantity,
                      done: count(job, 'done'),
                      printing: count(job, 'printing'),
                      staged: count(job, 'queued', 'claimed'),
                      waiting: job.remaining,
                      failed: count(job, 'failed'),
                      by: person(job.created_by),
                    },
                  )}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                {#if job.state === 'open' && !finished}
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={farm.busy || index === 0}
                    aria-label={t('dispatch.queue.up', { name: job.name })}
                    onclick={() => void farm.move(job, -1)}
                  >
                    {t('dispatch.queue.up_short')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={farm.busy ||
                      index === farm.shared.jobs.length - 1}
                    aria-label={t('dispatch.queue.down', { name: job.name })}
                    onclick={() => void farm.move(job, 1)}
                  >
                    {t('dispatch.queue.down_short')}
                  </Button>
                  <div class="ms-auto w-20 sm:ms-0">
                    <Input
                      type="number"
                      min={Math.max(1, job.quantity - job.remaining)}
                      step="1"
                      size="sm"
                      class="text-center tabular-nums"
                      aria-label={t('dispatch.queue.quantity', {
                        name: job.name,
                      })}
                      value={job.quantity}
                      disabled={farm.busy}
                      onchange={(event: InputEvent) => {
                        const wanted = Math.floor(
                          Number(event.currentTarget.value),
                        );
                        if (
                          Number.isFinite(wanted) &&
                          wanted !== job.quantity
                        ) {
                          void farm.setQuantity(job, wanted);
                        }
                      }}
                    />
                  </div>
                {/if}
                {#if job.state === 'open' && !finished}
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={farm.busy}
                    onclick={() => void farm.cancel(job)}
                  >
                    {t('dispatch.queue.cancel')}
                  </Button>
                {:else if finished}
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={farm.busy}
                    onclick={() => void farm.remove(job)}
                  >
                    {t('dispatch.queue.remove')}
                  </Button>
                {/if}
              </div>
            </div>
            {#if job.copies.length > 0}
              <ul class="flex flex-col">
                {#each job.copies as copy (copy.id)}
                  {@const view = farm.viewOf(copy)}
                  <li
                    class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border py-2"
                  >
                    <div class="flex min-w-0 flex-col">
                      <span class="text-sm">{copy.printer}</span>
                      {#if view === 'refused'}
                        <span class="text-xs break-words text-muted-foreground"
                          >{copy.refusal ?? ''}</span
                        >
                      {:else if view === 'blocked'}
                        <span class="text-xs break-words text-muted-foreground">
                          {t('dispatch.queue.blocked', {
                            detail:
                              farm.entries.get(copy.entry_id ?? '')?.detail ??
                              '',
                          })}
                        </span>
                      {/if}
                    </div>
                    <div class="flex flex-wrap items-center justify-end gap-2">
                      <Badge variant={TONE[view]}
                        >{t(`dispatch.status.${view}`)}</Badge
                      >
                      {#if view === 'blocked'}
                        <Button
                          variant="secondary"
                          size="compact"
                          disabled={farm.busy}
                          onclick={() => void farm.removeCopy(job, copy)}
                        >
                          {t('dispatch.queue.unblock')}
                        </Button>
                      {/if}
                    </div>
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
        {/each}
      </CardContent>
    </Card>
  {/if}

  {#if farm.picked === undefined}
    <Card>
      <CardHeader>
        <div class="flex w-full items-center justify-between gap-2">
          <CardTitle>{t('dispatch.pick.title')}</CardTitle>
          <Button
            variant="ghost"
            class="min-h-11 shrink-0"
            disabled={farm.busy}
            aria-label={t('dispatch.pick.reread_named')}
            onclick={() => void farm.reread()}
          >
            <RefreshIcon class="size-4" aria-hidden="true" />
            {t('dispatch.pick.reread')}
          </Button>
        </div>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <!-- Search first, then the printer types: both stay put on every
             folder, so a type is one tap away from anywhere. -->
        <ListingSearch
          value={farm.search}
          onValue={(text: string) => void farm.find(text)}
          label={searchLabel()}
          placeholder={searchLabel()}
        />

        {#if farm.models.length > 0}
          <!-- The host's own toggle strip, so the picked type wears the
               selected fill every other page uses. -->
          <ToggleGroup
            type="single"
            variant="outline"
            class="flex w-full"
            aria-label={t('dispatch.pick.type')}
            disabled={farm.busy}
            value={farm.model === '' ? EVERY : farm.model}
            onValueChange={(value: string) => {
              // Pressing the picked type again goes back to its top folder.
              const next = value === '' ? farm.model : value;
              void farm.setModel(next === EVERY ? '' : next);
            }}
          >
            {#each farm.models as entry (entry.model)}
              <ToggleGroupItem
                value={entry.model}
                class="min-w-0 flex-1"
                aria-label={t('dispatch.pick.type_named', entry)}
              >
                {typeLabel(entry)}
              </ToggleGroupItem>
            {/each}
            {#if farm.models.length > 1}
              <ToggleGroupItem
                value={EVERY}
                class="min-w-0 flex-1"
                aria-label={t('dispatch.pick.all_named')}
              >
                {t('dispatch.pick.all')}
              </ToggleGroupItem>
            {/if}
          </ToggleGroup>
        {/if}

        {#if farm.model !== '' && farm.tags.length > 0}
          <Select
            value={farm.tag === '' ? ALL : farm.tag}
            disabled={farm.busy}
            onValueChange={(value: string) =>
              void farm.setTag(value === ALL ? '' : value)}
            items={[
              { value: ALL, label: t('dispatch.pick.tag_all') },
              ...farm.tags.map((tag) => ({ value: tag, label: tag })),
            ]}
          >
            <SelectTrigger aria-label={t('dispatch.pick.tag')} class="w-fit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent aria-label={t('dispatch.pick.tag')}>
              <SelectItem value={ALL}>{t('dispatch.pick.tag_all')}</SelectItem>
              {#each farm.tags as tag (tag)}
                <SelectItem value={tag}>{tag}</SelectItem>
              {/each}
            </SelectContent>
          </Select>
        {/if}

        {#if farm.model !== ''}
          <FolderTrail
            crumbs={[
              { label: farm.model, path: ROOT },
              ...farm.trail.map((crumb) => ({
                label: crumb.name,
                path: crumb.path,
              })),
            ]}
            label={t('dispatch.pick.trail')}
            onOpen={(path: string) => void farm.open(path)}
          />
        {/if}

        {#if farm.searching}
          <div class="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner size="sm" />
            {t('dispatch.pick.searching')}
          </div>
        {/if}

        {#if farm.model !== '' && farm.tree === undefined}
          <ListingSkeleton
            label={t('dispatch.pick.reading', { count: farm.browsed.length })}
            rows={4}
          />
        {:else}
          {#if farm.shown.silent.length > 0}
            <Alert variant="warning">
              <AlertDescription>
                {t('dispatch.pick.silent', {
                  printers: farm.shown.silent.join(', '),
                })}
              </AlertDescription>
            </Alert>
          {/if}

          {#if farm.search.trim() !== '' && !farm.searching && farm.shown.files.length > 0}
            <ListingSearchSummary
              class="justify-between"
              summary={t('dispatch.pick.found', {
                count: farm.shown.files.length,
              })}
              clearLabel={t('dispatch.pick.clear')}
              onClear={() => void farm.find('')}
            />
          {/if}

          {#if farm.shown.folders.length === 0 && farm.shown.files.length === 0}
            {#if farm.searching}
              <!-- The search still reads the folders. -->
            {:else if farm.search.trim() !== ''}
              <ListingNoMatch
                heading={t('dispatch.pick.no_match')}
                headingLevel="h3"
                clearLabel={t('dispatch.pick.clear')}
                onClear={() => void farm.find('')}
              />
            {:else}
              <EmptyState size="sm" heading={t(nothingHere())} />
            {/if}
          {:else}
            <!-- Folders one under another, as a printer lists them on its own
                 screen, then one card for each file. -->
            {#if farm.shown.folders.length > 0}
              <ul class="flex flex-col gap-1">
                {#each farm.shown.folders as folder (folder.path)}
                  <li>
                    <Button
                      variant="secondary"
                      class="min-h-12 w-full"
                      disabled={farm.busy}
                      onclick={() => void farm.open(folder.path)}
                    >
                      <span
                        class="flex w-full items-center justify-between gap-2"
                      >
                        <span class="flex min-w-0 items-center gap-2">
                          <FolderIcon
                            class="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span class="min-w-0 truncate">{folder.name}</span>
                        </span>
                        <ChevronRightIcon
                          class="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </span>
                    </Button>
                  </li>
                {/each}
              </ul>
            {/if}
            <ul
              class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
            >
              {#each farm.shown.files as file (`${file.model}:${file.path}:${String(file.size)}`)}
                <li class="flex">
                  <!-- The whole card opens the file: quantity and printers
                       come on the next screen. -->
                  <Tile
                    radius="md"
                    class="w-full"
                    disabled={farm.busy}
                    label={t('dispatch.pick.select_named', {
                      name: file.name,
                    })}
                    onclick={() => void farm.pick(file)}
                  >
                    {@render fileCard(file)}
                  </Tile>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </CardContent>
    </Card>
  {/if}

  {#if farm.picked !== undefined}
    {@const picked = farm.picked}
    {@const plan = farm.pickedPlan}
    <Card>
      <CardHeader>
        <Button
          variant="ghost"
          class="min-h-11 w-fit"
          onclick={() => {
            farm.back();
          }}
        >
          <ChevronLeftIcon class="size-4" aria-hidden="true" />
          {t('dispatch.plan.back')}
        </Button>
      </CardHeader>
      <!-- On a wide screen the file, its quantity and Dispatch stay in a
           narrow panel at the left while the printers scroll beside it. -->
      <CardContent
        class="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-8"
      >
        <div class="flex flex-col gap-4 lg:sticky lg:top-4 lg:w-sm lg:shrink-0">
          <div class="flex flex-col gap-2">
            {@render fileFacts(picked.file, false)}
          </div>

          <QuantityStepper
            value={picked.quantity}
            label={t('dispatch.pick.copies_of', { name: picked.file.name })}
            max={MAX_COPIES}
            disabled={farm.busy && plan !== undefined}
            onchange={(value: number) => {
              farm.setPicked(value);
            }}
          >
            <!-- Above the printers, so a long list never has to be scrolled to
               reach it. Grey until there is a quantity to send. -->
            <Button
              class="min-h-11 w-full"
              variant={picked.quantity === 0 || plan === undefined
                ? 'secondary'
                : 'default'}
              disabled={farm.busy ||
                plan === undefined ||
                picked.quantity === 0}
              onclick={() => void farm.dispatch()}
            >
              {#if farm.busy && plan !== undefined}<Spinner
                  size="sm"
                  tone="inherit"
                />{/if}
              {t('dispatch.plan.confirm')}
            </Button>
          </QuantityStepper>
        </div>

        <div class="min-w-0 flex-1">
          {#if plan === undefined}
            {#if farm.fault === undefined}
              <ListingSkeleton label={t('dispatch.plan.asking')} rows={3} />
            {/if}
          {:else}
            <section class="flex flex-col gap-3">
              <h3 class="text-sm font-medium">{t('dispatch.plan.title')}</h3>
              {#if picked.quantity > 0}
                <p class="text-sm break-words">
                  {t('dispatch.plan.summary', {
                    now: plan.chosen.length,
                    wanted: picked.quantity,
                  })}
                </p>
              {/if}

              {#if plan.shortfall > 0}
                <Alert variant="info">
                  <AlertDescription>
                    {t(
                      plan.shortfall === 1
                        ? 'dispatch.plan.waits_one'
                        : 'dispatch.plan.waits',
                      { count: plan.shortfall },
                    )}
                  </AlertDescription>
                </Alert>
              {/if}

              <ul class="grid grid-cols-1 gap-2 xl:grid-cols-2 2xl:grid-cols-3">
                <!-- Every chosen printer is ready, so its print starts as soon
                   as it is added. -->
                {#each plan.chosen as printer (printer.deviceId)}
                  {@render planRow(
                    printer,
                    'stateReady',
                    t('dispatch.plan.starts_now'),
                  )}
                {/each}
                <!-- A ready printer the quantity does not reach. Before a
                   quantity is set that is every ready printer, and its own
                   READY state says all there is to say. -->
                {#each plan.spare as printer (printer.deviceId)}
                  {@render planRow(
                    printer,
                    'stateQuiet',
                    picked.quantity === 0 ? '' : t('dispatch.plan.spare'),
                  )}
                {/each}
                {#each plan.refused as row (row.candidate.deviceId)}
                  <!-- A printer that only waits to be ready is the one a person
                     can do something about, so it stands out. -->
                  {@render planRow(
                    row.candidate,
                    row.reason === 'not_ready'
                      ? 'stateAttention'
                      : 'stateQuiet',
                    t(`dispatch.refusal.${row.reason}`),
                  )}
                {/each}
              </ul>
            </section>
          {/if}
        </div>
      </CardContent>
    </Card>
  {/if}
</div>
