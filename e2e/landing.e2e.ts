import { expect, test } from "@playwright/test";

test("landing page says what you get, shows it playing, and leads to the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Turn your hike into a 3D video with a voice-over/);
  const reel = page.locator("video");
  await expect(reel).toHaveAttribute("src", "/media/flyover-reel.mp4");
  await expect.poll(() => reel.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(1);

  // Sound is off until asked for.
  expect(await reel.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await page.getByRole("button", { name: "▶ Watch with sound" }).click();
  expect(await reel.evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
  await expect(page.getByRole("button", { name: "🔇 Mute" })).toBeVisible();

  await expect(page.locator("#how li").filter({ hasText: "Add your track" })).toBeVisible();
  await expect(page.locator("#faq details")).toHaveCount(5);
  await page.getByRole("link", { name: "Make my flyover →" }).first().click();
  await expect(page).toHaveURL(/\/fly$/);
});

test("old /?sample demo links still land on the flyover", async ({ page }) => {
  await page.goto("/?sample");
  await expect(page).toHaveURL(/\/fly\?sample/);
});
