/* Renders a certificate HTML page to a PDF or PNG with headless Chrome.
   JavaScript and external network requests are disabled to prevent XSS/SSRF. */
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import fs from "node:fs";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/local/bin/chromium",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/snap/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean) as string[];

const MAX_CONCURRENT_RENDERS = Math.max(1, Number.parseInt(process.env.CHROME_MAX_CONCURRENCY ?? "2", 10) || 2);
let activeRenders = 0;
const waitQueue: Array<() => void> = [];

async function withRenderSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeRenders++;
  try {
    return await fn();
  } finally {
    activeRenders--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

let browserPromise: Promise<Browser> | null = null;

export function findChrome(): string {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  throw new Error("No Chrome found for PDF rendering — set CHROME_PATH");
}

function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = puppeteer
      .launch({
        executablePath: findChrome(),
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--font-render-hinting=none"],
      })
      .then((browser) => {
        browser.on("disconnected", () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((error) => {
        browserPromise = null;
        throw error;
      });
  }
  return browserPromise;
}

async function prepareIsolatedPage(page: Page): Promise<void> {
  await page.setJavaScriptEnabled(false);
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = req.url();
    if (url === "about:blank" || url.startsWith("data:")) {
      void req.continue().catch(() => undefined);
    } else {
      void req.abort("blockedbyclient").catch(() => undefined);
    }
  });
}

/** Turn the printable certificate HTML into an A4-landscape PDF buffer. */
export async function renderCertificatePdf(html: string): Promise<Buffer> {
  return withRenderSlot(async () => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await prepareIsolatedPage(page);
      await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
      const pdf = await page.pdf({
        format: "A4",
        landscape: true,
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: "0", right: "0", bottom: "0", left: "0" },
      });
      return Buffer.from(pdf);
    } finally {
      await page.close().catch(() => undefined);
    }
  });
}

/** The certificate as a PNG image (the .sheet part only, 2x resolution). */
export async function renderCertificatePng(html: string): Promise<Buffer> {
  return withRenderSlot(async () => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await prepareIsolatedPage(page);
      await page.setViewport({ width: 1000, height: 800, deviceScaleFactor: 2 });
      await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
      const sheet = await page.$(".sheet");
      const shot = sheet ? await sheet.screenshot({ type: "png" }) : await page.screenshot({ type: "png" });
      return Buffer.from(shot);
    } finally {
      await page.close().catch(() => undefined);
    }
  });
}

export async function closePdfBrowser(): Promise<void> {
  if (!browserPromise) return;
  const pending = browserPromise;
  browserPromise = null;
  try {
    const browser = await pending;
    await browser.close();
  } catch {
    /* already gone */
  }
}
