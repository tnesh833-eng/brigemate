import { chromium } from "playwright";
const base = process.env.BASE_URL || "https://ideabridge-mate.vercel.app";
const routes = ["/","/services","/portfolio","/showcase","/contact","/book-call","/admin"];
const results = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await context.newPage();
for (const route of routes) {
  try {
    const res = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 30000 });
    const status = res?.status() || 0;
    const body = await page.locator("body").innerText().catch(()=>"");
    results.push({ route, status, ok: status < 500 && body.length > 20 });
  } catch (e) {
    results.push({ route, status: 0, ok: false, error: String(e).slice(0,120) });
  }
}
// mobile check
await page.setViewportSize({ width: 390, height: 844 });
try {
  const res = await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
  results.push({ route: "/ (mobile 390x844)", status: res?.status()||0, ok: (res?.status()||0) < 500 });
} catch (e) {
  results.push({ route: "/ (mobile 390x844)", status: 0, ok: false, error: String(e).slice(0,120) });
}
await browser.close();
console.log(JSON.stringify(results));
