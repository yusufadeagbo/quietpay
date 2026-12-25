<script lang="ts">
  // One mark per person. Filled marks are the ones already claimed.
  let { people, claimed = 0 }: { people: number; claimed?: number } = $props();
</script>

<div class="flex flex-wrap gap-[3px]" aria-hidden="true">
  {#each { length: people }, i (i)}
    <i class="block h-4 rounded-[2px] {people > 60 ? 'w-[3px]' : 'w-2'} {i < claimed ? 'bg-ink' : 'bg-ink/20'}"></i>
  {/each}
</div>
