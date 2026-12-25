<script lang="ts">
  let { text }: { text: string } = $props();
</script>

{#if text}
  <p role="alert" class="text-bad mt-5 rounded-lg bg-white px-4 py-3 font-medium shadow-[inset_0_0_0_1.5px_currentColor]">{text}</p>
{/if}
