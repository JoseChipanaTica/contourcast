import { expect, test, type Page } from "@playwright/test";

async function flySample(page: Page) {
  await page.goto("/fly?sample");
  await expect(page.getByRole("toolbar", { name: "Flyover controls" })).toBeVisible();
  // The first caption appears during the dive.
  await expect(page.locator(".caption-in").first()).toBeVisible();
}

test("import screen accepts every supported format and turns a Strava link into its GPX download", async ({ page }) => {
  await page.goto("/fly");
  await expect(page.getByRole("button", { name: /Choose a track file/ })).toBeVisible();
  await expect(page.getByLabel("Track file")).toHaveAttribute("accept", /\.tcx.*\.kml.*\.fit/);
  await expect(page.getByRole("button", { name: /Fly it/ })).toBeDisabled();
  await page.getByLabel("Strava or AllTrails link").fill("Morning hike https://www.strava.com/activities/12345?share=1");
  await expect(page.getByRole("link", { name: /Download its GPX from Strava/ })).toHaveAttribute("href", "https://www.strava.com/activities/12345/export_gpx");
});

test("flies the sample; the rail's panels and format picker work", async ({ page }) => {
  await flySample(page);
  await expect(page.getByText("Mount Whitney Trail").first()).toBeVisible();

  await page.getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("group", { name: "Camera" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Camera" }).getByRole("button", { name: "Wide" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "High" }).click();
  await expect(page.getByRole("button", { name: "High" })).toHaveAttribute("aria-pressed", "true");
  // Ember is the default look and Wide the default camera; the others stay available.
  await expect(page.getByRole("button", { name: "Ember" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".head-marker--dot")).toHaveCount(1);
  await page.getByRole("button", { name: "Glow" }).click();
  await expect(page.locator(".head-marker--spark")).toHaveCount(1);
  await expect(page.getByText("Climbed")).toBeVisible();
  await page.getByRole("button", { name: "Classic" }).click();
  await expect(page.locator(".head-marker--glass")).toHaveCount(1);
  await page.getByRole("button", { name: "Ember" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("group", { name: "Camera" })).toBeHidden();

  await page.getByRole("button", { name: /Video format/ }).click();
  await page.getByRole("button", { name: /9:16/ }).click();
  await expect(page.getByRole("button", { name: /Video format/ })).toHaveAttribute("aria-label", "Video format: 9:16");

  await page.getByRole("button", { name: "Music" }).click();
  await expect(page.getByRole("button", { name: "Music" })).toHaveAttribute("aria-pressed", "true");
});

test("narration panel turns the voice on and picks the captions' language", async ({ page }) => {
  await flySample(page);
  await page.getByRole("button", { name: "Narration and language" }).click();
  const languages = page.getByRole("group", { name: "Language of captions and narration" });
  // The test browser is English, so that's where it starts.
  await expect(languages.getByRole("button", { name: /English/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("switch", { name: "Narration" }).click();
  await expect(page.getByRole("switch", { name: "Narration" })).toHaveAttribute("aria-checked", "true");
  await languages.getByRole("button", { name: /Español/ }).click();
  await expect(languages.getByRole("button", { name: /Español/ })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("cc-lang"))).toBe("es");
});

test("captions can be edited, and a share link replays them", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await flySample(page);

  await page.getByRole("button", { name: "Edit captions" }).click();
  await page.locator("#new-caption").fill("Lunch by the tarn");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator('input[aria-label="Caption"][value="Lunch by the tarn"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: /Share/ }).click();
  const link = await page.getByLabel("Share link").inputValue();
  expect(link).toMatch(/\/fly#t=[A-Za-z0-9_-]+$/);

  // CI renders WebGL in software on two cores: a second flyover running beside the first can starve the
  // viewer for tens of seconds, so stop the sharer's before opening the link.
  await page.close();
  const viewer = await context.newPage();
  await viewer.goto(link);
  await expect(viewer.getByRole("toolbar", { name: "Flyover controls" })).toBeVisible();
  await viewer.getByRole("button", { name: "Edit captions" }).click();
  await expect(viewer.locator('input[aria-label="Caption"][value="Lunch by the tarn"]')).toHaveCount(1);
});

test("a TCX file flies too, with a photo added on the import screen", async ({ page }) => {
  await page.goto("/fly");
  await page.getByLabel("Track file").setInputFiles("e2e/fixtures/short.tcx");
  await page.getByLabel("Photo files").setInputFiles("e2e/fixtures/photo-gps.jpg");
  await page.getByRole("button", { name: "Fly it with 1 photo" }).click();
  await expect(page.getByText("Test Ridge").first()).toBeVisible();
  await expect(page.getByRole("toolbar", { name: "Flyover controls" })).toBeVisible();
  // The photo was taken elsewhere, so it goes where the camera starts; it's still on the route.
  await expect(page.locator(".photo-pin")).toHaveCount(1);
});

test("a photo with a GPS tag lands on the route with a pin", async ({ page }) => {
  await flySample(page);
  await page.getByRole("button", { name: "Edit captions" }).click();
  await page.locator('input[aria-label="Add photos"]').setInputFiles("e2e/fixtures/photo-gps.jpg");
  await expect(page.locator("aside li").filter({ hasText: "5.2 km · GPS" })).toHaveCount(1);
  await expect(page.locator(".photo-pin")).toHaveCount(1);
});

test("an iPhone HEIC photo is decoded and placed too, even where the browser can't read HEIC", async ({ page }) => {
  await flySample(page);
  await page.getByRole("button", { name: "Edit captions" }).click();
  await page.locator('input[aria-label="Add photos"]').setInputFiles("e2e/fixtures/photo-gps.heic");
  await expect(page.locator("aside li").filter({ hasText: "5.2 km · GPS" })).toHaveCount(1);
  await expect(page.locator(".photo-pin")).toHaveCount(1);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("controls sit in a bottom bar, panels open as sheets, and videos default to 9:16", async ({ page }) => {
    await flySample(page);
    const bar = page.getByRole("toolbar", { name: "Flyover controls" });
    await expect(bar).toHaveAttribute("aria-orientation", "horizontal");
    const box = (await bar.boundingBox())!;
    expect(box.width).toBeGreaterThan(380);
    expect(box.y + box.height).toBeGreaterThan(830);
    await expect(page.getByRole("button", { name: "Video format: 9:16" })).toBeVisible();
    await page.getByRole("button", { name: "Narration and language" }).click();
    await expect(page.getByRole("switch", { name: "Narration" })).toBeInViewport();
  });
});

test.describe("shared to the installed app (Android share target)", () => {
  /** Posts a share the way Android does, through the page's service worker. */
  async function share(page: Page, fields: { text?: string; file?: string }) {
    await page.goto("/fly");
    await page.waitForFunction(() => navigator.serviceWorker?.controller);
    await page.evaluate((text) => {
      const form = document.createElement("form");
      Object.assign(form, { method: "post", action: "/fly/share", enctype: "multipart/form-data" });
      form.innerHTML = '<input type="file" name="files" id="share-files"><input name="text">';
      (form.elements.namedItem("text") as HTMLInputElement).value = text ?? "";
      document.body.append(form);
    }, fields.text);
    if (fields.file) await page.locator("#share-files").setInputFiles(fields.file);
    await page.evaluate(() => (document.querySelector('form[action="/fly/share"]') as HTMLFormElement).submit());
  }

  test("a shared track opens straight in the flyover", async ({ page }) => {
    await share(page, { file: "e2e/fixtures/short.tcx" });
    await expect(page.getByText("Test Ridge").first()).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Flyover controls" })).toBeVisible();
  });

  test("a shared Strava link opens the import screen ready to download", async ({ page }) => {
    await share(page, { text: "Check out my hike on Strava https://www.strava.com/activities/777" });
    await expect(page.getByRole("link", { name: /Download its GPX from Strava/ })).toHaveAttribute("href", "https://www.strava.com/activities/777/export_gpx");
  });
});

test("Strava: connect, pick an activity, and it flies with its photo, built-in captions and no share link", async ({ page }) => {
  const captionCalls: string[] = [];
  page.on("request", (r) => r.url().includes("/api/captions") && captionCalls.push(r.url()));
  await page.goto("/fly");
  // The stand-in Strava (e2e/strava-mock.ts) approves straight away and sends us back.
  await page.getByRole("link", { name: "Connect with Strava" }).click();
  const list = page.getByRole("list", { name: "Your Strava activities" });
  await expect(list).toBeVisible();
  await expect(list.getByText("Treadmill")).toHaveCount(0);
  await list.getByRole("button", { name: /Portal Ridge Hike/ }).click();
  await expect(page.getByRole("toolbar", { name: "Flyover controls" })).toBeVisible();
  await expect(page.getByText("Portal Ridge Hike").first()).toBeVisible();
  await expect(page.locator(".photo-pin")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Share/ })).toHaveCount(0);
  expect(captionCalls).toEqual([]);
});
