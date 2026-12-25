<script lang="ts">
  import { StrKey } from "@stellar/stellar-sdk";

  import CopyBox from "../components/CopyBox.svelte";
  import Crowd from "../components/Crowd.svelte";
  import Problem from "../components/Problem.svelte";
  import Slider from "../components/Slider.svelte";
  import Tint from "../components/Tint.svelte";
  import { currencyOf } from "../lib/assets.ts";
  import {
    acceptCurrency,
    checkRecipient,
    getEntries,
    getPayout,
    newFundedAccount,
    now as networkNow,
    refundPayout,
    submitClaim,
    UncertainError,
    type Payout
  } from "../lib/chain.ts";
  import { countClaimed, partsOf, provePart, rootOf, sharesOf, suggestedTake } from "../lib/claim.ts";
  import { provePath } from "../lib/route.ts";
  import { claimedText, formatMoney, formatTime, message, payoutTitle, transactionUrl } from "../lib/format.ts";
  import { crowdSize, type Entry } from "../lib/shares.ts";
  import { keypairSigner } from "../lib/signer.ts";
  import {
    claimedTo,
    loadSecret,
    madeWallets,
    previousSecret,
    rememberClaim,
    saveProgress,
    saveWallet
  } from "../lib/store.ts";

  let { contract, id }: { contract: string; id: number } = $props();

  const STEPS = [
    { doing: "Checking the wallet…", text: "Check the wallet" },
    { doing: "Making your proof…", text: "Make your proof on this device" },
    { doing: "Sending it to Stellar…", text: "Send it to Stellar" }
  ];

  let payout = $state<Payout>();
  let entries = $state.raw<Entry[]>([]);
  /** How many of this person's shares are claimed. */
  let claimed = $state(0);
  let sentTo = $state.raw(new Map<string, number>());
  let now = $state(networkNow());

  let wallet = $state("");
  let walletSecret = $state("");
  let take = $state(1);
  let part = $state({ current: 0, all: 0 });
  let working = $state("");
  let problem = $state("");
  let paid = $state<{ hash: string; shares: number }>();
  let refundHash = $state("");

  // The current key, or the one it replaced if only that one is on the list.
  const keys = [loadSecret(), previousSecret()].filter((key) => key !== undefined);
  const secret = $derived(keys.find((key) => sharesOf(entries, key) > 0) ?? keys[0]);
  const mine = $derived(secret === undefined ? 0 : sharesOf(entries, secret));
  const left = $derived(mine - claimed);
  const currency = $derived(payout && currencyOf(payout.token));
  const broken = $derived(payout !== undefined && rootOf(contract, entries) !== payout.root);
  const closed = $derived(payout !== undefined && now >= payout.deadline);
  const validWallet = $derived(
    StrKey.isValidEd25519PublicKey(wallet.trim()) || StrKey.isValidContract(wallet.trim())
  );
  const step = $derived(STEPS.findIndex(({ doing }) => doing === working));
  const unclaimed = $derived(payout ? payout.shares - payout.claimed : 0);
  const sameForAll = $derived(entries.every((it) => it.shares === entries[0].shares));
  const share = $derived(payout?.share ?? 0n);
  /** What this wallet already has counts too, because anyone can add it up. */
  const before = $derived(sentTo.get(wallet.trim()) ?? 0);
  const crowd = $derived(crowdSize(entries, before + take));

  const money = (shares: number) => (payout ? formatMoney(share * BigInt(shares), payout.token) : "");

  function suggest() {
    take = Math.max(1, suggestedTake(entries, left, before));
  }

  async function load() {
    problem = "";
    try {
      const [details, list] = await Promise.all([getPayout(contract, id), getEntries(contract, id)]);
      entries = list;
      sentTo = claimedTo({ contract, id });
      if (secret !== undefined && mine > 0) claimed = await countClaimed(contract, id, secret, mine);
      suggest();
      payout = details;
    } catch (error) {
      problem = message(error);
    }
  }

  $effect(() => {
    void load();
    const timer = setInterval(() => (now = networkNow()), 5000);
    return () => clearInterval(timer);
  });

  /** Runs one action at a time, and shows what it's doing or what went wrong. */
  async function run(first: string, action: () => Promise<void>) {
    problem = "";
    working = first;
    try {
      await action();
    } catch (error) {
      problem = message(error);
    } finally {
      working = "";
    }
  }

  const makeWallet = () =>
    run("Making a wallet…", async () => {
      const keypair = await newFundedAccount();
      saveWallet(keypair);
      if (currency) await acceptCurrency(keypair, currency);
      wallet = keypair.publicKey();
      walletSecret = keypair.secret();
    });

  const claim = () =>
    run(STEPS[0].doing, async () => {
      if (!payout || secret === undefined) return;
      const recipient = wallet.trim();
      const parts = partsOf(claimed, take);
      part = { current: 1, all: parts.length };
      if (currency) await checkRecipient(recipient, currency, share * BigInt(take));
      let done = 0;
      let hash = "";
      try {
        // A throwaway account pays the fee, so nothing links the claim to you.
        const payer = keypairSigner(await newFundedAccount());
        for (const [i, { start, take: count }] of parts.entries()) {
          part.current = i + 1;
          working = STEPS[1].doing;
          const proof = await provePart({ contract, payout, entries, secret, recipient, start, take: count });
          working = STEPS[2].doing;
          const forget = rememberClaim({ contract, id }, recipient, count);
          try {
            hash = (await submitClaim(payer, contract, id, recipient, proof)).hash;
          } catch (error) {
            // Kept if it may have gone through after all.
            if (!(error instanceof UncertainError)) forget();
            throw error;
          }
          // Not read back, because the servers can be a few seconds behind.
          done += count;
          claimed += count;
          payout.claimed += count;
          saveProgress({ contract, id }, secret, claimed);
        }
        paid = { hash, shares: done };
      } catch (error) {
        // Finds out where things stand, in case it went through or was claimed elsewhere.
        await countClaimed(contract, id, secret, mine).then((count) => (claimed = count), () => undefined);
        throw done ? new Error(`${money(done)} arrived, but not the rest. ${message(error)}`) : error;
      } finally {
        sentTo = claimedTo({ contract, id });
        if (!paid) suggest();
      }
    });

  /** Back to the form, for what's left. */
  function claimMore() {
    paid = undefined;
    wallet = "";
    walletSecret = "";
    suggest();
  }

  const refund = () =>
    run("Refunding…", async () => {
      refundHash = (await refundPayout(keypairSigner(await newFundedAccount()), contract, id)).hash;
      if (payout) payout.refunded = true;
    });
</script>

{#snippet wallets()}
  <ul class="mt-3 space-y-2">
    {#each sentTo as [address, shares] (address)}
      <li><strong>{money(shares)}</strong> to <code class="text-[0.9375rem] break-all">{address}</code></li>
    {/each}
  </ul>
  {#if madeWallets().some((it) => sentTo.has(it.publicKey()))}
    <p class="mt-3">The secret keys of wallets you made here are under <a class="text-link" href="#/get-paid">Get paid</a>.</p>
  {/if}
{/snippet}

{#if payout}
  <div class="grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_27rem] lg:grid-rows-[auto_1fr]">
    <div>
      <h1 class="break-words">{payoutTitle(payout)}</h1>
      <p class="mt-5 max-w-xl text-lg" data-testid="status">
        {#if sameForAll}
          <strong>{money(entries[0].shares)}</strong> each for {payout.people} people.
        {:else}
          <strong>{money(payout.shares)}</strong> for {payout.people} people, in equal shares of {money(1)}.
        {/if}
        {claimedText(payout)} {closed ? "Closed" : "Closes"} {formatTime(payout.deadline)}.
      </p>
      <div class="mt-6 max-w-xl"><Crowd total={payout.shares} filled={payout.claimed} /></div>
    </div>

    <section class="relative lg:row-span-2 overflow-hidden rounded-xl {mine > 0 && !closed && !broken && currency ? 'bg-copy' : 'bg-white'} p-6 sm:p-8">
      {#if paid}
        <div class="lift" aria-hidden="true"><Tint /></div>
        <h2>You've been paid</h2>
        <p class="figure mt-6 text-5xl">{money(paid.shares)}</p>
        <p class="mt-5">It went to <code class="text-[0.9375rem] break-all">{wallet.trim()}</code></p>
        <div class="tear -mx-6 mt-5 sm:-mx-8"><span></span></div>
        <p class="mt-4">
          <a class="text-link" href={transactionUrl(paid.hash)} target="_blank" rel="noreferrer">See the transaction</a>.
          It shows the wallet and the amount, but not which pay code was used.
        </p>
        <p class="mt-2"><a class="text-link" href={provePath(contract, id)}>Prove your pay</a> without showing this wallet.</p>
        {#if left > 0 && !closed}
          <h3 class="mt-7">{money(left)} is still yours</h3>
          <p class="mt-1">
            Claim it to a different wallet, and not right away. Two claims in the same few minutes look like one person.
            It's here until {formatTime(payout.deadline)}.
          </p>
          <button class="button mt-4" onclick={claimMore}>Claim the rest</button>
        {/if}
        {#if walletSecret}
          <h3 class="mt-7">Save your new wallet's secret key</h3>
          <p class="mt-1 mb-4">You need it to use the money. A copy stays in this browser, under Get paid.</p>
          <CopyBox value={walletSecret} label="Wallet secret key" />
        {/if}
      {:else if closed}
        <h2>This payout has closed</h2>
        {#if refundHash}
          <p class="text-ok mt-3 font-semibold">The unclaimed money went back to the payer.</p>
          <p class="mt-2"><a class="text-link" href={transactionUrl(refundHash)} target="_blank" rel="noreferrer">See the transaction</a></p>
        {:else if payout.refunded || unclaimed === 0}
          <p class="text-soft mt-3">Nothing is left in it.</p>
        {:else}
          <p class="text-soft mt-3">
            {money(unclaimed)} wasn't claimed. Anyone can send it back to the payer.
          </p>
          <button class="button mt-6" onclick={refund} disabled={!!working}>{working || "Refund the payer"}</button>
        {/if}
      {:else if mine > 0 && left === 0}
        <h2>You've already claimed this one</h2>
        {#if currency}
          <a class="button mt-5" href={provePath(contract, id)}>Prove your pay</a>
        {/if}
        {#if sentTo.size}
          <div class="mt-5">{@render wallets()}</div>
        {:else}
          <p class="text-soft mt-3">Each share can be claimed once. If this wasn't you, someone else has your key.</p>
        {/if}
      {:else if broken}
        <h2>This payout was set up incorrectly</h2>
        <p class="text-soft mt-3">
          Its list doesn't match its lock, so nobody can claim from it. The money goes back to the payer
          after the deadline.
        </p>
      {:else if mine > 0 && !currency}
        <h2>Unknown currency</h2>
        <p class="text-soft mt-3">
          This payout doesn't use XLM or Circle's USDC, so it may be worthless or a scam. This app won't claim it.
        </p>
      {:else if mine > 0}
        <h2>{claimed ? "There's more for you" : "You're on the list"}</h2>
        <p class="figure mt-6 text-5xl">{money(left)}</p>
        {#if claimed}
          <p class="mt-4">You've claimed {money(claimed)} of your {money(mine)}.</p>
          {#if sentTo.size}{@render wallets()}{/if}
        {/if}
        <div class="tear -mx-6 mt-6 sm:-mx-8"><span></span></div>
        <form class="mt-5" onsubmit={(event) => { event.preventDefault(); void claim(); }}>
          {#if left > 1}
            <div class="mb-6">
              <div class="flex items-baseline justify-between gap-4">
                <label class="font-semibold" for="take">Claim now</label>
                <strong class="text-xl" data-testid="take">{money(take)}</strong>
              </div>
              <Slider id="take" bind:value={take} max={left} text={money(take)} disabled={!!working} />
              <Crowd total={entries.length} filled={crowd} />
              <p class="mt-2" data-testid="crowd" aria-live="polite">
                {#if crowd <= 1}
                  <strong>This gives you away.</strong> Nobody else on the list gets this much, so the payer can tell
                  the wallet is yours. Claim less now, and the rest to another wallet.
                {:else if crowd === entries.length}
                  All {crowd} people on the list could own a wallet with this much.
                {:else}
                  {crowd} of the {entries.length} people on the list could own a wallet with this much.
                {/if}
              </p>
            </div>
          {:else if !sameForAll && crowd <= 1}
            <p class="mb-6"><strong>Use a new wallet for this.</strong> Together with what this one has, it would give you away.</p>
          {/if}
          <label class="label" for="wallet">Wallet address</label>
          <input id="wallet" class="field font-mono text-[0.9375rem]" bind:value={wallet} oninput={() => (walletSecret = "")} autocomplete="off" spellcheck="false" placeholder="G…" disabled={!!working} />
          {#if wallet.trim() && !validWallet}<p class="text-bad mt-2 font-medium">That isn't a Stellar address.</p>{/if}
          <p class="mt-3">
            Use one that isn't connected to you, or the payout won't stay private. Don't use an exchange's
            deposit address. Those need a memo, which this can't add, so the money could be lost.
          </p>
          {#if step >= 0 && part.all > 1}<p class="mt-6 font-semibold">Payment {part.current} of {part.all}</p>{/if}
          {#if step >= 0}
            <ol class="mt-6 space-y-2" aria-label="Progress">
              {#each STEPS as { text }, i (text)}
                <li class="flex items-center gap-3 {i > step ? 'opacity-60' : ''}" aria-current={i === step ? "step" : undefined}>
                  <span class={["dot", { done: i < step, now: i === step }]} aria-hidden="true"></span>
                  <span class={i === step ? "font-semibold" : ""}>{text}</span>
                </li>
              {/each}
            </ol>
          {/if}
          <button class="button mt-6 w-full" disabled={!validWallet || !!working}>{working || `Claim ${money(left > 1 ? take : 1)}`}</button>
          {#if !wallet}<button type="button" class="button-quiet mt-2 w-full" onclick={makeWallet} disabled={!!working}>Make me a new wallet</button>{/if}
        </form>
      {:else}
        <h2>This browser's pay code isn't on the list</h2>
        <p class="text-soft mt-3">
          If you made your code on another device, open this link there, or
          <a class="text-link text-ink" href="#/get-paid">bring your key over</a>.
        </p>
      {/if}
      <Problem text={problem} />
    </section>

    {#if !closed}
      <section class="max-w-xl lg:mt-4">
        <h2>Link for the people on the list</h2>
        <p class="text-soft mt-2">It isn't secret. Only people on the list can claim.</p>
        <div class="mt-5 rounded-xl bg-white p-5"><CopyBox value={location.href} label="Claim link" button="Copy link" /></div>
      </section>
    {/if}
  </div>
{:else}
  <h1>Payout {id}</h1>
  {#if problem}
    <div class="max-w-xl"><Problem text={problem} /></div>
    <button class="button-quiet mt-5" onclick={load}>Try again</button>
  {:else}
    <p class="text-soft mt-5" role="status">Loading…</p>
  {/if}
{/if}

<style>
  .dot {
    width: 0.75rem;
    height: 0.75rem;
    flex: none;
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px var(--color-ink);
  }
  .dot.done {
    background: var(--color-ink);
  }
  .dot.now {
    animation: beat 900ms ease-in-out infinite alternate;
  }
  @keyframes beat {
    to {
      background: var(--color-ink);
    }
  }
</style>
