import { expect, test } from "@playwright/test";

test("landing page shows the pitch, the features and a live demo with sound", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Fly your/i);
  await expect(page.locator("#features li")).toHaveCount(8);
  // Stats are computed from the sample at build time.
  await expect(page.locator("#how")).toContainText("1,618");
  await page.locator("#flyover").scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: /Play with sound/ })).toBeVisible();
});

test("old /?sample demo links still land on the flyover", async ({ page }) => {
  await page.goto("/?sample");
  await expect(page).toHaveURL(/\/fly\?sample/);
});
