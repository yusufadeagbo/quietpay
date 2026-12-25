import { expect, test } from "@playwright/test";

const SLOW = { timeout: 150_000 };

test("prove income to a landlord without showing a wallet", async ({ page, browser, baseURL }) => {
  await page.goto("./#/pay");
  await page.getByRole("button", { name: "Try it with an example list" }).click();
  await page.getByLabel("What it's for").fill("December pay");
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect(page.getByRole("heading", { name: "You're on the list" })).toBeVisible(SLOW);
  await page.getByRole("button", { name: "Make me a new wallet" }).click();
  await expect(page.getByLabel("Wallet address")).toHaveValue(/^G/, SLOW);
  const wallet = await page.getByLabel("Wallet address").inputValue();
  await page.getByRole("button", { name: "Claim 25 XLM" }).click();
  await expect(page.getByRole("heading", { name: "You've been paid" })).toBeVisible(SLOW);

  await page.getByRole("link", { name: "Prove your pay" }).click();
  await page.getByLabel("Who is it for?").fill("Acme Rentals");
  await page.getByRole("button", { name: "Make the receipt" }).click();
  const link = (await page.getByLabel("Receipt link").textContent(SLOW))!;

  // The landlord opens it in their own browser.
  const landlord = await browser.newPage({ baseURL });
  await landlord.goto(link);
  await expect(landlord.getByRole("heading", { name: "This receipt is genuine" })).toBeVisible(SLOW);
  await expect(landlord.getByTestId("audience")).toHaveText("Acme Rentals");
  await expect(landlord.getByText("25 XLM")).toBeVisible();
  expect(await landlord.locator("main").innerText()).not.toContain(wallet);

  // Someone changes the name it was made for.
  const parts = link.split(".");
  const other = Buffer.from("Other Bank").toString("base64url");
  const forged = link.replace(parts[parts.length - 3], other);
  expect(forged).not.toBe(link);
  await landlord.goto(forged);
  await expect(landlord.getByRole("heading", { name: "Don't trust this receipt" })).toBeVisible(SLOW);
  await landlord.goto(link.slice(0, -20));
  await expect(landlord.getByRole("heading", { name: "This isn't a complete receipt" })).toBeVisible(SLOW);
});
