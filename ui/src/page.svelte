<script lang="ts">
  import {
    Alert,
    AlertDescription,
    AlertTitle,
    Badge,
    Button,
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    Input,
    PageHeader,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
  } from '@prusa/connect-ui/primitives';
  import { onMount } from 'svelte';

  import { fleetOn } from './data/farm';
  import { queueOn } from './data/queue';
  import { sharedOn, type SharedJob } from './data/shared';
  import { durationText, titleInName, versionInName } from './domain/filename';
  import { type CopyView, FarmState, MAX_COPIES } from './farm-state.svelte';
  import { heldHost } from './host';
  import QuantityPicker from './quantity-picker.svelte';

  const host = heldHost();
  const t = host.t;

  const farm = new FarmState({
    fleet: fleetOn(host.client),
    queues: queueOn(host.client.transport),
    shared: sharedOn(host.client.transport, host.namespace),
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

  const TONE: Record<
    CopyView,
    'secondary' | 'info' | 'success' | 'destructive' | 'warning' | 'outline'
  > = {
    claimed: 'secondary',
    queued: 'secondary',
    printing: 'info',
    done: 'success',
    failed: 'destructive',
    blocked: 'warning',
    refused: 'destructive',
    gone: 'outline',
  };

  const count = (job: SharedJob, ...states: string[]): number =>
    job.copies.filter((copy) => states.includes(copy.state)).length;

  const person = (subject: string): string => subject.replace(/^user:/u, '');

  type InputEvent = Event & { currentTarget: HTMLInputElement };

  // The value of the choice that names no tag. A tag is never empty.
  const ALL = '';

  const typeLabel = (entry: { model: string; count: number }): string =>
    t('dispatch.pick.type_option', { model: entry.model, count: entry.count });

  const sizeText = (bytes: number): string =>
    `${(bytes / 1_048_576).toFixed(1)} MB`;
</script>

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
                <p class="text-sm font-medium break-all">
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
              <Table>
                <TableBody>
                  {#each job.copies as copy (copy.id)}
                    {@const view = farm.viewOf(copy)}
                    <TableRow>
                      <TableCell>{copy.printer}</TableCell>
                      <TableCell>
                        <Badge variant={TONE[view]}
                          >{t(`dispatch.status.${view}`)}</Badge
                        >
                      </TableCell>
                      <TableCell
                        class="text-sm break-all text-muted-foreground"
                      >
                        {#if view === 'refused'}
                          {copy.refusal ?? ''}
                        {:else if view === 'blocked'}
                          {t('dispatch.queue.blocked', {
                            detail:
                              farm.entries.get(copy.entry_id ?? '')?.detail ??
                              '',
                          })}
                        {/if}
                      </TableCell>
                      <TableCell class="text-end">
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
                      </TableCell>
                    </TableRow>
                  {/each}
                </TableBody>
              </Table>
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
        <CardTitle>{t('dispatch.pick.title')}</CardTitle>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <div class="flex flex-wrap items-end gap-3">
          <Select
            value={farm.model}
            disabled={farm.busy}
            onValueChange={(value: string) => void farm.setModel(value)}
            items={farm.models.map((entry) => ({
              value: entry.model,
              label: typeLabel(entry),
            }))}
          >
            <SelectTrigger aria-label={t('dispatch.pick.type')} class="w-fit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent aria-label={t('dispatch.pick.type')}>
              {#each farm.models as entry (entry.model)}
                <SelectItem value={entry.model}>{typeLabel(entry)}</SelectItem>
              {/each}
            </SelectContent>
          </Select>

          {#if farm.tags.length > 0}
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
                <SelectItem value={ALL}>{t('dispatch.pick.tag_all')}</SelectItem
                >
                {#each farm.tags as tag (tag)}
                  <SelectItem value={tag}>{tag}</SelectItem>
                {/each}
              </SelectContent>
            </Select>
          {/if}

          <Input
            type="search"
            class="min-w-48 flex-1"
            aria-label={t('dispatch.pick.search')}
            placeholder={t('dispatch.pick.search')}
            value={farm.search}
            oninput={(event: InputEvent) => {
              farm.search = event.currentTarget.value;
            }}
          />

          <Button
            variant="secondary"
            disabled={farm.busy}
            onclick={() => void farm.reread()}
          >
            {t('dispatch.pick.reread')}
          </Button>
        </div>

        <nav
          class="flex flex-wrap items-center gap-1 text-sm"
          aria-label={t('dispatch.pick.trail')}
        >
          {#each farm.trail as crumb, index (crumb.path)}
            {#if index > 0}<span class="text-muted-foreground">/</span>{/if}
            <Button
              variant="link"
              size="compact"
              disabled={farm.busy || crumb.path === farm.path}
              onclick={() => void farm.open(crumb.path)}
            >
              {crumb.name}
            </Button>
          {/each}
        </nav>

        {#if farm.tree === undefined}
          <div class="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner size="sm" />
            {t('dispatch.pick.reading', { count: farm.browsed.length })}
          </div>
        {:else}
          {#if farm.tree.silent.length > 0}
            <Alert variant="warning">
              <AlertDescription>
                {t('dispatch.pick.silent', {
                  printers: farm.tree.silent.join(', '),
                })}
              </AlertDescription>
            </Alert>
          {/if}

          {#if farm.shown.folders.length === 0 && farm.shown.files.length === 0}
            <p class="text-sm text-muted-foreground">
              {t(
                farm.browsed.length === 0
                  ? 'dispatch.pick.no_printers'
                  : 'dispatch.pick.empty',
              )}
            </p>
          {:else}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('dispatch.col.name')}</TableHead>
                  <TableHead>{t('dispatch.col.version')}</TableHead>
                  <TableHead>{t('dispatch.col.time')}</TableHead>
                  <TableHead>{t('dispatch.col.size')}</TableHead>
                  <TableHead>{t('dispatch.col.on')}</TableHead>
                  <TableHead class="text-end"
                    >{t('dispatch.col.quantity')}</TableHead
                  >
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each farm.shown.folders as folder (folder.path)}
                  <TableRow>
                    <TableCell colspan={6}>
                      <Button
                        variant="link"
                        size="compact"
                        disabled={farm.busy}
                        onclick={() => void farm.open(folder.path)}
                      >
                        {t('dispatch.pick.folder', { name: folder.name })}
                      </Button>
                    </TableCell>
                  </TableRow>
                {/each}
                {#each farm.shown.files as file (`${file.path}:${String(file.size)}`)}
                  {@const copies = farm.wantedOf(file)}
                  <TableRow data-state={copies > 0 ? 'selected' : undefined}>
                    <TableCell title={file.name}
                      >{titleInName(file.name)}</TableCell
                    >
                    <TableCell>{versionInName(file.name) ?? ''}</TableCell>
                    <TableCell>
                      {file.estimatedSeconds === undefined
                        ? ''
                        : durationText(file.estimatedSeconds)}
                    </TableCell>
                    <TableCell>{sizeText(file.size)}</TableCell>
                    <TableCell>
                      {t('dispatch.pick.holders', {
                        have: file.holders.length,
                        of: farm.tree.asked,
                      })}
                    </TableCell>
                    <TableCell class="text-end">
                      <QuantityPicker
                        value={copies}
                        label={t('dispatch.pick.copies_of', {
                          name: file.name,
                        })}
                        title={titleInName(file.name)}
                        max={MAX_COPIES}
                        disabled={farm.busy}
                        onchange={(value: number) => {
                          farm.setWanted(file, value);
                        }}
                      />
                    </TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/if}
        {/if}
      </CardContent>
    </Card>

    {#if farm.basket.length > 0}
      <Card>
        <CardContent class="flex flex-col gap-3">
          <ul class="flex flex-col gap-1 text-sm">
            {#each farm.basket as item (`${item.file.path}:${String(item.file.size)}`)}
              <li class="flex flex-wrap items-baseline gap-2">
                <span class="font-medium tabular-nums"
                  >{t('dispatch.basket.times', { count: item.quantity })}</span
                >
                <span title={item.file.path}>{titleInName(item.file.name)}</span
                >
                <span class="text-muted-foreground">
                  {[
                    versionInName(item.file.name),
                    item.file.estimatedSeconds === undefined
                      ? undefined
                      : durationText(item.file.estimatedSeconds),
                    item.tag === '' ? item.model : `${item.model}, ${item.tag}`,
                  ]
                    .filter((part) => part !== undefined)
                    .join(' · ')}
                </span>
              </li>
            {/each}
          </ul>
          <div class="flex flex-wrap gap-2">
            <Button disabled={farm.busy} onclick={() => void farm.preview()}>
              {#if farm.busy}<Spinner size="sm" tone="inherit" />{/if}
              {t('dispatch.basket.preview', { count: farm.total })}
            </Button>
            <Button
              variant="secondary"
              disabled={farm.busy}
              onclick={() => {
                farm.clear();
              }}
            >
              {t('dispatch.basket.clear')}
            </Button>
          </div>
        </CardContent>
      </Card>
    {/if}
  {/if}

  {#if farm.step === 'preview'}
    <Card>
      <CardHeader>
        <CardTitle>{t('dispatch.plan.title')}</CardTitle>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        {#each farm.plans as job (`${job.file.path}:${String(job.file.size)}`)}
          <section class="flex flex-col gap-3">
            <p class="text-sm font-medium break-all">
              {t('dispatch.plan.summary', {
                file: job.file.name,
                now: job.plan.chosen.length,
                wanted: job.quantity,
              })}
            </p>

            {#if job.plan.shortfall > 0}
              <Alert variant="info">
                <AlertDescription>
                  {t('dispatch.plan.waits', { count: job.plan.shortfall })}
                </AlertDescription>
              </Alert>
            {/if}

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('dispatch.col.printer')}</TableHead>
                  <TableHead>{t('dispatch.col.state')}</TableHead>
                  <TableHead>{t('dispatch.col.queue')}</TableHead>
                  <TableHead>{t('dispatch.col.plan')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {#each job.plan.chosen as printer (printer.deviceId)}
                  <TableRow>
                    <TableCell>{printer.name}</TableCell>
                    <TableCell>{printer.state}</TableCell>
                    <TableCell>
                      {t('dispatch.plan.queue', {
                        count: printer.queued,
                        time: durationText(printer.loadSeconds),
                      })}
                    </TableCell>
                    <TableCell>
                      <Badge variant="success"
                        >{t('dispatch.plan.gets_copy')}</Badge
                      >
                      {#if printer.ready && printer.free && printer.queued === 0}
                        <Badge variant="warning"
                          >{t('dispatch.plan.starts_now')}</Badge
                        >
                      {/if}
                    </TableCell>
                  </TableRow>
                {/each}
                {#each job.plan.spare as printer (printer.deviceId)}
                  <TableRow>
                    <TableCell>{printer.name}</TableCell>
                    <TableCell>{printer.state}</TableCell>
                    <TableCell>
                      {t('dispatch.plan.queue', {
                        count: printer.queued,
                        time: durationText(printer.loadSeconds),
                      })}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{t('dispatch.plan.spare')}</Badge
                      >
                    </TableCell>
                  </TableRow>
                {/each}
                {#each job.plan.refused as row (row.candidate.deviceId)}
                  <TableRow>
                    <TableCell>{row.candidate.name}</TableCell>
                    <TableCell>{row.candidate.state}</TableCell>
                    <TableCell></TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {t(`dispatch.refusal.${row.reason}`)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          </section>
        {/each}

        <div class="flex flex-wrap gap-2">
          <Button disabled={farm.busy} onclick={() => void farm.submit()}>
            {#if farm.busy}<Spinner size="sm" tone="inherit" />{/if}
            {t('dispatch.plan.confirm', { count: farm.total })}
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
