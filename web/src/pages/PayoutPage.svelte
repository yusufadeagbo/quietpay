<script lang="ts">
  import { StrKey } from "@stellar/stellar-sdk";

  import CopyBox from "../components/CopyBox.svelte";
  import Crowd from "../components/Crowd.svelte";
  import Problem from "../components/Problem.svelte";
  import Tint from "../components/Tint.svelte";
  import { currencyOf } from "../lib/assets.ts";
  import {
    acceptCurrency,
    checkRecipient,
    getCodes,
    getPayout,
    isClaimed,
    newFundedAccount,
    now as networkNow,
    refundPayout,
    submitClaim,
    type Payout
  } from "../lib/chain.ts";
  import { loadCircuit } from "../lib/circuit.ts";
  import { merkleRoot, nullifierFor, payCode, payoutInput } from "../lib/field.ts";
  import { formatMoney, formatTime, message, payoutTitle, transactionUrl } from "../lib/format.ts";
  import { proveClaim } from "../lib/prove.ts";
  import { keypairSigner } from "../lib/signer.ts";
  import {
    claimedTo,
    loadSecret,
    madeWallets,
    previousSecret,
    rememberClaim,
    saveWallet
  } from "../lib/store.ts";

  let { contract, id }: { contract: string; id: number } = $props();

  const STEPS = [
    { doing: "Checking the wallet…", text: "Check the wallet" },
    { doing: "Making your proof…", text: "Make your proof on this device" },
    { doing: "Sending it to Stellar…", text: "Send it to Stellar" }
  ];

  let payout = $state<Payout>();
  let codes = $state<bigint[]>([]);
  let alreadyClaimed = $state(false);
  let now = $state(networkNow());

  let wallet = $state("");
  let walletSecret = $state("");
  let working = $state("");
  let problem = $state("");
  let paidHash = $state("");
  let refundHash = $state("");

  // The current key, or the one it replaced if only that one is on the list.
  const keys = [loadSecret(), previousSecret()].filter((key) => key !== undefined);
  const secret = $derived(keys.find((key) => codes.includes(payCode(key))) ?? keys[0]);
  const onList = $derived(secret !== undefined && codes.includes(payCode(secret)));
  const sentTo = $derived(claimedTo({ contract, id }));
  const currency = $derived(payout && currencyOf(payout.token));
  const broken = $derived(payout !== undefined && merkleRoot(codes) !== payout.root);
  const closed = $derived(payout !== undefined && now >= payout.deadline);
  const validWallet = $derived(
    StrKey.isValidEd25519PublicKey(wallet.trim()) || StrKey.isValidContract(wallet.trim())
  );
  const step = $derived(STEPS.findIndex(({ doing }) => doing === working));
  const unclaimed = $derived(payout ? payout.people - payout.claimed : 0);

  async function load() {
    problem = "";
    try {
      const [details, list] = await Promise.all([getPayout(contract, id), getCodes(contract, id)]);
      codes = list;
      if (secret !== undefined) {
        const nullifier = nullifierFor(secret, await payoutInput(contract, id));
        alreadyClaimed = await isClaimed(contract, id, nullifier);
      }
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
      if (currency) await checkRecipient(recipient, currency, payout.amount);
      working = STEPS[1].doing;
      const proof = await proveClaim(
        { secret, codes, root: payout.root, contractId: contract, payoutId: id, recipient },
        await loadCircuit()
      );
      working = STEPS[2].doing;
      // A throwaway account pays the fee, so nothing links the claim to you.
      const payer = keypairSigner(await newFundedAccount());
      rememberClaim({ contract, id }, recipient);
      paidHash = (await submitClaim(payer, contract, id, recipient, proof)).hash;
      // Not read back, because the servers can be a few seconds behind.
      payout.claimed += 1;
    });

  const refund = () =>
    run("Refunding…", async () => {
      refundHash = (await refundPayout(keypairSigner(await newFundedAccount()), contract, id)).hash;
      if (payout) payout.refunded = true;
    });
</script>

{#if payout}
  <div class="grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_27rem] lg:grid-rows-[auto_1fr]">
    <div>
      <h1 class="break-words">{payoutTitle(payout)}</h1>
      <p class="mt-5 max-w-xl text-lg" data-testid="status">
        <strong>{formatMoney(payout.amount, payout.token)}</strong> each for {payout.people} people.
        {payout.claimed} claimed so far. {closed ? "Closed" : "Closes"} {formatTime(payout.deadline)}.
      </p>
      <div class="mt-6 max-w-xl"><Crowd people={payout.people} claimed={payout.claimed} /></div>
    </div>

    <section class="relative lg:row-span-2 overflow-hidden rounded-xl {onList && !closed && !broken && currency ? 'bg-copy' : 'bg-white'} p-6 sm:p-8">
      {#if paidHash}
        <div class="lift" aria-hidden="true"><Tint /></div>
        <h2>You've been paid</h2>
        <p class="figure mt-6 text-5xl">{formatMoney(payout.amount, payout.token)}</p>
        <p class="mt-5">It went to <code class="text-[0.9375rem] break-all">{wallet.trim()}</code></p>
        <div class="tear -mx-6 mt-5 sm:-mx-8"><span></span></div>
        <p class="mt-4">
          <a class="text-link" href={transactionUrl(paidHash)} target="_blank" rel="noreferrer">See the transaction</a>.
          It shows the wallet and the amount, but not which pay code was used.
        </p>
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
            {formatMoney(payout.amount * BigInt(unclaimed), payout.token)} wasn't claimed. Anyone can send it back to the payer.
          </p>
          <button class="button mt-6" onclick={refund} disabled={!!working}>{working || "Refund the payer"}</button>
        {/if}
      {:else if alreadyClaimed}
        <h2>You've already claimed this one</h2>
        {#if sentTo}
          <p class="mt-3">The money went to <code class="text-[0.9375rem] break-all">{sentTo}</code></p>
          {#if madeWallets().some((it) => it.publicKey() === sentTo)}
            <p class="mt-3">You made that wallet here. Its secret key is under <a class="text-link" href="#/get-paid">Get paid</a>.</p>
          {/if}
        {:else}
          <p class="text-soft mt-3">Each person can claim once per payout. If this wasn't you, someone else has your key.</p>
        {/if}
      {:else if broken}
        <h2>This payout was set up incorrectly</h2>
        <p class="text-soft mt-3">
          Its list doesn't match its lock, so nobody can claim from it. The money goes back to the payer
          after the deadline.
        </p>
      {:else if onList && !currency}
        <h2>Unknown currency</h2>
        <p class="text-soft mt-3">
          This payout doesn't use XLM or Circle's USDC, so it may be worthless or a scam. This app won't claim it.
        </p>
      {:else if onList}
        <h2>You're on the list</h2>
        <p class="figure mt-6 text-5xl">{formatMoney(payout.amount, payout.token)}</p>
        <div class="tear -mx-6 mt-6 sm:-mx-8"><span></span></div>
        <form class="mt-5" onsubmit={(event) => { event.preventDefault(); void claim(); }}>
          <label class="label" for="wallet">Wallet address</label>
          <input id="wallet" class="field font-mono text-[0.9375rem]" bind:value={wallet} oninput={() => (walletSecret = "")} autocomplete="off" spellcheck="false" placeholder="G…" disabled={!!working} />
          {#if wallet.trim() && !validWallet}<p class="text-bad mt-2 font-medium">That isn't a Stellar address.</p>{/if}
          <p class="mt-3">
            Use one that isn't connected to you, or the payout won't stay private. Don't use an exchange's
            deposit address. Those need a memo, which this can't add, so the money could be lost.
          </p>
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
          <button class="button mt-6 w-full" disabled={!validWallet || !!working}>{working || `Claim ${formatMoney(payout.amount, payout.token)}`}</button>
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
  /* The envelope's lining lifts off the slip when the money arrives. */
  .lift {
    position: absolute;
    inset: 0;
    z-index: 1;
    pointer-events: none;
    animation: lift 1100ms 150ms cubic-bezier(0.7, 0, 0.2, 1) both;
  }
  @keyframes lift {
    to {
      transform: translateY(-101%);
    }
  }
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
