<script lang="ts">
  import { getPayout } from "../lib/chain.ts";
  import { message } from "../lib/format.ts";
  import { mapLimited } from "../lib/inbox.ts";
  import { CONTRACTS } from "../lib/route.ts";
  import { sentPayouts } from "../lib/store.ts";
  import PayoutRow from "./PayoutRow.svelte";

  const sent = sentPayouts(CONTRACTS);
  // One that can't be loaded shouldn't hide the others.
  const loading = mapLimited(sent, async ({ contract, id }) => {
    try {
      return { contract, id, payout: await getPayout(contract, id) };
    } catch (error) {
      return { contract, id, problem: message(error) };
    }
  });
</script>

{#if sent.length}
  <section class="mt-20">
    <h2>Payouts you made in this browser</h2>
    {#await loading}
      <p class="text-soft mt-4" role="status">Loading…</p>
    {:then results}
      <ul class="mt-5 space-y-2">
        {#each results as { contract, id, payout, problem } (contract + id)}
          {#if payout}
            <PayoutRow {contract} {payout} amount={payout.share * BigInt(payout.shares)} action="Open" />
          {:else}
            <li class="rounded-xl bg-white p-5 sm:px-7"><strong>Payout {id}</strong> couldn't be loaded. {problem}</li>
          {/if}
        {/each}
      </ul>
    {/await}
  </section>
{/if}
