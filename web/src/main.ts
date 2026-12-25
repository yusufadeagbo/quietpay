import { mount } from "svelte";

import App from "./App.svelte";
import "./app.css";

// The site was updated while this page was open, so its files have new names.
window.addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("quietpay.reloaded") ?? 0);
  // Once is enough. If it fails again, the cause is something else.
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem("quietpay.reloaded", String(Date.now()));
  event.preventDefault();
  location.reload();
});

mount(App, { target: document.getElementById("app")! });
