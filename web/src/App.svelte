<script lang="ts">
  import GetPaid from "./pages/GetPaid.svelte";
  import Home from "./pages/Home.svelte";
  import Pay from "./pages/Pay.svelte";
  import PayoutPage from "./pages/PayoutPage.svelte";

  let hash = $state(location.hash);
  const payoutId = $derived(Number(/^#\/payout\/(\d{1,9})$/.exec(hash)?.[1] ?? 0));

  function navigated() {
    hash = location.hash;
    window.scrollTo(0, 0);
  }
</script>

<svelte:window onhashchange={navigated} />

<header class="envelope text-white">
  <nav class="mx-auto flex max-w-3xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3">
    <a href="#/" class="mr-auto py-2 text-lg font-bold">Quietpay</a>
    <a href="#/pay" class="py-2 font-semibold underline-offset-4 hover:underline">Pay people</a>
    <a href="#/get-paid" class="py-2 font-semibold underline-offset-4 hover:underline">Get paid</a>
  </nav>
</header>

<main class="mx-auto max-w-3xl px-4 py-8 sm:py-12">
  {#if payoutId}
    {#key payoutId}<PayoutPage id={payoutId} />{/key}
  {:else if hash === "#/pay"}
    <Pay />
  {:else if hash === "#/get-paid"}
    <GetPaid />
  {:else}
    <Home />
  {/if}
</main>

<footer class="text-soft mx-auto max-w-3xl px-4 pb-10 text-sm">
  Runs on Stellar Testnet with test money only. Not audited.
</footer>
