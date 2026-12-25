import { expect, type Page, test } from "@playwright/test";
import { Networks } from "@stellar/stellar-sdk";

import { newFundedAccount } from "../../src/lib/chain.ts";
import { CONTRACT_ID } from "../../src/lib/deployment.ts";
import { formatPayCode, newSecret, payCode } from "../../src/lib/field.ts";
import { payoutPath } from "../../src/lib/route.ts";
import { installFreighter } from "./freighter.ts";

const SLOW = { timeout: 120_000 };
const someoneElse = () => formatPayCode(payCode(newSecret()));

async function claimToNewWallet(page: Page, money: string) {
  await page.getByRole("button", { name: "Make me a new wallet" }).click();
  await expect(page.getByLabel("Wallet address")).toHaveValue(/^G[A-Z2-7]{55}$/, SLOW);
  await page.getByRole("button", { name: `Claim ${money}` }).click();
  await expect(page.getByRole("heading", { name: "You've been paid" })).toBeVisible(SLOW);
  await expect(page.getByRole("link", { name: "See the transaction" })).toHaveAttribute(
    "href",
    /testnet\/tx\/[0-9a-f]{64}$/
  );
}

test("try it alone with the example list", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("link", { name: "Pay people" }).first().click();
  await page.getByRole("button", { name: "Try it with an example list" }).click();
  await page.getByLabel("Amount for each person").fill("12.5");
  await expect(page.getByTestId("summary")).toContainText("62.5 XLM in total for 5 people");
  await page.getByRole("button", { name: "Lock the money" }).click();

  await expect(page.getByRole("heading", { name: "You're on the list" })).toBeVisible(SLOW);
  await expect(page.getByTestId("status")).toContainText("12.5 XLM each for 5 people. 0 of 5 claimed");
  await claimToNewWallet(page, "12.5 XLM");
  await expect(page.getByTestId("status")).toContainText("1 of 5 claimed");

  await page.reload();
  await expect(page.getByRole("heading", { name: "You've already claimed this one" })).toBeVisible(SLOW);
  await page.goto("./#/pay");
  await expect(page.getByText("1 of 5 claimed")).toBeVisible(SLOW);
});

test("people paid different amounts can claim without giving themselves away", async ({ page, browser, baseURL }) => {
  await page.goto("./#/pay");
  await page.getByLabel("Different amounts").check();
  await page.getByRole("button", { name: "Try it with an example list" }).click();
  await expect(page.getByTestId("summary")).toContainText("1,400 XLM in total for 5 people");
  await expect(page.getByText("equal shares of 100 XLM")).toBeVisible();
  await page.getByRole("button", { name: "Lock the money" }).click();

  // They have the most, so taking everything would point at them.
  await expect(page.getByRole("heading", { name: "You're on the list" })).toBeVisible(SLOW);
  await expect(page.getByTestId("status")).toContainText("1,400 XLM for 5 people, in equal shares of 100 XLM");
  await expect(page.getByTestId("take")).toHaveText("300 XLM");
  await expect(page.getByTestId("crowd")).toContainText("3 of the 5 people");
  await page.getByLabel("Claim now").fill("5");
  await expect(page.getByTestId("crowd")).toContainText("This gives you away");
  await page.getByLabel("Claim now").fill("3");
  await claimToNewWallet(page, "300 XLM");
  await expect(page.getByRole("heading", { name: "200 XLM is still yours" })).toBeVisible();
  const first = await page.getByRole("link", { name: "See the transaction" }).getAttribute("href");

  await page.reload();
  await expect(page.getByRole("heading", { name: "There's more for you" })).toBeVisible(SLOW);
  await expect(page.getByText("You've claimed 300 XLM of your 500 XLM")).toBeVisible();
  await claimToNewWallet(page, "200 XLM");
  expect(await page.getByRole("link", { name: "See the transaction" }).getAttribute("href")).not.toBe(first);
  await expect(page.getByTestId("status")).toContainText("5 of 14 shares claimed");

  // A receipt can show less than all of it.
  await page.getByRole("link", { name: "Prove your pay" }).click();
  await page.getByLabel("Who is it for?").fill("Acme Rentals");
  await page.getByLabel("Show at least").fill("3");
  await page.getByRole("button", { name: "Make the receipt" }).click();
  const receipt = (await page.getByLabel("Receipt link").textContent(SLOW))!;
  const landlord = await browser.newPage({ baseURL });
  await landlord.goto(receipt);
  await expect(landlord.getByRole("heading", { name: "This receipt is genuine" })).toBeVisible(SLOW);
  await expect(landlord.getByLabel("Receipt")).toContainText("At least");
  await expect(landlord.getByLabel("Receipt")).toContainText("300 XLM");
  await expect(landlord.getByLabel("Receipt")).toContainText("one of 3 people");
  expect(await landlord.locator("main").innerText()).not.toContain("500 XLM");
});

test("a claim too big for one proof goes out in several payments", async ({ page }) => {
  await page.goto("./#/get-paid");
  const mine = (await page.getByLabel("Your pay code").textContent())!;
  await page.goto("./#/pay");
  await page.getByLabel("Different amounts").check();
  await page
    .getByLabel("Pay codes and amounts, one person per line")
    .fill([`${mine} 120`, `${someoneElse()} 120`, `${someoneElse()} 120`, `${someoneElse()} 10`].join("\n"));
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect(page.getByTestId("take")).toHaveText("120 XLM", SLOW);
  await page.getByRole("button", { name: "Make me a new wallet" }).click();
  await expect(page.getByLabel("Wallet address")).toHaveValue(/^G/, SLOW);
  await page.getByRole("button", { name: "Claim 120 XLM" }).click();
  await expect(page.getByText("Payment 2 of 2")).toBeVisible(SLOW);
  await expect(page.getByRole("heading", { name: "You've been paid" })).toBeVisible(SLOW);
  await expect(page.getByTestId("status")).toContainText("12 of 37 shares claimed");
  await page.reload();
  await expect(page.getByRole("heading", { name: "You've already claimed this one" })).toBeVisible(SLOW);
});

test("uneven amounts can be rounded, and unclear ones are refused", async ({ page }) => {
  await page.goto("./#/pay");
  await page.getByLabel("Different amounts").check();
  const list = page.getByLabel("Pay codes and amounts, one person per line");
  await list.fill(`${someoneElse()} 3217.43\n${someoneElse()} 1,5`);
  await expect(page.getByRole("alert")).toContainText("Line 2 has an unclear amount, 1,5");
  await list.fill(`${someoneElse()} 3217.43\n${someoneElse()} 480`);
  await expect(page.getByRole("button", { name: "Lock the money" })).toBeDisabled();
  await page.getByRole("button", { name: "Round to the nearest 50" }).click();
  await expect(list).toHaveValue(/ 3200\n.* 500$/);
  await expect(page.getByTestId("summary")).toContainText("3,700 XLM in total for 2 people");
  await expect(page.getByRole("button", { name: "Lock the money" })).toBeEnabled();
});

test("a payer with Freighter pays someone who finds it without a link", async ({ browser, baseURL }) => {
  const note = `Prizes ${Date.now()}`;
  const recipient = await browser.newPage({ baseURL });
  await recipient.goto("./#/get-paid");
  const code = (await recipient.getByLabel("Your pay code").textContent())!;

  const account = await newFundedAccount();
  const payer = await browser.newPage({ baseURL });
  await installFreighter(payer, account);
  await payer.goto("./#/pay");
  await payer.getByRole("button", { name: "Connect Freighter instead" }).click();
  await expect(payer.getByTestId("payer")).toContainText(account.publicKey());
  await payer.getByLabel("Pay codes, one per line").fill([code, someoneElse(), someoneElse()].join("\n"));
  await payer.getByLabel("What it's for").fill(note);
  await payer.getByRole("button", { name: "Lock the money" }).click();
  await expect(payer.getByRole("heading", { name: note, level: 1 })).toBeVisible(SLOW);
  await expect(payer.getByRole("heading", { name: "This browser's pay code isn't on the list" })).toBeVisible();

  await recipient.getByRole("button", { name: "Check again" }).click();
  const row = recipient.getByRole("listitem").filter({ hasText: note });
  await expect(row).toContainText("0 of 3 claimed", SLOW);
  await row.getByRole("link", { name: "Claim" }).click();
  await claimToNewWallet(recipient, "25 XLM");
});

test("pay and claim in USDC", async ({ page }) => {
  await page.goto("./#/pay");
  await page.getByRole("button", { name: "Try it with an example list" }).click();
  await page.getByLabel("Amount for each person").fill("2");
  await page.getByLabel("Currency").selectOption("USDC");
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect(page.getByRole("heading", { name: "You're on the list" })).toBeVisible(SLOW);

  const plain = await newFundedAccount();
  await page.getByLabel("Wallet address").fill(plain.publicKey());
  await page.getByRole("button", { name: "Claim 2 USDC" }).click();
  await expect(page.getByRole("alert")).toContainText("can't receive USDC yet", SLOW);

  await page.getByLabel("Wallet address").fill("");
  await claimToNewWallet(page, "2 USDC");
});

test("Freighter problems are explained", async ({ browser, baseURL }) => {
  const open = async (options?: Parameters<typeof installFreighter>[2]) => {
    const page = await browser.newPage({ baseURL });
    if (options) await installFreighter(page, await newFundedAccount(), options);
    await page.goto("./#/pay");
    await page.getByRole("button", { name: "Connect Freighter instead" }).click();
    return page;
  };

  await expect((await open()).getByRole("alert")).toContainText("wasn't found");
  const wrongNetwork = await open({ network: Networks.PUBLIC });
  await expect(wrongNetwork.getByRole("alert")).toContainText("Switch it to Test Net");

  const page = await open({ declines: true });
  await page.getByLabel("Pay codes, one per line").fill(`${someoneElse()}\n${someoneElse()}`);
  await page.getByLabel("Amount for each person").fill("999999");
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect(page.getByRole("alert")).toContainText("but this needs 1,999,998", SLOW);
  await page.getByLabel("Amount for each person").fill("1");
  await page.getByRole("button", { name: "Lock the money" }).click();
  await expect(page.getByRole("alert")).toContainText("wasn't approved in Freighter", SLOW);
});

test("the form explains what's wrong with a list", async ({ page }) => {
  await page.goto("./#/pay");
  await page.getByLabel("Pay codes, one per line").fill("not a code");
  await expect(page.getByRole("alert")).toContainText("Line 1: Not a pay code");
  await expect(page.getByRole("button", { name: "Lock the money" })).toBeDisabled();
});

test("a key can be moved to another browser", async ({ page, browser, baseURL }) => {
  await page.goto("./#/get-paid");
  const code = await page.getByLabel("Your pay code").textContent();
  await page.getByRole("button", { name: "Show backup key" }).click();
  const key = await page.getByLabel("Your backup key").textContent();

  const other = await browser.newPage({ baseURL });
  await other.goto("./#/get-paid");
  await expect(other.getByLabel("Your pay code")).not.toHaveText(code!);
  await other.getByLabel("Use a key from another device").fill(key!);
  await other.getByRole("button", { name: "Replace key" }).click();
  await expect(other.getByLabel("Your pay code")).toHaveText(code!);
});

test("bad payout links say what's wrong", async ({ page }) => {
  await page.goto(`./${payoutPath(CONTRACT_ID, 999_999_999)}`);
  await expect(page.getByRole("alert")).toContainText("no payout with this number", SLOW);
});
