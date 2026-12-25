<script lang="ts">
  // One mark per person or share, with the first ones filled in. Long lists are
  // drawn to scale instead.
  const MOST = 128;
  let { total, filled = 0 }: { total: number; filled?: number } = $props();
  const marks = $derived(Math.min(total, MOST));
  // Rounds so that "some" never looks like none, or like all.
  const dark = $derived(
    total <= MOST || filled === total
      ? Math.min(filled, marks)
      : Math.min(Math.ceil((filled / total) * marks), marks - 1)
  );
</script>

<div class="flex flex-wrap gap-[3px]" aria-hidden="true">
  {#each { length: marks }, i (i)}
    <i class="block h-4 rounded-[2px] transition-colors {marks > 60 ? 'w-[3px]' : 'w-2'} {i < dark ? 'bg-ink' : 'bg-ink/20'}"></i>
  {/each}
</div>
