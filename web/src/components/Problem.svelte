<script lang="ts">
  let { text }: { text: string } = $props();
</script>

{#if text}
  <p role="alert" class="text-bad border-bad/30 mt-4 rounded-md border bg-red-50 px-4 py-3">{text}</p>
{/if}
