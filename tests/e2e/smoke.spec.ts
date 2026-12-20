import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const DEMO_PAGE = "/s/demo-rohit-birthday-surprise";

async function enterDemo(page: Page) {
  await page.goto("/login?next=/app");
  await page.getByRole("button", { name: "Enter demo workspace" }).click();
  await expect(page).toHaveURL(/\/app/);
  await expect(page.getByText("Demo data").first()).toBeVisible();
}

async function seriousViolations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

test("pages carry security headers", async ({ page }) => {
  const res = await page.goto("/");
  const h = res!.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("landing and sign-in pages have no serious accessibility violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main")).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.goto("/login");
  expect(await seriousViolations(page)).toEqual([]);
});

test("demo workspace opens and the overview is accessible", async ({ page }) => {
  await enterDemo(page);
  await expect(page.getByRole("navigation", { name: "Workspace" })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test("a public surprise page can be reported", async ({ page }) => {
  await page.goto(DEMO_PAGE);
  const report = page.getByRole("button", { name: "Report this" });
  await expect(report).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await report.click();
  const dialog = page.getByRole("dialog", { name: "Report this page" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "Spam or scam" }).check();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("status")).toContainText("LLUVIA's team will review this");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(report).toBeFocused();                                   // focus returns to the opener
});

test("the admin area is closed to people who aren't staff", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Not available" })).toBeVisible();
});
