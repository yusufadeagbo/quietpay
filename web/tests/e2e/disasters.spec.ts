import { expect, type Page, test } from "@playwright/test";

import { formatPayCode, newSecret, payCode } from "../../src/lib/field.ts";

// Things that go wrong for real people, recreated against the real network.

const SLOW = { timeout: 150_000 };
const RPC = "https://soroban-testnet.stellar.org/**";
const codes = (count: number) =>
  Array.from({ length: count }, () => formatPayCode(payCode(newSecret()))).join("\n");

async function lockExample(page: Page) {
  await page.goto("./#/pay");
  await page.getByRole("button", { name: "Try it with an example list" }).click();
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect(page.getByRole("heading", { name: "You're on the list" })).toBeVisible(SLOW);
}

/** Cuts the connection as soon as the browser has sent a transaction. */
async function cutAfterSending(page: Page) {
  let sent = 0;
  await page.route(RPC, async (route) => {
    const method = (route.request().postDataJSON() as { method: string }).method;
    // Leaving the page cancels requests, so there may be nothing left to abort.
    const cut = () => route.abort().catch(() => undefined);
    if (sent) return cut();
    if (method === "sendTransaction") {
      // Stellar receives it, but the browser never hears back.
      await route.fetch();
      sent++;
      return cut();
    }
    return route.continue();
  });
  return () => sent;
}

test("a payment is never lost or doubled when the connection dies", async ({ page }) => {
  // The test account is made first, so the payment is the first thing sent.
  await lockExample(page);
  const label = `Cut ${Date.now()}`;
  await page.goto("./#/pay");
  await page.getByLabel("Pay codes, one per line").fill(codes(3));
  await page.getByLabel("What it's for").fill(label);
  const sent = await cutAfterSending(page);
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect.poll(sent, SLOW).toBe(1);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Checking your last payment" })).toBeVisible();
  await page.getByLabel("Pay codes, one per line").fill(codes(2));
  await expect(page.getByRole("button", { name: "Lock the money" })).toBeDisabled();

  await page.unroute(RPC);
  await expect(page.getByRole("heading", { name: "Your last payment went through" })).toBeVisible(SLOW);
  await expect(page.getByRole("button", { name: "Lock the money" })).toBeEnabled();
  await page.getByRole("link", { name: "Open the payout" }).click();
  await expect(page.getByRole("heading", { name: label, level: 1 })).toBeVisible(SLOW);
});

test("closing the page during a claim doesn't lose the money", async ({ page }) => {
  await lockExample(page);
  await page.getByRole("button", { name: "Make me a new wallet" }).click();
  await expect(page.getByLabel("Wallet address")).toHaveValue(/^G/, SLOW);
  const wallet = await page.getByLabel("Wallet address").inputValue();
  const link = page.url();
  const sent = await cutAfterSending(page);
  await page.getByRole("button", { name: "Claim 25 XLM" }).click();
  await expect.poll(sent, SLOW).toBe(1);

  await page.goto("about:blank");
  await page.unroute(RPC);
  await expect(async () => {
    await page.goto("about:blank");
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "You've already claimed this one" })).toBeVisible({ timeout: 15_000 });
  }).toPass(SLOW);
  await expect(page.getByText(wallet)).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "Get paid" }).click();
  await page.getByRole("button", { name: "Show secret key" }).first().click();
  await expect(page.getByLabel("Wallet secret key")).toHaveText(/^S[A-Z2-7]{55}$/);
});

test("a wrong clock doesn't break deadlines", async ({ page }) => {
  // 40 days slow, so a deadline made with this clock would already be over.
  await page.addInitScript(() => {
    const real = Date.now;
    Date.now = () => real() - 40 * 86_400_000;
  });
  await lockExample(page);
  await expect(page.getByTestId("status")).toContainText("Closes");
});

test("a browser that blocks storage still works, with a warning", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("blocked", "SecurityError");
    };
  });
  await page.goto("./#/get-paid");
  await expect(page.getByRole("alert")).toContainText("isn't saving anything");
  const code = await page.getByLabel("Your pay code").textContent();
  await page.getByRole("link", { name: "Pay people" }).click();
  await page.getByRole("link", { name: "Get paid" }).click();
  await expect(page.getByLabel("Your pay code")).toHaveText(code!);
});

test("the page can't send data anywhere else", async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(() =>
    fetch("https://example.com").then(
      () => "allowed",
      () => "blocked"
    )
  );
  expect(result).toBe("blocked");
});

test("links for other versions are refused, not guessed", async ({ page }) => {
  await page.goto("./#/payout/CZZZZZZ-1");
  await expect(page.getByRole("heading", { name: "This link doesn't work here" })).toBeVisible();
  // A bare number belongs to the version that made such links.
  await page.goto("./#/payout/1");
  await expect(page.getByTestId("status")).toContainText("3 people", SLOW);
});
