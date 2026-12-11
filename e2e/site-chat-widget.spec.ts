import { expect, type Page, test } from "@playwright/test";

/**
 * The floating site chat: a non-modal panel (no backdrop, no scroll lock, no
 * focus trap) pinned to the button's side, with Adjutant named and drawn in
 * the header and next to its messages. Needs the e2e server (local DB);
 * nothing here sends a message, so the agent is never called.
 */

function chatButton(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true }).first();
}

async function openChat(page: Page, openLabel: string) {
  await chatButton(page, openLabel).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  return panel;
}

test.describe("Site chat widget", () => {
  test("opens as a non-modal panel and leaves the page usable", async ({
    page,
  }) => {
    await page.goto("/");
    const panel = await openChat(page, "Chat with us");

    await expect(panel).toHaveAttribute("aria-modal", "false");
    await expect(panel).toHaveAccessibleName("Chat with Gateling");
    await expect(
      panel.getByRole("textbox", { name: "Write your message" }),
    ).toBeFocused();

    // Adjutant in the header and on the greeting.
    await expect(panel.getByRole("img", { name: "Adjutant" })).toBeVisible();
    await expect(panel.getByRole("heading", { level: 2 })).toContainText(
      "Adjutant",
    );
    const greeting = panel.locator('li[data-sender="ai"]').first();
    await expect(greeting).toContainText("Adjutant");
    await expect(greeting.getByTestId("adjutant-avatar")).toBeVisible();

    // No scroll lock: the page still scrolls with the panel open.
    const overflow = await page.evaluate(
      () => getComputedStyle(document.body).overflow,
    );
    expect(overflow).not.toBe("hidden");
    await page.mouse.wheel(0, 1200);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);

    // No backdrop: a point beside the panel hits the page, not an overlay.
    await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCount(0);
    const hitsPage = await page.evaluate(() => {
      const el = document.elementFromPoint(4, window.innerHeight / 2);
      return el !== null && el.closest('[role="dialog"]') === null;
    });
    expect(hitsPage).toBe(true);
    await expect(panel).toBeVisible();
  });

  test("Escape and the close button close it and return focus", async ({
    page,
  }) => {
    await page.goto("/");
    const panel = await openChat(page, "Chat with us");

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(chatButton(page, "Chat with us")).toBeFocused();

    await chatButton(page, "Chat with us").click();
    await panel.getByRole("button", { name: "Close chat" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(chatButton(page, "Chat with us")).toBeFocused();
  });

  test("the floating button toggles the panel", async ({ page }) => {
    await page.goto("/");
    await openChat(page, "Chat with us");
    const toggle = page.locator('button[aria-expanded="true"]');
    await expect(toggle).toHaveAccessibleName("Close chat");
    await toggle.click();
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("sits bottom-right in English, inset from the edges", async ({
    page,
  }) => {
    await page.goto("/");
    const panel = await openChat(page, "Chat with us");
    const box = await panel.boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error("no layout");
    const right = viewport.width - (box.x + box.width);
    expect(right).toBeGreaterThanOrEqual(8);
    expect(right).toBeLessThanOrEqual(24);
    expect(box.y).toBeGreaterThanOrEqual(8);
    expect(box.y + box.height).toBeLessThan(viewport.height);
    if (viewport.width >= 640) expect(box.width).toBeLessThanOrEqual(420);
  });

  test("mirrors to bottom-left in Arabic", async ({ page }) => {
    await page.goto("/ar/custom-systems");
    const panel = await openChat(page, "تحدث معنا");
    await expect(panel.getByRole("heading", { level: 2 })).toContainText(
      "أدجوتانت",
    );
    const box = await panel.boundingBox();
    if (!box) throw new Error("no layout");
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x).toBeLessThanOrEqual(24);
  });
});
