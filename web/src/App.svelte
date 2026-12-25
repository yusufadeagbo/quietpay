<script lang="ts">
  import GetPaid from "./pages/GetPaid.svelte";
  import Home from "./pages/Home.svelte";
  import Pay from "./pages/Pay.svelte";
  import PayoutPage from "./pages/PayoutPage.svelte";

  let hash = $state(location.hash);
  const payoutId = $derived(Number(/^#\/payout\/(\d{1,9})$/.exec(hash)?.[1] ?? 0));
  const LINKS = [
    { href: "#/pay", text: "Pay people" },
    { href: "#/get-paid", text: "Get paid" }
  ];

  function navigated() {
    hash = location.hash;
    window.scrollTo(0, 0);
  }
</script>

<svelte:window onhashchange={navigated} />

<header class="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-4 sm:px-8 sm:py-6">
  <a href="#/" class="flex min-h-11 items-center gap-2 text-lg font-bold tracking-tight sm:text-xl [font-stretch:114%]">
    <svg viewBox="0 0 28 20" class="h-5 w-7" aria-hidden="true">
      <rect width="28" height="20" rx="3" fill="#17275f" />
      <path d="M2.5 3.5 14 12 25.5 3.5" fill="none" stroke="#f8df62" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    Quietpay
  </a>
  <nav class="flex sm:gap-2">
    {#each LINKS as { href, text } (href)}
      <a {href} aria-current={hash === href ? "page" : undefined} class="aria-[current=page]:bg-ink hover:bg-ink/8 inline-flex min-h-11 items-center rounded-lg px-1.5 text-[0.9375rem] min-[360px]:px-2.5 font-semibold whitespace-nowrap sm:text-base transition-colors aria-[current=page]:text-white sm:px-4">{text}</a>
    {/each}
  </nav>
</header>

<main class="mx-auto max-w-6xl px-4 pt-6 pb-24 sm:px-8 sm:pt-10">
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

<footer class="text-soft mx-auto flex max-w-6xl flex-wrap justify-between gap-x-8 gap-y-2 px-4 pb-10 text-[0.9375rem] sm:px-8">
  <p>Runs on Stellar Testnet with test money only. Not audited.</p>
  <a class="text-link" href="https://github.com/yusufadeagbo/quietpay">Source code</a>
</footer>
