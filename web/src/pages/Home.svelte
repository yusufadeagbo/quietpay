<script lang="ts">
  import Tint from "../components/Tint.svelte";
  import Veil from "../components/Veil.svelte";

  const RECORD = [
    { what: "Who paid", example: "GBPA…Y3R", hidden: false },
    { what: "How much each person got", example: "250 USDC", hidden: false },
    { what: "Which pay codes were on the list", example: "6 codes", hidden: false },
    { what: "Which wallets were paid", example: "6 wallets", hidden: false },
    { what: "Whose wallet is whose", example: "Not on the record", hidden: true }
  ];
</script>

<h1 class="text-[clamp(2.5rem,1.1rem+4.6vw,4.6rem)]">
  <span class="lg:block">Pay a group without showing</span>
  <span class="lg:block">who got which wallet</span>
</h1>
<div class="mt-7 flex flex-wrap items-center justify-between gap-x-16 gap-y-7">
  <p class="text-soft max-w-[45rem] text-lg">
    Stellar payments are public. Pay ten people, and anyone can see their wallets, what else they
    hold and where they spend it. Quietpay hides whose wallet is whose.
  </p>
  <div class="flex flex-wrap gap-3">
    <a href="#/pay" class="button">Pay people</a>
    <a href="#/get-paid" class="button-quiet">Get paid</a>
  </div>
</div>

<div class="mt-10 sm:mt-12"><Veil /></div>

<section class="mt-20 sm:mt-28">
  <h2 class="text-3xl">How a payout works</h2>
  <ol class="mt-8 grid gap-x-8 gap-y-10 md:grid-cols-3">
    <li>
      <div class="flex h-28 items-center rounded-lg bg-white px-5"><code class="text-[0.9375rem] leading-7">qp1 276b5 d3401 23ea8<br />b4192 a2dd0 e4948</code></div>
      <h3 class="mt-5">1. Everyone sends you a pay code</h3>
      <p class="text-soft mt-1.5">Their browser makes it. The secret behind it never leaves their device.</p>
    </li>
    <li>
      <div class="relative flex h-28 items-center overflow-hidden rounded-lg text-white">
        <Tint gap={6} class="absolute inset-0" />
        <p class="figure bg-tint relative ml-5 rounded-md px-3 py-2 text-2xl">1,500 USDC</p>
      </div>
      <h3 class="mt-5">2. You lock the money for the list</h3>
      <p class="text-soft mt-1.5">The same amount each, held by a contract that nobody can change, not even us.</p>
    </li>
    <li>
      <div class="bg-copy flex h-28 items-center justify-between rounded-lg px-5"><p class="figure text-2xl">250 USDC</p><p class="font-semibold">Claimed</p></div>
      <h3 class="mt-5">3. They claim it to any wallet</h3>
      <p class="text-soft mt-1.5">Their browser proves they're on the list without saying which person they are.</p>
    </li>
  </ol>
  <p class="mt-10 max-w-2xl">Whatever isn't claimed by the deadline goes back to you.</p>
</section>

<section class="mt-20 grid items-center gap-x-16 gap-y-10 sm:mt-28 lg:grid-cols-[1fr_24rem]">
  <div>
    <h2 class="text-3xl">Prove your income without opening your wallet</h2>
    <p class="text-soft mt-5 max-w-xl text-lg">
      Privacy is a problem when a landlord or a bank asks how much you earn. So everyone on a
      list can make a receipt. It proves that this payer put them down for this much, and nothing else.
    </p>
    <p class="text-soft mt-4 max-w-xl text-lg">
      It can't be edited or passed on under another name, and whoever gets it can check it in their
      browser without an account.
    </p>
  </div>
  <div class="bg-copy overflow-hidden rounded-xl p-6 sm:p-7" role="img" aria-label="An example receipt for 250 USDC, made for Acme Rentals">
    <p class="text-xl font-semibold">December pay</p>
    <p class="figure mt-5 text-4xl">250 USDC</p>
    <div class="tear -mx-6 mt-5 sm:-mx-7"><span></span></div>
    <div class="mt-4 flex justify-between"><span>Made for</span><span class="font-semibold">Acme Rentals</span></div>
    <div class="mt-3 flex items-center justify-between"><span>Wallet</span><span class="relative h-7 w-36 overflow-hidden rounded"><Tint gap={5} class="absolute inset-0" /></span></div>
  </div>
</section>

<section class="mt-20 grid gap-x-16 gap-y-8 sm:mt-28 lg:grid-cols-2">
  <div>
    <h2 class="text-3xl">What the public record shows</h2>
    <dl class="mt-8 overflow-hidden rounded-xl bg-white">
      {#each RECORD as { what, example, hidden } (what)}
        <div class="border-line grid grid-cols-[1fr_9.5rem] items-stretch border-b last:border-0 sm:grid-cols-[1fr_12rem]">
          <dt class="px-5 py-4 font-medium">{what}</dt>
          {#if hidden}
            <dd class="relative"><Tint gap={5} class="absolute inset-0" /><span class="sr-only">{example}</span></dd>
          {:else}
            <dd class="text-soft border-line border-l flex items-center px-5 py-4 font-mono text-[0.9375rem]">{example}</dd>
          {/if}
        </div>
      {/each}
    </dl>
  </div>
  <div>
    <h2 class="text-3xl">What can still give you away</h2>
    <div class="mt-8 space-y-6">
      <div><h3>A short list</h3><p class="text-soft mt-1">With two people, anyone has a one in two chance of guessing right.</p></div>
      <div><h3>A wallet people know</h3><p class="text-soft mt-1">Claiming to a wallet that's already linked to you undoes all of this. Use a new one.</p></div>
      <div><h3>A dishonest payer</h3><p class="text-soft mt-1">They could fill the rest of the list with their own codes to single you out. Claim from payers you trust, or when you know others on the list.</p></div>
    </div>
  </div>
</section>
