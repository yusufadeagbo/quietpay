<script lang="ts">
  import Tint from "./Tint.svelte";

  // An example, so the picture on the home page has something to hide.
  const PEOPLE = ["Amara", "Diego", "Mei", "Tunde", "Ines", "Ravi"];
  const WALLETS = ["GC4K…9TQ", "GAX2…L7M", "GDP8…3WE", "GBN5…R0Z", "GDY1…K6H", "GA7J…2VC"];
  // Where each line heads before it disappears. Not the real order on either
  // side, because there is nothing in the picture to give away.
  const DRIFT = [2.6, 0.7, 4.1, 1.8, 5.2, 3.3];
  const ROW = 100 / PEOPLE.length;

  let active = $state<number>();
  const middle = (row: number) => (row + 0.5) * ROW;
  const inbound = (i: number) =>
    `M0 ${middle(i)} C22 ${middle(i)} 26 ${DRIFT[i] * ROW} 52 ${DRIFT[i] * ROW}`;
  const outbound = (i: number) =>
    `M100 ${middle(i)} C78 ${middle(i)} 74 ${DRIFT[5 - i] * ROW} 48 ${DRIFT[5 - i] * ROW}`;
</script>

<figure class="veil" onpointerleave={() => (active = undefined)}>
  <div class="stage">
    <ul class="names">
      {#each PEOPLE as name, i (name)}
        <li>
          <button
            type="button"
            class={{ lit: active === i }}
            aria-pressed={active === i}
            onpointerenter={() => (active = i)}
            onfocus={() => (active = i)}
            onclick={() => (active = i)}>{name}</button
          >
        </li>
      {/each}
    </ul>

    <div class="panel">
      <Tint />
      <svg class="in" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="in" x1="0" x2="1"><stop offset="0.3" stop-color="#fff" /><stop offset="0.95" stop-color="#fff" stop-opacity="0" /></linearGradient>
          <mask id="fade-in" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="52" height="100" fill="url(#in)" /></mask>
        </defs>
        <g mask="url(#fade-in)">
          {#each PEOPLE as name, i (name)}<path d={inbound(i)} class={{ lit: active === i }} />{/each}
        </g>
      </svg>
      <svg class="out" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="out" x1="1" x2="0"><stop offset="0.3" stop-color="#fff" /><stop offset="0.95" stop-color="#fff" stop-opacity="0" /></linearGradient>
          <mask id="fade-out" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect x="48" width="52" height="100" fill="url(#out)" /></mask>
        </defs>
        <g mask="url(#fade-out)">
          {#each WALLETS as wallet, i (wallet)}<path d={outbound(i)} class={{ lit: active !== undefined }} />{/each}
        </g>
      </svg>
    </div>

    <ul class="wallets">
      {#each WALLETS as wallet (wallet)}<li><span class={{ lit: active !== undefined }}>{wallet}</span></li>{/each}
    </ul>
  </div>
  <figcaption aria-live="polite">
    {#if active === undefined}
      Six people were paid. Choose one to see what the public record says about them.
    {:else}
      One of these six wallets belongs to {PEOPLE[active]}. The record doesn't say which, and the payer can't tell either.
    {/if}
  </figcaption>
</figure>

<style>
  .stage {
    display: grid;
    grid-template-columns: minmax(4.6rem, 0.62fr) minmax(0, 2fr) minmax(6.4rem, 0.72fr);
    height: clamp(20rem, 34vw, 25.5rem);
    overflow: hidden;
    border-radius: 14px;
    background: white;
  }
  ul {
    display: grid;
    grid-template-rows: repeat(6, 1fr);
  }
  li {
    display: grid;
  }
  li + li {
    border-top: 1px solid var(--color-line);
  }
  button,
  span {
    display: flex;
    align-items: center;
    padding-inline: clamp(0.7rem, 1.8vw, 1.5rem);
    transition: background-color 200ms ease;
  }
  button {
    cursor: pointer;
    font-weight: 620;
    font-size: clamp(0.95rem, 0.8rem + 0.6vw, 1.2rem);
    text-align: left;
  }
  button:focus-visible {
    outline-offset: -4px;
  }
  span {
    font-family: var(--font-mono);
    font-size: clamp(0.72rem, 0.62rem + 0.4vw, 0.95rem);
  }
  button.lit,
  span.lit {
    background: var(--color-copy);
  }
  .panel {
    position: relative;
    min-width: 0;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  path {
    fill: none;
    stroke: white;
    stroke-width: 2.25;
    vector-effect: non-scaling-stroke;
    transition: stroke 200ms ease;
  }
  /* The lines run in from both sides, then vanish where the pattern takes over. */
  .in {
    animation: from-left 1200ms cubic-bezier(0.25, 0.7, 0.2, 1) both;
  }
  .out {
    animation: from-right 1200ms 250ms cubic-bezier(0.25, 0.7, 0.2, 1) both;
  }
  path.lit {
    stroke: var(--color-copy);
    stroke-width: 4;
  }
  @keyframes from-left {
    from {
      clip-path: inset(0 100% 0 0);
    }
    to {
      clip-path: inset(0);
    }
  }
  @keyframes from-right {
    from {
      clip-path: inset(0 0 0 100%);
    }
    to {
      clip-path: inset(0);
    }
  }
  figcaption {
    margin-top: 1rem;
    max-width: 42rem;
    min-height: 3.2em;
    color: var(--color-soft);
  }
</style>
