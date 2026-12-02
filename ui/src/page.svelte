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
  import { durationText, versionInName } from './domain/filename';
  import { type CopyStatus, statusOf } from './domain/jobs';
  import { FarmState } from './farm-state.svelte';
  import { heldHost } from './host';

  const host = heldHost();
  const t = host.t;

  const farm = new FarmState({
    fleet: fleetOn(host.client),
    queues: queueOn(host.client.transport),
    store: host.store,
  });

  // The queues change while the page is open, so the jobs are read again.
  const REFRESH_MS = 20_000;

  onMount(() => {
    void farm.load();
    const timer = setInterval(() => void farm.refreshJobs(), REFRESH_MS);

    return () => {
      clearInterval(timer);
    };
  });

  const TONE: Record<
    CopyStatus,
    'secondary' | 'info' | 'success' | 'destructive' | 'warning' | 'outline'
  > = {
    waiting: 'secondary',
    sending: 'info',
    printing: 'info',
    done: 'success',
    failed: 'destructive',
    blocked: 'warning',
    refused: 'destructive',
    gone: 'outline',
  };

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
                  <TableHead></TableHead>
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
                  {@const isPicked =
                    farm.picked?.path === file.path &&
                    farm.picked.size === file.size}
                  <TableRow data-state={isPicked ? 'selected' : undefined}>
                    <TableCell class="break-all">{file.name}</TableCell>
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
                      <Button
                        variant={isPicked ? 'default' : 'secondary'}
                        size="compact"
                        onclick={() => {
                          farm.pick(file);
                        }}
                      >
                        {t(
                          isPicked
                            ? 'dispatch.pick.picked'
                            : 'dispatch.pick.pick',
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                {/each}
              </TableBody>
            </Table>
          {/if}
        {/if}
      </CardContent>
    </Card>

    {#if farm.picked !== undefined}
      <Card>
        <CardHeader>
          <CardTitle>{t('dispatch.quantity.title')}</CardTitle>
        </CardHeader>
        <CardContent class="flex flex-wrap items-end gap-3">
          <p class="basis-full text-sm break-all">{farm.picked.path}</p>
          <Input
            type="number"
            min="1"
            step="1"
            class="w-28"
            aria-label={t('dispatch.quantity.label')}
            value={farm.quantity}
            oninput={(event: InputEvent) => {
              farm.quantity = Math.max(
                1,
                Math.floor(Number(event.currentTarget.value) || 1),
              );
            }}
          />
          <span class="text-sm text-muted-foreground">
            {t('dispatch.quantity.label')}
          </span>
          <Button disabled={farm.busy} onclick={() => void farm.preview()}>
            {#if farm.busy}<Spinner size="sm" tone="inherit" />{/if}
            {t('dispatch.quantity.preview')}
          </Button>
        </CardContent>
      </Card>
    {/if}
  {/if}

  {#if farm.step === 'preview' && farm.picked !== undefined}
    <Card>
      <CardHeader>
        <CardTitle>{t('dispatch.plan.title')}</CardTitle>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <p class="text-sm break-all">
          {t('dispatch.plan.summary', {
            file: farm.picked.name,
            chosen: farm.plan.chosen.length,
            wanted: farm.quantity,
          })}
        </p>

        {#if farm.plan.shortfall > 0}
          <Alert variant="warning">
            <AlertTitle>
              {t('dispatch.plan.shortfall_title', {
                count: farm.plan.shortfall,
              })}
            </AlertTitle>
            <AlertDescription
              >{t('dispatch.plan.shortfall_body')}</AlertDescription
            >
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
            {#each farm.plan.chosen as printer (printer.deviceId)}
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
                  <Badge variant="success">{t('dispatch.plan.gets_copy')}</Badge
                  >
                  {#if printer.ready && printer.free && printer.queued === 0}
                    <Badge variant="warning"
                      >{t('dispatch.plan.starts_now')}</Badge
                    >
                  {/if}
                </TableCell>
              </TableRow>
            {/each}
            {#each farm.plan.spare as printer (printer.deviceId)}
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
                  <Badge variant="outline">{t('dispatch.plan.spare')}</Badge>
                </TableCell>
              </TableRow>
            {/each}
            {#each farm.plan.refused as row (row.candidate.deviceId)}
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

        <div class="flex flex-wrap gap-2">
          <Button
            disabled={farm.busy || farm.plan.chosen.length === 0}
            onclick={() => void farm.confirm()}
          >
            {#if farm.busy}<Spinner size="sm" tone="inherit" />{/if}
            {t('dispatch.plan.confirm', { count: farm.plan.chosen.length })}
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

  {#if farm.step === 'sent' && farm.job !== undefined}
    <Card>
      <CardHeader>
        <CardTitle>{t('dispatch.sent.title')}</CardTitle>
      </CardHeader>
      <CardContent class="flex flex-col gap-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('dispatch.col.printer')}</TableHead>
              <TableHead>{t('dispatch.col.result')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {#each farm.job.copies as copy (copy.deviceId)}
              <TableRow>
                <TableCell>{copy.printer}</TableCell>
                <TableCell>
                  {#if copy.entryId === undefined}
                    <Badge variant="destructive">
                      {t('dispatch.sent.refused', { code: copy.refusal ?? '' })}
                    </Badge>
                  {:else}
                    <Badge variant="success">{t('dispatch.sent.added')}</Badge>
                  {/if}
                </TableCell>
              </TableRow>
            {/each}
          </TableBody>
        </Table>

        <div class="flex flex-wrap gap-2">
          {#if farm.unsent > 0}
            <Button disabled={farm.busy} onclick={() => void farm.fillRest()}>
              {t('dispatch.sent.fill', { count: farm.unsent })}
            </Button>
          {/if}
          <Button
            variant="secondary"
            onclick={() => {
              farm.startOver();
            }}
          >
            {t('dispatch.sent.again')}
          </Button>
        </div>
      </CardContent>
    </Card>
  {/if}

  <Card>
    <CardHeader>
      <CardTitle>{t('dispatch.jobs.title')}</CardTitle>
    </CardHeader>
    <CardContent class="flex flex-col gap-4">
      {#if farm.jobs.length === 0}
        <p class="text-sm text-muted-foreground">{t('dispatch.jobs.empty')}</p>
      {/if}
      {#each farm.jobs as job (job.id)}
        <section class="flex flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-sm font-medium break-all">
              {t('dispatch.jobs.heading', {
                name: job.name,
                count: job.quantity,
                when: new Date(job.sentAt).toLocaleString(),
              })}
            </p>
            <Button
              variant="ghost"
              size="compact"
              onclick={() => {
                farm.forget(job.id);
              }}
            >
              {t('dispatch.jobs.forget')}
            </Button>
          </div>
          <Table>
            <TableBody>
              {#each job.copies as copy (copy.deviceId)}
                {@const entry =
                  copy.entryId === undefined
                    ? undefined
                    : farm.entries.get(copy.entryId)}
                {@const status = statusOf(copy, entry)}
                <TableRow>
                  <TableCell>{copy.printer}</TableCell>
                  <TableCell>
                    <Badge variant={TONE[status]}
                      >{t(`dispatch.status.${status}`)}</Badge
                    >
                  </TableCell>
                  <TableCell class="text-sm break-all text-muted-foreground">
                    {#if status === 'refused'}
                      {copy.refusal ?? ''}
                    {:else if status === 'blocked'}
                      {t('dispatch.jobs.blocked', {
                        detail: entry?.detail ?? entry?.note ?? '',
                      })}
                    {/if}
                  </TableCell>
                  <TableCell class="text-end">
                    {#if status === 'blocked' || status === 'waiting'}
                      <Button
                        variant="secondary"
                        size="compact"
                        disabled={farm.busy}
                        onclick={() => void farm.removeCopy(copy)}
                      >
                        {t('dispatch.jobs.remove')}
                      </Button>
                    {/if}
                  </TableCell>
                </TableRow>
              {/each}
            </TableBody>
          </Table>
        </section>
      {/each}
    </CardContent>
  </Card>
</div>
