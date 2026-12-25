<script lang="ts">
  import CopyBox from "../components/CopyBox.svelte";
  import Inbox from "../components/Inbox.svelte";
  import Problem from "../components/Problem.svelte";
  import { formatPayCode, payCode } from "../lib/field.ts";
  import { message } from "../lib/format.ts";
  import {
    formatSecret,
    loadOrCreateSecret,
    madeWallets,
    parseSecret,
    previousSecret,
    saveSecret
  } from "../lib/store.ts";

  let secret = $state(loadOrCreateSecret());
  let previous = $state(previousSecret());
  // Both keys keep working, so changing one never strands a payout.
  const secrets = $derived(previous === undefined ? [secret] : [secret, previous]);
  const wallets = madeWallets();
  let shownWallet = $state("");
  let showBackup = $state(false);
  let restoreText = $state("");
  let restored = $state(false);
  let problem = $state("");

  function restore(event: SubmitEvent) {
    event.preventDefault();
    problem = "";
    restored = false;
    try {
      saveSecret(parseSecret(restoreText));
      secret = loadOrCreateSecret();
      previous = previousSecret();
      restoreText = "";
      restored = true;
    } catch (error) {
      problem = message(error);
    }
  }
</script>

<h1>Your pay code</h1>
<p class="text-soft mt-4 max-w-2xl text-lg">
  Send this to whoever is paying you. You can use the same code for every payout. Nothing in the
  proofs links one of your claims to another.
</p>
<div class="mt-8 rounded-xl bg-white p-5 sm:p-8">
  <CopyBox value={formatPayCode(payCode(secret))} label="Your pay code" grouped button="Copy code" />
</div>

<div class="mt-16"><Inbox {secrets} /></div>

{#if wallets.length}
  <section class="mt-16">
    <h2>Wallets you made here</h2>
    <p class="text-soft mt-3 max-w-xl">
      Their secret keys are stored only in this browser. Copy them somewhere safe if you want to keep the money.
    </p>
    <ul class="mt-5 space-y-2">
      {#each wallets.map((it) => ({ address: it.publicKey(), secretKey: it.secret() })) as { address, secretKey } (address)}
        <li class="rounded-xl bg-white p-5 sm:px-7">
          <div class="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <code class="min-w-0 flex-1 basis-64 text-[0.9375rem] break-all">{address}</code>
            <button class="button-quiet" aria-expanded={shownWallet === address} onclick={() => (shownWallet = shownWallet === address ? "" : address)}>
              {shownWallet === address ? "Hide secret key" : "Show secret key"}
            </button>
          </div>
          {#if shownWallet === address}<div class="border-line mt-4 border-t pt-4"><CopyBox value={secretKey} label="Wallet secret key" /></div>{/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}

<section class="border-line mt-20 grid gap-x-16 gap-y-10 border-t pt-12 lg:grid-cols-2">
  <div>
    <h2>Back up your key</h2>
    <p class="text-soft mt-3">
      The key is stored only in this browser. If you clear it, you can't claim. Anyone who has it can
      claim for you, so keep it private.
    </p>
    <div class="mt-5">
      {#if showBackup}
        <CopyBox value={formatSecret(secret)} label="Your backup key" />
      {:else}
        <button class="button-quiet" onclick={() => (showBackup = true)}>Show backup key</button>
      {/if}
    </div>
  </div>
  <form onsubmit={restore}>
    <h2><label for="restore">Use a key from another device</label></h2>
    <p class="text-soft mt-3">This replaces the key in this browser. The one before it still works here, but older ones don't.</p>
    <div class="mt-5 flex flex-col gap-3 sm:flex-row">
      <input id="restore" class="field font-mono" bind:value={restoreText} autocomplete="off" spellcheck="false" placeholder="qps1…" />
      <button class="button-quiet shrink-0" disabled={!restoreText.trim()}>Replace key</button>
    </div>
    {#if restored}<p role="status" class="text-ok mt-3 font-semibold">Key replaced.</p>{/if}
    <Problem text={problem} />
  </form>
</section>
