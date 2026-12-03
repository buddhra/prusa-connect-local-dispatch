<script lang="ts">
  import { Button, Input } from '@prusa/connect-ui/primitives';
  import type { Snippet } from 'svelte';

  import { heldHost } from './host';

  // A count set in place: its name above, the count in a box in the middle,
  // and steps on either side that take 3, 2 or 1 off or add 1, 2 or 3. A
  // step that would pass a limit is off. What the page puts inside it, such
  // as the button that acts on the count, is drawn under the row at the
  // row's own width. The box is a
  // number field, so a phone opens its number pad for it. It holds nothing
  // itself: the page keeps the count and is told each change.
  interface Props {
    value: number;
    /** What the count is of, read out with each control. */
    label: string;
    /** The most the count may be. */
    max: number;
    disabled?: boolean;
    onchange: (value: number) => void;
    /** Drawn under the steps, as wide as they are. */
    children?: Snippet;
  }

  const {
    value,
    label,
    max,
    disabled = false,
    onchange,
    children,
  }: Props = $props();

  const t = heldHost().t;

  const DOWN = [3, 2, 1] as const;
  const UP = [1, 2, 3] as const;

  type InputEvent = Event & { currentTarget: HTMLInputElement };

  const set = (next: number): void => {
    onchange(Math.min(max, Math.max(0, Math.floor(next))));
  };
</script>

<!-- Three steps, the count, three steps. Each step is as wide as its text
     and its padding, and the whole is only as wide as that row. On a phone
     the six steps would leave the count no room, so it gets a row of its own
     above them. -->
<div class="mx-auto flex w-fit max-w-full flex-col items-center gap-1">
  <span class="text-xs text-muted-foreground">{t('dispatch.col.quantity')}</span
  >
  <div class="grid w-full grid-cols-6 gap-1 sm:grid-cols-8">
    {#each DOWN as by (by)}
      <Button
        variant="secondary"
        class="min-h-11 min-w-0 px-4 tabular-nums"
        disabled={disabled || value < by}
        aria-label={t('dispatch.step.less', { count: by, name: label })}
        onclick={() => {
          set(value - by);
        }}
      >
        -{by}
      </Button>
    {/each}
    <div class="order-first col-span-6 sm:order-none sm:col-span-2">
      <Input
        type="number"
        inputmode="numeric"
        pattern="[0-9]*"
        enterkeyhint="done"
        min="0"
        {max}
        step="1"
        class="min-h-11 w-0 min-w-full text-center text-xl font-bold tabular-nums"
        aria-label={label}
        {value}
        {disabled}
        onfocus={(event: InputEvent) => {
          event.currentTarget.select();
        }}
        onchange={(event: InputEvent) => {
          const typed = Number(event.currentTarget.value);
          set(Number.isFinite(typed) ? typed : 0);
          // The field is put back to the count the page kept, so a number
          // that was cut to the limits does not stay on screen.
          event.currentTarget.value = String(
            Math.min(max, Math.max(0, Math.floor(typed) || 0)),
          );
        }}
        onkeydown={(
          event: KeyboardEvent & { currentTarget: HTMLInputElement },
        ) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          }
        }}
      />
    </div>
    {#each UP as by (by)}
      <Button
        variant="secondary"
        class="min-h-11 min-w-0 px-4 tabular-nums"
        disabled={disabled || value + by > max}
        aria-label={t('dispatch.step.more', { count: by, name: label })}
        onclick={() => {
          set(value + by);
        }}
      >
        +{by}
      </Button>
    {/each}
  </div>
  {#if children}
    <div class="w-full">{@render children()}</div>
  {/if}
</div>
