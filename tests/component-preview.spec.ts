import { expect, test } from "@playwright/test";

const previewPath = "/dev/components";
const viewports = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 667, height: 375 },
];

test("light and dark mode persist across navigation and reload", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Light mode" });
  const root = page.locator("html");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(root).toHaveCSS("color-scheme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(246, 248, 252)");
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await toggle.click();
  await page.reload();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

for (const viewport of viewports) {
  test(`preview fits at ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(previewPath);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Component preview");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(page.locator("body")).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(page.getByRole("button", { name: "Primary" })).toHaveCSS(
      "background-color",
      "rgb(6, 115, 249)",
    );
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(viewport.width);

    if (viewport.width <= 375) {
      for (const name of ["Code sample", "Sample activities"]) {
        const region = page.getByRole("region", { name });
        await expect(region).toHaveAttribute("tabindex", "0");
        await expect
          .poll(() => region.evaluate((element) => element.scrollWidth > element.clientWidth))
          .toBe(true);
        await region.focus();
        await page.keyboard.press("ArrowRight");
        await expect
          .poll(() => region.evaluate((element) => element.scrollLeft))
          .toBeGreaterThan(0);
      }
    }

    const opener = page.getByRole("button", { name: "Open dialog" });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Edit preview label" });
    await expect(dialog).toBeVisible();
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    if (!bounds) throw new Error("The dialog has no bounds.");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(viewport.width);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test("buttons and input validation work with the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open component preview" }).click();
  await expect(page).toHaveURL(new RegExp(`${previewPath}$`));
  await page.goto(previewPath);
  await page.keyboard.press("Tab");
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();

  await page.keyboard.press("Tab");
  const primary = page.getByRole("button", { name: "Primary" });
  await expect(primary).toBeFocused();
  await expect(primary).toHaveCSS("outline-color", "rgb(134, 187, 255)");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Primary action selected.")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Secondary" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByText("Secondary action selected.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Disabled" })).toBeDisabled();

  await page.keyboard.press("Tab");
  const email = page.getByRole("textbox", { name: "Email address" });
  await expect(email).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(email).toHaveAccessibleDescription("Enter an email address.");
  await email.fill("student");
  await page.keyboard.press("Enter");
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveValue("student");
  await expect(email).toHaveAccessibleDescription(
    "Enter an email address in the format student@example.org.",
  );
  await email.fill("student@example.org");
  await page.keyboard.press("Enter");
  await expect(email).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Email format looks good.")).toBeVisible();
});

test("dialog keeps a draft on cancel and saves with the keyboard in a short viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 240 });
  await page.goto(previewPath);
  const opener = page.getByRole("button", { name: "Open dialog" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit preview label" });
  const label = dialog.getByRole("textbox", { name: "Preview label" });
  await expect(label).toBeFocused();
  await label.fill("   ");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await label.fill("Week one");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page.getByText("Saved label:")).toBeHidden();

  await page.keyboard.press("Enter");
  await expect(label).toHaveValue("Week one");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Save label" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page.getByText("Saved label: Week one")).toBeVisible();
});
