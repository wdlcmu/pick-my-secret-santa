/* Cold-user flow walk for Pick My Secret Santa (Playwright, real Chromium).
   Run: node qa/flow-test.cjs   (expects the static server on :8931)

   Reconciled Nov 28, 2026: this walk used to drive the retired
   wizard (Start -> #step1 -> #groupName -> #step2/#step3). The
   homepage now opens question-first with the variant-draw form
   itself (the #tool card: group name, "Who is in?", budget chips,
   keep-apart pairs, one Draw button), per-row interests are a
   hidden "surprise" default (SPEC-SS-ENTRY-01), each token carries
   six dealt picks (SPEC-SS-DEAL-01), duplicate names are flagged
   live and block the draw, bulk entry is the paste panel (200 max,
   SPEC-SS-PASTE-01), and a person's link is never printed as page
   text (SPEC-SS-COLDQA-03) — the tokens below are read from the
   on-device draw record (ss_draw_v1) the draw itself writes. */
const { chromium } = require("/opt/muse/assets/spaces/ts-runtime/dist/node_modules/playwright");
const fs = require("fs");

const BASE = "https://pickmysecretsanta.com";
const OUT = __dirname + "/";
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("ok -", name); }
  else { fail++; console.log("FAIL -", name, extra || ""); }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: "/opt/meta-chromium/chrome",
    args: ["--no-sandbox", "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks", "--allow-insecure-localhost", "--host-resolver-rules=MAP pmss.test 127.0.0.1"]
  });

  // Serve the staged site/ tree at the real production origin, in-memory.
  const SITE_DIR = require("path").join(__dirname, "..", "site");
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
    ".xml": "application/xml", ".txt": "text/plain", ".png": "image/png" };
  async function serveLocal(route) {
    const url = new URL(route.request().url());
    let name = decodeURIComponent(url.pathname);
    if (name === "/" || name === "") name = "/index.html";
    const file = require("path").join(SITE_DIR, name);
    try {
      const body = fs.readFileSync(file);
      const ext = require("path").extname(file);
      await route.fulfill({ status: 200, contentType: TYPES[ext] || "application/octet-stream", body });
    } catch (e) {
      await route.fulfill({ status: 404, contentType: "text/html", body: "<h1>404</h1>" });
    }
  }
  async function newServedPage(opts) {
    const ctx = await browser.newContext(opts);
    await ctx.route("https://pickmysecretsanta.com/**", serveLocal);
    return ctx.newPage();
  }

  /* Helpers for the variant-draw form (the #tool card). */
  async function fillName(page, i, name) {
    await page.locator("#tool .vd-person").nth(i).locator(".vd-name").fill(name);
  }
  async function addPair(page, aLabel, bLabel) {
    const open = await page.evaluate(() => document.querySelector("#tool .vd-pairs").open);
    if (!open) await page.locator("#tool .vd-pairs > summary").click();
    const row = page.locator("#tool .vd-pairrow");
    await row.locator(".vd-select").nth(0).selectOption({ label: aLabel });
    await row.locator(".vd-select").nth(1).selectOption({ label: bLabel });
    await page.locator("#tool .vd-pairadd").click();
  }
  async function drawAndSettle(page) {
    await page.click("#tool .vd-draw");
    await page.locator("#tool .vd-share").waitFor({ state: "visible", timeout: 10000 });
    // The mint is served a 404 by this harness, so every row settles
    // on the long-link fallback wording once minting resolves.
    await page.waitForFunction(
      () => [...document.querySelectorAll("#tool .vd-url")].every(s => s.textContent === "Private link ready"),
      null, { timeout: 10000 }).catch(() => {});
  }
  async function drawTokens(page) {
    const rec = await page.evaluate(() => JSON.parse(localStorage.getItem("ss_draw_v1")));
    return rec.links.map(l => l.token);
  }
  async function parseAll(page, tokens) {
    return page.evaluate(ts => ts.map(t => window.SS_CORE.parseToken(t)), tokens);
  }

  /* ---------- Desktop: full organizer walk ---------- */
  const page = await newServedPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  check("page loads with no JS errors", errors.length === 0, errors.join("; "));
  check("hero headline present",
    await page.locator("h1").first().innerText() === "The easiest Secret Santa generator for drawing names.");
  check("exactly one hero CTA", await page.locator(".hero .cta").count() === 1);
  await page.screenshot({ path: OUT + "shot-hero-desktop.png" });

  // Rendered visible-text measure of the initial view (fleet scorer logic).
  const rendered = await page.evaluate(() => document.body.innerText);
  fs.writeFileSync(OUT + "rendered-home.txt", rendered);
  const words = rendered.split(/\s+/).filter(Boolean);
  console.log("rendered initial view words:", words.length);

  // Question-first opening: the draw form itself is the opening —
  // no start gate. Four blank name rows wait under the who-is-in
  // question, and the hero CTA lands the organizer on the first one.
  check("draw form is the opening (four blank name rows, no start gate)",
    await page.locator("#tool .vd-person").count() === 4);
  const whoLabel = await page.evaluate(() => {
    const els = [...document.querySelectorAll("#tool .vd-label")];
    const f = els.find(e => e.textContent.includes("Who is in?"));
    return f ? f.textContent : "";
  });
  check("form leads with the who-is-in question", whoLabel.includes("3 to 200 people"), whoLabel);
  await page.click("#startBtn");
  await page.waitForTimeout(600);
  check("Start lands on the first name field",
    await page.evaluate(() => !!document.activeElement && document.activeElement.classList.contains("vd-name")));

  await page.locator("#tool .vd-groupwrap .vd-input").fill("Office Crew");
  // budget: choose $50-$100 (third band chip)
  await page.locator("#tool .vd-chips .vd-chip").nth(2).click();
  const names = ["Ana", "Ben", "Cleo", "Dev", "Esme"];
  for (let i = 0; i < names.length; i++) {
    if (i >= 4) await page.click("#tool button.vd-add:not(.vd-pastebtn)");
    await fillName(page, i, names[i]);
  }
  // keep Ana and Ben apart
  await addPair(page, "Ana", "Ben");
  const pairChip = await page.locator("#tool .vd-pairchips .vd-pairchip").first().innerText().catch(() => "");
  check("kept-apart pair is chipped", pairChip.includes("Ana") && pairChip.includes("Ben"), pairChip);

  await drawAndSettle(page);
  const rowCount = await page.locator("#tool .vd-links .vd-link").count();
  check("one link row per person", rowCount === 5, rowCount);
  const rowNames = await page.locator("#tool .vd-links .vd-link").evaluateAll(
    rows => rows.map(r => r.getAttribute("data-for")));
  check("link rows are the five people",
    JSON.stringify([...rowNames].sort()) === JSON.stringify([...names].sort()), rowNames.join(","));

  const tokens = await drawTokens(page);
  const links = tokens.map(t => BASE + "/#p=" + t);
  check("every person carries a private link",
    links.every(l => l.includes("#p=")), links[0]);
  // Decode every token in-page and verify the draw end to end.
  const verify = await parseAll(page, tokens);
  check("all tokens parse", verify.every(Boolean));
  const givers = verify.map(p => p.you).sort();
  const receivers = verify.map(p => p.got).sort();
  check("givers are the five names", JSON.stringify(givers) === JSON.stringify([...names].sort()));
  check("receivers are a permutation", JSON.stringify(receivers) === JSON.stringify([...names].sort()));
  check("nobody drew themself", verify.every(p => p.you !== p.got));
  const ana = verify.find(p => p.you === "Ana"), ben = verify.find(p => p.you === "Ben");
  check("kept-apart pair honored both ways", ana.got !== "Ben" && ben.got !== "Ana",
    `Ana->${ana.got} Ben->${ben.got}`);
  check("group name baked into every token",
    verify.every(p => p.g === "Office Crew"));
  check("budget label baked into every token",
    verify.every(p => p.b === "$50-$100"));
  check("every match has 6 gift picks", verify.every(p => Array.isArray(p.pi) && p.pi.length === 6));
  console.log("longest private link:", Math.max(...links.map(l => l.length)));
  // The wizard-era pin was <300, when a token carried 3 picks.
  // Since SPEC-SS-DEAL-01 (Nov 22) each token carries six picks,
  // and the long link is the fallback — production forwards the
  // minted short link. Pin the fallback's true current scale so
  // a payload change that balloons it still trips here.
  check("private links stay short enough to forward", links.every(l => l.length < 500), Math.max(...links.map(l => l.length)));
  await page.screenshot({ path: OUT + "shot-share-desktop.png", fullPage: false });

  /* ---------- Reveal: open Esme's link fresh ---------- */
  const esmeLink = links[names.indexOf("Esme")];
  const rpage = await newServedPage({ viewport: { width: 390, height: 844 } });
  const rerrors = [];
  rpage.on("pageerror", e => rerrors.push(String(e)));
  await rpage.goto(esmeLink, { waitUntil: "networkidle" });
  check("reveal loads clean", rerrors.length === 0, rerrors.join("; "));
  check("cover names the owner", (await rpage.locator("#coverLine").innerText()).includes("Esme"));
  check("match hidden before peek", await rpage.locator("#revealCard").isHidden());
  await rpage.screenshot({ path: OUT + "shot-reveal-cover-mobile.png" });
  await rpage.click("#peekBtn");
  // Sealed envelope (Nov 26, 2026): the tap unseals over ~700 ms
  // before the card lands (a second tap would skip it).
  await rpage.waitForSelector("#revealCard", { state: "visible", timeout: 3000 });
  const got = await rpage.locator("#gotName").innerText();
  const esmePayload = verify.find(p => p.you === "Esme");
  check("revealed match matches the token", got === esmePayload.got, got + " vs " + esmePayload.got);
  // Scoped to the reveal card: the homepage sample card is also a
  // .giftcard and sits earlier in the DOM, hidden on this view.
  check("gift card visible", await rpage.locator("#revealCard .giftcard").isVisible());
  const gift1 = await rpage.locator("#giftName").innerText();
  const pickNames = await rpage.evaluate((ids) =>
    ids.map(id => (window.SS_BANK.ideas.find(i => i.id === id) || {}).name), esmePayload.pi);
  check("gift pick is pick #1 from the token", gift1 === pickNames[0], gift1);
  // Full-rows gift list (Nov 28, 2026): no paging — pick 2's
  // full row is already on the card with zero taps, and the
  // carousel controls are gone.
  const rowNames2 = await rpage.locator("#allPicks .askrow h4").allInnerTexts();
  check("picks 2+ render in full under the featured card",
    JSON.stringify(rowNames2) === JSON.stringify(pickNames.slice(1)), rowNames2.join(" | "));
  check("no carousel controls remain",
    (await rpage.locator("#anotherPick").count()) === 0 &&
    (await rpage.locator("#prevPick").count()) === 0);
  // Save-card produces a real PNG download.
  const dlPromise = rpage.waitForEvent("download", { timeout: 5000 }).catch(() => null);
  await rpage.click("#saveCard");
  const dl = await dlPromise;
  check("save card downloads a PNG", !!dl && (await dl.suggestedFilename()).endsWith(".png"),
    dl && (await dl.suggestedFilename()));
  await rpage.screenshot({ path: OUT + "shot-reveal-mobile.png" });
  // Geometry probe at 390px: no sideways scroll.
  const overflow = await rpage.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no horizontal overflow at 390px", overflow <= 0, overflow);

  /* ---------- Mobile organizer + tap targets ---------- */
  const mpage = await newServedPage({ viewport: { width: 390, height: 844 } });
  await mpage.goto(BASE + "/", { waitUntil: "networkidle" });
  const mOverflow = await mpage.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("home: no horizontal overflow at 390px", mOverflow <= 0, mOverflow);
  const ctaBox = await mpage.locator(".hero .cta").boundingBox();
  check("hero CTA tap height >= 44px", ctaBox && ctaBox.height >= 44, ctaBox && ctaBox.height);
  await mpage.screenshot({ path: OUT + "shot-hero-mobile.png" });

  /* ---------- Error paths ---------- */
  const epage = await newServedPage({ viewport: { width: 390, height: 844 } });
  await epage.goto(BASE + "/", { waitUntil: "networkidle" });
  await fillName(epage, 0, "Solo");
  await fillName(epage, 1, "Duo");
  await epage.click("#tool .vd-draw");
  await epage.waitForTimeout(300);
  check("two names blocked with a plain error",
    (await epage.locator("#tool .vd-err").isVisible()) &&
    (await epage.locator("#tool .vd-err").innerText()).includes("at least 3 names"));
  // Impossible draw: 3 people, Solo kept apart from both others.
  await fillName(epage, 2, "Trio");
  await addPair(epage, "Solo", "Duo");
  await addPair(epage, "Solo", "Trio");
  await epage.click("#tool .vd-draw");
  await epage.waitForTimeout(300);
  check("impossible draw stays on the form with error",
    (await epage.locator("#tool .vd-form").isVisible()) &&
    (await epage.locator("#tool .vd-err").innerText()).includes("No fair draw fits these rules"));
  // Tampered link.
  await epage.goto(BASE + "/#p=garbagegarbage", { waitUntil: "networkidle" });
  await epage.locator("#revealError").waitFor({ state: "visible", timeout: 4000 }).catch(() => {});
  check("tampered link shows the friendly error",
    await epage.locator("#revealError").isVisible());

  /* ---------- Duplicate names ---------- */
  const dpage = await newServedPage({ viewport: { width: 390, height: 844 } });
  await dpage.goto(BASE + "/", { waitUntil: "networkidle" });
  for (const [i, n] of ["Sam", "Sam", "Jo"].entries()) {
    await fillName(dpage, i, n);
  }
  // The current form flags duplicates live, while typing, and the
  // draw itself refuses them — two private links for one name
  // would mix up who got whom.
  await dpage.locator("#tool .vd-dupeflag").waitFor({ state: "visible", timeout: 4000 }).catch(() => {});
  check("duplicate names are flagged while typing",
    (await dpage.locator("#tool .vd-dupeflag").isVisible()) &&
    (await dpage.locator("#tool .vd-dupeflag").innerText()).includes("Two people are named Sam"));
  await dpage.click("#tool .vd-draw");
  await dpage.waitForTimeout(300);
  check("duplicate names block the draw with a plain error",
    (await dpage.locator("#tool .vd-err").isVisible()) &&
    (await dpage.locator("#tool .vd-err").innerText()).includes("Two people share a name") &&
    (await dpage.locator("#tool .vd-share").isHidden()));

  /* ---------- Unicode names roundtrip ---------- */
  const upage = await newServedPage({ viewport: { width: 390, height: 844 } });
  await upage.goto(BASE + "/", { waitUntil: "networkidle" });
  for (const [i, n] of ["Zoë", "小明", "Renée"].entries()) {
    await fillName(upage, i, n);
  }
  await drawAndSettle(upage);
  const utokens = await drawTokens(upage);
  const uverify = await parseAll(upage, utokens);
  check("unicode names survive the token roundtrip",
    uverify.every(Boolean) &&
    JSON.stringify(uverify.map(p => p.you).sort()) === JSON.stringify(["Zoë", "小明", "Renée"].sort()));

  /* ---------- Paste a list: 25 people, mobile, end to end ---------- */
  const bpage = await newServedPage({ viewport: { width: 390, height: 844 } });
  const berrors = [];
  bpage.on("pageerror", e => berrors.push(String(e)));
  await bpage.goto(BASE + "/", { waitUntil: "networkidle" });
  await bpage.click("#tool .vd-pastebtn");
  check("paste panel opens", await bpage.locator("#tool .vd-pastepanel").isVisible());
  const lines25 = [];
  for (let i = 1; i <= 25; i++) lines25.push("Person " + String(i).padStart(2, "0"));
  lines25.push("");           // an empty line is skipped quietly
  lines25.push("Person 07");  // an exact repeat is counted, not re-added
  await bpage.fill("#tool .vd-pastearea", lines25.join("\n"));
  await bpage.click("#tool .vd-pasteadd");
  const bNote = await bpage.locator("#tool .vd-pastenote").innerText();
  check("25-person paste says 25 names added", bNote.includes("25 names added"), bNote);
  check("paste counts the repeated name", bNote.includes("1 duplicate skipped"), bNote);
  const bFilled = await bpage.evaluate(() =>
    [...document.querySelectorAll("#tool .vd-person .vd-name")].filter(i => i.value.trim()).length);
  check("25 filled rows after paste", bFilled === 25, bFilled);
  await drawAndSettle(bpage);
  check("25 link rows", await bpage.locator("#tool .vd-links .vd-link").count() === 25,
    await bpage.locator("#tool .vd-links .vd-link").count());
  const btokens = await drawTokens(bpage);
  const bverify = await parseAll(bpage, btokens);
  check("25-person tokens all parse", bverify.every(Boolean));
  check("25-person draw: nobody drew themself", bverify.every(p => p.you !== p.got));
  check("25-person draw: every match has 6 gift picks",
    bverify.every(p => Array.isArray(p.pi) && p.pi.length === 6));
  check("bulk walk had no JS errors", berrors.length === 0, berrors.join("; "));
  const boverflow = await bpage.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no horizontal overflow at 390px after big paste", boverflow <= 0, boverflow);

  /* ---------- Paste a list: the 200 cap and duplicate counting ---------- */
  const cpage2 = await newServedPage({ viewport: { width: 390, height: 844 } });
  await cpage2.goto(BASE + "/", { waitUntil: "networkidle" });
  await cpage2.click("#tool .vd-pastebtn");
  const big = ["Maria", "Sam", "Maria"];
  for (let i = 4; i <= 204; i++) big.push("Guest " + i);
  await cpage2.fill("#tool .vd-pastearea", big.join("\n"));
  await cpage2.click("#tool .vd-pasteadd");
  const cNote = await cpage2.locator("#tool .vd-pastenote").innerText();
  check("cap note says 200 names added", cNote.includes("200 names added"), cNote);
  check("cap note counts the duplicate", cNote.includes("1 duplicate skipped"), cNote);
  check("cap note counts who did not fit", cNote.includes("3 did not fit (200 people max)"), cNote);
  const cFilled = await cpage2.evaluate(() =>
    [...document.querySelectorAll("#tool .vd-person .vd-name")].filter(i => i.value.trim()).length);
  check("rows stop at 200", cFilled === 200, cFilled);
  await drawAndSettle(cpage2);
  check("200 link rows after capped paste",
    await cpage2.locator("#tool .vd-links .vd-link").count() === 200,
    await cpage2.locator("#tool .vd-links .vd-link").count());

  /* ---------- Paste a list: commas and semicolons separate too ---------- */
  const fpage = await newServedPage({ viewport: { width: 390, height: 844 } });
  await fpage.goto(BASE + "/", { waitUntil: "networkidle" });
  await fpage.click("#tool .vd-pastebtn");
  await fpage.fill("#tool .vd-pastearea", "Ana; Ben, Cleo\nDana");
  await fpage.click("#tool .vd-pasteadd");
  const fNote = await fpage.locator("#tool .vd-pastenote").innerText();
  check("mixed separators say 4 names added", fNote.includes("4 names added"), fNote);
  const fNames = await fpage.evaluate(() =>
    [...document.querySelectorAll("#tool .vd-person .vd-name")].map(i => i.value).filter(v => v.trim()));
  check("separated names land in order",
    JSON.stringify(fNames) === JSON.stringify(["Ana", "Ben", "Cleo", "Dana"]), fNames.join(","));
  await drawAndSettle(fpage);
  const ftokens = await drawTokens(fpage);
  const fverify = await parseAll(fpage, ftokens);
  check("separated-names draw tokens parse with 6 picks each",
    fverify.every(p => p && Array.isArray(p.pi) && p.pi.length === 6));

  await browser.close();
  console.log(`\nflow tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("HARNESS ERROR:", e); process.exit(2); });
