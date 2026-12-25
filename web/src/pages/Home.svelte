<script lang="ts"></script>

<h1 class="max-w-xl text-3xl font-bold text-balance sm:text-4xl">
  Pay a group on Stellar without showing who got which wallet
</h1>
<p class="text-soft mt-4 max-w-xl text-lg">
  Stellar payments are public. Pay ten people and anyone can see their wallets, balances and what
  they spend it on. Quietpay breaks the link between the person and the wallet, and that includes
  the link you would see as the payer.
</p>

<div class="mt-8 flex flex-wrap gap-3">
  <a href="#/pay" class="button">Pay people</a>
  <a href="#/get-paid" class="button-quiet">Get paid</a>
</div>

<h2 class="mt-12 text-xl font-bold">How it works</h2>
<ol class="mt-4 space-y-4">
  <li class="sheet">
    <h3 class="font-bold">Each person sends you a pay code</h3>
    <p class="text-soft mt-1">Their browser makes it. The matching secret stays on their device.</p>
  </li>
  <li class="sheet">
    <h3 class="font-bold">You lock the money for the whole list</h3>
    <p class="text-soft mt-1">
      Everyone gets the same amount. The contract holds it, and nobody can change the rules later.
    </p>
  </li>
  <li class="sheet">
    <h3 class="font-bold">They claim it to any wallet</h3>
    <p class="text-soft mt-1">
      Their browser proves they're on the list without saying which person they are. What they don't
      claim by the deadline goes back to you.
    </p>
  </li>
</ol>

<h2 class="mt-12 text-xl font-bold">What stays visible</h2>
<ul class="text-soft mt-4 list-disc space-y-2 pl-5">
  <li>The payer, the amount, the pay codes and the wallets that were paid. Only the match between codes and wallets is hidden.</li>
  <li>Small lists hide less. With two people, anyone has a one in two chance of guessing right.</li>
  <li>A dishonest payer could fill the rest of a list with their own codes to single you out. Claim from payers you trust, or when you know others on the list.</li>
  <li>Claiming to a wallet people already know is yours gives you away. Use a new one.</li>
</ul>
