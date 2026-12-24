<script lang="ts">
  import Problem from "../components/Problem.svelte";
  import { createPayout } from "../lib/chain.ts";
  import { CONTRACT_ID } from "../lib/deployment.ts";
  import { formatPayCode, merkleRoot, newSecret, payCode } from "../lib/field.ts";
  import { formatXlm, message, parseXlm } from "../lib/format.ts";
  import { readPayList } from "../lib/pay-list.ts";
  import { loadOrCreateSecret, senderAccount } from "../lib/store.ts";

  const HOUR = 3600;
  const DEADLINES = [
    { label: "1 hour", seconds: HOUR },
    { label: "1 day", seconds: 24 * HOUR },
    { label: "7 days", seconds: 7 * 24 * HOUR },
    { label: "30 days", seconds: 30 * 24 * HOUR }
  ];

  let listText = $state("");
  let amountText = $state("25");
  let duration = $state(7 * 24 * HOUR);
  let working = $state("");
  let problem = $state("");

  const list = $derived(readPayList(listText));
  const amount = $derived(parseXlm(amountText));
  const total = $derived(amount && amount * BigInt(list.codes.length));
  const ready = $derived(list.codes.length >= 2 && !list.problems.length && amount !== undefined);

  /** This browser's own code plus four nobody can claim, to try it out alone. */
  function useExample() {
    const others = Array.from({ length: 4 }, newSecret);
    listText = [loadOrCreateSecret(), ...others].map((s) => formatPayCode(payCode(s))).join("\n");
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!ready || amount === undefined) return;
    problem = "";
    try {
      working = "Getting a Testnet account…";
      const sender = await senderAccount();
      working = "Locking the money…";
      const { id } = await createPayout(sender, CONTRACT_ID, {
        amount,
        codes: list.codes,
        root: merkleRoot(list.codes),
        deadline: Math.floor(Date.now() / 1000) + duration
      });
      location.hash = `#/payout/${id}`;
    } catch (error) {
      problem = message(error);
    } finally {
      working = "";
    }
  }
</script>

<h1 class="text-3xl font-bold">Pay people</h1>
<p class="text-soft mt-3 max-w-xl">
  Ask each person for their pay code, then paste them all here. Everyone gets the same amount, because
  different amounts would show who is who.
</p>

<form class="sheet mt-6 space-y-6" onsubmit={submit}>
  <div>
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <label class="font-semibold" for="codes">Pay codes, one per line</label>
      <button type="button" class="button-quiet" onclick={useExample}>Try it with an example list</button>
    </div>
    <textarea id="codes" class="field font-mono text-sm" rows="7" bind:value={listText} spellcheck="false" placeholder="qp1…"></textarea>
    {#if list.problems.length}
      <ul class="text-bad mt-2 space-y-1" role="alert">
        {#each list.problems.slice(0, 5) as item (item)}<li>{item}</li>{/each}
        {#if list.problems.length > 5}<li>And {list.problems.length - 5} more.</li>{/if}
      </ul>
    {:else if list.codes.length === 1}
      <p class="text-soft mt-2">Add at least one more person. A list of one hides nothing.</p>
    {/if}
  </div>

  <div class="grid gap-6 sm:grid-cols-2">
    <div>
      <label class="label" for="amount">XLM for each person</label>
      <input id="amount" class="field" inputmode="decimal" bind:value={amountText} autocomplete="off" />
      {#if amount === undefined}<p class="text-bad mt-2">Enter an amount above zero, like 25 or 0.5.</p>{/if}
    </div>
    <div>
      <label class="label" for="deadline">Time to claim</label>
      <select id="deadline" class="field" bind:value={duration}>
        {#each DEADLINES as option (option.seconds)}<option value={option.seconds}>{option.label}</option>{/each}
      </select>
    </div>
  </div>

  <div class="border-line flex flex-wrap items-center justify-between gap-4 border-t pt-6">
    <p data-testid="summary">
      {#if ready && total}
        <strong>{formatXlm(total)} XLM</strong> in total for {list.codes.length} people
      {:else}
        <span class="text-soft">Paid from a free Testnet account made for this browser</span>
      {/if}
    </p>
    <button class="button" disabled={!ready || !!working}>{working || "Lock the money"}</button>
  </div>
  <Problem text={problem} />
</form>
