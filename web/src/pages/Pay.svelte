<script lang="ts">
  import Crowd from "../components/Crowd.svelte";
  import PendingPayment from "../components/PendingPayment.svelte";
  import Problem from "../components/Problem.svelte";
  import SentPayouts from "../components/SentPayouts.svelte";
  import Tint from "../components/Tint.svelte";
  import { CURRENCIES, XLM } from "../lib/assets.ts";
  import { ChainError, createPayout, getBalance, now, topUp, UncertainError } from "../lib/chain.ts";
  import { CONTRACT_ID } from "../lib/deployment.ts";
  import { formatPayCode, newSecret, payCode } from "../lib/field.ts";
  import { formatAmount, formatTime, message, parseAmount } from "../lib/format.ts";
  import {
    groupByAmount,
    MOST_SHARES,
    readAmounts,
    readPayList,
    roundingFor,
    roundList,
    split
  } from "../lib/pay-list.ts";
  import { payoutPath } from "../lib/route.ts";
  import { connectFreighter, keypairSigner, type Signer } from "../lib/signer.ts";
  import {
    clearPending,
    loadOrCreateSecret,
    pendingPayment,
    rememberSent,
    savePending,
    testAccount
  } from "../lib/store.ts";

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
  /** Whether each line has its own amount. */
  let mixed = $state(false);
  let currencyCode = $state(XLM.code);
  let duration = $state(7 * 24 * HOUR);
  /** The connected wallet, or undefined to pay from the test account. */
  let wallet = $state.raw<Signer>();
  let working = $state("");
  let problem = $state("");
  /** An earlier payment whose result isn't known yet. */
  let unsettled = $state(pendingPayment() !== undefined);
  let pendingShown = $state(0);

  const currency = $derived(CURRENCIES.find((item) => item.code === currencyCode) ?? XLM);
  const amount = $derived(parseAmount(amountText));
  const list = $derived.by(() => {
    if (mixed) return readAmounts(listText);
    const { codes, problems } = readPayList(listText);
    return { problems, pay: amount ? codes.map((code) => ({ code, amount })) : [] };
  });
  const people = $derived(list.pay.length);
  const groups = $derived(groupByAmount(list.pay));
  const parts = $derived(split(list.pay));
  const step = $derived(mixed && people > 0 && !parts ? roundingFor(list.pay) : undefined);
  const total = $derived(list.pay.reduce((sum, it) => sum + it.amount, 0n));
  const noteTooLong = $derived(new TextEncoder().encode(note.trim()).length > MAX_NOTE_BYTES);
  const ready = $derived(
    people >= 2 && !list.problems.length && parts !== undefined && !noteTooLong
  );

  const closes = $derived(formatTime(now() + duration));

  /** This browser's own code plus four nobody can claim, to try it out alone. */
  function useExample() {
    const amounts = [500, 100, 200, 300, 300];
    listText = amounts
      .map((it, i) => {
        const code = formatPayCode(payCode(i === 0 ? loadOrCreateSecret() : newSecret()));
        return mixed ? `${code} ${it}` : code;
      })
      .join("\n");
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
    if (!ready || !parts || working) return;
    if (pendingPayment()) {
      // Sent from another tab.
      unsettled = true;
      pendingShown++;
      return;
    }
    const summary = `${formatAmount(total)} ${currency.code} for ${people} people`;
    problem = "";
    working = "Checking the account…";
    try {
      const sender = await readySender(total);
      working = wallet ? "Approve it in Freighter…" : "Locking the money…";
      const { id } = await createPayout(
        sender,
        CONTRACT_ID,
        {
          currency,
          ...parts,
          deadline: Math.floor(now()) + duration,
          note: note.trim()
        },
        ({ hash, expires }) => savePending({ contract: CONTRACT_ID, hash, expires, summary })
      );
      rememberSent({ contract: CONTRACT_ID, id });
      clearPending();
      location.hash = payoutPath(CONTRACT_ID, id);
    } catch (error) {
      if (error instanceof UncertainError) {
        unsettled = true;
        pendingShown++;
      } else {
        clearPending();
        problem = message(error);
      }
    } finally {
      working = "";
    }
  }
</script>

<h1>Pay people</h1>

{#key pendingShown}<PendingPayment onsettled={() => (unsettled = false)} />{/key}

<form class="mt-8 grid items-start gap-x-16 gap-y-10 sm:mt-12 lg:grid-cols-[1fr_24rem]" onsubmit={submit}>
  <div class="space-y-9">
    <fieldset>
      <legend class="label">What people get</legend>
      <div class="choice">
        <label><input type="radio" name="mixed" bind:group={mixed} value={false} />The same amount</label>
        <label><input type="radio" name="mixed" bind:group={mixed} value={true} />Different amounts</label>
      </div>
    </fieldset>

    <div>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <label class="font-semibold" for="codes">{mixed ? "Pay codes and amounts, one person per line" : "Pay codes, one per line"}</label>
        <button type="button" class="text-link min-h-11" onclick={useExample}>Try it with an example list</button>
      </div>
      <textarea id="codes" class="field font-mono text-[0.8125rem] leading-7" rows="8" bind:value={listText} spellcheck="false" placeholder={mixed
        ? "Paste each code with an amount next to it, like qp1… 1200. Names are fine, and stay on this device."
        : "Paste the codes people sent you. Each one starts with qp1. Names next to them are fine, and stay on this device."}></textarea>
      {#if list.problems.length}
        <ul class="text-bad mt-3 space-y-1 font-medium" role="alert">
          {#each list.problems.slice(0, 5) as item (item)}<li>{item}</li>{/each}
          {#if list.problems.length > 5}<li>And {list.problems.length - 5} more.</li>{/if}
        </ul>
      {/if}
      {#if step !== undefined && !list.problems.length}
        <div class="mt-4 max-w-xl" role="alert">
          <p>
            <strong>These amounts are too uneven to hide.</strong> Everyone is paid in equal shares, and these would
            need more than {MOST_SHARES} for one person. Round them to the nearest {formatAmount(step)} {currency.code}, or
            change them yourself.
          </p>
          <button type="button" class="button-quiet mt-3" onclick={() => (listText = roundList(listText, step))}>Round to the nearest {formatAmount(step)}</button>
        </div>
      {/if}
    </div>

    <div class="grid gap-x-6 gap-y-9 sm:grid-cols-[1.4fr_1fr]">
      <div>
        <label class="label" for={mixed ? "currency" : "amount"}>{mixed ? "Currency" : "Amount for each person"}</label>
        <div class="flex gap-2">
          {#if !mixed}
            <input id="amount" class="field min-w-0 text-lg font-semibold tabular-nums" inputmode="decimal" bind:value={amountText} autocomplete="off" />
          {/if}
          <select id="currency" class="field w-28 shrink-0 font-semibold" aria-label="Currency" bind:value={currencyCode}>
            {#each CURRENCIES as item (item.code)}<option>{item.code}</option>{/each}
          </select>
        </div>
        {#if !mixed && amount === undefined}
          <p class="text-bad mt-3 font-medium">Enter an amount above zero, like 25 or 0.5.</p>
        {/if}
      </div>
      <div>
        <label class="label" for="deadline">Time to claim</label>
        <select id="deadline" class="field" bind:value={duration}>
          {#each DEADLINES as option (option.seconds)}<option value={option.seconds}>{option.label}</option>{/each}
        </select>
      </div>
    </div>

    <div>
      <label class="label" for="note">What it's for <span class="text-soft font-normal">(optional, public)</span></label>
      <input id="note" class="field" bind:value={note} autocomplete="off" placeholder="December prizes" />
      {#if noteTooLong}<p class="text-bad mt-3 font-medium">Shorten this to about {MAX_NOTE_BYTES} characters.</p>{/if}
    </div>
  </div>

  <aside class="lg:sticky lg:top-8" aria-label="Pay slip">
    <div class="overflow-hidden rounded-t-xl"><div class="h-16"><Tint gap={6} /></div></div>
    <div class="overflow-hidden rounded-b-xl bg-white px-6 pb-6">
      <h2 class="min-h-[1.2em] pt-6 text-xl break-words">{note.trim() || "Your payout"}</h2>
      <p class="figure mt-6 text-[clamp(2.25rem,1.6rem+2vw,3rem)] break-words" aria-hidden="true">
        {formatAmount(total)}<span class="ml-2 text-xl tracking-normal">{currency.code}</span>
      </p>
      <p class="text-soft mt-3" data-testid="summary">
        {#if ready}
          {formatAmount(total)} {currency.code} in total for {people} people
        {:else if people === 1}
          Add at least one more person. A list of one hides nothing.
        {:else}
          Add at least two pay codes
        {/if}
      </p>
      {#if people > 1 && groups.length === 1}
        <div class="mt-5"><Crowd total={people} filled={people} /></div>
        <p class="text-soft mt-2 text-[0.9375rem]">Anyone guessing whose wallet is whose has a 1&nbsp;in&nbsp;{people} chance.</p>
      {:else if people > 1}
        <ul class="mt-5 space-y-1.5" aria-label="Amounts">
          {#each groups.slice(0, 6) as group (group.amount)}
            <li class="flex justify-between gap-4">
              <span class="text-soft">{group.people} {group.people === 1 ? "person" : "people"}</span>
              <span class="font-semibold">{formatAmount(group.amount)}</span>
            </li>
          {/each}
          {#if groups.length > 6}<li class="text-soft">And {groups.length - 6} more amounts</li>{/if}
        </ul>
        {#if parts}
          <p class="text-soft mt-4 text-[0.9375rem]">
            Paid in equal shares of {formatAmount(parts.share)}&nbsp;{currency.code}, so a payment doesn't have to show
            what someone earns. The amounts are public, but without names.
          </p>
        {/if}
      {/if}

      <div class="tear -mx-6 mt-5"><span></span></div>

      <dl class="mt-4 space-y-3">
        <div class="flex justify-between gap-6"><dt class="text-soft">Closes</dt><dd class="text-right font-medium">{closes}</dd></div>
        <div>
          <div class="flex justify-between gap-6">
            <dt class="text-soft shrink-0">Pay from</dt>
            <dd class="min-w-0 text-right font-medium" data-testid="payer">
              {#if wallet}Freighter <code class="block text-[0.8125rem] leading-5 break-all">{wallet.address}</code>{:else}A free test account{/if}
            </dd>
          </div>
          <div class="text-right">
            {#if wallet}
              <button type="button" class="text-link min-h-11" onclick={() => (wallet = undefined)} disabled={!!working}>Use the test account instead</button>
            {:else}
              <button type="button" class="text-link min-h-11" onclick={connect} disabled={!!working}>Connect Freighter instead</button>
            {/if}
          </div>
        </div>
      </dl>

      <button class="button mt-3 w-full" disabled={!ready || !!working || unsettled}>{working || "Lock the money"}</button>
      <Problem text={problem} />
    </div>
  </aside>
</form>

<SentPayouts />
