<script lang="ts">
  import { getPayout } from "../lib/chain.ts";
  import { CONTRACT_ID } from "../lib/deployment.ts";
  import { message } from "../lib/format.ts";
  import { mapLimited } from "../lib/inbox.ts";
  import { sentPayouts } from "../lib/store.ts";
  import PayoutRow from "./PayoutRow.svelte";

  const ids = sentPayouts(CONTRACT_ID);
  const loading = mapLimited(ids, (id) => getPayout(CONTRACT_ID, id));
</script>

{#if ids.length}
  <section class="mt-12">
    <h2 class="text-xl font-bold">Payouts you made in this browser</h2>
    {#await loading}
      <p class="text-soft mt-3" role="status">Loading…</p>
    {:then payouts}
      <ul class="divide-line border-line mt-3 divide-y border-y">
        {#each payouts as payout (payout.id)}<PayoutRow {payout} action="Open" />{/each}
      </ul>
    {:catch error}
      <p class="text-bad mt-3" role="alert">{message(error)}</p>
    {/await}
  </section>
{/if}
