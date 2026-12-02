<script lang="ts">
  import {
    Button,
    Popover,
    PopoverContent,
    PopoverHeader,
    PopoverTitle,
    PopoverTrigger,
  } from '@prusa/connect-ui/primitives';

  import { heldHost } from './host';

  // A count the person sets by tapping it. The count itself is a button. It
  // opens a picker with the steps on top (take 6, 3 or 1 off, add 1, 3 or 6)
  // and a number pad under them. The picker holds nothing itself: the page
  // keeps the count and is told each change as it is made.
  interface Props {
    value: number;
    /** What the count is of, read out with the button. */
    label: string;
    /** The short name the picker is headed with. */
    title: string;
    /** The most the count may be. */
    max: number;
    disabled?: boolean;
    onchange: (value: number) => void;
  }

  const {
    value,
    label,
    title,
    max,
    disabled = false,
    onchange,
  }: Props = $props();

  const t = heldHost().t;

  const DOWN = [6, 3, 1] as const;
  const UP = [1, 3, 6] as const;
  const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

  let open = $state(false);
  // True once a digit was pressed since the picker opened or a step was
  // taken: the next digit is then written after it. Before that, a digit
  // replaces the count, the way a calculator starts a new number.
  let typing = $state(false);

  const set = (next: number): void => {
    onchange(Math.min(max, Math.max(0, next)));
  };

  const step = (by: number): void => {
    typing = false;
    set(value + by);
  };

  const digit = (pressed: number): void => {
    set(typing ? value * 10 + pressed : pressed);
    typing = true;
  };

  const erase = (): void => {
    set(Math.floor(value / 10));
    typing = true;
  };

  const clear = (): void => {
    typing = false;
    set(0);
  };

  // The keys of a real keyboard do what the pad does.
  const onkeydown = (event: KeyboardEvent): void => {
    if (/^\d$/u.test(event.key)) {
      digit(Number(event.key));
    } else if (event.key === 'Backspace') {
      erase();
    } else if (event.key === 'Enter') {
      open = false;
    } else {
      return;
    }

    event.preventDefault();
  };
</script>

<Popover
  bind:open
  onOpenChange={(now: boolean) => {
    if (now) {
      typing = false;
    }
  }}
>
  <PopoverTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant={value > 0 ? 'default' : 'secondary'}
        size="compact"
        class="min-w-12 tabular-nums"
        aria-label={`${label}: ${String(value)}`}
        {disabled}
      >
        {value}
      </Button>
    {/snippet}
  </PopoverTrigger>
  <PopoverContent align="end" class="w-72" {onkeydown}>
    <PopoverHeader>
      <PopoverTitle>{title}</PopoverTitle>
    </PopoverHeader>

    <p
      class="py-2 text-center text-3xl font-semibold tabular-nums"
      aria-live="polite"
    >
      {value}
    </p>

    <!-- The picker is drawn in a portal, outside this module's markup, where
         only the host's own utilities have a rule. The host has no six-column
         grid, so the columns are written here. -->
    <div
      class="grid gap-1"
      style="grid-template-columns: repeat(6, minmax(0, 1fr))"
    >
      {#each DOWN as by (by)}
        <Button
          variant="secondary"
          size="sm"
          disabled={value === 0}
          aria-label={t('dispatch.picker.less', { count: by })}
          onclick={() => {
            step(-by);
          }}
        >
          -{by}
        </Button>
      {/each}
      {#each UP as by (by)}
        <Button
          size="sm"
          disabled={value >= max}
          aria-label={t('dispatch.picker.more', { count: by })}
          onclick={() => {
            step(by);
          }}
        >
          +{by}
        </Button>
      {/each}
    </div>

    <div class="mt-3 grid grid-cols-3 gap-1">
      {#each DIGITS as pressed (pressed)}
        <Button
          variant="secondary"
          class="tabular-nums"
          onclick={() => {
            digit(pressed);
          }}
        >
          {pressed}
        </Button>
      {/each}
      <Button variant="ghost" onclick={clear}>
        {t('dispatch.picker.clear')}
      </Button>
      <Button
        variant="secondary"
        class="tabular-nums"
        onclick={() => {
          digit(0);
        }}
      >
        0
      </Button>
      <Button
        variant="ghost"
        aria-label={t('dispatch.picker.erase')}
        onclick={erase}
      >
        ⌫
      </Button>
    </div>

    <Button
      class="mt-3 w-full"
      onclick={() => {
        open = false;
      }}
    >
      {t('dispatch.picker.done')}
    </Button>
  </PopoverContent>
</Popover>
