<script lang="ts">
  import type { Payout } from "../lib/chain.ts";
  import { formatMoney, formatTime } from "../lib/format.ts";

  let { payout, action }: { payout: Payout; action: string } = $props();
  const closed = $derived(Date.now() / 1000 >= payout.deadline);
</script>

<li class="flex flex-wrap items-center gap-x-6 gap-y-2 py-4">
  <div class="min-w-0 flex-1 basis-60">
    <p class="font-semibold break-words">{payout.note || `Payout ${payout.id}`}</p>
    <p class="text-soft text-sm">
      {formatMoney(payout.amount, payout.token)} each, {payout.claimed} of {payout.people} claimed.
      {payout.refunded ? "Refunded" : closed ? "Closed" : "Closes"}{payout.refunded ? "" : ` ${formatTime(payout.deadline)}`}.
    </p>
  </div>
  <a class="button-quiet" href="#/payout/{payout.id}">{action}</a>
</li>
