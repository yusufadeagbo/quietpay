<script lang="ts">
  // The pattern printed inside pay envelopes so nobody can read through them:
  // two sets of waves that interfere with each other. It shifts slightly with
  // the pointer, the way the real thing does when you tilt the paper.
  let { gap = 7, class: className = "" }: { gap?: number; class?: string } = $props();

  let canvas: HTMLCanvasElement;
  let shift = 0;
  let target = 0;
  let frame = 0;

  function draw() {
    const context = canvas.getContext("2d");
    if (!context) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = width * scale;
    canvas.height = height * scale;
    context.scale(scale, scale);
    context.lineWidth = 1.1;

    for (const side of [1, -1]) {
      context.strokeStyle = `rgb(255 255 255 / ${side === 1 ? 0.42 : 0.3})`;
      context.beginPath();
      const step = gap * (side === 1 ? 1 : 1.045);
      for (let line = -4; line * step < height + 40; line++) {
        for (let x = 0; x <= width + 6; x += 6) {
          const wave =
            Math.sin(x / 31 + side * (line * 0.21 + shift)) * gap * 1.15 +
            Math.sin(x / 83 - side * line * 0.09) * gap * 1.6;
          const y = line * step + side * wave;
          if (x === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
      }
      context.stroke();
    }
  }

  function ease() {
    shift += (target - shift) * 0.09;
    draw();
    frame = Math.abs(target - shift) > 0.004 ? requestAnimationFrame(ease) : 0;
  }

  function moved(event: PointerEvent) {
    target = (event.clientX / innerWidth) * 1.6 + (event.clientY / innerHeight) * 0.8;
    frame ||= requestAnimationFrame(ease);
  }

  $effect(() => {
    const resized = new ResizeObserver(draw);
    resized.observe(canvas);
    const moves =
      matchMedia("(hover: hover)").matches &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (moves) addEventListener("pointermove", moved, { passive: true });
    return () => {
      resized.disconnect();
      removeEventListener("pointermove", moved);
      cancelAnimationFrame(frame);
    };
  });
</script>

<canvas bind:this={canvas} class="bg-tint block h-full w-full {className}" aria-hidden="true"></canvas>
