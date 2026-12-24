<script lang="ts">
  import CopyBox from "../components/CopyBox.svelte";
  import Problem from "../components/Problem.svelte";
  import { formatPayCode, payCode } from "../lib/field.ts";
  import { message } from "../lib/format.ts";
  import { formatSecret, loadOrCreateSecret, parseSecret, saveSecret } from "../lib/store.ts";

  let secret = $state(loadOrCreateSecret());
  let showBackup = $state(false);
  let restoreText = $state("");
  let restored = $state(false);
  let problem = $state("");

  function restore(event: SubmitEvent) {
    event.preventDefault();
    problem = "";
    restored = false;
    try {
      secret = parseSecret(restoreText);
      saveSecret(secret);
      restoreText = "";
      restored = true;
    } catch (error) {
      problem = message(error);
    }
  }
</script>

<h1 class="text-3xl font-bold">Your pay code</h1>
<p class="text-soft mt-3 max-w-xl">
  Send this to whoever is paying you. You can use the same code for every payout. Nothing in the
  proofs links one of your claims to another.
</p>
<div class="mt-6"><CopyBox value={formatPayCode(payCode(secret))} label="Your pay code" /></div>
<p class="text-soft mt-4">When they've paid, they'll send you a link to claim your money.</p>

<section class="sheet mt-10">
  <h2 class="text-xl font-bold">Back up your key</h2>
  <p class="text-soft mt-2">
    The key is stored only in this browser. If you clear it, you can't claim. Anyone who has it can
    claim for you, so keep it private.
  </p>
  {#if showBackup}
    <div class="mt-4"><CopyBox value={formatSecret(secret)} label="Your backup key" /></div>
  {:else}
    <button class="button-quiet mt-4" onclick={() => (showBackup = true)}>Show backup key</button>
  {/if}

  <form class="mt-8" onsubmit={restore}>
    <label class="label" for="restore">Use a key from another device</label>
    <p class="text-soft mb-2 text-sm">This replaces the key in this browser. Back it up first.</p>
    <div class="flex flex-col gap-3 sm:flex-row">
      <input id="restore" class="field font-mono text-sm" bind:value={restoreText} autocomplete="off" placeholder="qps1…" />
      <button class="button-quiet shrink-0" disabled={!restoreText.trim()}>Replace key</button>
    </div>
  </form>
  {#if restored}<p role="status" class="text-ok mt-3 font-semibold">Key replaced.</p>{/if}
  <Problem text={problem} />
</section>
