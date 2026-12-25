<script lang="ts">
  import { message } from "../lib/format.ts";
  import { type Found, findPayouts, type Search } from "../lib/inbox.ts";
  import { CONTRACTS } from "../lib/route.ts";
  import PayoutRow from "./PayoutRow.svelte";

  let { secrets }: { secrets: bigint[] } = $props();
  let found = $state.raw<Found[]>([]);
  let older = $state.raw<Search["older"]>();
  let searching = $state(true);
  let problem = $state("");
  let latestRun = 0;

  async function run(search: () => Promise<Search>, before: Found[]) {
    const thisRun = ++latestRun;
    searching = true;
    problem = "";
    try {
      const result = await search();
      // A newer search, or another key, has taken over.
      if (thisRun !== latestRun) return;
      found = [...before, ...result.found];
      older = result.older;
    } catch (error) {
      if (thisRun === latestRun) problem = message(error);
    }
    if (thisRun === latestRun) searching = false;
  }

  const look = () => run(() => findPayouts(CONTRACTS, secrets), []);

  // Runs at first, and again when the key changes.
  $effect(() => void look());
</script>

<section aria-label="Waiting for you">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <h2>Waiting for you</h2>
    <button class="button-quiet" onclick={look} disabled={searching}>Check again</button>
  </div>
  {#if found.length}
    <ul class="mt-5 space-y-2">
      {#each found as { contract, payout, left } (contract + payout.id)}
        <PayoutRow {contract} {payout} amount={left === undefined ? undefined : payout.share * BigInt(left)} action="Claim" waiting />
      {/each}
    </ul>
  {/if}
  {#if searching}
    <p class="text-soft mt-4" role="status">Looking through payouts…</p>
  {:else if problem}
    <p class="text-bad mt-4" role="alert">{problem}</p>
  {:else}
    {#if !found.length}
      <p class="text-soft mt-4 max-w-xl">
        Nothing yet. Payouts appear here once someone adds your code to one. If you were sent a claim
        link, open it in this browser.
      </p>
    {/if}
    {#if older}
      <button class="text-link mt-3 min-h-11" onclick={() => older && run(older, found)}>Look through older payouts</button>
    {/if}
  {/if}
</section>
