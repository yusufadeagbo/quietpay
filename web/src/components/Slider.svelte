<script lang="ts">
  let {
    id,
    value = $bindable(),
    max,
    text,
    disabled = false
  }: { id: string; value: number; max: number; text: string; disabled?: boolean } = $props();
  const filled = $derived(max > 1 ? ((value - 1) / (max - 1)) * 100 : 100);
</script>

<input {id} type="range" min="1" {max} bind:value aria-valuetext={text} {disabled} style:--filled="{filled}%" />

<style>
  input {
    appearance: none;
    display: block;
    width: 100%;
    height: 2.75rem;
    margin: 0;
    background: none;
    cursor: pointer;
  }
  input:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(
      to right,
      var(--color-ink) var(--filled),
      color-mix(in srgb, var(--color-ink) 25%, transparent) var(--filled)
    );
  }
  input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--color-ink) 25%, transparent);
  }
  input::-moz-range-progress {
    height: 4px;
    border-radius: 2px;
    background: var(--color-ink);
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: 1.75rem;
    height: 1.75rem;
    margin-top: calc(2px - 0.875rem);
    border-radius: 50%;
    background: var(--color-ink);
    box-shadow: inset 0 0 0 7px var(--color-ink), inset 0 0 0 12px white;
  }
  input::-moz-range-thumb {
    width: 1.75rem;
    height: 1.75rem;
    border: 0;
    border-radius: 50%;
    background: var(--color-ink);
    box-shadow: inset 0 0 0 7px var(--color-ink), inset 0 0 0 12px white;
  }
</style>
