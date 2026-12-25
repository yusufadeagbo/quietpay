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
  <section class="mt-20">
    <h2>Payouts you made in this browser</h2>
    {#await loading}
      <p class="text-soft mt-4" role="status">Loading…</p>
    {:then payouts}
      <ul class="mt-5 space-y-2">
        {#each payouts as payout (payout.id)}<PayoutRow {payout} action="Open" />{/each}
      </ul>
    {:catch error}
      <p class="text-bad mt-4" role="alert">{message(error)}</p>
    {/await}
  </section>
{/if}
