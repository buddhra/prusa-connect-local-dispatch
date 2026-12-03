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
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
    ToggleGroup,
    ToggleGroupItem,
  } from '@prusa/connect-ui/primitives';
  import {
    PRINTER_STATE_TONE,
    type PrinterStateTone,
    printerStateOf,
  } from '@prusa/connect-ui/domain';
  import { onMount } from 'svelte';

  import { fleetOn } from './data/farm';
  import { queueOn } from './data/queue';
  import { sharedOn, type SharedJob } from './data/shared';
  import { durationText, titleInName, versionInName } from './domain/filename';
  import type { Candidate } from './domain/plan';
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

  onMount(() => {
    void farm.load();
    const timer = setInterval(() => void farm.pass(), PASS_MS);

    return () => {
      clearInterval(timer);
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

  const detailsOf = (file: ShownFile): string[] =>
    [
      versionInName(file.name),
      file.estimatedSeconds === undefined
        ? undefined
        : durationText(file.estimatedSeconds),
      sizeText(file.size),
      t('dispatch.pick.holders', { have: file.holders.length, of: file.asked }),
    ].filter((part) => part !== undefined);

  const queueText = (printer: Candidate): string =>
    t('dispatch.plan.queue', {
      count: printer.queued,
      time: durationText(printer.loadSeconds),
    });

  // The chip a printer's state wears, the same one the dashboard gives it.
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

  // Whether the printer is marked ready in Print queue: its bed is clear.
  const readyText = (printer: { ready: boolean }): string =>
    t(printer.ready ? 'dispatch.plan.ready' : 'dispatch.plan.not_ready');

  // The small line under a printer's name in the plan. A printer refused
  // only for not being ready says so in its chip, so the line does not
  // repeat it.
  const subtext = (
    printer: Candidate,
    load: boolean,
    verdict: string,
  ): string => {
    if (verdict === t('dispatch.refusal.not_ready')) {
      return printer.queued > 0 ? queueText(printer) : '';
    }

    return load
      ? `${readyText(printer)} · ${queueText(printer)}`
      : readyText(printer);
  };

  const folderOf = (path: string): string =>
    path.slice(0, Math.max(0, path.lastIndexOf('/')));

  // A folder as the person reads it: without the drive's own name in front.
  const below = (path: string): string => path.split('/').slice(1).join('/');

  const sizeText = (bytes: number): string =>
    `${(bytes / 1_048_576).toFixed(1)} MB`;
</script>

<!-- One printer of the plan: its name and whether it is ready, then the chip
     of its state, as the dashboard draws it, and what the plan does with it. -->
{#snippet planRow(
  printer: Candidate,
  load: boolean,
  tone: BadgeVariant,
  verdict: string,
)}
  <li
    class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border py-2"
  >
    <div class="flex min-w-0 flex-col">
      <span class="text-sm">{printer.name}</span>
      <span class="text-xs text-muted-foreground">
        {subtext(printer, load, verdict)}
      </span>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-1">
      <Badge variant={stateVariant(printer.state)}>{printer.state}</Badge>
      <Badge variant={tone}>{verdict}</Badge>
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
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex min-w-64 flex-1 flex-col">
                <p class="text-sm font-medium break-words">
                  {t('dispatch.queue.heading', {
                    place: index + 1,
                    name: job.name,
                  })}
                  {#if job.state === 'cancelled'}
                    <Badge variant="outline"
                      >{t('dispatch.queue.cancelled')}</Badge
                    >
                  {:else if finished}
                    <Badge variant="success"
                      >{t('dispatch.queue.finished')}</Badge
                    >
                  {/if}
                </p>
                <p class="text-xs text-muted-foreground">
                  {t('dispatch.queue.counts', {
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
                  })}
                </p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                {#if job.state === 'open' && !finished}
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={farm.busy || index === 0}
                    aria-label={t('dispatch.queue.up', { name: job.name })}
                    onclick={() => void farm.move(job, -1)}
                  >
                    {t('dispatch.queue.up_short')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={farm.busy ||
                      index === farm.shared.jobs.length - 1}
                    aria-label={t('dispatch.queue.down', { name: job.name })}
                    onclick={() => void farm.move(job, 1)}
                  >
                    {t('dispatch.queue.down_short')}
                  </Button>
                  <div class="w-20">
                    <Input
                      type="number"
                      min={Math.max(1, job.quantity - job.remaining)}
                      step="1"
                      size="sm"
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

  {#if farm.submitted !== undefined}
    <Alert variant="success">
      <AlertDescription>
        {t(
          farm.submitted.jobs === 1
            ? 'dispatch.submitted'
            : 'dispatch.submitted_many',
          {
            name: farm.submitted.name,
            jobs: farm.submitted.jobs,
            quantity: farm.submitted.quantity,
            sent: farm.submitted.sent,
            waiting: farm.submitted.quantity - farm.submitted.sent,
          },
        )}
      </AlertDescription>
    </Alert>
  {/if}

  {#if farm.step === 'pick'}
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
            <!-- One card for each file, so nothing is wider than a phone. -->
            {#if farm.shown.folders.length > 0}
              <ul class="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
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
                        <span class="min-w-0 truncate"
                          >{t('dispatch.pick.folder', {
                            name: folder.name,
                          })}</span
                        >
                        <span aria-hidden="true" class="text-muted-foreground"
                          >›</span
                        >
                      </span>
                    </Button>
                  </li>
                {/each}
              </ul>
            {/if}
            <ul class="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {#each farm.shown.files as file (`${file.model}:${file.path}:${String(file.size)}`)}
                {@const copies = farm.wantedOf(file)}
                {@const folder = below(folderOf(file.path))}
                <li
                  class={[
                    'flex flex-col gap-2 rounded-md border p-3',
                    copies > 0 ? 'border-primary' : 'border-border',
                  ]}
                >
                  <div class="flex items-start justify-between gap-2">
                    <div class="flex min-w-0 flex-col gap-1 pt-1">
                      <p
                        class="text-sm font-medium break-words"
                        title={file.name}
                      >
                        {titleInName(file.name)}
                      </p>
                      {#if farm.model === '' || folderOf(file.path) !== farm.path}
                        <p
                          class="flex flex-wrap items-center gap-1 text-xs break-words text-muted-foreground"
                        >
                          {#if farm.model === ''}
                            <Badge variant="outline" mono>{file.model}</Badge>
                          {/if}
                          {folder.replaceAll('/', ' / ')}
                        </p>
                      {/if}
                    </div>
                    <Button
                      variant={copies > 0 ? 'default' : 'secondary'}
                      class="min-h-11 shrink-0"
                      disabled={farm.busy || copies === 0}
                      aria-label={t('dispatch.pick.add_named', {
                        name: file.name,
                      })}
                      onclick={() => void farm.preview(file)}
                    >
                      {t('dispatch.pick.add')}
                    </Button>
                  </div>
                  <QuantityStepper
                    value={copies}
                    label={t('dispatch.pick.copies_of', { name: file.name })}
                    max={MAX_COPIES}
                    disabled={farm.busy}
                    onchange={(value: number) => {
                      farm.setWanted(file, value);
                    }}
                  />
                  <!-- What the file is, along the bottom, spread over the width. -->
                  <ul
                    class="mt-auto flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground"
                  >
                    {#each detailsOf(file) as part, at (at)}
                      <li>{part}</li>
                    {/each}
                  </ul>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </CardContent>
    </Card>
  {/if}

  {#if farm.step === 'preview'}
    <Card>
      <CardHeader>
        <CardTitle>{t('dispatch.plan.title')}</CardTitle>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        {#each farm.plans as job (`${job.file.path}:${String(job.file.size)}`)}
          <section class="flex flex-col gap-3">
            <p class="text-sm font-medium break-words">
              {t('dispatch.plan.summary', {
                file: job.file.name,
                now: job.plan.chosen.length,
                wanted: job.quantity,
              })}
            </p>

            {#if job.plan.shortfall > 0}
              <Alert variant="info">
                <AlertDescription>
                  {t(
                    job.plan.shortfall === 1
                      ? 'dispatch.plan.waits_one'
                      : 'dispatch.plan.waits',
                    { count: job.plan.shortfall },
                  )}
                </AlertDescription>
              </Alert>
            {/if}

            <ul class="flex flex-col">
              <!-- Every chosen printer is ready, so its print starts as soon
                   as it is added. -->
              {#each job.plan.chosen as printer (printer.deviceId)}
                {@render planRow(
                  printer,
                  true,
                  'stateReady',
                  t('dispatch.plan.starts_now'),
                )}
              {/each}
              {#each job.plan.spare as printer (printer.deviceId)}
                {@render planRow(
                  printer,
                  true,
                  'stateQuiet',
                  t('dispatch.plan.spare'),
                )}
              {/each}
              {#each job.plan.refused as row (row.candidate.deviceId)}
                <!-- A printer that only waits to be ready is the one a person
                     can do something about, so it stands out. -->
                {@render planRow(
                  row.candidate,
                  false,
                  row.reason === 'not_ready' ? 'stateAttention' : 'stateQuiet',
                  t(`dispatch.refusal.${row.reason}`),
                )}
              {/each}
            </ul>
          </section>
        {/each}

        <div class="flex flex-wrap gap-2">
          <Button disabled={farm.busy} onclick={() => void farm.submit()}>
            {#if farm.busy}<Spinner size="sm" tone="inherit" />{/if}
            {t('dispatch.plan.confirm', {
              count: farm.plans.reduce((sum, job) => sum + job.quantity, 0),
            })}
          </Button>
          <Button
            variant="secondary"
            disabled={farm.busy}
            onclick={() => {
              farm.back();
            }}
          >
            {t('dispatch.plan.back')}
          </Button>
        </div>
      </CardContent>
    </Card>
  {/if}
</div>
