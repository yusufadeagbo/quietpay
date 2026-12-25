<script lang="ts">
  import { StrKey } from "@stellar/stellar-sdk";

  import CopyBox from "../components/CopyBox.svelte";
  import Problem from "../components/Problem.svelte";
  import { currencyOf } from "../lib/assets.ts";
  import {
    acceptCurrency,
    checkRecipient,
    getCodes,
    getPayout,
    isClaimed,
    newFundedAccount,
    refundPayout,
    submitClaim,
    type Payout
  } from "../lib/chain.ts";
  import { CONTRACT_ID } from "../lib/deployment.ts";
  import { merkleRoot, nullifierFor, payCode, payoutInput } from "../lib/field.ts";
  import { formatMoney, formatTime, message, transactionUrl } from "../lib/format.ts";
  import { proveClaim } from "../lib/prove.ts";
  import { keypairSigner } from "../lib/signer.ts";
  import { loadSecret } from "../lib/store.ts";

  let { id }: { id: number } = $props();

  let payout = $state<Payout>();
  let codes = $state<bigint[]>([]);
  let alreadyClaimed = $state(false);
  let now = $state(Date.now() / 1000);

  let wallet = $state("");
  let walletSecret = $state("");
  let working = $state("");
  let problem = $state("");
  let paidHash = $state("");
  let refundHash = $state("");

  const secret = loadSecret();
  const onList = $derived(secret !== undefined && codes.includes(payCode(secret)));
  const currency = $derived(payout && currencyOf(payout.token));
  const broken = $derived(payout !== undefined && merkleRoot(codes) !== payout.root);
  const closed = $derived(payout !== undefined && now >= payout.deadline);
  const validWallet = $derived(
    StrKey.isValidEd25519PublicKey(wallet.trim()) || StrKey.isValidContract(wallet.trim())
  );
  const unclaimed = $derived(payout ? payout.people - payout.claimed : 0);

  async function load() {
    problem = "";
    try {
      const [details, list] = await Promise.all([getPayout(CONTRACT_ID, id), getCodes(CONTRACT_ID, id)]);
      if (secret !== undefined) {
        const nullifier = nullifierFor(secret, await payoutInput(CONTRACT_ID, id));
        alreadyClaimed = await isClaimed(CONTRACT_ID, id, nullifier);
      }
      codes = list;
      payout = details;
    } catch (error) {
      problem = message(error);
    }
  }

  $effect(() => {
    void load();
    const timer = setInterval(() => (now = Date.now() / 1000), 5000);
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
      if (currency) await acceptCurrency(keypair, currency);
      wallet = keypair.publicKey();
      walletSecret = keypair.secret();
    });

  const claim = () =>
    run("Checking the wallet…", async () => {
      if (!payout || secret === undefined) return;
      const recipient = wallet.trim();
      if (currency) await checkRecipient(recipient, currency);
      working = "Making your proof…";
      const proof = await proveClaim(
        { secret, codes, root: payout.root, contractId: CONTRACT_ID, payoutId: id, recipient },
        {
          wasm: new URL("circuit/claim.wasm", document.baseURI).href,
          zkey: new URL("circuit/claim.zkey", document.baseURI).href
        }
      );
      working = "Sending it to Stellar…";
      // A throwaway account pays the fee, so nothing links the claim to you.
      const payer = keypairSigner(await newFundedAccount());
      paidHash = (await submitClaim(payer, CONTRACT_ID, id, recipient, proof)).hash;
      // Not read back, because the servers can be a few seconds behind.
      payout.claimed += 1;
    });

  const refund = () =>
    run("Refunding…", async () => {
      refundHash = (await refundPayout(keypairSigner(await newFundedAccount()), CONTRACT_ID, id)).hash;
      if (payout) payout.refunded = true;
    });
</script>

<h1 class="text-3xl font-bold break-words">{payout?.note || `Payout ${id}`}</h1>

{#if payout}
  <p class="mt-3 text-lg" data-testid="status">
    <strong>{formatMoney(payout.amount, payout.token)}</strong> each for
    {payout.people} people. {payout.claimed} claimed so far.
    {closed ? "Closed" : "Closes"} {formatTime(payout.deadline)}.
  </p>

  {#if !closed}
    <section class="mt-8">
      <h2 class="mb-3 text-xl font-bold">Link for the people on the list</h2>
      <CopyBox value={location.href} label="Claim link" />
    </section>
  {/if}

  <section class="sheet mt-8">
    {#if paidHash}
      <h2 class="text-ok text-xl font-bold">You've been paid</h2>
      <p class="mt-2">{formatMoney(payout.amount, payout.token)} went to <code class="text-sm break-all">{wallet.trim()}</code></p>
      <p class="mt-3">
        <a class="text-tint font-semibold underline" href={transactionUrl(paidHash)} target="_blank" rel="noreferrer">See the transaction</a>.
        It shows the wallet and the amount, but not which pay code was used.
      </p>
      {#if walletSecret}
        <p class="mt-5 mb-2 font-semibold">Secret key of your new wallet. Save it to keep access.</p>
        <CopyBox value={walletSecret} label="Wallet secret key" />
      {/if}
    {:else if closed}
      <h2 class="text-xl font-bold">This payout has closed</h2>
      {#if refundHash}
        <p class="text-ok mt-2 font-semibold">
          The unclaimed money went back to the payer.
          <a class="underline" href={transactionUrl(refundHash)} target="_blank" rel="noreferrer">See the transaction</a>
        </p>
      {:else if payout.refunded || unclaimed === 0}
        <p class="text-soft mt-2">Nothing is left in it.</p>
      {:else}
        <p class="text-soft mt-2">
          {formatMoney(payout.amount * BigInt(unclaimed), payout.token)} wasn't claimed. Anyone can send it back to the payer.
        </p>
        <button class="button mt-4" onclick={refund} disabled={!!working}>{working || "Refund the payer"}</button>
      {/if}
    {:else if alreadyClaimed}
      <h2 class="text-xl font-bold">You've already claimed this one</h2>
      <p class="text-soft mt-2">Each person can claim once per payout.</p>
    {:else if broken}
      <h2 class="text-xl font-bold">This payout was set up incorrectly</h2>
      <p class="text-soft mt-2">
        Its list doesn't match its lock, so nobody can claim from it. The money goes back to the payer
        after the deadline.
      </p>
    {:else if onList && !currency}
      <h2 class="text-xl font-bold">Unknown currency</h2>
      <p class="text-soft mt-2">
        This payout doesn't use XLM or Circle's USDC, so it may be worthless or a scam. This app won't claim it.
      </p>
    {:else if onList}
      <h2 class="text-xl font-bold">You're on the list</h2>
      <p class="text-soft mt-2">
        Choose where the money goes. Use a wallet that isn't connected to you, or the payout won't stay private.
      </p>
      <form class="mt-5" onsubmit={(event) => { event.preventDefault(); void claim(); }}>
        <label class="label" for="wallet">Wallet address</label>
        <input id="wallet" class="field font-mono text-sm" bind:value={wallet} oninput={() => (walletSecret = "")} autocomplete="off" spellcheck="false" placeholder="G…" disabled={!!working} />
        {#if wallet.trim() && !validWallet}<p class="text-bad mt-2">That isn't a Stellar address.</p>{/if}
        <div class="mt-4 flex flex-wrap gap-3">
          <button class="button" disabled={!validWallet || !!working}>{working || `Claim ${formatMoney(payout.amount, payout.token)}`}</button>
          {#if !wallet}<button type="button" class="button-quiet" onclick={makeWallet} disabled={!!working}>Make me a new wallet</button>{/if}
        </div>
      </form>
    {:else}
      <h2 class="text-xl font-bold">This browser's pay code isn't on the list</h2>
      <p class="text-soft mt-2">
        If you made your code on another device, open this link there, or
        <a class="text-tint font-semibold underline" href="#/get-paid">bring your key over</a>.
      </p>
    {/if}
  </section>
{:else if !problem}
  <p class="text-soft mt-3" role="status">Loading…</p>
{:else}
  <button class="button-quiet mt-5" onclick={load}>Try again</button>
{/if}
<Problem text={problem} />
