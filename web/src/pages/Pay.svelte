<script lang="ts">
  import Problem from "../components/Problem.svelte";
  import SentPayouts from "../components/SentPayouts.svelte";
  import { CURRENCIES, XLM } from "../lib/assets.ts";
  import { ChainError, createPayout, getBalance, topUp } from "../lib/chain.ts";
  import { CONTRACT_ID } from "../lib/deployment.ts";
  import { formatPayCode, merkleRoot, newSecret, payCode } from "../lib/field.ts";
  import { formatAmount, message, parseAmount } from "../lib/format.ts";
  import { readPayList } from "../lib/pay-list.ts";
  import { connectFreighter, keypairSigner, type Signer } from "../lib/signer.ts";
  import { loadOrCreateSecret, rememberSent, testAccount } from "../lib/store.ts";

  const HOUR = 3600;
  const DEADLINES = [
    { label: "1 hour", seconds: HOUR },
    { label: "1 day", seconds: 24 * HOUR },
    { label: "7 days", seconds: 7 * 24 * HOUR },
    { label: "30 days", seconds: 30 * 24 * HOUR }
  ];
  const MAX_NOTE_BYTES = 80;

  let listText = $state("");
  let note = $state("");
  let amountText = $state("25");
  let currencyCode = $state(XLM.code);
  let duration = $state(7 * 24 * HOUR);
  /** The connected wallet, or undefined to pay from the test account. */
  let wallet = $state.raw<Signer>();
  let working = $state("");
  let problem = $state("");

  const currency = $derived(CURRENCIES.find((item) => item.code === currencyCode) ?? XLM);
  const list = $derived(readPayList(listText));
  const amount = $derived(parseAmount(amountText));
  const total = $derived(amount && amount * BigInt(list.codes.length));
  const noteTooLong = $derived(new TextEncoder().encode(note.trim()).length > MAX_NOTE_BYTES);
  const ready = $derived(
    list.codes.length >= 2 && !list.problems.length && amount !== undefined && !noteTooLong
  );

  /** This browser's own code plus four nobody can claim, to try it out alone. */
  function useExample() {
    const others = Array.from({ length: 4 }, newSecret);
    listText = [loadOrCreateSecret(), ...others].map((s) => formatPayCode(payCode(s))).join("\n");
    note ||= "Example payout";
  }

  async function connect() {
    problem = "";
    working = "Waiting for Freighter…";
    try {
      wallet = await connectFreighter();
    } catch (error) {
      problem = message(error);
    } finally {
      working = "";
    }
  }

  /** The account to pay from, once it has enough money. */
  async function readySender(needed: bigint): Promise<Signer> {
    if (wallet) {
      const balance = (await getBalance(wallet.address, currency)) ?? 0n;
      if (balance < needed) {
        throw new ChainError(
          `Your wallet has ${formatAmount(balance)} ${currency.code}, but this needs ${formatAmount(needed)}.`
        );
      }
      return wallet;
    }
    const keypair = await testAccount();
    if (currency !== XLM) working = `Getting test ${currency.code}…`;
    await topUp(keypair, currency, needed);
    return keypairSigner(keypair);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!ready || amount === undefined || total === undefined) return;
    problem = "";
    working = "Checking the account…";
    try {
      const sender = await readySender(total);
      working = wallet ? "Approve it in Freighter…" : "Locking the money…";
      const { id } = await createPayout(sender, CONTRACT_ID, {
        currency,
        amount,
        codes: list.codes,
        root: merkleRoot(list.codes),
        deadline: Math.floor(Date.now() / 1000) + duration,
        note: note.trim()
      });
      rememberSent(CONTRACT_ID, id);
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

  <div>
    <label class="label" for="note">What it's for <span class="text-soft font-normal">(optional, public)</span></label>
    <input id="note" class="field" bind:value={note} autocomplete="off" placeholder="December prizes" />
    {#if noteTooLong}<p class="text-bad mt-2">Shorten this to about {MAX_NOTE_BYTES} characters.</p>{/if}
  </div>

  <div class="grid gap-6 sm:grid-cols-2">
    <div>
      <label class="label" for="amount">Amount for each person</label>
      <div class="flex gap-2">
        <input id="amount" class="field min-w-0" inputmode="decimal" bind:value={amountText} autocomplete="off" />
        <select class="field w-auto" aria-label="Currency" bind:value={currencyCode}>
          {#each CURRENCIES as item (item.code)}<option>{item.code}</option>{/each}
        </select>
      </div>
      {#if amount === undefined}<p class="text-bad mt-2">Enter an amount above zero, like 25 or 0.5.</p>{/if}
    </div>
    <div>
      <label class="label" for="deadline">Time to claim</label>
      <select id="deadline" class="field" bind:value={duration}>
        {#each DEADLINES as option (option.seconds)}<option value={option.seconds}>{option.label}</option>{/each}
      </select>
    </div>
  </div>

  <div>
    <p class="label">Pay from</p>
    {#if wallet}
      <p data-testid="payer">Freighter, <code class="text-sm break-all">{wallet.address}</code></p>
      <button type="button" class="text-tint mt-1 min-h-11 cursor-pointer font-semibold underline" onclick={() => (wallet = undefined)} disabled={!!working}>Use the test account instead</button>
    {:else}
      <p class="text-soft" data-testid="payer">A free test account made for this browser</p>
      <button type="button" class="text-tint mt-1 min-h-11 cursor-pointer font-semibold underline" onclick={connect} disabled={!!working}>Connect Freighter instead</button>
    {/if}
  </div>

  <div class="border-line flex flex-wrap items-center justify-between gap-4 border-t pt-6">
    <p data-testid="summary">
      {#if ready && total}
        <strong>{formatAmount(total)} {currency.code}</strong> in total for {list.codes.length} people
      {:else}
        <span class="text-soft">Add at least two pay codes</span>
      {/if}
    </p>
    <button class="button" disabled={!ready || !!working}>{working || "Lock the money"}</button>
  </div>
  <Problem text={problem} />
</form>

<SentPayouts />
