import { expect, test } from "@playwright/test";

test("landing page shows the pitch, the sample's profile with its callouts, and the features", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Fly your GPX/i);
  // The hero is drawn from the sample and its shipped captions at build time.
  const hero = page.getByRole("img", { name: /Elevation profile of the sample/ });
  await expect(hero).toContainText("Whitney Portal");
  await expect(hero).toContainText("Last water for 6.9 km");
  await expect(page.locator("#features li")).toHaveCount(8);
  await expect(page.locator("#how")).toContainText("1,618");
  await page.getByRole("link", { name: /Watch Mount Whitney/ }).click();
  await expect(page).toHaveURL(/\/fly\?sample/);
});

test("old /?sample demo links still land on the flyover", async ({ page }) => {
  await page.goto("/?sample");
  await expect(page).toHaveURL(/\/fly\?sample/);
});
