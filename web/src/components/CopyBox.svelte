<script lang="ts">
  let {
    value,
    label,
    grouped = false,
    button = "Copy"
  }: { value: string; label: string; grouped?: boolean; button?: string } = $props();

  let status = $state("");
  // Easier to compare by eye. The gaps are layout, not characters.
  const parts = $derived(grouped ? (value.match(/^qp1|.{1,5}/g) ?? [value]) : [value]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      status = "Copied";
    } catch {
      status = "Select it to copy";
    }
    setTimeout(() => (status = ""), 2000);
  }
</script>

<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
  <code class="min-w-0 {grouped ? 'grid grid-cols-5 gap-x-3 gap-y-1.5 text-[1.05rem] sm:gap-x-6 sm:text-xl' : 'text-[0.9375rem] break-all'} select-all" aria-label={label}
    >{#each parts as part, i (i)}<span>{part}</span>{/each}</code
  >
  <button class="button-quiet shrink-0" onclick={copy}><span aria-live="polite">{status || button}</span></button>
</div>
