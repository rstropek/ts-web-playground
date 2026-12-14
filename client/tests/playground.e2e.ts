import { expect, test, type Page } from "@playwright/test";

async function openPlayground(page: Page) {
  await page.route(url => url.pathname === "/test.yaml", route => route.fulfill({
    json: {
      title: "Test",
      descriptionMd: "Test exercise",
      files: {
        "index.ts": { content: 'setInterval(() => console.log("tick"), 200)', isEditable: true },
        "index.html": { content: "<body>{{topScripts}}{{bodyScripts}}</body>", isEditable: false },
      },
    },
  }));
  await page.goto("/playground/?exerciseUrl=/test.yaml");
  await expect(page.locator("#run")).toBeVisible();
}

async function drag(page: Page, direction: "horizontal" | "vertical", position: number) {
  const gutter = page.locator(`.gutter-${direction}`);
  const { x, y, width, height } = (await gutter.boundingBox())!;
  await gutter.hover();
  await page.mouse.down();
  await page.mouse.move(
    direction === "horizontal" ? position : x + width / 2,
    direction === "vertical" ? position : y + height / 2,
    { steps: 8 }
  );
  await page.mouse.up();
}

test("preview and console restore their sizes and collect output while hidden", async ({ page }) => {
  await openPlayground(page);
  const preview = page.locator("#result-area");
  const output = page.locator("#output");
  const ticks = output.getByText("tick", { exact: true });
  const showPreview = page.getByRole("button", { name: "Show Preview" });
  const hidePreview = page.getByRole("button", { name: "Hide Preview" });
  const initialWidth = (await preview.boundingBox())!.width;
  await page.locator("#run").click();
  await expect(ticks.first()).toBeVisible({ timeout: 15000 });
  await drag(page, "horizontal", 800);
  await drag(page, "vertical", 450);
  const width = (await preview.boundingBox())!.width;
  const height = (await output.boundingBox())!.height;
  expect(width).toBeLessThan(initialWidth);
  await page.getByRole("button", { name: "Hide Console" }).click();
  await hidePreview.click();
  await expect(showPreview).toBeFocused();
  await expect(preview).toBeHidden();
  const before = await ticks.count();
  await expect.poll(() => ticks.count()).toBeGreaterThan(before);
  await showPreview.press("Enter");
  await expect(hidePreview).toBeFocused();
  await expect(output).toBeHidden();
  await page.getByRole("button", { name: "Show Console" }).click();
  await expect(ticks.first()).toBeVisible();
  expect((await preview.boundingBox())!.width).toBeCloseTo(width);
  expect((await output.boundingBox())!.height).toBeCloseTo(height);

  await page.getByRole("button", { name: "Spec" }).click();
  await hidePreview.click();
  await showPreview.click();
  await expect(page.locator("#spec")).toBeVisible();
  await hidePreview.click();
  await page.reload();
  await expect(output).toBeVisible();
  expect((await preview.boundingBox())!.width).toBeCloseTo(initialWidth);
});

test("the splitter closes the preview before the console actions are clipped", async ({ page }) => {
  await openPlayground(page);
  await drag(page, "horizontal", 1070);
  const preview = page.locator("#result-area");
  const width = (await preview.boundingBox())!.width;
  await expect(page.locator("#hide-console")).toBeInViewport({ ratio: 1 });
  await drag(page, "horizontal", 1210);
  await expect(preview).toBeHidden();
  await page.getByRole("button", { name: "Show Preview" }).click();
  expect((await preview.boundingBox())!.width).toBeCloseTo(width);
  await page.setViewportSize({ width: 800, height: 720 });
  await expect(page.locator("#hide-console")).toBeInViewport({ ratio: 1 });
});

test("clicking inside the preview dismisses the file list", async ({ page }) => {
  await openPlayground(page);
  await page.getByRole("combobox").click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.locator("#result-frame").click();
  await expect(page.getByRole("listbox")).toBeHidden();
});

test("mobile users can switch from Result back to Code", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlayground(page);
  const code = page.getByRole("button", { name: "Code", exact: true });
  await expect(code).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#show-preview")).toBeHidden();
  await page.getByRole("button", { name: "Result" }).click();
  await expect(page.locator("#result-frame")).toBeVisible();
  await drag(page, "vertical", 830);
  await expect(page.locator("#output")).toBeHidden();
  await page.getByRole("button", { name: "Show Console" }).click();
  await expect(page.locator("#output")).toBeVisible();
  await code.click();
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator("#result-area")).toBeHidden();
});
