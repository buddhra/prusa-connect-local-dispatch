<script lang="ts">
  import { Button, Input } from '@prusa/connect-ui/primitives';

  import { heldHost } from './host';

  // A count set in place: its name above, the count in a box in the middle,
  // and steps on either side that take 3 or 1 off or add 1 or 3. A step
  // that would pass a limit is off. The box is a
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
  }

  const { value, label, max, disabled = false, onchange }: Props = $props();

  const t = heldHost().t;

  const DOWN = [3, 1] as const;
  const UP = [1, 3] as const;

  type InputEvent = Event & { currentTarget: HTMLInputElement };

  const set = (next: number): void => {
    onchange(Math.min(max, Math.max(0, Math.floor(next))));
  };
</script>

<div class="flex flex-col items-center gap-1">
  <span class="text-xs text-muted-foreground">{t('dispatch.col.quantity')}</span
  >
  <div class="flex items-center justify-center gap-1">
    {#each DOWN as by (by)}
      <Button
        variant="secondary"
        class="min-h-11 min-w-11 tabular-nums"
        disabled={disabled || value < by}
        aria-label={t('dispatch.step.less', { count: by, name: label })}
        onclick={() => {
          set(value - by);
        }}
      >
        -{by}
      </Button>
    {/each}
    <div class="w-16">
      <Input
        type="number"
        inputmode="numeric"
        pattern="[0-9]*"
        enterkeyhint="done"
        min="0"
        {max}
        step="1"
        class="min-h-11 text-center text-xl font-bold tabular-nums"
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
        class="min-h-11 min-w-11 tabular-nums"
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
</div>
