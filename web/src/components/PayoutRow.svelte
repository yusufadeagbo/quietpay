<script lang="ts">
  import { now, type Payout } from "../lib/chain.ts";
  import { claimedText, formatMoney, formatTime, payoutTitle } from "../lib/format.ts";
  import { payoutPath } from "../lib/route.ts";

  let {
    contract,
    payout,
    action,
    amount,
    waiting = false
  }: {
    contract: string;
    payout: Payout;
    action: string;
    /** Missing when it isn't known yet. */
    amount?: bigint;
    waiting?: boolean;
  } = $props();
  const closed = $derived(now() >= payout.deadline);
</script>

<li class="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-xl p-5 sm:px-7 {waiting ? 'bg-copy' : 'bg-white'}">
  <p class="figure min-w-28 text-2xl">{amount === undefined ? "Part of it" : formatMoney(amount, payout.token)}</p>
  <div class="min-w-0 flex-1 basis-56">
    <h3 class="break-words">{payoutTitle(payout)}</h3>
    <p class={waiting ? "" : "text-soft"}>
      {claimedText(payout)}
      {payout.refunded ? "Refunded." : `${closed ? "Closed" : "Closes"} ${formatTime(payout.deadline)}.`}
    </p>
  </div>
  <a class={waiting ? "button" : "button-quiet"} href={payoutPath(contract, payout.id)}>{action}</a>
</li>
