import { expect, type Page, test } from "@playwright/test";

/**
 * SEO Phase 5H: the one indexable Arabic page and its English twin.
 * Asserts the SEO contract: status, lang/dir, self-canonical, reciprocal
 * hreflang, JSON-LD, no prices, and the above-the-fold CTAs on mobile.
 */
const AR_PATH = "/ar/custom-systems";
const EN_PATH = "/services/custom-software-development";

async function jsonLdTypes(page: Page): Promise<string[]> {
  const blocks = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  return blocks.flatMap((raw) => {
    const parsed: unknown = JSON.parse(raw);
    const nodes = Array.isArray(parsed) ? parsed : [parsed];
    return nodes.flatMap((node) => {
      const record = node as Record<string, unknown>;
      const graph = record["@graph"];
      const inner = Array.isArray(graph) ? graph : [record];
      return inner.map((n) => String((n as Record<string, unknown>)["@type"]));
    });
  });
}

async function hreflangs(page: Page): Promise<Record<string, string>> {
  const links = await page
    .locator('link[rel="alternate"][hreflang]')
    .evaluateAll((els) =>
      els.map((el) => [
        el.getAttribute("hreflang") ?? "",
        el.getAttribute("href") ?? "",
      ]),
    );
  return Object.fromEntries(links);
}

test.describe("Arabic hire-intent page", () => {
  test("serves Arabic, indexable, self-canonical, with hreflang + JSON-LD", async ({
    page,
  }) => {
    const response = await page.goto(AR_PATH);
    expect(response?.status()).toBe(200);

    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "سيستم مخصص لشركتك",
    );

    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    const canonical = await page
      .locator('link[rel="canonical"]')
      .getAttribute("href");
    expect(canonical).toMatch(/\/ar\/custom-systems$/);

    const alternates = await hreflangs(page);
    expect(alternates.ar).toMatch(/\/ar\/custom-systems$/);
    expect(alternates.en).toMatch(/\/services\/custom-software-development$/);
    expect(alternates["x-default"]).toBe(alternates.en);

    const types = await jsonLdTypes(page);
    expect(types).toEqual(
      expect.arrayContaining([
        "Organization",
        "Service",
        "FAQPage",
        "BreadcrumbList",
      ]),
    );
    const service = JSON.parse(
      (
        await page
          .locator('script[type="application/ld+json"]')
          .allTextContents()
      ).find((raw) => raw.includes('"@type":"Service"')) ?? "{}",
    ) as { provider?: { "@id"?: string } };
    expect(service.provider?.["@id"]).toMatch(/\/#org$/);
  });

  test("stays Arabic even when the visitor's locale cookie is English", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "en", url: baseURL ?? "http://localhost:3000" },
    ]);
    await page.goto(AR_PATH);
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  });

  test("publishes no prices and Western digits only", async ({ page }) => {
    await page.goto(AR_PATH);
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/[٠-٩۰-۹]/);
    expect(text).not.toMatch(/(EGP|جنيه)\s*\d|\d\s*(EGP|ج\.م)/);
    expect(text).toContain("السعر بيتحدد بعد ما نسمع طلبك");
  });

  test("shows call + WhatsApp CTAs above the fold on mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto(AR_PATH);
    const call = page.getByRole("link", { name: "احجز مكالمة" }).first();
    const whatsapp = page
      .getByRole("link", { name: "كلمنا على واتساب" })
      .first();
    for (const cta of [call, whatsapp]) {
      await expect(cta).toBeInViewport();
    }
    await expect(whatsapp).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+/);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test("is listed in the sitemap and linked from the home hero and /services", async ({
    page,
    request,
  }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("/ar/custom-systems");

    for (const from of ["/", "/services"]) {
      await page.goto(from);
      await expect(
        page.locator(`a[href="${AR_PATH}"]`).first(),
      ).toBeAttached();
    }
  });
});

test.describe("English twin", () => {
  test("is English, self-canonical, with the reciprocal hreflang set", async ({
    page,
  }) => {
    const response = await page.goto(EN_PATH);
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    const canonical = await page
      .locator('link[rel="canonical"]')
      .getAttribute("href");
    expect(canonical).toMatch(/\/services\/custom-software-development$/);
    const alternates = await hreflangs(page);
    expect(alternates.ar).toMatch(/\/ar\/custom-systems$/);
    expect(alternates.en).toMatch(/\/services\/custom-software-development$/);
  });
});

test.describe("Services FAQ", () => {
  test("renders a cost FAQ with FAQPage JSON-LD and no prices", async ({
    page,
  }) => {
    await page.goto("/services");
    await expect(
      page.getByRole("heading", { name: "How much does custom software cost?" }),
    ).toBeVisible();
    expect(await jsonLdTypes(page)).toContain("FAQPage");
    const faqText = await page
      .locator("details")
      .evaluateAll((els) => els.map((el) => el.textContent ?? "").join(" "));
    expect(faqText).not.toMatch(/(EGP|\$|£)\s?\d|\d\s?(EGP|USD)/);
  });
});
