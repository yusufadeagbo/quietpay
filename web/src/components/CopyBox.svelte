<script lang="ts">
  let { value, label }: { value: string; label: string } = $props();
  let status = $state("Copy");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      status = "Copied";
    } catch {
      status = "Select it to copy";
    }
    setTimeout(() => (status = "Copy"), 2000);
  }
</script>

<div class="border-line bg-paper flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center">
  <code class="min-w-0 flex-1 text-sm break-all select-all" aria-label={label}>{value}</code>
  <button class="button-quiet shrink-0" onclick={copy} aria-live="polite">{status}</button>
</div>
