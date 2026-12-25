<script lang="ts">
  import type { Payout } from "../lib/chain.ts";
  import { formatMoney, formatTime } from "../lib/format.ts";

  let { payout, action, waiting = false }: { payout: Payout; action: string; waiting?: boolean } = $props();
  const closed = $derived(Date.now() / 1000 >= payout.deadline);
</script>

<li class="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-xl p-5 sm:px-7 {waiting ? 'bg-copy' : 'bg-white'}">
  <p class="figure min-w-28 text-2xl">{formatMoney(payout.amount, payout.token)}</p>
  <div class="min-w-0 flex-1 basis-56">
    <h3 class="break-words">{payout.note || `Payout ${payout.id}`}</h3>
    <p class={waiting ? "" : "text-soft"}>
      {payout.claimed} of {payout.people} claimed.
      {payout.refunded ? "Refunded." : `${closed ? "Closed" : "Closes"} ${formatTime(payout.deadline)}.`}
    </p>
  </div>
  <a class={waiting ? "button" : "button-quiet"} href="#/payout/{payout.id}">{action}</a>
</li>
