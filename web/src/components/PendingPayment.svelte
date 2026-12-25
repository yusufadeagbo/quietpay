<script lang="ts">
  import { outcomeOf } from "../lib/chain.ts";
  import { payoutPath } from "../lib/route.ts";
  import { clearPending, pendingPayment, rememberSent } from "../lib/store.ts";

  // A payment from before the page was closed or the connection dropped. The
  // form stays blocked until its result is certain, so nobody pays twice.
  let { onsettled }: { onsettled: () => void } = $props();

  const payment = pendingPayment();
  let result = $state<"waiting" | "success" | "nothing">("waiting");
  let link = $state("");

  $effect(() => {
    if (!payment) return;
    const { contract, hash, expires } = payment;
    let stopped = false;
    async function check() {
      while (!stopped) {
        try {
          const outcome = await outcomeOf(hash, expires);
          if (stopped) return;
          if (outcome.state !== "waiting") {
            if (outcome.state === "success") {
              const id = Number(outcome.value);
              rememberSent({ contract, id });
              link = payoutPath(contract, id);
            }
            result = outcome.state === "success" ? "success" : "nothing";
            clearPending();
            onsettled();
            return;
          }
        } catch {
          // Offline, most likely. Keep asking.
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    void check();
    return () => (stopped = true);
  });
</script>

{#if payment}
  <div class="mt-8 rounded-xl p-5 sm:px-7 {result === 'success' ? 'bg-copy' : 'bg-white'}" role="status">
    {#if result === "waiting"}
      <h2>Checking your last payment</h2>
      <p class="mt-2">
        You sent {payment.summary}, but the page closed or lost its connection before Stellar confirmed it. Wait for
        the answer before paying again. It takes up to four minutes once you're online.
      </p>
    {:else if result === "success"}
      <h2>Your last payment went through</h2>
      <p class="mt-2">{payment.summary}. <a class="text-link" href={link}>Open the payout</a> to share its link.</p>
    {:else}
      <h2>Your last payment didn't go through</h2>
      <p class="mt-2">No money moved, so it's safe to pay again.</p>
    {/if}
  </div>
{/if}
