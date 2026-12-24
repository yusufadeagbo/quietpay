import { expect, test } from "@playwright/test";

test("one person pays a list and claims their share", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Pay people" }).first().click();

  await page.getByRole("button", { name: "Try it with an example list" }).click();
  await page.getByLabel("XLM for each person").fill("12.5");
  await expect(page.getByTestId("summary")).toContainText("62.5 XLM in total for 5 people");
  await page.getByRole("button", { name: "Lock the money" }).click();

  const heading = page.getByRole("heading", { name: "You're on the list" });
  await expect(heading).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("status")).toContainText("12.5 XLM each for 5 people. 0 claimed so far.");

  await page.getByRole("button", { name: "Make me a new wallet" }).click();
  await expect(page.getByLabel("Wallet address")).toHaveValue(/^G[A-Z2-7]{55}$/, { timeout: 60_000 });
  await page.getByRole("button", { name: "Claim 12.5 XLM" }).click();

  await expect(page.getByRole("heading", { name: "You've been paid" })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("link", { name: "See the transaction" })).toHaveAttribute("href", /testnet\/tx\/[0-9a-f]{64}$/);
  await expect(page.getByTestId("status")).toContainText("1 claimed so far");

  await page.reload();
  await expect(page.getByRole("heading", { name: "You've already claimed this one" })).toBeVisible({ timeout: 60_000 });
});

test("the form explains what's wrong with a list", async ({ page }) => {
  await page.goto("/#/pay");
  await page.getByLabel("Pay codes, one per line").fill("not a code");
  await expect(page.getByRole("alert")).toContainText("Line 1: Not a pay code");
  await expect(page.getByRole("button", { name: "Lock the money" })).toBeDisabled();
});

test("a key can be moved to another browser", async ({ page, browser }) => {
  await page.goto("/#/get-paid");
  const code = await page.getByLabel("Your pay code").textContent();
  await page.getByRole("button", { name: "Show backup key" }).click();
  const key = await page.getByLabel("Your backup key").textContent();

  const other = await browser.newPage();
  await other.goto("/#/get-paid");
  await expect(other.getByLabel("Your pay code")).not.toHaveText(code!);
  await other.getByLabel("Use a key from another device").fill(key!);
  await other.getByRole("button", { name: "Replace key" }).click();
  await expect(other.getByLabel("Your pay code")).toHaveText(code!);
});

test("a payout that doesn't exist says so", async ({ page }) => {
  await page.goto("/#/payout/999999999");
  await expect(page.getByRole("alert")).toHaveText(/no payout with this number/, { timeout: 60_000 });
});
