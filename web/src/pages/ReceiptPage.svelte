<script lang="ts">
  import Problem from "../components/Problem.svelte";
  import Tint from "../components/Tint.svelte";
  import { currencyOf } from "../lib/assets.ts";
  import type { Payout } from "../lib/chain.ts";
  import { formatDate, formatMoney, message, payoutTitle } from "../lib/format.ts";
  import { checkReceipt, parseReceipt, type Receipt, VALID_DAYS, type Verdict } from "../lib/receipt.ts";
  import { payoutPath } from "../lib/route.ts";

  let { data }: { data: string } = $props();

  const receipt = $derived(parseReceipt(data));
  let verdict = $state.raw<Verdict>();
  let problem = $state("");

  async function check() {
    if (!receipt) return;
    problem = "";
    verdict = undefined;
    try {
      const result = await checkReceipt(receipt);
      verdict =
        result.state === "genuine" && !currencyOf(result.payout.token)
          ? { state: "false", reason: "It's for a payout in an unknown currency, which may be worthless." }
          : result;
    } catch (error) {
      problem = message(error);
    }
  }
  $effect(() => void check());
</script>

{#snippet genuine(receipt: Receipt, payout: Payout, old: boolean, crowd: number)}
  <h1>This receipt is genuine</h1>
  <p class="text-soft mt-4 max-w-2xl text-lg">Your browser just checked it against Stellar's public record.</p>

  <div class="mt-10 grid items-start gap-x-16 gap-y-10 lg:grid-cols-[27rem_1fr]">
    <section class="bg-copy relative overflow-hidden rounded-xl p-6 sm:p-8" aria-label="Receipt">
      <div class="lift" aria-hidden="true"><Tint /></div>
      <h2 class="break-words">{payoutTitle(payout)}</h2>
      {#if payout.shares !== payout.people}<p class="mt-6 font-semibold">At least</p>{/if}
      <p class="figure {payout.shares === payout.people ? 'mt-6' : 'mt-2'} text-5xl">{formatMoney(payout.share * BigInt(receipt.shares), payout.token)}</p>
      <p class="mt-5">
        The payer set this aside for the person who gave you this. They're
        <strong>{crowd === 1 ? "the only person" : `one of ${crowd} people`}</strong> on the list with {payout.shares === payout.people ? "it" : "that much"}.
      </p>
      <div class="tear -mx-6 mt-5 sm:-mx-8"><span></span></div>
      <dl class="mt-4 space-y-3">
        <div class="flex justify-between gap-6"><dt>Made for</dt><dd class="text-right font-semibold break-words" data-testid="audience">{receipt.audience}</dd></div>
        <div class="flex justify-between gap-6"><dt>Made on</dt><dd class="text-right font-semibold">{formatDate(receipt.made)}</dd></div>
        <div class="flex justify-between gap-6"><dt>Claimed so far</dt><dd class="text-right font-semibold">{payout.claimed} of {payout.shares}{payout.shares === payout.people ? "" : " shares"}</dd></div>
        <div><dt>Paid by</dt><dd class="font-mono text-[0.9375rem] break-all">{payout.sender}</dd></div>
      </dl>
      <p class="mt-5"><a class="text-link" href={payoutPath(receipt.contract, receipt.payoutId)}>See the payout</a></p>
    </section>

    <section>
      <h2>Before you rely on it</h2>
      <div class="mt-6 max-w-xl space-y-6">
        {#if old}
          <div><h3>It's more than {VALID_DAYS} days old</h3><p class="text-soft mt-1">Ask for a new one.</p></div>
        {/if}
        <div><h3>Is it made for you?</h3><p class="text-soft mt-1">It should name you or your company. If it names someone else, it was passed on.</p></div>
        <div>
          <h3>Do you know the payer?</h3>
          <p class="text-soft mt-1">Quietpay can't tell who owns that account. Ask the employer to confirm it's theirs.</p>
        </div>
        <div>
          <h3>Has someone else shown you this?</h3>
          <p class="text-soft mt-1">
            One person always has the same number with you for this payout. This one is
            <strong class="text-ink font-mono" data-testid="person">{receipt.personId.toString(16).padStart(64, "0").slice(0, 8)}</strong>.
            It says nothing about who they are.
          </p>
        </div>
        <div><h3>What it doesn't prove</h3><p class="text-soft mt-1">It shows that they were on the list, not that they've already collected the money, and not their name.</p></div>
      </div>
    </section>
  </div>
{/snippet}

{#if !receipt}
  <h1>This isn't a complete receipt</h1>
  <p class="text-soft mt-4 max-w-xl text-lg">
    Part of the link may be missing. Ask for it again, and open the whole link.
  </p>
{:else if verdict?.state === "genuine"}
  {@render genuine(receipt, verdict.payout, verdict.old, verdict.crowd)}
{:else if verdict}
  <h1>Don't trust this receipt</h1>
  <p class="mt-4 max-w-xl text-lg">{verdict.reason}</p>
{:else}
  <h1>Checking the receipt</h1>
  {#if problem}
    <div class="max-w-xl"><Problem text={problem} /></div>
    <p class="text-soft mt-4 max-w-xl">This doesn't mean the receipt is false. It couldn't be checked.</p>
    <button class="button-quiet mt-5" onclick={check}>Try again</button>
  {:else}
    <p class="text-soft mt-4 text-lg" role="status">Comparing it with Stellar's public record…</p>
  {/if}
{/if}
