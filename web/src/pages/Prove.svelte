<script lang="ts">
  import CopyBox from "../components/CopyBox.svelte";
  import Problem from "../components/Problem.svelte";
  import { currencyOf } from "../lib/assets.ts";
  import { getCodes, getPayout, type Payout } from "../lib/chain.ts";
  import { loadCircuit } from "../lib/circuit.ts";
  import { payCode } from "../lib/field.ts";
  import { formatMoney, message, payoutTitle } from "../lib/format.ts";
  import { cleanAudience, makeReceipt, MAX_AUDIENCE, receiptPath } from "../lib/receipt.ts";
  import { payoutPath } from "../lib/route.ts";
  import { loadSecret, previousSecret } from "../lib/store.ts";

  let { contract, id }: { contract: string; id: number } = $props();

  let payout = $state.raw<Payout>();
  let codes = $state.raw<bigint[]>([]);
  let audienceText = $state("");
  let working = $state(false);
  let problem = $state("");
  let link = $state("");
  let madeFor = $state("");

  const audience = $derived(cleanAudience(audienceText));
  const secret = $derived(
    [loadSecret(), previousSecret()].find((it) => it !== undefined && codes.includes(payCode(it)))
  );

  async function load() {
    problem = "";
    try {
      [payout, codes] = await Promise.all([getPayout(contract, id), getCodes(contract, id)]);
    } catch (error) {
      problem = message(error);
    }
  }
  $effect(() => void load());

  async function make(event: SubmitEvent) {
    event.preventDefault();
    if (!payout || secret === undefined || !audience || working) return;
    working = true;
    problem = "";
    try {
      const receipt = await makeReceipt(secret, payout, codes, contract, audience, await loadCircuit());
      link = new URL(receiptPath(receipt), location.href).href;
      madeFor = receipt.audience;
    } catch (error) {
      problem = message(error);
    } finally {
      working = false;
    }
  }
</script>

<h1>Prove your pay</h1>
<p class="text-soft mt-4 max-w-2xl text-lg">
  Make a receipt for a landlord, a bank or anyone who needs to see your income. It shows who
  pays you and how much. It never shows your wallet, what's in it or where you spend it.
</p>

{#if !payout}
  {#if problem}
    <div class="max-w-xl"><Problem text={problem} /></div>
    <button class="button-quiet mt-5" onclick={load}>Try again</button>
  {:else}
    <p class="text-soft mt-8" role="status">Loading…</p>
  {/if}
{:else if secret === undefined || !currencyOf(payout.token)}
  <div class="mt-10 max-w-2xl rounded-xl bg-white p-6 sm:p-8">
    <h2>You can't make a receipt here</h2>
    <p class="text-soft mt-3">
      This browser's pay code isn't on this payout's list. If you made your code on another device, open
      this page there, or <a class="text-link text-ink" href="#/get-paid">bring your key over</a>.
    </p>
  </div>
{:else}
  <div class="mt-10 grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_27rem]">
    <div>
      {#if link}
        <h2>Send this link to {madeFor}</h2>
        <p class="text-soft mt-2">They can check it without an account. It works for anyone who has it, so share it with care.</p>
        <div class="mt-5 rounded-xl bg-white p-5"><CopyBox value={link} label="Receipt link" button="Copy link" /></div>
        <div class="mt-4 flex flex-wrap gap-x-6">
          <a class="text-link inline-flex min-h-11 items-center" href={new URL(link).hash}>See what they'll see</a>
          <button class="text-link min-h-11" onclick={() => (link = "")}>Make one for someone else</button>
        </div>
      {:else}
        <form onsubmit={make}>
          <label class="label" for="audience">Who is it for?</label>
          <input id="audience" class="field max-w-xl" bind:value={audienceText} maxlength={MAX_AUDIENCE} autocomplete="off" placeholder="Acme Rentals" />
          <p class="text-soft mt-3 max-w-xl">
            Their name is sealed into the receipt, so they can't pass it off as made for someone else.
            Receipts for different people can't be matched up with each other.
          </p>
          <button class="button mt-6" disabled={!audience || working}>{working ? "Making your receipt…" : "Make the receipt"}</button>
        </form>
        <div class="max-w-xl"><Problem text={problem} /></div>
      {/if}
    </div>

    <aside class="overflow-hidden rounded-xl bg-white p-6 sm:p-8" aria-label="What the receipt shows">
      <h2>What it shows</h2>
      <p class="figure mt-6 text-5xl">{formatMoney(payout.amount, payout.token)}</p>
      <p class="mt-4">For <a class="text-link" href={payoutPath(contract, id)}>{payoutTitle(payout)}</a>, and that you're one of its {payout.people} people.</p>
      <div class="tear -mx-6 mt-5 sm:-mx-8"><span></span></div>
      <h3 class="mt-4">What it doesn't show</h3>
      <p class="text-soft mt-1">Which of the {payout.people} you are, your wallet, or your other payouts.</p>
    </aside>
  </div>
{/if}
