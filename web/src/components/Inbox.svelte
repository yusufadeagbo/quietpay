<script lang="ts">
  import type { Payout } from "../lib/chain.ts";
  import { CONTRACT_ID } from "../lib/deployment.ts";
  import { message } from "../lib/format.ts";
  import { findMyPayouts } from "../lib/inbox.ts";
  import PayoutRow from "./PayoutRow.svelte";

  let { secret }: { secret: bigint } = $props();
  let search = $state.raw<Promise<Payout[]>>(new Promise(() => {}));

  function look() {
    search = findMyPayouts(CONTRACT_ID, secret);
  }

  // Runs at first, and again when the key changes.
  $effect(look);
</script>

<section aria-label="Waiting for you">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h2>Waiting for you</h2>
    <button class="button-quiet" onclick={look}>Check again</button>
  </div>
  {#await search}
    <p class="text-soft mt-4" role="status">Looking through recent payouts…</p>
  {:then payouts}
    {#if payouts.length}
      <ul class="mt-5 space-y-2">
        {#each payouts as payout (payout.id)}<PayoutRow {payout} action="Claim" waiting />{/each}
      </ul>
    {:else}
      <p class="text-soft mt-4 max-w-xl">
        Nothing yet. Payouts appear here once someone adds your code to one. If you were sent a claim
        link, open it in this browser.
      </p>
    {/if}
  {:catch error}
    <p class="text-bad mt-4" role="alert">{message(error)}</p>
  {/await}
</section>
