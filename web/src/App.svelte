<script lang="ts">
  import { tick } from "svelte";

  import { syncClock } from "./lib/chain.ts";
  import { parseRoute } from "./lib/route.ts";
  import { read, storageWorks, write } from "./lib/storage.ts";
  import GetPaid from "./pages/GetPaid.svelte";
  import Home from "./pages/Home.svelte";
  import Pay from "./pages/Pay.svelte";
  import PayoutPage from "./pages/PayoutPage.svelte";
  import Prove from "./pages/Prove.svelte";
  import ReceiptPage from "./pages/ReceiptPage.svelte";

  const TITLES = {
    home: "Quietpay",
    pay: "Pay people - Quietpay",
    "get-paid": "Get paid - Quietpay",
    payout: "Payout - Quietpay",
    prove: "Prove your pay - Quietpay",
    receipt: "Receipt - Quietpay",
    "unknown-payout": "Payout - Quietpay"
  };

  let hash = $state(location.hash);
  const route = $derived(parseRoute(hash));
  let main: HTMLElement;

  // Tries saving something, to find out early whether the browser allows it.
  write("quietpay.check", "1");
  const saving = read("quietpay.check") === "1" && storageWorks();
  const ready = syncClock();
  const LINKS = [
    { href: "#/pay", text: "Pay people" },
    { href: "#/get-paid", text: "Get paid" }
  ];

  $effect(() => {
    document.title = TITLES[route.page];
  });

  async function navigated() {
    hash = location.hash;
    window.scrollTo(0, 0);
    // Tells screen readers that the page changed.
    await tick();
    main.focus({ preventScroll: true });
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

<main bind:this={main} tabindex="-1" class="mx-auto max-w-6xl px-4 pt-6 pb-24 outline-none sm:px-8 sm:pt-10">
  {#if !saving}
    <p class="bg-copy mb-8 rounded-xl px-5 py-4" role="alert">
      <strong>This browser isn't saving anything.</strong> You may be in a private window. Copy any keys shown
      here before you close the page, or you'll lose them.
    </p>
  {/if}
  {#if route.page === "home"}
    <Home />
  {:else}
    <!-- Deadlines depend on knowing the right time. -->
    {#await ready then}
      {#if route.page === "payout"}
        {#key hash}<PayoutPage contract={route.contract} id={route.id} />{/key}
      {:else if route.page === "prove"}
        {#key hash}<Prove contract={route.contract} id={route.id} />{/key}
      {:else if route.page === "receipt"}
        {#key hash}<ReceiptPage data={route.data} />{/key}
      {:else if route.page === "pay"}
        <Pay />
      {:else if route.page === "get-paid"}
        <GetPaid />
      {:else}
        <h1>This link doesn't work here</h1>
        <p class="text-soft mt-4 max-w-xl text-lg">
          It's incomplete, or it's for a version of Quietpay that this site no longer supports. Ask the
          payer for the link again.
        </p>
      {/if}
    {/await}
  {/if}
</main>

<footer class="text-soft mx-auto flex max-w-6xl flex-wrap justify-between gap-x-8 gap-y-2 px-4 pb-10 text-[0.9375rem] sm:px-8">
  <p>Runs on Stellar Testnet with test money only. Not audited.</p>
  <a class="text-link" href="https://github.com/yusufadeagbo/quietpay">Source code</a>
</footer>
