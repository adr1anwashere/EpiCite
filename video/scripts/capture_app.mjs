/**
 * Automated Playwright Live-App B-Roll Recorder & 6-Shot Devpost Screenshot Generator
 * Target: https://epi-cite.vercel.app (1440x900 crisp viewport)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const BASE_URL = "https://epi-cite.vercel.app";
const BROLL_RAW = path.join(ROOT, "demo_assets/broll/raw");
const SHOTS_DIR = path.join(ROOT, "demo_assets/screenshots");
const EVENTS_PATH = path.join(ROOT, "demo_assets/broll/events.json");

fs.mkdirSync(BROLL_RAW, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const CURSOR_SCRIPT = () => {
  window.__setDemoCursorVisible = (vis) => {
    const el = document.getElementById("__demo_cursor");
    if (el) el.style.opacity = vis ? "1" : "0";
  };
  const init = () => {
    if (document.getElementById("__demo_cursor")) return;
    const style = document.createElement("style");
    style.textContent = `
      #__demo_cursor {
        position: fixed;
        top: 0; left: 0;
        width: 20px; height: 20px;
        margin-left: -4px; margin-top: -3px;
        pointer-events: none;
        z-index: 2147483647;
        transition: opacity 120ms ease;
        filter: drop-shadow(0 2px 5px rgba(0,0,0,0.45));
      }
      .__demo_ripple {
        position: fixed;
        width: 34px; height: 34px;
        margin-left: -17px; margin-top: -17px;
        border-radius: 999px;
        border: 2.5px solid #6B93FF;
        background: rgba(107, 147, 255, 0.22);
        pointer-events: none;
        z-index: 2147483646;
        animation: __demo_pop 520ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes __demo_pop {
        0% { transform: scale(0.35); opacity: 0.95; }
        100% { transform: scale(1.85); opacity: 0; }
      }
    `;
    document.head.appendChild(style);
    const cur = document.createElement("div");
    cur.id = "__demo_cursor";
    cur.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path d="M4 3L11.5 20.5L14.2 13.8L21 11.2L4 3Z" fill="#ECEAE4" stroke="#11141B" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>`;
    cur.style.transform = "translate3d(-100px, -100px, 0)";
    document.body.appendChild(cur);

    window.addEventListener("mousemove", (e) => {
      cur.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    }, { passive: true });
    window.addEventListener("mousedown", (e) => {
      const r = document.createElement("div");
      r.className = "__demo_ripple";
      r.style.left = `${e.clientX}px`;
      r.style.top = `${e.clientY}px`;
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 560);
    }, { passive: true });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function smoothMove(page, tx, ty, fromRef, steps = 22) {
  const sx = fromRef.x;
  const sy = fromRef.y;
  for (let i = 1; i <= steps; i++) {
    const p = i / steps;
    const ease = 1 - Math.pow(1 - p, 3);
    const x = sx + (tx - sx) * ease;
    const y = sy + (ty - sy) * ease;
    await page.mouse.move(x, y);
    await sleep(16);
  }
  fromRef.x = tx;
  fromRef.y = ty;
}

async function moveAndClick(page, locator, fromRef, steps = 24) {
  const box = await locator.first().boundingBox();
  if (!box) throw new Error("Target locator has no boundingBox");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await smoothMove(page, cx, cy, fromRef, steps);
  await sleep(120);
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
  return { cx, cy };
}

async function moveTo(page, locator, fromRef, steps = 20) {
  const box = await locator.first().boundingBox();
  if (!box) return;
  await smoothMove(page, box.x + box.width / 2, box.y + box.height / 2, fromRef, steps);
}

async function cleanScreenshot(page, outName) {
  await page.evaluate(() => window.__setDemoCursorVisible && window.__setDemoCursorVisible(false));
  await sleep(140);
  await page.screenshot({ path: path.join(SHOTS_DIR, outName), fullPage: false });
  await page.evaluate(() => window.__setDemoCursorVisible && window.__setDemoCursorVisible(true));
  console.log(`  [PNG] Saved ${outName}`);
}

async function setTheme(page, theme) {
  await page.evaluate((th) => {
    try { localStorage.setItem("epicite-theme", th); } catch {}
    document.documentElement.setAttribute("data-theme", th);
  }, theme);
  await sleep(250);
}

async function recordClip(browser, clipName, theme, fn) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: theme,
    recordVideo: {
      dir: BROLL_RAW,
      size: { width: 1440, height: 900 },
    },
  });
  await context.addInitScript(CURSOR_SCRIPT);
  await context.addInitScript((th) => {
    try { localStorage.setItem("epicite-theme", th); } catch {}
    document.documentElement.setAttribute("data-theme", th);
  }, theme);

  const page = await context.newPage();
  const startedAt = Date.now();
  const events = [];
  const mark = (name) => {
    const t = Number(((Date.now() - startedAt) / 1000).toFixed(2));
    events.push({ name, tSec: t });
    console.log(`  [${clipName}] event=${name} @ ${t}s`);
  };
  const cursor = { x: 720, y: 450 };

  try {
    await fn({ page, mark, cursor });
  } finally {
    const vid = page.video();
    await context.close();
    const rawPath = await vid.path();
    const targetWebm = path.join(BROLL_RAW, `${clipName}.webm`);
    if (fs.existsSync(targetWebm)) fs.unlinkSync(targetWebm);
    fs.renameSync(rawPath, targetWebm);
    const totalSec = Number(((Date.now() - startedAt) / 1000).toFixed(2));
    console.log(`[DONE] ${clipName}.webm (${totalSec}s)`);
    return { clipName, webm: targetWebm, durationSec: totalSec, events };
  }
}

async function main() {
  console.log("=== EpiCite Playwright Live-App Capture (1440x900) ===");
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-blink-features=AutomationControlled"],
  });

  const manifest = {};

  try {
    // 1. CLIP 1: Landing Page + 4 Showcases Hover (Dark Mode) + Shot 01
    manifest.clip1_landing = await recordClip(browser, "clip1_landing", "dark", async ({ page, mark, cursor }) => {
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await sleep(1600);
      mark("landing_ready");
      await cleanScreenshot(page, "01-landing-dark.png");

      await sleep(1800);
      // Glide over the 4 showcase cards smoothly
      const cards = page.locator("a[href*='/audit/showcase-']");
      const count = await cards.count();
      for (let i = 0; i < Math.min(4, count); i++) {
        await moveTo(page, cards.nth(i), cursor, 26);
        mark(`hover_card_${i + 1}`);
        await sleep(1900);
      }
      // Return hover to Lesne 2006 card
      await moveTo(page, cards.first(), cursor, 24);
      await sleep(2200);
      mark("click_lesne_preview");
      await moveAndClick(page, cards.first(), cursor, 16);
      await page.waitForURL("**/audit/showcase-lesne-2006**", { timeout: 15000 });
      await sleep(2500);
    });

    // 2. CLIP 2: Lesne 2006 Blast Radius + [DOI] Click + GNN Hop 0->3 Playback (Light Mode!) + Shot 02
    manifest.clip2_lesne = await recordClip(browser, "clip2_lesne", "light", async ({ page, mark, cursor }) => {
      await page.goto(`${BASE_URL}/audit/showcase-lesne-2006`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await sleep(1800);
      // Dismiss onboarding tip if visible so screenshot is super clean
      const dismissBtn = page.locator('button[aria-label="Dismiss tip"]');
      if (await dismissBtn.count()) await dismissBtn.click();
      await sleep(400);
      // Fit graph nicely
      const fitBtn = page.locator('button[aria-label="Fit graph to view"]');
      if (await fitBtn.count()) await fitBtn.click();
      await sleep(900);
      mark("lesne_ready");
      await cleanScreenshot(page, "02-alzheimers-blast-radius-light.png");

      // Hold calmly on KPI gauge + Forensic Brief
      await sleep(3500);

      // Click a [DOI] chip inside Forensic Brief
      const doiChips = page.locator('aside button:has-text("10.")');
      if (await doiChips.count()) {
        mark("doi_click");
        await moveAndClick(page, doiChips.first(), cursor, 26);
        await sleep(3200);
      }
      // Click back to Forensic brief tab so it stays visible, or keep Inspector then refit
      if (await fitBtn.count()) {
        await moveAndClick(page, fitBtn, cursor, 20);
        await sleep(1000);
      }

      // Now scrub GNN Hop Playback: Jump Hop 0 -> Hop 1 -> Hop 2 -> Hop 3 cleanly!
      for (const hop of [0, 1, 2, 3]) {
        const hopBtn = page.locator(`button[aria-label="Jump to Hop ${hop}"]`);
        if (await hopBtn.count()) {
          await moveAndClick(page, hopBtn, cursor, 22);
          mark(`hop_${hop}`);
          await sleep(hop === 0 ? 1800 : 2600);
        }
      }
      await sleep(3000);
    });

    // 3. CLIP 3: Attention 2017 -> Hop 1 Inspector -> Live What-If Retraction + Light/Dark + Shot 03
    manifest.clip3_whatif = await recordClip(browser, "clip3_whatif", "dark", async ({ page, mark, cursor }) => {
      await page.goto(`${BASE_URL}/audit/showcase-attention-2017`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await sleep(1600);
      const dismissBtn = page.locator('button[aria-label="Dismiss tip"]');
      if (await dismissBtn.count()) await dismissBtn.click();
      const fitBtn = page.locator('button[aria-label="Fit graph to view"]');
      if (await fitBtn.count()) await fitBtn.click();
      await sleep(1200);
      mark("attention_ready");
      await sleep(2400);

      // Click influential Hop 1 node (W2064675550 drops root 84.1 -> 65.5!)
      let targetNode = page.locator('.react-flow__node[data-id="W2064675550"]');
      if (!(await targetNode.count())) {
        targetNode = page.locator(".react-flow__node").nth(2);
      }
      mark("select_hop1_node");
      await moveAndClick(page, targetNode, cursor, 26);
      await sleep(4200);

      // Scroll right drawer slightly if needed to ensure Simulate Retraction button is visible
      const simBtn = page.locator('button:has-text("Simulate retraction of this paper")');
      await simBtn.scrollIntoViewIfNeeded();
      await sleep(1200);

      mark("simulate_retraction_click");
      await moveAndClick(page, simBtn, cursor, 24);
      await sleep(3200);
      await cleanScreenshot(page, "03-what-if-simulation-delta.png");
      await sleep(3500);

      // Brief Light mode toggle to show both Archival Paper & Oxford Slate first-class themes
      const lightBtn = page.locator('div[aria-label="Color theme"] button:has-text("Light")');
      if (await lightBtn.count()) {
        mark("toggle_light_theme");
        await moveAndClick(page, lightBtn, cursor, 22);
        await sleep(3200);
        const darkBtn = page.locator('div[aria-label="Color theme"] button:has-text("Dark")');
        if (await darkBtn.count()) {
          await moveAndClick(page, darkBtn, cursor, 16);
          await sleep(1800);
        }
      }
      await sleep(1500);
    });

    // 4. CLIP 4: Draft Bibliography Audit (.bib Upload) (Light Mode) + Shot 05
    manifest.clip4_bib = await recordClip(browser, "clip4_bib", "light", async ({ page, mark, cursor }) => {
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await sleep(1400);
      mark("home_for_bib");

      const uploadTab = page.locator('button:has-text("Upload PDF or .bib")');
      mark("click_upload_tab");
      await moveAndClick(page, uploadTab, cursor, 24);
      await sleep(1400);

      const sampleBtn = page.locator('button:has-text("Try sample bibliography")');
      mark("click_sample_bib");
      await moveAndClick(page, sampleBtn, cursor, 24);

      // Wait until navigated to /audit/... and graph nodes render
      await page.waitForURL("**/audit/**", { timeout: 30000 });
      await page.waitForSelector(".react-flow__node", { timeout: 25000 });
      await sleep(1600);
      const dismissBtn = page.locator('button[aria-label="Dismiss tip"]');
      if (await dismissBtn.count()) await dismissBtn.click();
      const fitBtn = page.locator('button[aria-label="Fit graph to view"]');
      if (await fitBtn.count()) await fitBtn.click();
      await sleep(1200);
      mark("bib_audit_loaded");
      await cleanScreenshot(page, "05-bibliography-audit.png");
      await sleep(3500);

      // Hover Export .md button
      const exportBtn = page.locator('button:has-text("Export")');
      if (await exportBtn.count()) {
        await moveTo(page, exportBtn.first(), cursor, 24);
        mark("hover_export");
        await sleep(3500);
      }
      await sleep(2500);
    });

    // 5. CLIP 5: LK-99 Screenshot (Shot 04) + PyTorch Model Card Modal (Dark Mode) + Shot 06
    manifest.clip5_modelcard = await recordClip(browser, "clip5_modelcard", "dark", async ({ page, mark, cursor }) => {
      await page.goto(`${BASE_URL}/audit/showcase-lk-99-2023`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await sleep(1600);
      const dismissBtn = page.locator('button[aria-label="Dismiss tip"]');
      if (await dismissBtn.count()) await dismissBtn.click();
      const fitBtn = page.locator('button[aria-label="Fit graph to view"]');
      if (await fitBtn.count()) await fitBtn.click();
      await sleep(1200);
      mark("lk99_ready");
      await cleanScreenshot(page, "04-lk99-contradictions.png");
      await sleep(1500);

      // Open PyTorch Model Card modal
      const mcBtn = page.locator('button:has-text("Model card")');
      mark("open_model_card");
      await moveAndClick(page, mcBtn, cursor, 24);
      await page.waitForSelector('[aria-labelledby="model-card-title"]', { timeout: 10000 });
      await sleep(1800);
      await cleanScreenshot(page, "06-pytorch-model-card.png");

      // Hold calmly on metrics + smoothly scroll through ablation table & Responsible AI section
      await sleep(4000);
      const modalBody = page.locator('[aria-labelledby="model-card-title"]');
      const box = await modalBody.boundingBox();
      if (box) {
        await smoothMove(page, box.x + box.width * 0.5, box.y + box.height * 0.5, cursor, 18);
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, 75);
          await sleep(650);
        }
        mark("model_card_ablation");
        await sleep(5000);
        for (let i = 0; i < 5; i++) {
          await page.mouse.wheel(0, 75);
          await sleep(650);
        }
        mark("model_card_responsible_ai");
        await sleep(5000);
      }
    });

    fs.writeFileSync(EVENTS_PATH, JSON.stringify(manifest, null, 2));
    console.log(`\nSaved B-roll manifest -> ${EVENTS_PATH}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
