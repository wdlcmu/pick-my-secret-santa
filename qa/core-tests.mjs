/* Core logic tests for Pick My Secret Santa.
   Run: node qa/core-tests.mjs  (from the build root) */
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const CORE = require("../site/core.js");
const bankSrc = fs.readFileSync(new URL("../site/bank.js", import.meta.url), "utf8");
const BANK = JSON.parse(bankSrc.slice(bankSrc.indexOf("{"), bankSrc.lastIndexOf("}") + 1)).ideas;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; }
  else { fail++; console.log("FAIL:", name, extra || ""); }
}

// 1. Bank integrity — the copy matches the fleet bank size and bands.
//    (Was 111 at the Oct 25 copy; the Oct 30, 2026 re-copy holds 212.)
check("bank has 212 ideas", BANK.length === 212, BANK.length);
const bands = [...new Set(BANK.map(i => i.budget))].sort();
check("bank bands are the 4 fleet bands",
  JSON.stringify(bands) === JSON.stringify(["m100", "m2550", "m50100", "u25"]), bands);

// 2. Draw validity at scale: 400 random groups, sizes 3..30.
const rand = CORE.rng(20261025);
let valid = 0, trials = 0;
for (let t = 0; t < 400; t++) {
  const n = 3 + Math.floor(rand() * 28);
  const apart = [];
  const pairCount = Math.floor(rand() * Math.min(6, n - 1));
  for (let p = 0; p < pairCount; p++) {
    const a = Math.floor(rand() * n), b = Math.floor(rand() * n);
    if (a !== b) apart.push([a, b]);
  }
  const seed = (rand() * 1e9) | 0;
  const m = CORE.drawGroup(n, apart, seed);
  trials++;
  if (!m) continue; // constrained case may be impossible; counted below
  const seen = new Set(m);
  let ok = seen.size === n;
  for (let g = 0; g < n && ok; g++) {
    if (m[g] === g) ok = false;
    for (const [a, b] of apart) {
      if ((g === a && m[g] === b) || (g === b && m[g] === a)) ok = false;
    }
  }
  if (ok) valid++;
  else check("draw " + t + " is a clean derangement", false, { n, apart, m });
}
console.log(`draw trials: ${trials}, returned draws: ${valid} (all returned draws valid)`);
check("at least 370 of 400 random groups drew", valid >= 370, valid);

// 3. Unconstrained draws always succeed, sizes 3..30.
for (let n = 3; n <= 30; n++) {
  const m = CORE.drawGroup(n, [], 1000 + n);
  check("unconstrained draw n=" + n, !!m && new Set(m).size === n && m.every((r, g) => r !== g));
}

// 4. Impossible draws return null, never a broken match.
//    A<->B apart in a 3-person group where A,B apart leaves no legal draw for C? Use:
//    3 people, pairs (0,1) and (0,2): person 0 can draw nobody -> impossible.
check("impossible draw returns null",
  CORE.drawGroup(3, [[0, 1], [0, 2]], 42) === null);
//    2 people is below the minimum.
check("two people returns null", CORE.drawGroup(2, [], 42) === null);

// 5. Exclusion honored in both directions, targeted case.
for (let s = 0; s < 50; s++) {
  const m = CORE.drawGroup(4, [[0, 1]], 5000 + s);
  check("pair apart honored seed " + s, !!m && m[0] !== 1 && m[1] !== 0);
}

// 6. Token roundtrip, including unicode names and gift picks.
const payload = {
  v: 1, g: "Familie 🎄", b: "$25-$50",
  you: "Zoë Ñ", got: "小明",
  pi: ["pour-over-coffee-dripper-with-paper-filters", "cast-iron-skillet-10-inch-pre-seasoned"]
};
const tok = CORE.makeToken(payload);
check("token is url-safe", /^[A-Za-z0-9\-_]+$/.test(tok), tok);
const back = CORE.parseToken(tok);
check("token roundtrips", JSON.stringify(back) === JSON.stringify(payload));
check("tampered token rejected", CORE.parseToken(tok.slice(0, -3) + "zzz") === null);
check("garbage token rejected", CORE.parseToken("not-a-token") === null);
check("empty token rejected", CORE.parseToken("") === null);

// 7. Full path enumeration: every budget band x every interest choice
//    returns at least one pick, and the top pick is always in-band.
const interests = ["", "surprise", "cooking", "tech", "outdoors", "games", "fitness",
  "travel", "cozy", "books", "science", "music", "gardening"];
let thinCells = [];
for (const band of ["u25", "m2550", "m50100", "m100"]) {
  for (const interest of interests) {
    const picks = CORE.pickGifts(BANK, band, interest, CORE.rng(7), {});
    check(`cell ${band}/${interest || "none"} returns picks`, picks.length >= 1);
    check(`cell ${band}/${interest || "none"} top pick in band`,
      picks.length === 0 || picks[0].budget === band, picks[0] && picks[0].budget);
    // Matches count against the SELECTABLE pool (non-Kid, non-retired):
    // since the Nov 20, 2026 retirement, m100/fitness has no dealable
    // interest match by design — its only fitness picks were the two
    // retired ones plus a Kid pick — so the top-pick assertion below
    // must not demand what the picker is forbidden to deal.
    const matching = BANK.filter(i => i.budget === band && i.category !== "Kid" && !i.retired && (!interest || i.interests.includes(interest)));
    if (interest && matching.length < 3) thinCells.push(`${band}/${interest}: ${matching.length} interest matches in band`);
    if (interest && matching.length > 0) {
      check(`cell ${band}/${interest} top pick uses the interest`,
        picks[0].interests.includes(interest), picks[0] && picks[0].name);
    }
  }
}
console.log("thin cells (interest matches in band < 3):");
thinCells.forEach(c => console.log("  -", c));

// 8. Group variety: one draw never hands the same top pick to two givers
//    while the band pool is larger than the group.
{
  const r = CORE.rng(99);
  const used = {};
  const tops = [];
  for (let g = 0; g < 10; g++) {
    const picks = CORE.pickGifts(BANK, "m2550", "", r, used);
    if (picks.length) { used[picks[0].id] = true; tops.push(picks[0].id); }
  }
  check("10 givers get distinct top picks in the 40-idea band",
    new Set(tops).size === tops.length, tops);
}

// 9. Surprise me: stored as its own value, picks like a blank hint.
//    Same seed, same picks as "" in every band.
for (const band of ["u25", "m2550", "m50100", "m100"]) {
  const sp = CORE.pickGifts(BANK, band, "surprise", CORE.rng(5), {});
  const bl = CORE.pickGifts(BANK, band, "", CORE.rng(5), {});
  check(`surprise returns picks in ${band}`, sp.length >= 1);
  check(`surprise top pick in band ${band}`, sp.length === 0 || sp[0].budget === band);
  check(`surprise picks match blank picks in ${band}`,
    JSON.stringify(sp.map(p => p.id)) === JSON.stringify(bl.map(p => p.id)));
}

// 10. Kid-signal guard (Gift Ideas UX Review Problem D, Nov 10,
//     2026): Kid-category ideas need a kid signal. pickGifts has no
//     kid input at all, so it never returns them; matchByWords
//     filters them unless the words say child.
const kidIdea = p => p.category === "Kid";
for (const band of ["u25", "m2550", "m50100", "m100"]) {
  for (const interest of interests) {
    const picks = CORE.pickGifts(BANK, band, interest, CORE.rng(11), {});
    check(`guard: pickGifts ${band}/${interest || "none"} returns no Kid picks`,
      picks.every(p => !kidIdea(p)), picks.map(p => p.id));
  }
}
{
  // The screenshot case: adult books+cozy words, no kid signal.
  const r1 = CORE.matchByWords(BANK, "m2550", "Reads novels in a big cozy chair");
  check("guard: books+cozy words return picks", r1.picks.length >= 1, r1.picks.length);
  check("guard: books+cozy words return no Kid picks",
    r1.picks.every(p => !kidIdea(p)), r1.picks.map(p => p.id));
  check("guard: storybook is not among books+cozy picks",
    !r1.picks.some(p => p.id === "personalized-storybook-starring-the-child"));
  // A kid signal lets Kid ideas compete again.
  const r2 = CORE.matchByWords(BANK, "m2550", "My kid loves dinosaurs");
  check("guard: kid words return picks", r2.picks.length >= 1, r2.picks.length);
  check("guard: kid words allow Kid picks",
    r2.picks.some(p => kidIdea(p)), r2.picks.map(p => p.id));
  // Gibberish (no-match fallback slice) is guarded too.
  const r3 = CORE.matchByWords(BANK, "m2550", "Zebra xylophone quantum");
  check("guard: no-match fallback returns no Kid picks",
    r3.picks.every(p => !kidIdea(p)), r3.picks.map(p => p.id));
  // Adult cooking stays clean.
  const r4 = CORE.matchByWords(BANK, "m2550", "Loves cooking and trying new recipes");
  check("guard: cooking words return no Kid picks",
    r4.picks.every(p => !kidIdea(p)), r4.picks.map(p => p.id));
}

// 11. Free-text budget (SPEC-SS-BUDGETFREE-01, Nov 13, 2026):
//     the optional `bf` token key. The token's `b` stays a real
//     band label (the fallback band the picks came from); `bf`
//     is display text held to name hygiene at a 30-char cap.
{
  const bfPayload = {
    v: 1, g: "Familie 🎄", b: "$25-$50", bf: "20€",
    you: "Zoë Ñ", got: "小明",
    pi: ["pour-over-coffee-dripper-with-paper-filters"]
  };
  const bfTok = CORE.makeToken(bfPayload);
  const bfBack = CORE.parseToken(bfTok);
  check("bf token roundtrips", JSON.stringify(bfBack) === JSON.stringify(bfPayload));
  check("bf token keeps the fallback band label", bfBack && bfBack.b === "$25-$50");
  const bfOrg = { ...bfPayload, o: "Maria" };
  check("bf + organizer-name token roundtrips",
    JSON.stringify(CORE.parseToken(CORE.makeToken(bfOrg))) === JSON.stringify(bfOrg));
  check("bf at the 30-char cap parses",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, bf: "x".repeat(30) })) !== null);
  check("bf over the 30-char cap rejected",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, bf: "x".repeat(31) })) === null);
  check("bf empty rejected",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, bf: "" })) === null);
  check("bf untrimmed rejected",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, bf: " 20€ " })) === null);
  check("bf with a control char rejected",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, bf: "20€\n" })) === null);
  check("bf non-string rejected",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, bf: 20 })) === null);
  check("bf does not rescue a bad band label",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, b: "20€" })) === null);
  check("unknown extra key still rejected",
    CORE.parseToken(CORE.makeToken({ ...bfPayload, zz: "x" })) === null);
  // A free-text draw's picks come from the middle band, exactly
  // like a $25-$50 draw: same seed, same picks.
  const fp = CORE.pickGifts(BANK, "m2550", "cooking", CORE.rng(42), {});
  check("fallback band m2550 returns picks for a free-text draw",
    fp.length >= 1 && fp.every(p => p.budget === "m2550"));
}

// 12. Portuguese pack (SPEC-SS-AMIGO-PT-01, Nov 13, 2026): the PT
//     pack mirrors the ES pack key for key, placeholders and
//     plural pairs included; the load-bearing PT strings are the
//     approval package's drafted ones; a PT payload round-trips
//     its language; the site wiring points at the PT page/pack.
{
  const loadPack = (file) => {
    const w = {};
    const src = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    new Function("window", src)(w);
    return w;
  };
  const ES = loadPack("../site/i18n-es.js");
  const PT = loadPack("../site/i18n-pt.js");
  const esKeys = Object.keys(ES.SS_ES);
  const ptKeys = Object.keys(PT.SS_PT);
  check("PT pack holds every ES key", esKeys.every(k => k in PT.SS_PT),
    esKeys.filter(k => !(k in PT.SS_PT)).slice(0, 5));
  check("PT pack adds no keys over ES (full parity since Task M closed the group_link_warning gap)",
    JSON.stringify(ptKeys.filter(k => !(k in ES.SS_ES))) === JSON.stringify([]),
    ptKeys.filter(k => !(k in ES.SS_ES)));
  check("PT values are all non-empty strings",
    ptKeys.every(k => typeof PT.SS_PT[k] === "string" && PT.SS_PT[k].trim().length > 0));
  const ph = (s) => { const m = String(s).match(/\{[a-z]+\}/g); return m ? [...new Set(m)].sort().join(",") : ""; };
  check("PT placeholders match ES per key",
    esKeys.every(k => ph(ES.SS_ES[k]) === ph(PT.SS_PT[k])),
    esKeys.filter(k => ph(ES.SS_ES[k]) !== ph(PT.SS_PT[k])).slice(0, 5));
  check("PT plural pairs match ES per key",
    esKeys.every(k => String(ES.SS_ES[k]).includes(" | ") === String(PT.SS_PT[k]).includes(" | ")));
  check("PT months are 12", PT.SS_PT_MONTHS.length === 12, PT.SS_PT_MONTHS.length);
  check("PT DOM table mirrors ES (count, selector, mode, index)",
    PT.SS_PT_DOM.length === ES.SS_ES_DOM.length &&
    ES.SS_ES_DOM.every((e, i) => PT.SS_PT_DOM[i][0] === e[0] && PT.SS_PT_DOM[i][1] === e[1] && PT.SS_PT_DOM[i][3] === e[3]),
    PT.SS_PT_DOM.length + " vs " + ES.SS_ES_DOM.length);
  check("PT DOM values are all non-empty",
    PT.SS_PT_DOM.every(e => typeof e[2] === "string" && e[2].trim().length > 0));
  // Load-bearing strings, verbatim from the approval package.
  check("PT manage bookmark warning is the package's drafted text",
    PT.SS_PT["manage_card_on_share.bookmark_warning"] === "Guarde nos favoritos ou salve este link: quem tiver este link pode administrar o sorteio e abrir o link privado de cada pessoa. Cuide dele como uma senha e nunca poste no grupo.");
  check("PT manage group-link warning present with the password line",
    typeof PT.SS_PT["manage_view.group_link_warning"] === "string" &&
    PT.SS_PT["manage_view.group_link_warning"].includes("como uma senha"));
  check("PT share heading is the package's send-each-link line",
    PT.SS_PT["share.send_each_link"] === "Envie cada link privado.");
  const lost = PT.SS_PT_DOM.find(e => e[0] === "#lostLinkHint");
  check("PT lost-link hint present in the DOM table",
    !!lost && lost[2] === "Se você perder este link, peça ao seu organizador para enviar de novo: ele consegue.");
  // PT payload round-trip: the frozen token carries no language;
  // the short-link payload copy stamps l:"pt" and survives a
  // JSON round-trip untouched, and the token still validates.
  const tok = CORE.makeToken({ v: 1, g: "Grupo", b: "$25-$50", you: "Mariana", got: "Diego", pi: ["insulated-steel-water-bottle-32-oz"] });
  const parsed = CORE.parseToken(tok);
  check("PT draw token validates with no language field", !!parsed && !("l" in parsed));
  const payload = { ...parsed, l: "pt" };
  const round = JSON.parse(JSON.stringify(payload));
  check("PT payload round-trips l:pt", round.l === "pt" && round.you === "Mariana" && round.got === "Diego");
  // Site wiring (source-level).
  const appSrc = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("app.js stamps the record language generically", appSrc.includes("sealedRec.lang = LANG"));
  check("app.js stamps payload.l from the record", appSrc.includes("payload.l = rec.lang"));
  check("app.js stamps groupBody.lang from the record", appSrc.includes("groupBody.lang = rec.lang"));
  check("app.js resolves pt as a language", appSrc.includes('l === "es" || l === "pt"'));
  const idxSrc = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  check("index loads the PT pack at rk75", idxSrc.includes("i18n-pt.js?v=rk75"));
  check("index loads the ES pack at rk73", idxSrc.includes("i18n-es.js?v=rk73"));
  check("index loads app.js at rk59", idxSrc.includes("app.js?v=rk59"));
  check("index links the PT page from the homepage", idxSrc.includes('href="/amigo-secreto-online"'));
  check("index declares the pt hreflang", idxSrc.includes('hreflang="pt" href="https://pickmysecretsanta.com/amigo-secreto-online"'));
  const ptPage = fs.readFileSync(new URL("../site/amigo-secreto-online.html", import.meta.url), "utf8");
  check("PT page mounts the variant draw in pt", ptPage.includes('data-vdraw data-lang="pt"'));
  check("PT page carries the package title", ptPage.includes("<title>Amigo Secreto Online: sorteie os nomes grátis, sem cadastro</title>"));
  check("PT page carries the package H1", ptPage.includes("<h1>Amigo secreto online, sem complicação</h1>"));
  check("PT page carries the package privacy line", ptPage.includes("Nosso servidor guarda cada nome e cada par para os links curtos funcionarem, de um jeito que a gente consegue ler."));
  const smSrc = fs.readFileSync(new URL("../site/sitemap.xml", import.meta.url), "utf8");
  check("sitemap lists the PT page", smSrc.includes("<loc>https://pickmysecretsanta.com/amigo-secreto-online</loc>"));
  const vdSrc = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  check("variant draw stamps lang pt on the record", vdSrc.includes('if (PT) rec.lang = "pt";'));
}

// 13. Task M (Nov 13, 2026): variant-surface parity — the free-text
//     budget chip reaches every draw surface, the Ask strings live
//     in the language packs, and the ES pack carries the manage
//     group-link warning app.js calls.
{
  const loadPack = (file) => {
    const w = {};
    const src = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    new Function("window", src)(w);
    return w;
  };
  const ES = loadPack("../site/i18n-es.js");
  const PT = loadPack("../site/i18n-pt.js");
  const vd = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  // Free-text budget in the variant draw, all three languages.
  check("variant draw carries the free-text chip label in EN/ES/PT",
    vd.includes('budgetFree: "Other amount"') && vd.includes('budgetFree: "Otro monto"') && vd.includes('budgetFree: "Outro valor"'));
  check("variant draw caps the free-text budget at 30 chars",
    vd.includes("var BUDGET_FREE_MAX = 30;") && vd.includes("freeInput.maxLength = 30"));
  check("variant draw cleans the free-text budget with SS_CORE hygiene",
    vd.includes("CORE.stripInvisible") && vd.includes("function cleanBudgetFree(CORE, s)"));
  check("variant draw rides bf on the token payload", vd.includes("if (budgetFree) payload.bf = budgetFree;"));
  check("variant draw rides bf on the record", vd.includes("if (budgetFree) rec.bf = budgetFree;"));
  check("variant draw rides bf on the group record", vd.includes("if (rec.bf) groupBody.bf = rec.bf;"));
  check("variant draw displays bf over the band label", vd.includes("rec.bf || rec.budget"));
  check("variant free chip falls back to the middle band for picks", vd.includes('band = "m2550";'));
  // Every draw entry surface loads the shared variant draw, which
  // builds the chip on mount. Since SPEC-SS-CONVERGE-01 (Nov 18,
  // 2026) the homepage is one of those surfaces: it mounts the
  // module and loads its script and stylesheet exactly like the
  // variant pages, so the chip reaches it by the same guarantee.
  const variantPages = ["amigo-invisible.html", "amigo-secreto-online.html", "amigo-secreto-sin-correo.html",
    "amigo-secreto.html", "draw-names-online.html", "gift-exchange-name-draw.html", "kris-kringle-generator.html",
    "secret-santa-for-remote-teams.html", "secret-santa-generator-for-classroom.html", "secret-santa-generator-no-sign-up.html",
    "secret-santa-generator-with-exclusions.html", "secret-santa-generator-without-email.html", "secret-santa-generator.html",
    "secret-santa-name-picker.html", "secret-snowflake-generator.html", "virtual-secret-santa.html"];
  check("all 16 variant draw surfaces load variant-draw.js (versioned ?v=tm12 since the Dec 6 form spec, SPEC-SS-GROUPHINT-02)",
    variantPages.every(f => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8").includes('src="/variant-draw.js?v=tm12"')));
  const idxSrc2 = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  check("homepage draw surface mounts the shared variant draw (SPEC-SS-CONVERGE-01)",
    idxSrc2.includes('data-vdraw data-lang="en"') && idxSrc2.includes('src="/variant-draw.js?v=tm12"') &&
    idxSrc2.includes('href="/variant-draw.css?v=tm8"'));
  // Ask strings: keys exist in both packs with identical key sets.
  const askKeys = ["ask_words.recipient_helper", "ask_words.recipient_privacy",
    "ask_words.chip_grill", "ask_words.chip_trails", "ask_words.chip_chair"];
  check("Ask words keys present in both packs (parity)",
    askKeys.every(k => typeof ES.SS_ES[k] === "string" && ES.SS_ES[k].length > 0 &&
                       typeof PT.SS_PT[k] === "string" && PT.SS_PT[k].length > 0));
  check("Ask pill key present in both packs",
    typeof ES.SS_ES["ask_entry_points.ask_about_draw"] === "string" &&
    typeof PT.SS_PT["ask_entry_points.ask_about_draw"] === "string");
  // Ask DOM coverage: both DOM tables translate the recipient
  // helper line, the privacy line, both untranslated chip groups
  // and the Ask pill, with values matching the string keys.
  const domHas = (DOM, sel, idx) => DOM.some(e => e[0] === sel && (idx == null || e[3] === idx) && typeof e[2] === "string" && e[2].length > 0);
  for (const [nm, P, D] of [["ES", ES.SS_ES, ES.SS_ES_DOM], ["PT", PT.SS_PT, PT.SS_PT_DOM]]) {
    check(nm + " DOM translates the recipient Ask helper line",
      D.some(e => e[0] === "#recipientAsk > p:nth-of-type(2)" && e[2] === P["ask_words.recipient_helper"]));
    check(nm + " DOM translates the recipient Ask privacy line",
      D.some(e => e[0] === "#recipientAsk p.hint" && e[2] === P["ask_words.recipient_privacy"]));
    check(nm + " DOM translates the recipient preset chips",
      [0, 1, 2].every(i => D.some(e => e[0] === ".recipientaskchip" && e[3] === i && e[2] === P[["ask_words.chip_grill", "ask_words.chip_trails", "ask_words.chip_chair"][i]])));
    check(nm + " DOM translates the gift-panel preset chips",
      [0, 1, 2].every(i => D.some(e => e[0] === ".askp-chip" && e[3] === i && e[2] === P[["ask_words.chip_grill", "ask_words.chip_trails", "ask_words.chip_chair"][i]])));
    check(nm + " DOM translates the Ask pill label",
      D.some(e => e[0] === "#sscPill" && e[2] === P["ask_entry_points.ask_about_draw"]));
    check(nm + " privacy line keeps the on-device / never-visible truth",
      /dispositivo|aparelho/.test(P["ask_words.recipient_helper"]) &&
      /nunca/.test(P["ask_words.recipient_privacy"]));
  }
  // The ES manage group-link warning app.js calls.
  check("ES pack carries manage_view.group_link_warning with the password line",
    typeof ES.SS_ES["manage_view.group_link_warning"] === "string" &&
    ES.SS_ES["manage_view.group_link_warning"].includes("contraseña"));
  check("PT pack still carries manage_view.group_link_warning",
    typeof PT.SS_PT["manage_view.group_link_warning"] === "string");
}

// 14. Task M2 (Nov 13, 2026): the floating Ask chat widget - its
//     static chrome is covered by DOM entries in both packs (with
//     values tied to the ask_entry_points.chat_* string keys), its
//     dynamic strings read the packs at send time, and app.js
//     re-applies the static table after the document is parsed
//     (the panel markup sits after the app.js tag, so an
//     entry-resolved language's single parse-time pass missed it
//     and the same-language setLang from the payload never
//     revisited it - the pill stayed English on ES/PT reveals).
{
  const loadPack = (file) => {
    const w = {};
    const src = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    new Function("window", src)(w);
    return w;
  };
  const ES = loadPack("../site/i18n-es.js");
  const PT = loadPack("../site/i18n-pt.js");
  const chatKeys = ["chat_title", "chat_privacy", "chat_greeting", "chat_chip_setup",
    "chat_chip_organizer_see", "chat_draw_note", "chat_placeholder", "chat_input_aria",
    "chat_close_aria", "chat_chips_aria", "chat_who_ai", "chat_who_you", "chat_thinking",
    "chat_no_reply", "chat_error"];
  check("chat widget keys present in both packs (parity)",
    chatKeys.every(k => typeof ES.SS_ES["ask_entry_points." + k] === "string" && ES.SS_ES["ask_entry_points." + k].length > 0 &&
                        typeof PT.SS_PT["ask_entry_points." + k] === "string" && PT.SS_PT["ask_entry_points." + k].length > 0));
  for (const [nm, P, D] of [["ES", ES.SS_ES, ES.SS_ES_DOM], ["PT", PT.SS_PT, PT.SS_PT_DOM]]) {
    const K = (k) => P["ask_entry_points." + k];
    check(nm + " DOM translates the chat panel title",
      D.some(e => e[0] === "#sscTitle" && e[2] === K("chat_title")));
    check(nm + " DOM translates the chat helper line",
      D.some(e => e[0] === "#sscPanel > p:nth-of-type(1)" && e[2] === K("chat_privacy")));
    check(nm + " DOM translates the chat greeting bubble",
      D.some(e => e[0] === "#sscThread .ssc-bubble" && e[1] === "html" && e[3] === 0 &&
        e[2].includes(K("chat_greeting")) && e[2].includes(K("chat_who_ai"))));
    check(nm + " DOM translates the chat starter chips",
      D.some(e => e[0] === ".ssc-chip" && e[3] === 0 && e[2] === K("chat_chip_setup")) &&
      D.some(e => e[0] === ".ssc-chip" && e[3] === 1 && e[2] === K("chat_chip_organizer_see")));
    check(nm + " DOM translates the chat input placeholder",
      D.some(e => e[0] === "#sscQ" && e[1] === "ph" && e[2] === K("chat_placeholder")));
    check(nm + " DOM translates the chat input aria-label",
      D.some(e => e[0] === "#sscQ" && e[1] === "aria" && e[2] === K("chat_input_aria")));
    check(nm + " DOM translates the chat send button",
      D.some(e => e[0] === ".ssc-send" && e[2] === P["ask_entry_points.send"]));
    check(nm + " DOM translates the chat close aria-label",
      D.some(e => e[0] === "#sscClose" && e[1] === "aria" && e[2] === K("chat_close_aria")));
    check(nm + " DOM translates the chat chips group aria-label",
      D.some(e => e[0] === ".ssc-chips" && e[1] === "aria" && e[2] === K("chat_chips_aria")));
    check(nm + " DOM translates the chat draw note",
      D.some(e => e[0] === "#sscPanel .ssc-note" && e[2] === K("chat_draw_note")));
  }
  check("chat privacy line keeps the cannot-see-anyone's-draw truth in ES and PT",
    ES.SS_ES["ask_entry_points.chat_privacy"].includes("no puede ver el sorteo de nadie") &&
    PT.SS_PT["ask_entry_points.chat_privacy"].includes("não pode ver o sorteio de ninguém"));
  const appSrc2 = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("app.js re-applies the static table once the document is parsed",
    appSrc2.includes('document.addEventListener("DOMContentLoaded"') &&
    appSrc2.includes('if (LANG !== "en") { applyStaticEs(); refreshLocalizedChrome(); }'));
  const idxSrc2 = fs.readFileSync(new URL("../site/helper.js", import.meta.url), "utf8");
  check("helper chat widget reads the packs for its dynamic strings",
    idxSrc2.includes("function ct(key, fallback)") &&
    idxSrc2.includes('ct("chat_who_you"') &&
    idxSrc2.includes('ct("chat_thinking"') && idxSrc2.includes('ct("chat_no_reply"') &&
    idxSrc2.includes('ct("chat_error"'));
  // Santa's Helper ES/PT (Nov 20, 2026): the full helper_* key set
  // lives in both packs, and helper.js resolves its chrome through it.
  const helperKeysES = Object.keys(ES.SS_ES).filter(k => k.startsWith("ask_entry_points.helper_"));
  const helperKeysPT = Object.keys(PT.SS_PT).filter(k => k.startsWith("ask_entry_points.helper_"));
  check("both packs carry the full helper string set (61 keys)",
    helperKeysES.length === 61 && helperKeysPT.length === 61 &&
    helperKeysES.every(k => k in PT.SS_PT));
  check("helper resolves its storage note and chrome through the packs",
    idxSrc2.includes('ct("helper_storage_note"') && idxSrc2.includes('ct("helper_entry_label"') &&
    idxSrc2.includes('ct("helper_chip_organize"'));
}


// 15. Gift-idea telemetry (Nov 20, 2026; rewritten Nov 28, 2026):
//     the carousel advance fired gift_idea_next with the position
//     on screen and the pick's bank id until the full-rows gift
//     list retired the carousel — the two paging events go quiet
//     by design, every pick renders on the card, and the
//     match-card save carries the featured pick (position 1) on
//     the existing artifact_created event (no second save event).
{
  const appSrcT = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("full-rows ship: the carousel paging trackers are retired",
    !appSrcT.includes('fleetTrack("gift_idea_next"') &&
    !appSrcT.includes('fleetTrack("gift_idea_prev"') &&
    appSrcT.includes("go quiet by design"));
  check("full-rows ship: picks 2+ render as full concise rows",
    appSrcT.includes('make("div", "askrow")') &&
    appSrcT.includes("picks.slice(1).forEach") &&
    appSrcT.includes('det.className = "giftspec"') &&
    appSrcT.includes('T("reveal.what_to_look_for")'));
  check("match-card artifact carries the featured gift position",
    appSrcT.includes("trackArtifact(giftPosition, pick,") &&
    appSrcT.includes("aProps.position = giftPosition") &&
    appSrcT.includes("aProps.save_route = saveRoute") &&
    appSrcT.includes("saveCardImage(payload, picks[0], 1)"));
  // The sealed-receipt picture delivers through the same mechanism
  // (Nov 21, 2026): no data-URL anchor download remains in
  // saveReceiptImage, and the sealed-receipt artifact carries its
  // own save_route so receipt saves read separately from card saves.
  const receiptFn = appSrcT.slice(appSrcT.indexOf("function saveReceiptImage"),
    appSrcT.indexOf("Group-chat announcement"));
  check("receipt picture routes through deliverCardImage, no data-URL anchor",
    receiptFn.includes("deliverCardImage(c, {") &&
    receiptFn.includes('boxId: "receiptSaveBox"') &&
    receiptFn.includes("trackReceiptImage(route)") &&
    !receiptFn.includes('createElement("a")') &&
    !receiptFn.includes("toDataURL"));
  check("receipt artifact carries its own save_route",
    appSrcT.includes("function trackReceiptImage(saveRoute)") &&
    appSrcT.includes('artifact: "sealed-receipt"') &&
    appSrcT.includes("rProps.save_route = saveRoute"));
}


// 16. UI click coverage (Nov 20, 2026): helper.js carries the generic
//     ui_click net — one event for clicks no semantic event claims, with
//     stamp-based suppression so covered controls never double-fire, and
//     identifier-only properties (the element's text is never read:
//     several buttons carry a person's name).
{
  const helperSrc = fs.readFileSync(new URL("../site/helper.js", import.meta.url), "utf8");
  check("helper.js fires the generic ui_click event",
    helperSrc.includes('"ui_click"') && helperSrc.includes("__SS_UICLICK__"));
  check("ui_click suppression wraps both semantic routes",
    helperSrc.includes("__ssUiWrap") && helperSrc.includes("window.fleetTrack") &&
    helperSrc.includes("window.FA.track") && helperSrc.includes("lastEvPerf >= evTs - 1"));
  check("ui_click slug never reads element text",
    !helperSrc.slice(helperSrc.indexOf("SPEC-SS-UICLICK-01")).includes("textContent"));
}


// 17. Handback card after the gift ideas (Nov 20, 2026): a second,
//     higher own-draw placement directly after the gift carousel.
//     It rides the warm hand-back (stash surface "after_gifts") and
//     handback_shown separates the placements ("after_gifts" vs the
//     lower door's "lower"); the lower #ownDrawBlock stays untouched.
{
  const idxSrcH = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const appSrcH = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("reveal carries the handback card after the gift ideas, under the match's gifts (moved back Nov 23, 2026, SPEC-SS-REVEALBATCH-01)",
    idxSrcH.includes('id="ownDrawAfter"') &&
    idxSrcH.indexOf('id="ownDrawAfterGifts"') > idxSrcH.indexOf('id="gotName"') &&
    idxSrcH.indexOf('id="ownDrawAfterGifts"') > idxSrcH.indexOf('id="giftLabel"') &&
    idxSrcH.indexOf('id="ownDrawAfterGifts"') > idxSrcH.indexOf('id="allPicks"') &&
    idxSrcH.indexOf('id="ownDrawAfterGifts"') < idxSrcH.indexOf('id="giftDoors"'));
  check("after-gifts button is the filled berry start class",
    idxSrcH.includes('class="owndraw-start" id="ownDrawAfter"'));
  check("after-gifts door rides the warm hand-back and writes its stash surface",
    appSrcH.includes('oag.setAttribute("href", href)') &&
    appSrcH.includes('writeHbStash("after_gifts")'));
  check("handback_shown separates the placements",
    appSrcH.includes('hb("handback_shown", "card", "lower")') &&
    appSrcH.includes('hb("handback_shown", "after_gifts", "after_gifts")'));
  const loadPackH = (file) => {
    const w = {};
    new Function("window", fs.readFileSync(new URL(file, import.meta.url), "utf8"))(w);
    return w;
  };
  const ESH = loadPackH("../site/i18n-es.js");
  const PTH = loadPackH("../site/i18n-pt.js");
  check("packs carry the after-gifts strings",
    ["handback.after_title", "handback.after_line", "handback.after_cta", "handback.after_caption"]
      .every(k => k in ESH.SS_ES && k in PTH.SS_PT) &&
    appSrcH.includes('T("handback.after_cta")'));
}


// 99. Claims consistency — the five hero surfaces must match site/claims.json
//     verbatim, slot by slot. Intentional differences are recorded IN the
//     registry (its per-surface values ARE the settled wording), so any
//     divergence here is drift. Change a page and the registry together.
{
  const REG = JSON.parse(fs.readFileSync(new URL("../site/claims.json", import.meta.url), "utf8"));
  const unesc = (t) => t.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
  const stripTags = (t) => unesc(t.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const metaOf = (h, attr, val) => {
    const m = h.match(new RegExp('<meta[^>]+' + attr + '=["\']' + val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '["\'][^>]*>'));
    if (!m) return null;
    const c = m[0].match(/content="([^"]*)"/);
    return c ? unesc(c[1]) : null;
  };
  const webappDesc = (h) => {
    for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      let ld; try { ld = JSON.parse(m[1]); } catch { continue; }
      const nodes = Array.isArray(ld?.["@graph"]) ? ld["@graph"] : [ld];
      for (const n of nodes) if (n && n["@type"] === "WebApplication") return n.description ?? null;
    }
    return null;
  };
  for (const [name, exp] of Object.entries(REG.surfaces)) {
    const h = fs.readFileSync(new URL("../" + exp.file, import.meta.url), "utf8");
    const title = h.match(/<title>([\s\S]*?)<\/title>/);
    check(`claims ${name} title`, title && unesc(title[1].trim()) === exp.title, title && title[1]);
    check(`claims ${name} meta description`, metaOf(h, "name", "description") === exp.meta_description);
    check(`claims ${name} og:title`, metaOf(h, "property", "og:title") === exp.og_title);
    check(`claims ${name} og:description`, metaOf(h, "property", "og:description") === exp.og_description);
    check(`claims ${name} og:image`, metaOf(h, "property", "og:image") === exp.og_image);
    check(`claims ${name} twitter:title`, metaOf(h, "name", "twitter:title") === exp.twitter_title);
    check(`claims ${name} twitter:description`, metaOf(h, "name", "twitter:description") === exp.twitter_description);
    const h1 = h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    check(`claims ${name} h1`, h1 && stripTags(h1[1]) === exp.h1, h1 && stripTags(h1[1]));
    const sub = h.match(/<p class="sub">([\s\S]*?)<\/p>/);
    if (exp.hero_sub) check(`claims ${name} hero sub`, sub && stripTags(sub[1]) === exp.hero_sub, sub && stripTags(sub[1]));
    const strip = h.match(/<p class="claimstrip">([\s\S]*?)<\/p>/);
    check(`claims ${name} claim strip`, strip && stripTags(strip[1]) === exp.claim_strip, strip && stripTags(strip[1]));
    check(`claims ${name} jsonld webapp description`, webappDesc(h) === exp.jsonld_webapp_description);
    const foot = h.match(/<footer>([\s\S]*?)<\/footer>/);
    const links = foot ? [...foot[1].matchAll(/href="([^"]+)"/g)].map((m) => m[1]) : [];
    check(`claims ${name} footer links`, JSON.stringify(links) === JSON.stringify(exp.footer_links), links);
    if (exp.below_cta) check(`claims ${name} below-cta line`, h.includes(exp.below_cta));
    if (exp.limit_statement) check(`claims ${name} limit statement`, h.includes(exp.limit_statement));
    for (const bad of REG.forbidden_strings) check(`claims ${name} free of stale string "${bad.slice(0, 24)}…"`, !h.includes(bad));
  }
  const dno = REG.surfaces["draw-names-online"];
  check("claims privacy fragment in draw-names-online meta",
    typeof dno.meta_description === "string" && dno.meta_description.includes(REG.facts.privacy_fragment_required_in["draw-names-online.meta_description"]));
  // Privacy-fragment lock (Nov 30, 2026, privacy-consistency sweep):
  // every surface listed in facts.privacy_fragment_required_in must
  // carry its storage fragment in the named registry field, so the
  // storage half can never again be edited out of a hero snippet
  // while the secrecy half stays. The registry is the source; this
  // loop enforces every entry, not just draw-names-online.
  for (const [slot, fragment] of Object.entries(REG.facts.privacy_fragment_required_in)) {
    const dot = slot.lastIndexOf(".");
    const surf = REG.surfaces[slot.slice(0, dot)];
    const field = slot.slice(dot + 1);
    check(`claims privacy fragment in ${slot}`,
      !!surf && typeof surf[field] === "string" && surf[field].includes(fragment));
  }
  // Free prominence + sample bridge (Nov 21, 2026, friend-visit fix,
  // refined same day on Billy's screenshot verdict "still not
  // immediately clear it's free"): the strip first led with Free in
  // ink-weight type, but four bold checks still read as fine print —
  // so the free claim moved INTO the primary start button ("Start
  // your free draw") and OUT of the strip, leaving Free exactly once
  // in the hero region, in its loudest element. Each sample card
  // carries a berry bridge to the visitor's own (empty) form at its
  // completed state.
  for (const [name, exp] of Object.entries(REG.surfaces)) {
    check(`claims ${name} strip carries no free check (the button carries it)`,
      !exp.claim_strip.includes("✓ Free") && !exp.claim_strip.includes("✓ Gratis") && !exp.claim_strip.includes("✓ Grátis") &&
      (exp.claim_strip.startsWith("✓ No sign-up") || exp.claim_strip.startsWith("✓ Sin registro") || exp.claim_strip.startsWith("✓ Sem cadastro")),
      exp.claim_strip);
  }
  const readSite = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  for (const f of ["index.html", "secret-santa-generator.html", "draw-names-online.html", "amigo-secreto.html", "amigo-secreto-online.html", "share.html"]) {
    check(`claim strip set in ink-weight type in ${f}`,
      readSite(f).includes(".claimstrip{font-size:16px;color:var(--ink);font-weight:700;"));
  }
  const idxHtmlSrc = readSite("index.html");
  check("hero start buttons carry the free claim in all three languages",
    idxHtmlSrc.includes('id="startBtn">Start your free draw</a>') &&
    readSite("secret-santa-generator.html").includes('<a class="cta" href="#tool">Start your free draw</a>') &&
    readSite("draw-names-online.html").includes('<a class="cta" href="#tool">Start your free draw</a>') &&
    readSite("amigo-secreto.html").includes('<a class="cta" href="#tool">Comienza tu sorteo gratis</a>') &&
    readSite("amigo-secreto-online.html").includes('<a class="cta" href="#tool">Comece seu sorteio grátis</a>'));
  /* Nov 21, 2026 (evening, Billy's landscape-screenshot call): the
     sample-card bridge is REMOVED again. The hero's "Start your free
     draw" is the one main start action; the homepage sample card holds
     exactly two CTA buttons — Run it again + Start from the sample.
     (Nov 23, 2026, SPEC-SS-SAMPLELINKS-01: the "Open Maya's sample
     link" toggle is GONE — every sample row now carries its own
     tappable link into a per-person peek; section 26 guards it. The
     auto-playing sample cards (draw-names + both landers) carry no
     start button again, and their pre-bridge plain end links are NOT
     restored. */
  check("homepage sample card: bridge gone, exactly the two CTA buttons remain",
    !idxHtmlSrc.includes("sampleBridge") && !idxHtmlSrc.includes("samplebridge") &&
    idxHtmlSrc.includes('<button class="samplego" id="sampleRun" type="button">Run it again</button>') &&
    idxHtmlSrc.includes('<button class="sampledraft" id="sampleStart" type="button">Start from the sample</button>') &&
    !idxHtmlSrc.includes('id="sampleOpen"'));
  const dnoSrc = readSite("draw-names-online.html");
  check("draw-names sample card: bridge gone, plain end link not restored",
    !dnoSrc.includes("sampleBridge") && !dnoSrc.includes("samplebridge") &&
    !dnoSrc.includes('<p style="margin-top:10px"><a href="#tool">Start your own draw</a></p>'));
  const esPageSrc = readSite("amigo-secreto.html");
  check("ES lander sample card: bridge gone",
    !esPageSrc.includes("sampleBridge") && !esPageSrc.includes("samplebridge"));
  const ptPageSrc = readSite("amigo-secreto-online.html");
  check("PT lander sample card: bridge gone",
    !ptPageSrc.includes("sampleBridge") && !ptPageSrc.includes("samplebridge"));
  check("no page keeps the bridge focus handler",
    ["index.html", "draw-names-online.html", "amigo-secreto.html", "amigo-secreto-online.html"]
      .every((f) => !readSite(f).includes('closest("a.samplebridge")')));
  const esPackRaw = readSite("i18n-es.js");
  const ptPackRaw = readSite("i18n-pt.js");
  check("ES pack strips drop the free check, the button carries it, no bridge rules",
    esPackRaw.includes("✓ Sin registro · ✓ Sin correos") && !esPackRaw.includes("✓ Gratis ·") &&
    esPackRaw.includes("Comienza tu sorteo gratis") && !esPackRaw.includes("#sampleBridge"));
  check("PT pack strips drop the free check, the button carries it, no bridge rules",
    ptPackRaw.includes("✓ Sem cadastro · ✓ Sem e-mails") && !ptPackRaw.includes("✓ Grátis ·") &&
    ptPackRaw.includes("Comece seu sorteio grátis") && !ptPackRaw.includes("#sampleBridge"));

  /* Nov 21, 2026 (late, Billy's duplication read on his own
     screenshot): the sample card said "sample draw" twice in half an
     inch — the gold pill ("Sample draw, not a real one") stacked
     directly on the "Try a sample draw" heading. One fact, one
     place: the heading carries it; the pill is GONE from every
     sample card and from both packs (element, badge string, DOM
     binding, chip CSS), and the packs moved to rk51/rk52 in the
     same commit. */
  check("pill cut: no samplechip anywhere in the five sample-card pages",
    ["index.html", "draw-names-online.html", "secret-santa-generator.html", "amigo-secreto.html", "amigo-secreto-online.html"]
      .every((f) => !readSite(f).includes("samplechip")));
  check("pill cut: the pill text is gone in all three languages",
    !idxHtmlSrc.includes("Sample draw, not a real one") && !dnoSrc.includes("Sample draw, not a real one") &&
    !esPageSrc.includes("Sorteo de muestra, no es uno real") && !ptPageSrc.includes("Sorteio de exemplo, não é um de verdade"));
  check("pill cut: packs carry no badge string or chip binding",
    !esPackRaw.includes("sample.badge") && !ptPackRaw.includes("sample.badge") &&
    !esPackRaw.includes(".samplechip") && !ptPackRaw.includes(".samplechip"));
  check("pill cut: the heading still carries the fact on the homepage card",
    idxHtmlSrc.includes("<h2>Try a sample draw</h2>") &&
    esPackRaw.includes("Prueba un sorteo de muestra") && ptPackRaw.includes("Experimente um sorteio de exemplo"));

  /* Items 1-3 (Nov 21, 2026, Billy's added scope): the restored
     organizer name field + own-card treatment, the reveal handback
     moved under the match, and the group/private telemetry split.
     Nov 25, 2026 (SPEC-SS-THATSME-01): the field itself was
     replaced by the roster row's "That's me" mark on Billy's
     dogfood call — the item-1 guards below now pin the mark; the
     own-card treatment guards are unchanged, because the mark
     feeds the same payload.o / rec.o they read. */
  const vdSrcFB = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCssFB = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  const appSrcFB = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("thats-me: the organizer name field is gone from the variant module in all three languages",
    !vdSrcFB.includes("orgInput") && !vdSrcFB.includes('"vd-org-"') &&
    !vdSrcFB.includes("orgLabel") && !vdSrcFB.includes("prefillOrganizerName") &&
    vdSrcFB.includes("meBtn: \"That's me\"") &&
    vdSrcFB.includes('meBtn: "Soy yo"') &&
    vdSrcFB.includes('meBtn: "Sou eu"'));
  check("thats-me: the marked row's name rides the token and the record; the draft round-trips the mark",
    vdSrcFB.includes("var orgName = meMarkedName();") &&
    vdSrcFB.includes("if (orgName) payload.o = orgName;") &&
    vdSrcFB.includes("if (orgName) rec.o = orgName;") &&
    vdSrcFB.includes("me: meMarkedName()") &&
    vdSrcFB.includes('me: d.me || ""'));
  check("thats-me: one mark at a time — tap moves it, tapping the marked row clears it",
    vdSrcFB.includes("var meRowId = null;") &&
    vdSrcFB.includes("meRowId = (meRowId === row.dataset.rowId) ? null : row.dataset.rowId;") &&
    vdSrcFB.includes('btn.setAttribute("aria-pressed", on ? "true" : "false")') &&
    vdCssFB.includes('.vd-me[aria-pressed="true"]{'));
  check("thats-me: the keep-apart picker is built from roster rows only — no second source can add a person",
    vdSrcFB.includes("o.value = rows[i].dataset.rowId;") &&
    !vdSrcFB.slice(vdSrcFB.indexOf("function refreshPairSelects()"),
      vdSrcFB.indexOf("function renderPairChips()")).includes("meRowId"));
  check("thats-me: the duplicate flag warns in all three languages and is styled as a warning",
    vdSrcFB.includes('dupeFlag: function (n) { return "Two people are named " + n') &&
    vdSrcFB.includes('dupeFlag: function (n) { return "Dos personas se llaman " + n') &&
    vdSrcFB.includes('dupeFlag: function (n) { return "Duas pessoas se chamam " + n') &&
    vdSrcFB.includes("function refreshDupes()") &&
    vdCssFB.includes(".vd-dupeflag{") && vdCssFB.includes(".vd-person.vd-dupe .vd-name{"));
  check("item 1: the variant kit marks the own card and never opens the walk on it",
    vdSrcFB.includes("function ownNameFor(rec)") &&
    vdSrcFB.includes("vd-yours") && vdSrcFB.includes("S.yoursMark") &&
    vdSrcFB.includes('if (!nextFound && ownRow) ownRow.classList.add("vd-next");') &&
    vdCssFB.includes(".vd-yours{"));
  check("item 1: the app.js kit carries the same own-card treatment and mark",
    appSrcFB.includes("function kitOwnName(rec)") &&
    appSrcFB.includes('T("share.yours") || "This is yours"') &&
    appSrcFB.includes('if (!nextFound && ownCard) ownCard.classList.add("nextcard");') &&
    idxHtmlSrc.includes(".yoursmark{"));
  check("item 1: the packs translate the yours mark",
    esPackRaw.includes('"share.yours": "Este es tu enlace"') &&
    ptPackRaw.includes('"share.yours": "Este é o seu link"'));
  /* Draft migration (SPEC-SS-THATSME-01): a stored draft's mark
     (d.me), or a pre-ship draft's retired field value (d.org),
     lands as the row mark only on an exactly-one trimmed,
     case-insensitive roster match — the rule ownNameFor resolves
     by. The behavior matrix (match / no match / several matches /
     no mark at all) is walked in qa/thats-me-test.cjs; these
     guards pin the wiring. */
  check("thats-me migration: the mark lands only on an exactly-one match",
    vdSrcFB.includes("if (found.length === 1) { meRowId = found[0]; paintMe(); }") &&
    vdSrcFB.includes('rows[i].querySelector(".vd-name").value.trim().toLowerCase() === key') &&
    vdSrcFB.includes("String(rec.links[j].for).trim().toLowerCase() === raw"));
  check("thats-me migration: both draft shapes are read, the retired field never comes back",
    vdSrcFB.includes('typeof d.me === "string" && d.me') &&
    vdSrcFB.includes('typeof d.org === "string" ? d.org : ""') &&
    vdSrcFB.includes("if (wantMe) { markRowByName(wantMe); saveDraft(); }"));
  check("thats-me: a landing roster clears the old mark before it fills",
    vdSrcFB.includes("meRowId = null;\n      var clean = [];") &&
    vdSrcFB.includes("paintMe();\n      applied = clean.length;"));
  /* SPEC-SS-OWNCARD-01 + SPEC-SS-ONEMSG-01 (Nov 25, 2026): the
     organizer's own kit card gets first-person reveal actions
     (See my match / Copy my link); every other card carries ONE
     button whose payload is always the full message; the shared
     counter excludes the own card in both kits. The behavior is
     walked in qa/own-card-test.cjs; these guards pin the wiring. */
  check("own-card: the variant kit's own card offers See my match / Copy my link in all three languages",
    vdSrcFB.includes('seeMyMatch: "See my match"') && vdSrcFB.includes('seeMyMatch: "Ver mi asignación"') &&
    vdSrcFB.includes('seeMyMatch: "Ver minha combinação"') &&
    vdSrcFB.includes('copyMyLink: "Copy my link"') && vdSrcFB.includes('copyMyLink: "Copiar mi enlace"') &&
    vdSrcFB.includes('copyMyLink: "Copiar meu link"') &&
    vdSrcFB.includes('el("a", "vd-sharebtn vd-seematch", S.seeMyMatch)'));
  check("one-message: the variant kit's other cards carry one full-message button — no bare-link share, no WhatsApp card button",
    vdSrcFB.includes("S.shareMsgFor(link.for)") &&
    vdSrcFB.includes('shareMsgFor: function (n) { return "Share " + n') &&
    vdSrcFB.includes('shareMsgFor: function (n) { return "Compartir el mensaje de " + n; }') &&
    vdSrcFB.includes('shareMsgFor: function (n) { return "Compartilhar a mensagem de " + n; }') &&
    !vdSrcFB.includes("wa.href = waHref(msg)") &&
    !vdSrcFB.includes("S.shareFor(link.for)"));
  check("own-card: the variant kit's shared count excludes the organizer (denominator and completion)",
    vdSrcFB.includes("function othersTotal(rec)") && vdSrcFB.includes("function handedOthers(rec)") &&
    vdSrcFB.includes("var sent = handedOthers(rec);") &&
    vdSrcFB.includes("handedOthers(rec).length === othersTotal(rec)"));
  check("own-card: the app.js kits build every card's actions through kitActions; kitRow has no callers left",
    appSrcFB.includes("function kitActions(row, name, msg, url, isOwn)") &&
    appSrcFB.includes('T("share.see_my_match") || "See my match"') &&
    appSrcFB.includes('T("share.copy_my_link") || "Copy my link"') &&
    !appSrcFB.includes("kitRow(row, msg, link.for)") && !appSrcFB.includes("kitRow(row, msg, t.giver)"));
  check("own-card: the app.js progress strip and completion mark exclude the organizer's own name",
    appSrcFB.includes("var others = own ? rec.names.filter(function (n) { return n !== own; }) : rec.names.slice();") &&
    appSrcFB.includes("function sharedOthers()") &&
    appSrcFB.includes("var done = !isOwn && sent.indexOf(name) !== -1;"));
  check("own-card: the packs carry the new app.js kit strings in ES and PT",
    esPackRaw.includes('"share.share_msg_for": "Compartir el mensaje de {name}"') &&
    ptPackRaw.includes('"share.share_msg_for": "Compartilhar a mensagem de {name}"') &&
    esPackRaw.includes('"share.see_my_match": "Ver mi asignación"') &&
    ptPackRaw.includes('"share.see_my_match": "Ver minha combinação"') &&
    esPackRaw.includes('"share.copy_my_link": "Copiar mi enlace"') &&
    ptPackRaw.includes('"share.copy_my_link": "Copiar meu link"'));
  check("item 2: the handback card sits after the gift ideas (Nov 23, 2026 reorder)",
    idxHtmlSrc.indexOf('id="ownDrawAfterGifts"') > idxHtmlSrc.indexOf('id="gotName"') &&
    idxHtmlSrc.indexOf('id="ownDrawAfterGifts"') > idxHtmlSrc.indexOf('id="giftLabel"') &&
    idxHtmlSrc.indexOf('id="ownDrawAfterGifts"') > idxHtmlSrc.indexOf('id="allPicks"') &&
    (idxHtmlSrc.match(/id="ownDrawAfterGifts"/g) || []).length === 1);
  check("item 2: the handback line and caption carry the new wording in all three languages",
    appSrcFB.includes('|| "Everyone gets their own private match.";') &&
    appSrcFB.includes('|| "Free · about 2 minutes";') &&
    esPackRaw.includes('"handback.after_caption": "Gratis · unos 2 minutos"') &&
    ptPackRaw.includes('"handback.after_caption": "Grátis · uns 2 minutos"') &&
    esPackRaw.includes('"handback.after_line": "Cada persona recibe su propia asignación en privado."') &&
    ptPackRaw.includes('"handback.after_line": "Cada pessoa recebe sua combinación em privado."'.replace("combinación", "combinação")));
  check("item 3: the two link types scrub to different landing markers",
    appSrcFB.includes('history.replaceState(null, "", "/?via=share");') &&
    appSrcFB.includes('history.replaceState(null, "", "/?via=group");') &&
    appSrcFB.includes('location.search === "?via=group"') &&
    appSrcFB.includes('viaQ === "group"'));
  check("item 3: link_type rides the group page, private arrival and reveal events",
    appSrcFB.includes('link_type: "group", people_bucket') &&
    appSrcFB.includes('via: "short-link", link_type: "private"') &&
    appSrcFB.includes('link_type: revealLinkSource === "group-link" ? "group" : "private"'));
  check("item 3: a group landing's first touch is stamped via group",
    idxHtmlSrc.includes('if(p==="/e/"&&!via)via="group";'));
  check("hero paragraph cut (Nov 21, 2026, evening): the paragraph is gone from every entry hero, the strip keeps the organizer check",
    !idxHtmlSrc.includes("Type the names, and each person gets a private link") &&
    !idxHtmlSrc.includes("You can be in the draw too") &&
    idxHtmlSrc.includes("✓ Organizer can join without seeing the matches") &&
    !readSite("secret-santa-generator.html").includes("Type the names, and each person gets a private link") &&
    !readSite("draw-names-online.html").includes("Type the names, and each person gets a private link") &&
    !readSite("amigo-secreto.html").includes("Escribe los nombres y cada persona recibe un enlace privado") &&
    !readSite("amigo-secreto-online.html").includes("Digite os nomes e cada pessoa recebe um link privado") &&
    !esPackRaw.includes('"home.subline"') && !ptPackRaw.includes('"home.subline"') &&
    !esPackRaw.includes('".hero .sub"') && !ptPackRaw.includes('".hero .sub"'));
  /* Phone landscape (Nov 21, 2026, added scope 2): the landscape
     treatment exists on every touched surface and lives entirely
     inside the one phone-landscape query, so portrait cannot move. */
  const LANDQ = "@media (orientation:landscape) and (max-height:500px) and (max-width:1023px)";
  check("landscape: homepage widens, grids hero+sample and the reveal",
    idxHtmlSrc.includes(LANDQ) && idxHtmlSrc.includes("#revealCard{display:grid") &&
    idxHtmlSrc.includes("#organizer[hidden]{display:none}") && idxHtmlSrc.includes("#revealCard[hidden]{display:none}") &&
    idxHtmlSrc.includes("#organizer>section.samplecard{grid-column:2;grid-row:1"));
  check("landscape: query pages widen and split hero from sample/form",
    readSite("secret-santa-generator.html").includes(LANDQ) &&
    readSite("draw-names-online.html").includes(LANDQ) &&
    readSite("amigo-secreto.html").includes(LANDQ) &&
    readSite("amigo-secreto-online.html").includes(LANDQ));
  check("landscape: form rows, kit cards and the helper bubble adapt",
    vdCssFB.includes(LANDQ) && vdCssFB.includes(".vd-people{display:grid") && vdCssFB.includes(".vd-links{display:grid") &&
    readSite("helper.css").includes(LANDQ) && readSite("helper.css").includes(".shp-bubble{max-width:180px"));
  // Secrecy guardrail (Billy, Nov 20, 2026): unscoped secrecy claims are
  // change-controlled by census. Every file that loads the shared draw
  // module must be inside the guardrail scope, and every in-scope file's
  // pattern counts must equal the registry census exactly — a new
  // unscoped claim (or an unrecorded removal) fails here.
  const SG = REG.secrecy_guardrail;
  check("secrecy guardrail present in registry", !!SG && Array.isArray(SG.patterns) && !!SG.census);
  if (SG) {
    const sgPats = SG.patterns.map((p) => new RegExp(p, "gi"));
    const siteDir = new URL("../site/", import.meta.url);
    const drawModulePages = fs.readdirSync(siteDir)
      .filter((f) => f.endsWith(".html"))
      .filter((f) => fs.readFileSync(new URL(f, siteDir), "utf8").includes("variant-draw"))
      .map((f) => "site/" + f)
      .sort();
    check("secrecy guardrail scope covers every draw-module page",
      drawModulePages.every((f) => SG.scope_files.includes(f)),
      drawModulePages.filter((f) => !SG.scope_files.includes(f)));
    for (const file of SG.scope_files) {
      const text = fs.readFileSync(new URL("../" + file, import.meta.url), "utf8");
      const expected = SG.census[file] || {};
      const actual = {};
      SG.patterns.forEach((p, i) => {
        const n = (text.match(sgPats[i]) || []).length;
        if (n) actual[p] = n;
      });
      check(`secrecy census ${file.replace("site/", "")}`,
        JSON.stringify(actual) === JSON.stringify(expected),
        `actual ${JSON.stringify(actual)} vs census ${JSON.stringify(expected)}`);
    }
  }
}

// Printable slips (SPEC-SS-SLIPS-01, Nov 20, 2026): the shared
// renderer exists, the manage reprint sits behind its own
// declaration gate, the packs carry every key, no slips string
// uses an em dash, the print rules are in the stylesheet, every
// draw page loads the module, and the Privacy page states the
// print truth in all three languages. Nov 23, 2026 (Billy's
// order): the slips card and the Start over button are REMOVED
// from the post-draw handoff — the guards below now assert
// their absence on both handoff kits, so they cannot silently
// return; the manage-page gated reprint is the only slips
// surface left.
{
  const loadPackS = (file) => {
    const w = {};
    new Function("window", fs.readFileSync(new URL(file, import.meta.url), "utf8"))(w);
    return w;
  };
  const ES = loadPackS("../site/i18n-es.js");
  const PT = loadPackS("../site/i18n-pt.js");
  const slipsSrc = fs.readFileSync(new URL("../site/slips.js", import.meta.url), "utf8");
  const vdSrc = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const appSrcS = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const vdCss = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  const privSrc = fs.readFileSync(new URL("../site/privacy.html", import.meta.url), "utf8");
  check("slips.js exposes SS_SLIPS.open", slipsSrc.includes("window.SS_SLIPS") && slipsSrc.includes("open: open"));
  check("slips.js fires the preview and print events",
    slipsSrc.includes("slips_opened_preview") && slipsSrc.includes("slips_print_invoked"));
  check("slips.js never puts names through innerHTML", !slipsSrc.includes("innerHTML"));
  check("variant handoff has NO slips card (removed Nov 23, 2026)",
    !vdSrc.includes("vd-slips") && !vdSrc.includes("SS_SLIPS.open"));
  check("variant handoff has NO Start over button (removed Nov 23, 2026)",
    !vdSrc.includes("vd-again"));
  check("variant string tables carry slips strings in all three languages",
    (vdSrc.match(/slipsBtn:/g) || []).length === 3 &&
    (vdSrc.match(/slipsWarn:/g) || []).length === 3 &&
    (vdSrc.match(/slipsKeep:/g) || []).length === 3);
  check("app handoff kit has NO results slips card (removed Nov 23, 2026)",
    !appSrcS.includes("slipsCardEl") && !appSrcS.includes("slipsPeopleFromRec"));
  check("app manage wires the gated slips reprint",
    appSrcS.includes("showSlipsGate") && appSrcS.includes("slips_gate_declared") &&
    appSrcS.includes("/pairings"));
  const usedKeys = [...new Set([...appSrcS.matchAll(/T\("(slips\.[a-z_]+)"\)|TF\("(slips\.[a-z_]+)"/g)].map(m => m[1] || m[2]))];
  check("app.js asks the packs for slips keys", usedKeys.length >= 15, usedKeys.length);
  check("ES pack holds every slips key app.js uses", usedKeys.every(k => k in ES.SS_ES),
    usedKeys.filter(k => !(k in ES.SS_ES)));
  check("PT pack holds every slips key app.js uses", usedKeys.every(k => k in PT.SS_PT),
    usedKeys.filter(k => !(k in PT.SS_PT)));
  const slipsStrings = [
    ...Object.entries(ES.SS_ES).filter(([k]) => k.startsWith("slips.")).map(([, v]) => v),
    ...Object.entries(PT.SS_PT).filter(([k]) => k.startsWith("slips.")).map(([, v]) => v),
    ...[...vdSrc.matchAll(/slips\w+: ((?:"[^"]*")|(?:function))/g)].map(m => m[1])
  ];
  check("no slips string uses an em dash", slipsStrings.every(s => !s.includes("\u2014")));
  check("print rules scope the sheet to the open state",
    vdCss.includes("@media print") && vdCss.includes("body.ss-slips-open") &&
    vdCss.includes("break-inside:avoid") && vdCss.includes("rotate(180deg)"));
  const drawPages = ["index.html", "secret-santa-generator.html", "draw-names-online.html",
    "amigo-secreto.html", "amigo-secreto-online.html", "amigo-invisible.html",
    "amigo-secreto-sin-correo.html", "gift-exchange-name-draw.html",
    "kris-kringle-generator.html", "secret-santa-for-remote-teams.html",
    "secret-santa-generator-for-classroom.html", "secret-santa-generator-no-sign-up.html",
    "secret-santa-generator-with-exclusions.html", "secret-santa-generator-without-email.html",
    "secret-santa-name-picker.html", "secret-snowflake-generator.html",
    "virtual-secret-santa.html"];
  check("every draw page loads slips.js",
    drawPages.every(p => fs.readFileSync(new URL("../site/" + p, import.meta.url), "utf8")
      .includes('<script src="/slips.js?v=sl1"></script>')));
  check("privacy states the print truth in EN, ES and PT",
    privSrc.includes("folded paper slips") &&
    privSrc.includes("papeletas de papel dobladas") &&
    privSrc.includes("bilhetes de papel dobrados"));
}

// 18. Recipient interests (SPEC-SS-INTERESTS-01, Nov 21, 2026):
//     pickGifts takes the match's tapped interests as an array
//     (any match earns the single-interest +3), and the reveal /
//     manage wiring carries the feature's strings. The privacy
//     rules themselves (giver-only values, organizer boolean)
//     are asserted against the Worker in the lane's API tests.
{
  for (const band of ["u25", "m2550", "m50100", "m100"]) {
    const asStr = CORE.pickGifts(BANK, band, "cooking", CORE.rng(5), {});
    const asArr = CORE.pickGifts(BANK, band, ["cooking"], CORE.rng(5), {});
    check(`interests: [cooking] deals exactly like "cooking" in ${band}`,
      JSON.stringify(asArr.map(p => p.id)) === JSON.stringify(asStr.map(p => p.id)));
    const blank = CORE.pickGifts(BANK, band, "", CORE.rng(5), {});
    const empty = CORE.pickGifts(BANK, band, [], CORE.rng(5), {});
    check(`interests: [] deals exactly like the blank hint in ${band}`,
      JSON.stringify(empty.map(p => p.id)) === JSON.stringify(blank.map(p => p.id)));
    const multi = CORE.pickGifts(BANK, band, ["cooking", "books"], CORE.rng(5), {});
    check(`interests: multi-interest deal returns in-band picks in ${band}`,
      multi.length >= 1 && multi.every(p => p.budget === band && p.category !== "Kid" && !p.retired));
    const anyMatch = BANK.some(i => i.budget === band && i.category !== "Kid" && !i.retired &&
      (i.interests.includes("cooking") || i.interests.includes("books")));
    if (anyMatch) {
      check(`interests: multi-interest top pick matches one of them in ${band}`,
        multi[0].interests.includes("cooking") || multi[0].interests.includes("books"),
        multi[0] && multi[0].name);
    }
  }
  const appSrc2 = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("interests: app.js writes through the own-code endpoint",
    appSrc2.includes("/interests") && appSrc2.includes("recipient_interests_saved"));
  check("interests: app.js fires the giver-shown event",
    appSrc2.includes("match_interests_shown"));
  check("interests: app.js renders the no-topics empty state in the match slot",
    appSrc2.includes('"reveal.match_none"') && appSrc2.includes('"mi" in extra'));
  check("interests: app.js carries the truthful disclosure fallback",
    appSrc2.includes("The organizer can see that you added something, never what."));
  check("interests: app.js nudge fallback invites interests",
    appSrc2.includes("add what you're into so your Santa gets gift ideas for you"));
  check("interests: app.js reads the organizer boolean endpoint",
    appSrc2.includes("/interests-status") && appSrc2.includes("manage_view.interests_added_chip"));
  check("interests: re-deal maps the payload's band label to the band code",
    appSrc2.includes("BANDS[bi].label === payload.b"));
  const idxSrc3 = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  check("interests: index carries the entry block and the match line",
    idxSrc3.includes('id="interestBlock"') && idxSrc3.includes('id="interestChips"') &&
    idxSrc3.includes('id="matchInterestsLine"'));
  check("interests: index loads core.js at v2118", idxSrc3.includes("core.js?v=2118"));
  const helperSrc2 = fs.readFileSync(new URL("../site/helper.js", import.meta.url), "utf8");
  check("interests: helper PACK_PIN matches the bumped packs",
    helperSrc2.includes('PACK_PIN = { es: "rk58", pt: "rk59" }'));
  const esSrc = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptSrc = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  for (const [nm, src] of [["ES", esSrc], ["PT", ptSrc]]) {
    check(`interests: ${nm} pack carries the reveal strings`,
      src.includes('"reveal.interests_heading"') && src.includes('"reveal.interests_line"') &&
      src.includes('"reveal.match_into"') && src.includes('"reveal.match_surprise"') &&
      src.includes('"reveal.match_none"') &&
      src.includes('"reveal.interests_save_failed"'));
    check(`interests: ${nm} pack carries the organizer chip`,
      src.includes('"manage_view.interests_added_chip"'));
  }
  check("interests: ES nudge invites interests",
    esSrc.includes("agrega lo que te gusta, para que tu amigo secreto tenga ideas de regalo para ti"));
  check("interests: PT nudge invites interests",
    ptSrc.includes("adicione do que você gosta, para o seu amigo secreto ter ideias de presente para você"));
  const privSrc2 = fs.readFileSync(new URL("../site/privacy.html", import.meta.url), "utf8");
  check("interests: privacy states the storage truth in EN, ES and PT",
    privSrc2.includes("only the person who drew you can see what you picked") &&
    privSrc2.includes("solo la persona que te sorteó puede ver lo que elegiste") &&
    privSrc2.includes("só a pessoa que tirou você pode ver o que você escolheu"));
  const claims2 = JSON.parse(fs.readFileSync(new URL("../site/claims.json", import.meta.url), "utf8"));
  check("interests: claims.json records the settled behavior",
    typeof claims2.facts.recipient_interests === "string" &&
    claims2.facts.recipient_interests.includes("never what"));

  // ---- Nov 21, 2026: full-flow sim fixes (Opportunities 1-10) ----
  const appSrcF = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const idxSrcF = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const vdSrc = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const genSrc = fs.readFileSync(new URL("../site/secret-santa-generator.html", import.meta.url), "utf8");
  const dnoSrc = fs.readFileSync(new URL("../site/draw-names-online.html", import.meta.url), "utf8");
  const helperCssSrc = fs.readFileSync(new URL("../site/helper.css", import.meta.url), "utf8");
  check("simfix 1 (as rewritten by SPEC-SS-INVITE-01): named-group per-person text names the group in app.js (both builders)",
    (appSrcF.match(/Secret Santa is on, budget/g) || []).length >= 2);
  check("simfix 1 (as rewritten by SPEC-SS-INVITE-01): variant personMsg names the group in EN, ES and PT",
    vdSrc.includes("You're in — \" + g + \" Secret Santa is on, budget") &&
    vdSrc.includes("amigo secreto de \" + g + \" ya está en marcha") &&
    vdSrc.includes("amigo secreto de \" + g + \" já está valendo"));
  check("simfix 1 (as rewritten by SPEC-SS-INVITE-01): packs name the group in the invite and the announcement",
    esSrc.includes("amigo secreto de {group} ya está en marcha") &&
    ptSrc.includes("amigo secreto de {group} já está valendo") &&
    esSrc.includes("¡El amigo secreto ya está en marcha!") &&
    ptSrc.includes("O amigo secreto já está valendo!") &&
    appSrcF.includes("Secret Santa is on! The names are drawn, budget"));
  check("simfix 2 (as amended by the evening paragraph cut): the generator's hero no longer carries the time claim at all",
    (genSrc.match(/About 2 minutes\./g) || []).length === 0);
  check("simfix 2: draw-names screen one says the time claim exactly once (the H1)",
    (dnoSrc.match(/about 2 minutes/g) || []).length === 1 &&
    dnoSrc.includes("<h1>Draw names online in about 2 minutes.</h1>") &&
    !dnoSrc.includes("not even you. About 2 minutes."));
  check("simfix 3 (superseded Nov 28, 2026): index carries no carousel controls; save stands alone",
    !idxSrcF.includes('id="prevPick"') && !idxSrcF.includes('id="anotherPick"') &&
    idxSrcF.includes('id="saveCard"'));
  check("simfix 3 (superseded): app.js no longer wires previous or next",
    !appSrcF.includes('el("prevPick")') && !appSrcF.includes('el("anotherPick")'));
  check("simfix 3: packs keep the retired previous/next labels, now unread",
    esSrc.includes('"#prevPick"') && ptSrc.includes('"#prevPick"'));
  check("simfix 4: the after-gifts handback uses the one name in EN, ES and PT",
    idxSrcF.includes('id="ownDrawAfter" href="/?via=own#tool">Start your own draw</a>') &&
    appSrcF.includes('T("handback.after_cta") || "Start your own draw"') &&
    esSrc.includes('"handback.after_cta": "Haz tu propio sorteo"') &&
    ptSrc.includes('"handback.after_cta": "Faça seu próprio sorteio"'));
  check("simfix 5 (superseded Nov 26, 2026): a plain tap on the envelope unwraps — the tap IS the gesture; a second tap skips the unseal",
    appSrcF.includes("wireEnvelope") && appSrcF.includes('btn.addEventListener("click"') &&
    appSrcF.includes("if (unsealing) { finish(); return; }") && !appSrcF.includes("TAP_MS"));
  check("simfix 6: copy controls name the message they copy, in app.js, variant and both packs",
    appSrcF.includes('"Copy " + name + "\\u2019s message"') &&
    vdSrc.includes('Copy " + n + "\\u2019s message"') &&
    vdSrc.includes("Copiar el mensaje de ") && vdSrc.includes("Copiar a mensagem de ") &&
    esSrc.includes('"share.copy_link_for": "Copiar el mensaje de {name}"') &&
    ptSrc.includes('"share.copy_link_for": "Copiar a mensagem de {name}"') &&
    esSrc.includes('"share.confirm_copied_msg"') && ptSrc.includes('"share.confirm_copied_msg"'));
  check("simfix 6: the manage page still copies a bare link under its link label",
    appSrcF.includes('TF("manage_view.copy_link_for", { name: person.n })'));
  check("simfix 7: nudge feedback names the nudge in app.js and both packs (2 surfaces since Nov 30, 2026: completion kit, manage rows — the Still waiting duplicate was removed)",
    (appSrcF.match(/share\.confirm_nudge_copied/g) || []).length === 2 &&
    esSrc.includes('"share.confirm_nudge_copied": "Recordatorio de {name} copiado') &&
    ptSrc.includes('"share.confirm_nudge_copied": "Lembrete de {name} copiado'));
  check("simfix 9: helper bubble yields to the blocks it covered; interests block yields the button",
    helperSrc2.includes("BUBBLE_YIELD_SEL") && helperSrc2.includes(".vd-link") &&
    helperSrc2.includes("#interestBlock") && helperSrc2.includes("bubbleBlockedBy") &&
    helperCssSrc.includes("scroll-padding-bottom:104px"));
  check("simfix 10: fallback disclosure exists in all three variant string tables and renders off the mint state",
    vdSrc.includes('fallbackNote: "These are long links: they work, but this draw has no manage page and no opened tracking."') &&
    vdSrc.includes("fallbackNote: \"Estos son enlaces largos") &&
    vdSrc.includes("fallbackNote: \"Estes são links longos") &&
    vdSrc.includes("rec.mintSettled && !rec.sl") && vdSrc.includes("S.fallbackNote"));
}

// ---- Nov 21, 2026 (evening): the sample gift mirrors the real unwrap ----
// Billy, from his screenshot of the opened sample peek: "Should this
// be hold?" — yes: the preview rehearses the real reveal, so its gift
// carries the real button's label, hold bar and tap fallback, wired
// with the same constants as app.js wireUnwrap. No "not a real link"
// disclaimer was added (his call, same message).
// Nov 23, 2026 (delight pass): the tap fallback is REMOVED on both
// surfaces at Billy's direction — the box itself (900 ms hold,
// sub-300 ms press, Space/Enter from the keyboard) is the only
// path, so the preview still mirrors the real link exactly.
// Nov 26, 2026 (sealed-envelope ship): the REAL reveal supersedes
// the hold — the cover's gift box is a sealed envelope and the
// gesture is a tap (Billy: "I love the envelopes!"), matching what
// the ES/PT packs always said. The accounting contract is pinned
// below: peek_revealed (reveal_opened) and the progress "r" post
// fire at the tap, inside firePeekAccounting, never chained to
// the animation. The SAMPLE kept its hold box and wiring for one
// more day; the Nov 28, 2026 sample port (follow-up #1 of the
// ship) retired it — the sample cover now wears the same envelope
// and the same tap choreography on all three sample pages, so
// the mirror is exact again and the sample assertions below pin
// the envelope. The sample's tap stays purely local: no
// accounting fires there, ever — it is a rehearsal, not a reveal.
{
  const idxSrcH = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const esSrcH = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptSrcH = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const appSrcH = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const vdSrcH = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCssH = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  const llmsFullSrc = fs.readFileSync(new URL("../site/llms-full.txt", import.meta.url), "utf8");
  check("envelope: the reveal cover is the sealed envelope — tap pill, addressed face, sealed line; the hold label and bar are gone from the reveal",
    idxSrcH.includes('id="peekBtn"') && idxSrcH.includes('class="envbtn"') &&
    idxSrcH.includes('id="envFor"') && idxSrcH.includes('id="envSealedLine"') &&
    idxSrcH.includes('<span class="env-tap" id="envTap">Tap to open</span>') &&
    idxSrcH.includes(".env-lg{") && idxSrcH.includes(".envbtn{") &&
    !idxSrcH.includes('id="peekLabel"') && !idxSrcH.includes('id="holdFill"'));
  check("envelope: the opened accounting fires at the tap — firePeekAccounting holds the progress r post and runs before the animation timers; wireUnwrap is gone",
    appSrcH.includes("function firePeekAccounting()") &&
    appSrcH.slice(appSrcH.indexOf("function firePeekAccounting()"), appSrcH.indexOf("function firePeekAccounting()") + 300).includes('postProgress(trk, "r")') &&
    appSrcH.includes("function showPeekCard()") && appSrcH.includes("wireEnvelope") &&
    appSrcH.indexOf("firePeekAccounting();", appSrcH.indexOf("wireEnvelope")) > -1 &&
    appSrcH.indexOf("firePeekAccounting();", appSrcH.indexOf("wireEnvelope")) < appSrcH.indexOf("timers.push(setTimeout(finish, 700))") &&
    !appSrcH.includes("wireUnwrap") && !appSrcH.includes("HOLD_MS"));
  check("envelope: both kits render the envelope name block, sealed strings in all three variant tables, compact density for large draws",
    vdSrcH.includes("function kitEnvelope(name, own)") && vdSrcH.includes("S.sealedFor(name)") &&
    vdSrcH.includes('sealedFor: function (n) { return "Sealed — only " + n + " can open it"; }') &&
    vdSrcH.includes('sealedFor: function (n) { return "Sellado — solo " + n + " puede abrirlo"; }') &&
    vdSrcH.includes('sealedFor: function (n) { return "Selado — só " + n + " pode abrir"; }') &&
    vdSrcH.includes("vd-many") && vdCssH.includes(".env-sm{") && vdCssH.includes("vd-many") &&
    appSrcH.includes("function kitEnvelope(name, isOwn)") &&
    appSrcH.includes('T("share.sealed_yours") || "Sealed — only you can open it"') &&
    appSrcH.includes('TF("reveal.env_aria", { name: payload.you })'));
  check("envelope: the packs carry the sealed strings; the #peekLabel rewrites are gone",
    esSrcH.includes('"share.sealed_for": "Sellado — solo {name} puede abrirlo"') &&
    esSrcH.includes('"reveal.tap_to_open": "Toca para abrir"') && !esSrcH.includes('"#peekLabel"') &&
    ptSrcH.includes('"share.sealed_for": "Selado — só {name} pode abrir"') &&
    ptSrcH.includes('"reveal.tap_to_open": "Toque para abrir"') && !ptSrcH.includes('"#peekLabel"'));
  check("envelope (sample): the homepage sample cover is the sealed envelope — addressed face, sealed line, tap pill; the hold label, bar and gift box are gone",
    idxSrcH.includes('id="sampleUnwrap"') && idxSrcH.includes('class="envbtn"') &&
    idxSrcH.includes('<span class="env-for" id="sampleEnvFor">For Maya</span>') &&
    idxSrcH.includes('id="sampleEnvSealed"') && idxSrcH.includes('id="sampleEnvTap"') &&
    idxSrcH.includes("#sampleCover.cover-out") && idxSrcH.includes("#sampleCard.card-in") &&
    !idxSrcH.includes("sampleUnwrapLabel") && !idxSrcH.includes("sampleHoldFill") &&
    !idxSrcH.includes("unwrapbox") && !idxSrcH.includes("holdbar"));
  const dnoSrcH = fs.readFileSync(new URL("../site/draw-names-online.html", import.meta.url), "utf8");
  const genSrcH = fs.readFileSync(new URL("../site/secret-santa-generator.html", import.meta.url), "utf8");
  check("envelope (sample): the draw-names and generator samples wear the same envelope, CSS and wiring; no hold remnant on either",
    [dnoSrcH, genSrcH].every((s) => s.includes('id="sampleEnv"') && s.includes("wireSampleEnvelope") &&
      s.includes(".env-lg{") && s.includes("#sampleCard.card-in") &&
      !s.includes("sampleUnwrapLabel") && !s.includes("sampleHoldFill") && !s.includes("unwrapbox")));
  check("envelope: the llms dump shows the envelope on the reveal and on the sample; no hold line survives anywhere",
    !idxSrcH.includes("Tap to unwrap your match") && !llmsFullSrc.includes("Tap to unwrap your match") &&
    !llmsFullSrc.includes("Press and hold to unwrap your match") &&
    (llmsFullSrc.match(/Sealed — only you can open it/g) || []).length === 2 &&
    (llmsFullSrc.match(/Tap to open/g) || []).length === 2);
  check("envelope (sample): the sample wiring mirrors the reveal's tap session — unsealing class, 400 ms cover fade arming the card, 700 ms finish, re-seal reset; no hold constants survive",
    idxSrcH.includes("wireSampleEnvelope") && idxSrcH.includes("sampleEnvReset") &&
    idxSrcH.includes('env.classList.add("unsealing")') &&
    idxSrcH.includes('classList.add("cover-out")') &&
    idxSrcH.includes("timers.push(setTimeout(finish, 700))") &&
    !idxSrcH.includes("wireSampleUnwrap") && !idxSrcH.includes("HOLD_MS") && !idxSrcH.includes("TAP_MS"));
  check("envelope (sample): the ES pack rewrites the sample envelope's face; the hold label entry is gone",
    esSrcH.includes('"#sampleEnvFor"') && esSrcH.includes('"#sampleEnvSealed"') && esSrcH.includes('"#sampleEnvTap"') &&
    esSrcH.includes('"Sellado — solo tú puedes abrirlo"') &&
    !esSrcH.includes('"#sampleUnwrapLabel"') && !esSrcH.includes("Mantén presionado para abrir tu regalo"));
  check("envelope (sample): the PT pack rewrites the sample envelope's face; the hold label entry is gone",
    ptSrcH.includes('"#sampleEnvFor"') && ptSrcH.includes('"#sampleEnvSealed"') && ptSrcH.includes('"#sampleEnvTap"') &&
    ptSrcH.includes('"Selado — só você pode abrir"') &&
    !ptSrcH.includes('"#sampleUnwrapLabel"') && !ptSrcH.includes("Pressione e segure para abrir seu presente"));
}

// ---- Nov 26, 2026 (late): envelope dogfood fixes ----
// Billy dogfooded the live envelope the night it shipped: (1) "the
// transition animation isn't smooth to the page" — only the envelope
// faded, then the whole cover and the tall card swapped in one frame
// and the scripted focus scrolled the match name into view; (2) "no
// back button after a creator sees their match". The fixes: the
// whole cover fades as one piece (cover-out) while the card rises in
// (card-in), the swap preserves the scroll position and the focus
// never scrolls, and the card carries one back control whose mode
// follows the viewer — organizer: close back to the results tab;
// group claim: return to the name list; recipient: re-seal. The
// re-seal is presentation only: peekAccounted is never reset, so
// re-opening can never post a second progress "r".
{
  const idxSrcB = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const esSrcB = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptSrcB = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const appSrcB = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("envelope seam: the whole cover fades (cover-out) and the card rises in (card-in), reduced motion exempt",
    idxSrcB.includes("#revealCover.cover-out{opacity:0") && idxSrcB.includes("@keyframes revealCardIn") &&
    idxSrcB.includes("#revealCard.card-in{animation:revealCardIn") &&
    appSrcB.includes('classList.add("cover-out")') && appSrcB.includes("animateCardIn = true"));
  check("envelope seam: the swap preserves scroll — the match-name focus never scrolls and the position is restored",
    appSrcB.includes('el("gotName").focus({ preventScroll: true })') &&
    !appSrcB.includes('el("gotName").focus({ preventScroll: false })') &&
    appSrcB.includes('window.scrollTo({ top: swapScrollY, left: 0, behavior: "instant" })') &&
    idxSrcB.includes("body{overflow-anchor:none}"));
  check("envelope back: the card carries one back control, wired once, modes resolved in initReveal",
    idxSrcB.includes('id="revealBack"') && appSrcB.includes("function onRevealBack()") &&
    appSrcB.includes('revealBackMode = "draw"') && appSrcB.includes('revealBackMode = "group"') &&
    appSrcB.includes('revealBackMode = "seal"') && appSrcB.includes("revealBackWired"));
  check("envelope back: the organizer mode closes the reveal tab back to the results screen, home as fallback",
    appSrcB.includes("window.close();") && appSrcB.includes('location.href = "/"'));
  check("envelope back: the re-seal is presentation only — it resets the shown flag and never touches the accounting guard",
    appSrcB.includes("revealResealFn = function ()") &&
    appSrcB.slice(appSrcB.indexOf("revealResealFn = function ()"),
      appSrcB.indexOf("revealResealFn = function ()") + 1200).includes("peekShown = false") &&
    !appSrcB.slice(appSrcB.indexOf("revealResealFn = function ()"),
      appSrcB.indexOf("revealResealFn = function ()") + 1200).includes("peekAccounted"));
  check("envelope back: labels ride the packs in ES and PT",
    esSrcB.includes('"reveal.back_to_draw": "Volver a tu sorteo"') &&
    esSrcB.includes('"reveal.seal_again": "Sellarlo de nuevo"') &&
    esSrcB.includes('"reveal.back_to_names": "Volver a los nombres"') &&
    ptSrcB.includes('"reveal.back_to_draw": "Voltar ao seu sorteio"') &&
    ptSrcB.includes('"reveal.seal_again": "Selar de novo"') &&
    ptSrcB.includes('"reveal.back_to_names": "Voltar aos nomes"'));
  check("envelope back: the group claim gate hands initReveal its return target",
    appSrcB.includes("revealGroupReturn = function ()") &&
    appSrcB.indexOf("revealGroupReturn = function ()") < appSrcB.indexOf("initReveal(data2.p, trk,"));
  check("envelope: the tap handler is a per-reveal session on the button (group page runs several reveals per load)",
    appSrcB.includes("btn.__ssTap = function ()") && appSrcB.includes("btn.__ssWired") &&
    appSrcB.includes('btn.addEventListener("click"'));
}

// ---- Nov 21, 2026 (evening, added scope): two cuts, one keep ----
// Billy, approving Muse's recommendation: cut the "What we don't do"
// checklist (two of its three lines duplicate the hero strip) and cut
// the hero paragraph entirely (the sample card carries the
// private-link mechanism). The maker section is explicitly KEPT.
// The landers' same-heading prose sections are a different component
// — their first paragraph is the storage disclosure — and stay.
{
  const idxSrcC = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const esSrcC = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptSrcC = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const asSrcC = fs.readFileSync(new URL("../site/amigo-secreto.html", import.meta.url), "utf8");
  const asoSrcC = fs.readFileSync(new URL("../site/amigo-secreto-online.html", import.meta.url), "utf8");
  const aiSrcC = fs.readFileSync(new URL("../site/amigo-invisible.html", import.meta.url), "utf8");
  check("cuts: the 'What we don't do' checklist is off the homepage and out of both packs",
    !idxSrcC.includes('aria-label="What we don\'t do"') && !idxSrcC.includes("We don&apos;t sell gifts") &&
    !esSrcC.includes("home.what_we_dont_do") && !ptSrcC.includes("home.what_we_dont_do") &&
    !esSrcC.includes("What we don't do") && !ptSrcC.includes("What we don't do"));
  check("cuts: screen one now runs H1 -> claim strip -> countdown -> free start button",
    idxSrcC.indexOf("<h1>The easiest Secret Santa generator for drawing names.</h1>") > -1 &&
    idxSrcC.indexOf("<h1>The easiest Secret Santa generator for drawing names.</h1>") < idxSrcC.indexOf('<p class="claimstrip">') &&
    idxSrcC.indexOf('<p class="claimstrip">') < idxSrcC.indexOf('<div class="cdx">') &&
    idxSrcC.indexOf('<div class="cdx">') < idxSrcC.indexOf("Start your free draw"));
  check("keep: the maker section is present on the homepage (line singularized Nov 21, 2026, night)",
    idxSrcC.includes("<h2>Made by a dad, on the side</h2>") &&
    idxSrcC.includes("I&apos;m Billy, a dad in Redmond. I built this tool on the side, with AI."));
  /* Nov 21, 2026 (night, Billy's nit on the live maker section): the
     maker line said "I build these tools" — plural — on a one-tool
     site. Singular now in all three languages, pages and packs:
     "I built this tool" / "Creé esta herramienta" / "Criei esta
     ferramenta". The packs moved to rk52/rk53 in the same commit. */
  const mkPages = ["index.html", "draw-names-online.html", "secret-santa-generator.html"]
    .map((f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8"));
  const mkEsPages = ["amigo-secreto.html", "amigo-invisible.html", "amigo-secreto-sin-correo.html"]
    .map((f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8"));
  const mkPtPage = fs.readFileSync(new URL("../site/amigo-secreto-online.html", import.meta.url), "utf8");
  const mkEsPack = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const mkPtPack = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  check("maker singular: EN entry pages say 'I built this tool', 'these tools' gone",
    mkPages.every((s) => s.includes("I built this tool on the side, with AI.") && !s.includes("these tools")));
  check("maker singular: ES landers and pack say 'Creé esta herramienta', plural gone",
    mkEsPages.every((s) => s.includes("Creé esta herramienta en mi tiempo libre, con IA.") && !s.includes("Creo estas herramientas")) &&
    mkEsPack.includes("Creé esta herramienta en mi tiempo libre, con IA.") && !mkEsPack.includes("Creo estas herramientas"));
  check("maker singular: PT lander and pack say 'Criei esta ferramenta', plural gone",
    mkPtPage.includes("Criei esta ferramenta no meu tempo livre, com IA.") && !mkPtPage.includes("Crio estas ferramentas") &&
    mkPtPack.includes("Criei esta ferramenta no meu tempo livre, com IA.") && !mkPtPack.includes("Crio estas ferramentas"));
  check("cuts: the landers' prose sections keep their storage disclosure (different component, not cut)",
    asSrcC.includes("<h2>Lo que no hacemos</h2>") && asSrcC.includes("se guardan en nuestro servidor, en una forma que podemos leer") &&
    asoSrcC.includes("<h2>O que não fazemos</h2>") && asoSrcC.includes("guardados no nosso servidor, de uma forma que conseguimos ler") &&
    aiSrcC.includes("<h2>Lo que no hacemos</h2>") && aiSrcC.includes("se guardan en nuestro servidor, en una forma que podemos leer"));
}

// ---- Nov 21, 2026 (night): Phase 3 — one shared body under three headlines ----
// Homepage, /draw-names-online and /secret-santa-generator carry the
// homepage's lean body below their own headline blocks (title, H1,
// meta, canonical stay per-page; FAQ/HowTo schema untouched). The
// ES/PT landers mirror the template in their languages. Static
// proxies here; the rendered visible-text identity proof is the
// lane walk (REPORT.md, Phase 3).
{
  const rd = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const homeU = rd("index.html"), dnoU = rd("draw-names-online.html"), genU = rd("secret-santa-generator.html");
  const SHARED = ['<div class="cdx">', '¿Amigo secreto? Haz el sorteo en español',
    '<section class="block" aria-label="Gift picks">',
    '<section class="block" aria-label="Who made this">',
    'id="sampleEnvFor"'];
  // Nov 23, 2026 (Part 4, Billy's order): the footer Share link
  // is gone from every footer — the old SHARED expectation of
  // href="/share?src=footer" is superseded; absence is asserted
  // in section 28 below.
  for (const [nm, src] of [["draw-names-online", dnoU], ["generator", genU]]) {
    check(`unify: ${nm} carries every canonical below-headline block`,
      SHARED.every((s) => src.includes(s)));
  }
  // Nov 25, 2026 (Billy's order, link-wall trim): the "Common questions"
  // bare link list is deleted site-wide. It was the whole FAQ section on
  // the homepage and draw-names-online (both sections gone) and the top
  // of the generator's FAQ section, whose own Q&A pairs stay under the
  // heading. The old SHARED expectation of '<h2>Common questions</h2>'
  // on draw-names-online is superseded; the heading is now asserted
  // for the generator only, and the link list's absence on all three.
  check("link trim: the generator keeps its Common questions Q&A, the link list is gone on all three entry pages",
    genU.includes('<h2>Common questions</h2>') &&
    [homeU, dnoU, genU].every((s) => !s.includes('<p style="margin:0"><a href="/can-the-organizer-see-who-got-whom"')) &&
    !homeU.includes('aria-label="Frequently asked questions"') &&
    !dnoU.includes('aria-label="Frequently asked questions"'));
  // Nov 25, 2026 (same order): no page's bottom guide block may exceed
  // 4 links — "Keep planning" sections and the "More Secret Santa
  // questions, answered" lists alike.
  {
    const siteDir = new URL("../site/", import.meta.url);
    const over = [];
    for (const f of fs.readdirSync(siteDir).filter((x) => x.endsWith(".html"))) {
      const h = fs.readFileSync(new URL(f, siteDir), "utf8");
      for (const m of h.matchAll(/<section[^>]*(?:aria-label="Keep planning"|class="more")[^>]*>([\s\S]*?)<\/section>/g)) {
        const n = (m[1].match(/<a href="/g) || []).length;
        if (n > 4) over.push(`${f}:${n}`);
      }
    }
    check("link trim: every Keep planning / More-questions block site-wide holds at most 4 links", over.length === 0);
  }
  const visTxt = (s) => s.replace(/<script[\s\S]*?<\/script>/g, "");
  check("unify: DNO's cut items are gone from visible copy (steps, rules line, Why section, Ready block, Elfster line, share button)",
    !visTxt(dnoU).includes('class="vsteps"') && !visTxt(dnoU).includes("No one draws their own name") &&
    !visTxt(dnoU).includes("Why the matches stay between the players") && !visTxt(dnoU).includes("Ready to draw names online?") &&
    !visTxt(dnoU).includes("Elfster needs accounts") && !dnoU.includes('<button type="button" class="ss-share-btn">') && !visTxt(dnoU).includes("Gift ideas too"));
  check("unify: the generator's cut items are gone from visible copy (stats, answer, run, never-asks, gets, planning, its Q&A block)",
    !visTxt(genU).includes('class="vstats"') && !visTxt(genU).includes("The answer first") && !visTxt(genU).includes("Run your draw") &&
    !visTxt(genU).includes("What the site never asks for") && !visTxt(genU).includes("What each person gets") &&
    !visTxt(genU).includes("Keep planning") && !visTxt(genU).includes("Is this Secret Santa generator free?"));
  check("unify: the sample organizer note is cut on every sample card (it duplicated the strip)",
    !homeU.includes("samplenote") && !dnoU.includes("samplenote") && !genU.includes("samplenote") &&
    !rd("amigo-secreto.html").includes("samplenote") && !rd("amigo-secreto-online.html").includes("samplenote") &&
    !rd("i18n-es.js").includes('".samplenote"') && !rd("i18n-pt.js").includes('".samplenote"'));
  check("unify: the landers' 1-2-3 step sections are cut, their disclosure sections stay",
    !rd("amigo-secreto.html").includes("<h2>Cómo funciona</h2>") && !rd("amigo-secreto-online.html").includes("<h2>Como funciona</h2>") &&
    rd("amigo-secreto.html").includes("<h2>Lo que no hacemos</h2>") && rd("amigo-secreto-online.html").includes("<h2>O que não fazemos</h2>"));
  check("unify: per-page headlines stay distinct (Nov 23, 2026: home + generator H1s aligned to search intent)",
    homeU.includes("<h1>The easiest Secret Santa generator for drawing names.</h1>") &&
    dnoU.includes("<h1>Draw names online in about 2 minutes.</h1>") &&
    genU.includes("<h1>Secret Santa generator — draw names in about 2 minutes</h1>"));
}


// ---- Nov 21, 2026 (late): budget chips deal 3 + 2; the AI panel moves to /ai ----
// Billy's two calls in one pass: the draw form's budget chips wrapped
// raggedly (3 / 1 / 1) — they now form one box that wraps three bands,
// then $100+ beside Other amount; and the "Works with your AI" panel
// leaves the consumer pages for a single developer page, /ai, with one
// footer link keeping the path. The old panel's "the draw itself stays
// here on the site" went false the night the v2 MCP server shipped
// (it runs the draw in chat), so /ai describes the tools as they are.
{
  const rd = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const homeP = rd("index.html"), dnoP = rd("draw-names-online.html"), genP = rd("secret-santa-generator.html");
  const asP = rd("amigo-secreto.html"), asoP = rd("amigo-secreto-online.html");
  const vdP = rd("variant-draw.js"), vdCssP = rd("variant-draw.css"), aiP = rd("ai.html");
  check("chips: the free chip rides in the same box as the band chips (no separate free row)",
    vdP.includes("chips.appendChild(freeChip)") && !vdP.includes("vd-chips-free") && !vdCssP.includes("vd-chips-free"));
  check("chips: the budget chip box deals two rows of uniform one-third chips (fixed third, no grow)",
    vdCssP.includes(".vd-chips .vd-chip{flex:0 1 calc((100% - 16px)/3)"));
  check("chips: every budget chip is the same 48px height with a flex-centered label (no row stretches when a label wraps)",
    vdCssP.includes("height:48px") && vdCssP.includes("display:flex;align-items:center;justify-content:center"));
  check("panel: the Works with your AI section is off all three consumer entry pages",
    [homeP, dnoP, genP].every((s) => !s.includes('class="works-with-ai"') && !s.includes('id="worksWithAi"')));
  check("panel: the false stays-on-the-site sentence is gone from every page incl. /ai",
    [homeP, dnoP, genP, aiP].every((s) => !s.includes("stays here on the site")));
  check("panel: the landers never carried the section and still do not",
    !asP.includes("works-with-ai") && !asoP.includes("works-with-ai"));
  check("panel: each consumer footer links to the developer page",
    [homeP, dnoP, genP].every((s) => s.includes('<a href="/ai">For developers</a>')));
  check("panel: /ai carries the connect block (address, copy control, both setup blocks)",
    aiP.includes("https://mcp.pickmysecretsanta.com/mcp") && aiP.includes('class="wai-copy"') &&
    aiP.includes("claude mcp add --transport http secret-santa") && aiP.includes("Claude Desktop or Cursor"));
  check("panel: /ai describes the in-chat draw honestly and carries the canonical storage sentence",
    aiP.includes("Run the draw in chat") &&
    aiP.includes("The draw is picked in your browser. To make the private links work, the names and matches are stored on our server, in a form we can read."));
  check("panel: the sitemap lists the developer page",
    rd("sitemap.xml").includes("<loc>https://pickmysecretsanta.com/ai</loc>"));
}

// ---- Nov 22, 2026: a stored Other with no words restores as the default band ----
// Billy, on /draw-names-online: "the default was other." A bare tap
// on the free chip saves the draft with free set and an empty text;
// restoring it reopened the form on Other amount with an empty
// field, a state that carries no budget at all. The stored-draft
// landing (applyStoredDraft, shared by restore and the Start-fresh
// undo) now lands free mode only when the draft carries actual
// budget words: an empty or whitespace-only free text falls to the
// $25-$50 default and re-mirrors, while a draft with real words
// still restores as Other with its text. Fresh state is unchanged.
{
  const vdB = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  check("budget default: fresh form state starts on the middle band with free mode off",
    vdB.includes('var band = "m2550";') && vdB.includes("var bandFree = false;"));
  check("budget default: the stored-draft landing reads the draft's free text before landing it",
    vdB.includes("var draftBf = typeof d.bf === \"string\"") && vdB.includes("if (d.free && !draftBf.replace("));
  check("budget default: an empty free text lands on the $25-$50 default and re-mirrors",
    vdB.includes("bandFree = false;\n      band = \"m2550\";") && vdB.includes("freeInput.value = \"\";"));
  check("budget default: a free text with words still restores as Other with its text",
    vdB.includes("} else if (d.free) {") && vdB.includes("freeInput.value = draftBf;"));
}

// 20. Free-text banding (SPEC-SS-FREEBAND-01, Nov 22, 2026): a
//     free-text budget used to band every draw m2550 while every
//     surface displayed the typed words — an undisclosed
//     approximation. CORE.resolveFreeBand now reads the typed
//     amount (first number, comma/period decimals, thousands
//     separators), detects its currency, converts to a USD
//     equivalent with a static approximate table (banding only),
//     and both draw paths plus the step-2 words matcher resolve
//     the band from the text at the moment they consume it. The
//     typed text still rides as `bf` and displays verbatim; only
//     the stored band becomes honest. No number (or no currency,
//     read as USD) falls back exactly as before.
{
  const R = CORE.resolveFreeBand;
  check("freeband: resolver is exported", typeof R === "function");
  check("freeband: '20€' bands under $25 (EUR converted)", R("20€") === "u25", R("20€"));
  check("freeband: '$200' bands $100+", R("$200") === "m100", R("$200"));
  check("freeband: '£75' bands $50-$100 (GBP converted)", R("£75") === "m50100", R("£75"));
  check("freeband: 'about 40 dollars' bands $25-$50", R("about 40 dollars") === "m2550", R("about 40 dollars"));
  check("freeband: 'no limit lol' keeps the middle-band fallback", R("no limit lol") === "m2550", R("no limit lol"));
  check("freeband: empty text keeps the middle-band fallback", R("") === "m2550" && R(null) === "m2550");
  check("freeband: a bare number reads as USD", R("150") === "m100" && R("10") === "u25" && R("30") === "m2550");
  check("freeband: band edges — 25 and 50 in the middle band, 100 in $50-$100",
    R("$25") === "m2550" && R("$50") === "m2550" && R("$100") === "m50100" && R("$101") === "m100");
  check("freeband: decimal comma parses ('20,50 €' is under $25)", R("20,50 €") === "u25", R("20,50 €"));
  check("freeband: thousands separators parse ('1,000 pesos' is $50-$100 in MXN)",
    R("1,000 pesos") === "m50100", R("1,000 pesos"));
  check("freeband: European thousands parse ('1.000 €' is $100+)", R("1.000 €") === "m100", R("1.000 €"));
  check("freeband: won convert at scale ('30000 won' is under $25)", R("30000 won") === "u25", R("30000 won"));
  check("freeband: reais convert ('R$ 100' is under $25)", R("R$ 100") === "u25", R("R$ 100"));
  check("freeband: the first number wins ('25-50 range' bands on 25)", R("25-50 range") === "m2550", R("25-50 range"));

  const vdF = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const appF = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("freeband: the variant draw resolves the band from the free text at draw time",
    vdF.includes("if (budgetFree) band = CORE.resolveFreeBand(budgetFree);"));
  check("freeband: the classic draw resolves the band from the free text at draw time",
    appF.includes("if (budgetFree) state.band = CORE.resolveFreeBand(budgetFree);"));
  check("freeband: the step-2 words matcher resolves in free mode",
    appF.includes("if (state.bandFree) band = CORE.resolveFreeBand(currentBudgetFree());"));
  check("freeband: resolution is gated on a typed text in both draws (band-chip draws untouched)",
    (vdF.match(/if \(budgetFree\)/g) || []).length >= 2 && (appF.match(/if \(budgetFree\)/g) || []).length >= 2);
  // The token a resolved free-text draw mints: `b` carries the
  // resolved band's label, `bf` the words verbatim — the exact
  // shape parseToken already accepts, and the shape every
  // downstream reader (reveal re-deal, recipient Ask) keys off.
  const fbTok = CORE.makeToken({ v: 1, g: "Test", b: "Under $25", bf: "20€", you: "Ana", got: "Ben", pi: ["x"] });
  const fbBack = CORE.parseToken(fbTok);
  check("freeband: a resolved-band token roundtrips with bf verbatim",
    !!fbBack && fbBack.b === "Under $25" && fbBack.bf === "20€");
}

// 21. Cold-flow sim fixes (Nov 22, 2026, Billy: "Ship those
//     changes"): the sim's live walk at 3/10/20 people found
//     (1) gift ideas repeating across a draw's lists — each
//     person's six was picked independently, with only the
//     previous lead picks remembered; (2) a Santa's
//     interest-matched list reshuffling on every visit — the
//     reveal re-deal took a fresh random seed per load; and
//     (3) no way to delete a whole draw — cleanup took 33
//     per-link revokes and the records still remained.
//     Fix 1 deals the picks across the whole draw
//     (CORE.dealDrawPicks in both draw paths, and in the MCP
//     server's vendored core); fix 2 seeds the re-deal with a
//     stable key (CORE.pickGiftsForKey); fix 3 adds the manage
//     page's delete (worker endpoint + this client wiring; the
//     worker's own API tests live with the worker).
{
  const D = CORE.dealDrawPicks;
  check("deal: dealDrawPicks is exported", typeof D === "function");
  const dealPool = (band) => BANK.filter((i) => i.budget === band && i.category !== "Kid" && !i.retired);

  // A 3-person $25-$50 draw deals 18 slots from a 50-idea pool:
  // nothing may repeat anywhere in the draw.
  for (const seed of [11, 222, 3333]) {
    const dealt = D(BANK, "m2550", ["", "", ""], CORE.rng(seed));
    const all = dealt.flat().map((p) => p.id);
    check("deal: 3-person m2550 draw (seed " + seed + ") deals 18 distinct ideas",
      dealt.length === 3 && dealt.every((six) => six.length === 6) && new Set(all).size === 18,
      { dealt: dealt.map((s) => s.map((p) => p.id)) });
  }

  // The exhaustion case the brief names: 20 people in the
  // $50-$100 band. The dealable pool (band, non-Kid, non-retired)
  // is 25 ideas for 120 slots, so every idea is dealt 4 or 5
  // times — balanced reuse, never a third dealing before every
  // idea has been dealt twice, and never twice in one person's six.
  {
    const pool = dealPool("m50100");
    check("deal: the m50100 dealable pool is 25 ideas", pool.length === 25, pool.length);
    for (const seed of [7, 99, 12345]) {
      const dealt = D(BANK, "m50100", Array(20).fill(""), CORE.rng(seed));
      const counts = {};
      let perPersonOk = true;
      dealt.forEach((six) => {
        if (six.length !== 6 || new Set(six.map((p) => p.id)).size !== 6) perPersonOk = false;
        six.forEach((p) => { counts[p.id] = (counts[p.id] || 0) + 1; });
      });
      const vals = pool.map((i) => counts[i.id] || 0);
      const mn = Math.min(...vals), mx = Math.max(...vals);
      check("deal: 20-person m50100 draw (seed " + seed + ") deals every idea, balanced within 1",
        perPersonOk && Object.keys(counts).length === pool.length && mx - mn <= 1 && mn >= 4,
        { mn, mx, distinct: Object.keys(counts).length });
    }
  }

  // Sweep: sizes 3..30, every band — six distinct in-band picks
  // per person, every time.
  {
    let sweepOk = true, sweepExtra = "";
    for (const band of ["u25", "m2550", "m50100", "m100"]) {
      const poolIds = new Set(dealPool(band).map((i) => i.id));
      for (let n = 3; n <= 30 && sweepOk; n += 3) {
        const dealt = D(BANK, band, Array(n).fill("surprise"), CORE.rng(n * 31 + band.length));
        for (const six of dealt) {
          if (six.length !== 6 || new Set(six.map((p) => p.id)).size !== 6 ||
              !six.every((p) => poolIds.has(p.id))) { sweepOk = false; sweepExtra = band + " n=" + n; }
        }
      }
    }
    check("deal: sweep sizes 3..30 x 4 bands — six distinct in-band picks per person", sweepOk, sweepExtra);
  }

  // Interest preference survives the deal: the first person
  // dealt, whose receiver wants an interest the pool holds,
  // leads with a matching idea (the pickGifts finish).
  {
    const pool = dealPool("m2550");
    const someInterest = ["cooking", "books", "tech", "games", "music"]
      .find((x) => pool.some((i) => i.interests.includes(x)));
    const dealt = D(BANK, "m2550", [someInterest, "", ""], CORE.rng(4242));
    check("deal: an interest the pool holds still leads its receiver's list",
      !!someInterest && dealt[0][0].interests.includes(someInterest),
      { someInterest, lead: dealt[0][0] && dealt[0][0].id });
  }

  // The token a dealt draw mints keeps its exact shape.
  {
    const dealt = D(BANK, "m2550", ["", "", ""], CORE.rng(8));
    const tok = CORE.makeToken({ v: 1, g: "Test", b: "$25-$50", you: "Ana", got: "Ben", pi: dealt[0].map((p) => p.id) });
    const back = CORE.parseToken(tok);
    check("deal: a dealt draw's token roundtrips with six unique picks",
      !!back && back.pi.length === 6 && new Set(back.pi).size === 6);
  }

  const vdD = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const appD = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("deal: the variant draw deals across the group",
    vdD.includes("CORE.dealDrawPicks(BANK, band,"));
  check("deal: the classic draw deals across the group",
    appD.includes("CORE.dealDrawPicks(BANK, state.band,"));
  check("deal: neither draw path keeps the old lead-pick-only memory",
    !vdD.includes("usedIds[picks[0].id] = true") && !appD.includes("usedIds[picks[0].id] = true"));

  // Fix 2 — the stable re-deal.
  const K = CORE.pickGiftsForKey;
  check("stable: pickGiftsForKey is exported", typeof K === "function");
  {
    const key = ["draw42", "Ana", "Ben", "m2550", "books,cooking"].join("\u0000");
    const a = K(BANK, "m2550", ["books", "cooking"], key).map((p) => p.id);
    const b = K(BANK, "m2550", ["books", "cooking"], key).map((p) => p.id);
    check("stable: the same key deals the same six, in the same order",
      JSON.stringify(a) === JSON.stringify(b) && a.length === 6, { a, b });
    check("stable: the keyed deal is exactly pickGifts on the keyed rng",
      JSON.stringify(a) === JSON.stringify(
        CORE.pickGifts(BANK, "m2550", ["books", "cooking"], CORE.rng(key), null).map((p) => p.id)));
    const outs = new Set();
    for (const ids of [["books"], ["cooking"], ["tech"], ["games"], ["music"], ["travel"]]) {
      outs.add(JSON.stringify(K(BANK, "m2550", ids, ["draw42", "Ana", "Ben", "m2550", ids.join(",")].join("\u0000")).map((p) => p.id)));
    }
    check("stable: different interest sets re-deal (the key actually seeds)", outs.size >= 2, outs.size);
  }
  check("stable: the reveal re-deals through the keyed path",
    appD.includes("CORE.pickGiftsForKey(BANK, bandId, matchInt.ids, dealKey)"));
  check("stable: the key carries draw, giver, match, band and the sorted interest ids",
    appD.includes('matchInt.ids.slice().sort().join(",")') &&
    appD.includes('di: data.di || null') && appD.includes('di: data2.di || null'));
  check("stable: the old per-load random re-deal is gone",
    !appD.includes("pickGifts(BANK, bandId, matchInt.ids, CORE.rng(CORE.randomSeed())"));

  // Fix 3 — the delete control's client wiring (the worker
  // endpoint and its residue proof live in the worker tests).
  check("delete: the manage page posts to the draw's delete endpoint",
    appD.includes('"/" + encodeURIComponent(code) + "/delete"'));
  check("delete: the control is labeled 'Delete this draw'",
    appD.includes('"Delete this draw"'));
  check("delete: the confirm carries the mandated plain copy",
    appD.includes("This deletes the draw and every link for good. This cannot be undone."));
  check("delete: success clears this device's saved record only when it is this draw",
    appD.includes("savedRec2.sl.m === code") && appD.includes("clearDrawRecord()"));
  const esD = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptD = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const deleteKeys = ["title", "line", "btn", "confirm_line", "confirm_btn", "cancel_btn", "error", "done_title", "done_line"];
  check("delete: the ES pack carries every manage_delete string",
    deleteKeys.every((k) => esD.includes('"manage_delete.' + k + '":')));
  check("delete: the PT pack carries every manage_delete string",
    deleteKeys.every((k) => ptD.includes('"manage_delete.' + k + '":')));
}

// 22. Mobile audit fixes (Nov 22, 2026, Billy: "Fix all" — the
//     same-day mobile audit's four defects). D1: the Helper's
//     auto-expanded bubble covered the reveal gift card's text
//     and its dismiss x measured 28x28. D2: the browser focus
//     ring around the script-focused match name rendered as a
//     black frame with a stepped top border. D3: the header
//     brand link measured 34px tall (25px on the ES wordmark),
//     under the 44px tap floor. D4: the countdown unit labels
//     rendered at 9.9px portrait / 8.8px landscape, the smallest
//     text on the site. These guards hold the static shape; the
//     rendered measurements live in the lane's walk.
{
  const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
  const helperJs = read("../site/helper.js");
  const yieldDef = helperJs.slice(helperJs.indexOf("var BUBBLE_YIELD_SEL"),
    helperJs.indexOf("var BUBBLE_YIELD_SEL") + 1200);
  check("D1: the bubble's yield set covers the gift card",
    yieldDef.includes(".giftcard"), yieldDef);
  check("D1: the yield repaint also runs on re-renders, not only on scroll",
    helperJs.includes("new MutationObserver(queueYield)") &&
    helperJs.includes('addEventListener("click", queueYield, true)'));
  const helperCss = read("../site/helper.css");
  const xBlock = helperCss.slice(helperCss.indexOf(".shp-bubble-x{"),
    helperCss.indexOf("}", helperCss.indexOf(".shp-bubble-x{")));
  const xDims = ["width", "height", "min-width", "min-height"].map((k) => {
    const m = new RegExp(k + ":(\\d+)px").exec(xBlock);
    return m ? Number(m[1]) : 0;
  });
  check("D1: the bubble dismiss tap area is at least 44x44",
    xDims.every((n) => n >= 44), xDims.join(","));
  const indexHtml = read("../site/index.html");
  check("D2: the script-focused match name carries no focus frame",
    indexHtml.includes(".matchname:focus{outline:none}"));
  const siteDir = new URL("../site/", import.meta.url);
  const htmlFiles = fs.readdirSync(siteDir).filter((f) => f.endsWith(".html"));
  const brandRule = ".topbar a.brandhome{display:flex;align-items:center;gap:9px;text-decoration:none;color:inherit;min-height:44px}";
  const brandFiles = htmlFiles.filter((f) => read("../site/" + f).includes("a.brandhome"));
  check("D3: every page's header brand link is at least 44px tall (" + brandFiles.length + " pages)",
    brandFiles.length >= 40 && brandFiles.every((f) => read("../site/" + f).includes(brandRule)),
    brandFiles.length + " brand pages");
  const amigoFiles = htmlFiles.filter((f) => f.startsWith("amigo-"));
  check("D3: every ES lander's wordmark link is at least 44px tall (" + amigoFiles.length + " pages)",
    amigoFiles.length === 4 && amigoFiles.every((f) =>
      read("../site/" + f).includes(".topbar a.wordmark{text-decoration:none;display:flex;align-items:center;min-height:44px}")),
    amigoFiles.join(","));
  for (const f of ["index.html", "draw-names-online.html", "secret-santa-generator.html"]) {
    const src = read("../site/" + f);
    check("D4: " + f + " countdown unit labels are at least 11px in both compositions",
      src.includes(".cdx-cell i{font-style:normal;font-size:.6875rem") &&
      src.includes("#organizer>.hero .cdx-cell i{font-size:.6875rem") &&
      !src.includes(".cdx-cell i{font-style:normal;font-size:.62rem") &&
      !src.includes(".cdx-cell i{font-size:.55rem"));
  }
}

// 23. Form order (SPEC-SS-FORMORDER-01, Nov 22, 2026, Billy's
//     approval): on the shared variant form, the roster moves
//     above the budget. The target sequence is group name, Who
//     is in?, Gift budget, Pairs to keep apart, Draw — since
//     Nov 25, 2026 (SPEC-SS-THATSME-01) there is no organizer
//     field in the sequence at all. This is a DOM-order guard
//     only — field ids, listeners, the draft mirror and every
//     budget behavior keep their own guards above.
{
  const vdOrder = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const appendAt = (needle) => vdOrder.indexOf(needle);
  const groupAt = appendAt("form.appendChild(gl);");
  const whoAt = appendAt('form.appendChild(el("span", "vd-label", S.whoLabel));');
  const peopleAt = appendAt("form.appendChild(peopleBox);");
  const budgetAt = appendAt('form.appendChild(el("span", "vd-label", S.budgetLabel));');
  const chipsAt = appendAt("form.appendChild(chips);");
  const freeAt = appendAt("form.appendChild(freeWrap);");
  const pairsAt = appendAt("form.appendChild(details);");
  const drawAt = appendAt("form.appendChild(drawBtn);");
  check("form order: group name, roster, budget, pairs, then Draw — and no organizer field anywhere in the form",
    [groupAt, whoAt, peopleAt, budgetAt, chipsAt, freeAt, pairsAt, drawAt]
      .every((n) => n >= 0) &&
    groupAt < whoAt && whoAt < peopleAt && peopleAt < budgetAt &&
    budgetAt < chipsAt && chipsAt < freeAt && freeAt < pairsAt && pairsAt < drawAt &&
    !vdOrder.includes("orgInput") && !vdOrder.includes("form.appendChild(ol);"),
    [groupAt, whoAt, peopleAt, budgetAt, chipsAt, freeAt, pairsAt, drawAt].join(","));
  const vdCssOrder = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("form order: the first-label margin rule keys off first-child, not element type",
    vdCssOrder.includes(".vd-label:first-child{margin-top:0}") &&
    !vdCssOrder.includes(".vd-label:first-of-type"));
}

// 24. Manage findability (SPEC-SS-MANAGEFIND-01 / HEALTH-01,
//     Nov 22, 2026, Billy: "Ship both manage-page
//     improvements"): the status block under the manage page's
//     group name gains (1) the pairings entry line — one plain
//     line that scrolls the existing pairings card into view
//     and opens the SAME declaration gate, never a way around
//     it — and (2) the checked line, rendered only when the
//     server's counts-only /health verification returns ok in
//     full. The endpoint's truth proof (bijection, self-pair,
//     missing record, revoke) lives in the worker tests; here
//     the client wiring and the pack strings are guarded.
{
  const appM = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  check("managefind: the entry line carries the mandated copy",
    appM.includes("Running this for a group you're not in? See all the pairings."));
  check("managefind: the entry line is a button in the status block, above the people rows",
    appM.includes('make("button", "peekentry"') &&
    appM.indexOf('make("button", "peekentry"') > appM.indexOf("function renderManage") &&
    appM.indexOf('make("button", "peekentry"') < appM.indexOf("loadManageRows(opensBox, code, rec)"));
  check("managefind: the entry line scrolls the pairings card in and opens the same gate",
    appM.includes("peekEntry.addEventListener(\"click\"") &&
    appM.includes("peekCard.scrollIntoView();") &&
    appM.includes("showPeekGate(code, peekListBox);"));
  check("managefind: the gate itself is untouched — the pairings fetch still lives only in its confirm handlers",
    (appM.match(/\/pairings"/g) || []).length === 2 &&
    appM.includes('T("manage_peek.declare")'));
  check("health: the manage page asks the counts-only health endpoint",
    appM.includes('"/" + encodeURIComponent(code) + "/health"'));
  check("health: the line renders only on a full ok with a numeric count",
    appM.includes("data.ok === true && typeof data.n === \"number\""));
  check("health: the line carries the mandated format",
    appM.includes('"Checked: " + data.n + " links, everyone has a match, nobody drew themselves."') &&
    appM.includes('TF("manage_health.line", { n: data.n })'));
  check("health: the line is inserted in the status block, above the entry line",
    appM.includes("statusBox.insertBefore(healthLine, peekEntry)"));
  const esM = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptM = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  check("managefind: the ES pack carries the entry line and the checked line",
    esM.includes('"manage_peek.entry":') && esM.includes('"manage_health.line":'));
  check("managefind: the PT pack carries the entry line and the checked line",
    ptM.includes('"manage_peek.entry":') && ptM.includes('"manage_health.line":'));
  const idxM = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  check("managefind: the entry line gets the manage text-button tap treatment",
    idxM.includes("#manageView .peekentry{") && idxM.includes("min-height:44px"));
  const hlpM = fs.readFileSync(new URL("../site/helper.js", import.meta.url), "utf8");
  check("managefind: helper pack pins follow the packs (es rk58, pt rk59)",
    hlpM.includes('PACK_PIN = { es: "rk58", pt: "rk59" }'));
}

// 25. Delight pass (Nov 23, 2026, Billy: "Agree fix all" plus
//     the sample/unwrap additions the same morning):
//     (1) the Helper greeting is cut to two lines in all three
//     locales — the capability line, then the privacy line,
//     which is load-bearing and never dropped; the header
//     consent subline is unchanged. (2) On the answer pages
//     (the ones carrying an "In short" card stack) the stack's
//     sections join both Helper yield sets, so the collapsed
//     entry never covers card text. (3) The opt-in delight
//     layer: delight.js loads on exactly the three entry pages
//     and the ES/PT landers; the draw ceremony lives in
//     variant-draw.js, gated on the opt-in flag and on reduced
//     motion, bounded by the mint settling and ~600 ms with a
//     6 s cap. (4) The "Or tap to unwrap" button is gone from
//     the real reveal's wiring too (its markup and the sample's
//     are held by the hold-mirror block above); the keyboard
//     unwrap stays.
{
  const rdD = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const hlpD = rdD("helper.js"), esD = rdD("i18n-es.js"), ptD = rdD("i18n-pt.js");
  check("delight: the Helper greeting is the two mandated lines (EN), the long greeting gone",
    hlpD.includes("I can set up your draw, open your link, or answer questions.") &&
    hlpD.includes("Names and draws never do.") &&
    !hlpD.includes("step by step, answer questions about how Secret Santa works here"));
  check("delight: the ES greeting carries the same two lines",
    esD.includes("Puedo organizar tu sorteo, abrir tu enlace o responder preguntas.") &&
    esD.includes("Los nombres y los sorteos nunca.") &&
    !esD.includes("organizar tu sorteo paso a paso"));
  check("delight: the PT greeting carries the same two lines",
    ptD.includes("Posso organizar seu sorteio, abrir seu link ou responder perguntas.") &&
    ptD.includes("Os nomes e os sorteios nunca.") &&
    !ptD.includes("organizar seu sorteio passo a passo"));
  check("delight: the Helper header consent subline is unchanged",
    hlpD.includes('consent: "Gift draw helper · I only act when you tap or ask"'));
  check("delight: the answer-card sections join the Helper yield sets on In-short pages only",
    hlpD.includes("CARD_YIELD") && hlpD.includes('section.block[aria-label="In short"]') &&
    hlpD.includes('", section.block"') && hlpD.includes("+ CARD_YIELD"));
  const dlD = rdD("delight.js");
  check("delight: delight.js sets the opt-in flag and gates everything on reduced motion",
    dlD.includes("__SS_DELIGHT__") && dlD.includes("prefers-reduced-motion") &&
    dlD.includes("IntersectionObserver") && dlD.includes("ss-snow") &&
    dlD.includes('classList.add("js")') && dlD.includes("ss-fade"));
  const delightPages = ["index.html", "draw-names-online.html", "secret-santa-generator.html",
    "amigo-secreto.html", "amigo-invisible.html", "amigo-secreto-sin-correo.html", "amigo-secreto-online.html"];
  check("delight: exactly the three entry pages and the ES/PT landers load delight.js",
    delightPages.every((f) => rdD(f).includes('<script src="/delight.js?v=d1"></script>')) &&
    !rdD("kris-kringle-generator.html").includes("delight.js") &&
    !rdD("how-many-people-do-you-need-for-secret-santa.html").includes("delight.js"));
  const vdD = rdD("variant-draw.js");
  check("delight: the draw ceremony is opt-in, reduced-motion safe, and bounded by the mint",
    vdD.includes("startCeremony(rec)") && vdD.includes("window.__SS_DELIGHT__") &&
    vdD.includes("rec.mintSettled && elapsed >= 600") && vdD.includes("elapsed >= 6000") &&
    vdD.includes('shuffling: "Shuffling the names…"') &&
    vdD.includes('shuffling: "Mezclando los nombres…"') &&
    vdD.includes('shuffling: "Misturando os nomes…"'));
  const appD2 = rdD("app.js");
  const idxD2 = rdD("index.html");
  check("delight (superseded Nov 26, 2026): the real reveal has no separate tap button — the envelope is a native button, so the keyboard path is its own click",
    !appD2.includes('el("peekTap")') && !appD2.includes("#peekTap is the plain-tap fallback") &&
    appD2.includes("wireEnvelope") && !appD2.includes("HOLD_MS") &&
    idxD2.includes('<button class="envbtn" id="peekBtn" type="button"'));
}

// 26. Start-from-the-sample scroll (Nov 23, 2026): after the
//     sample roster lands in the form, the form must come into
//     view — Billy's desktop bug was the roster copying while the
//     page never scrolled. The kit exposes one shared scroll
//     helper (explicit window scroll + a settle re-check, instant
//     under reduced motion); every Start-from-the-sample wiring
//     (the homepage bridge in app.js, the inline wiring on the
//     two query pages) must call it, and the homepage focus must
//     be fine-pointer only so mobile never gets an uninvited
//     keyboard.
{
  const rdD = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const vdS = rdD("variant-draw.js");
  check("sample-scroll: the kit exposes the shared scroll helper with a settle re-check",
    vdS.includes("window.__SS_VDRAW_SCROLL__ = scrollFormIntoView") &&
    vdS.includes("prefers-reduced-motion: reduce") &&
    vdS.includes("window.scrollTo") && vdS.includes("innerHeight - 60"));
  const appS = rdD("app.js");
  check("sample-scroll: the homepage bridge scrolls via the helper and focuses fine-pointer only",
    appS.includes("window.__SS_VDRAW_SCROLL__()") &&
    appS.includes('matchMedia("(pointer: fine)")'));
  check("sample-scroll: both query pages scroll via the helper",
    rdD("draw-names-online.html").includes("window.__SS_VDRAW_SCROLL__") &&
    rdD("secret-santa-generator.html").includes("window.__SS_VDRAW_SCROLL__"));
}

// 27. "Random code" sweep (Nov 23, 2026, Billy's order): the
//     phrase was internal jargon that read like a privacy
//     protection. No page may carry it (or its ES/PT forms);
//     the privacy short version carries the approved plain
//     replacement, and the open-notes passage keeps the facts
//     (filed under the draw's code; no name, no match, no gift
//     pick; 120-day deletion) in all three languages.
{
  const rdE = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const privE = rdE("privacy.html"), llmsE = rdE("llms-full.txt");
  check("random-code sweep: privacy and llms-full carry no 'random code' in any language",
    !/random code|código al azar|código aleatório|códigos al azar|códigos aleatórios/i.test(privE) &&
    !/random code|código al azar|código aleatório|códigos al azar|códigos aleatórios/i.test(llmsE));
  check("random-code sweep: the approved short-version replacement is on /privacy",
    privE.includes("A draw also notes which of its links have been opened. The note holds no name and no match, just that the link was opened."));
  check("random-code sweep: the open-notes facts survive (filed under the draw's code, 120 days, EN/ES/PT)",
    privE.includes("filed under the draw's code") && privE.includes("deletes itself after 120 days") &&
    privE.includes("guardada bajo el código de ese sorteo") && privE.includes("120 días") &&
    privE.includes("guardada sob o código daquele sorteio") && privE.includes("120 dias"));
}

// 28. One standard footer + plugin truth (Nov 23, 2026, Part 4,
//     Billy's "yes ship it"): every page's footer carries the
//     same link row (Home · Privacy · For developers · Terms —
//     Terms kept because the footers were its only inbound path)
//     and the ChatGPT plugin highlight line; no footer carries a
//     Share link; /ai states the v2.0.0 published status; and the
//     v1 "plugin never draws" framing is gone from the legal
//     pages and the llms files.
{
  const rdF = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const pagesF = fs.readdirSync(new URL("../site/", import.meta.url))
    .filter((f) => f.endsWith(".html") && f !== "og-card.html");
  const HL = ["Secret Santa plugin</a> is approved and live.",
    "plugin de Secret Santa</a> está aprobado y activo.",
    "plugin de Secret Santa</a> está aprovado e ativo."];
  check("footer: every page carries the standard footer (plugin highlight present)",
    pagesF.every((f) => HL.some((h) => rdF(f).includes(h))), pagesF.length);
  check("footer: no page's footer links Share",
    pagesF.every((f) => {
      const m = rdF(f).match(/<footer[\s\S]*?<\/footer>/g) || [];
      return m.every((foot) => !foot.includes("/share"));
    }));
  check("footer: every page's footer links /ai as For developers (or its ES/PT label)",
    pagesF.every((f) => {
      const m = rdF(f).match(/<footer[\s\S]*?<\/footer>/g) || [];
      return m.some((foot) => foot.includes('<a href="/ai">For developers</a>') ||
        foot.includes('<a href="/ai">Para desarrolladores</a>') ||
        foot.includes('<a href="/ai">Para desenvolvedores</a>'));
    }));
  check("footer: /ai states the ChatGPT plugin is approved and live (v2.0.0)",
    rdF("ai.html").includes("plugin for ChatGPT is approved and live (v2.0.0)"));
  check("plugin truth: the v1 'never draws' framing is gone from legal pages and llms files",
    ["privacy.html", "terms.html", "llms.txt", "llms-full.txt"].every((f) =>
      !/never draws|never assigns|nunca sortea|nunca sorteia|never sees a match|three tools/i.test(rdF(f))));
  check("plugin truth: the MCP lists four tools including the draw tool",
    rdF("llms.txt").includes("four tools") && rdF("llms.txt").includes("draw_secret_santa_names"));
}

// ---- Nov 23, 2026: SPEC-SS-RESEND-01 — the manage page's Still
// waiting section (Billy's approval after the draw-death forensic).
// Guards: the section builds only from the known-unopened set, the
// per-person reminder is the locked nudge (one person's link only),
// the group reminder can never carry a link in any language, its
// event is counts-only, and both packs carry every new string.
{
  const appR = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const esR = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptR = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  check("resend: Still waiting summary builds only from known-unopened, non-revoked people",
    appR.includes('TF("manage_view.still_waiting_line", { names: swNames })') &&
    appR.includes("if (!(e2 && (e2.o || e2.r))) waiting.push(person);") &&
    appR.includes("if (person.x) return;"));
  check("resend: no duplicated per-person reminder — the row Nudge is the single per-person reminder action (Nov 30 dedupe)",
    !appR.includes('TF("manage_view.copy_reminder_for", { name: person.n })') &&
    !appR.includes('surface: "still_waiting"') &&
    appR.includes('TF("manage_view.nudge_for", { name: person.n })') &&
    (appR.match(/fleetTrack\("manage_nudge"/g) || []).length === 1);
  check("resend: group reminder event fires counts only (no names, no codes)",
    appR.includes('fleetTrack("manage_group_reminder"') &&
    appR.includes("waiting_count: waiting.length") &&
    appR.includes('trackManageAction("copy-group-reminder")'));
  const grpEs = (esR.match(/"messages\.group_reminder": "([^"]*)"/) || [])[1] || "";
  const grpPt = (ptR.match(/"messages\.group_reminder": "([^"]*)"/) || [])[1] || "";
  check("resend: group reminder templates carry no link in any language (the leak rule)",
    !/http|\/s\/|pickmysecretsanta\.com/.test(grpEs) && !/http|\/s\/|pickmysecretsanta\.com/.test(grpPt) &&
    !/http|\/s\//.test("still haven't opened their private links") &&
    grpEs.includes("{names}") && grpPt.includes("{names}"));
  check("resend: ES and PT packs carry every new Still waiting string",
    ["still_waiting_title", "copy_reminder_for", "copy_group_reminder", "group_reminder_copied", "list_and"]
      .every((k) => esR.includes('"manage_view.' + k + '"') && ptR.includes('"manage_view.' + k + '"')));
}

// ---- Nov 30, 2026: group-name consistency (Billy's Paperclip
// question: "if I press start draw, is the name I selected
// actually the name recipients see?"). The stored name renders
// byte-identical on every surface — invite, announcement,
// envelope cover, reveal, match card, receipt, manage header —
// because every one of them reads the same stored string
// (rec.group / payload.g) with no per-surface transformation.
// The one break was the CAP: core.js token hygiene, the
// saved-record load and the setup token all enforce 40 chars,
// but the variant module's group input allowed 60 and its
// prefill slices agreed — a 41-60 char name drew fine for the
// organizer, then every recipient link failed parseToken
// ("This link does not work") and the saved kit silently
// vanished (loadDrawRecord rejects >40). Entry now caps at 40
// everywhere, and the variant reads strip invisibles exactly
// like the wizard's cleanName. (The 📎 in "📎 The Paperclip
// Antics 2026" is part of the stored name: the generator's
// prefill prepends it via matchGroupEmoji. No surface adds or
// strips it.)
{
  const vdN = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const helpN = fs.readFileSync(new URL("../site/helper.js", import.meta.url), "utf8");
  check("name consistency: variant group input caps at the contract's 40",
    vdN.includes("groupInput.maxLength = 40") && !vdN.includes("groupInput.maxLength = 60"));
  check("name consistency: variant draw + draft reads strip invisibles like the wizard",
    vdN.includes("var groupName = CORE.stripInvisible(groupInput.value).trim();") &&
    vdN.includes('group: groupAuto ? "" : (window.SS_CORE ? window.SS_CORE.stripInvisible(groupInput.value) : groupInput.value).trim(),'));
  check("name consistency: prefill slices agree at 40 (variant + helper)",
    vdN.includes("Array.from(p.group).slice(0, 40)") && !vdN.includes("slice(0, 60)") &&
    helpN.includes('setup.group = (v || "").trim().slice(0, 40);'));
  const gName = "🎉 Zebra & Sons' Antics — 2026!";
  const tokN = CORE.makeToken({ v: 1, g: gName, b: "Under $25", you: "Ana", got: "Bo", pi: ["books"] });
  const parsedN = CORE.parseToken(tokN);
  check("name consistency: distinctive group name (emoji + punctuation + mixed case) survives the token round-trip verbatim",
    !!parsedN && parsedN.g === gName && parsedN.you === "Ana" && parsedN.got === "Bo");
  const tokLong = CORE.makeToken({ v: 1, g: gName + " plus ten more chars", b: "Under $25", you: "Ana", got: "Bo", pi: ["books"] });
  check("name consistency: an over-cap group name is exactly what parseToken rejects (the dead-link mechanism, now unreachable from the form)",
    CORE.parseToken(tokLong) === null);
}

// 25. Group name generator (SPEC-SS-GROUPNAME-01, Nov 23, 2026,
//     Billy's "Ship it"): the shared form's group name field
//     arrives prefilled with a generated name and carries a
//     shuffle button that rolls another. Flavor is Billy's call:
//     short names with mischief in them, workplace-safe; the
//     generator is a word-bank picker, never an AI call and
//     never labeled AI. The behavioral proofs (prefill on load,
//     shuffle changes + never repeats, cleared stays cleared
//     through a draw, draws complete named and unnamed, ES/PT
//     banks are their own) live in the lane's rendered walk;
//     here the wiring and the banks are guarded.
{
  const vdG = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCssG = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("groupname: generator and banks ship in the shared form module",
    vdG.includes("SPEC-SS-GROUPNAME-01") && vdG.includes("var GROUP_BANKS") &&
    vdG.includes("function genGroupName(avoid)") &&
    vdG.includes("window.__SS_GROUPNAME__ = { next: genGroupName, banks: GROUP_BANKS }"));
  check("groupname: Billy's approved fixed names are in the EN bank",
    ["Reindeer Games", "Elf Chaos", "Santa's Suspects", "Mistletoe Mayhem",
     "Sleigh All Day", "Claus and Effect", "The Naughty List", "Jingle Squad",
     "Tinsel Trouble", "Yule Fools", "Ho Ho Homies", "Elf Surveillance",
     "Wrap Stars", "Feral Elves"].every((n) => vdG.includes('"' + n + '"')));
  check("groupname: ES and PT banks carry their own jokes, not translations",
    vdG.includes('"Operación Turrón"') && vdG.includes('"La Pandilla del Turrón"') &&
    vdG.includes('"Turma do Panetone"') && vdG.includes('"Operação Panetone"'));
  check("groupname: all three packs carry the shuffle button's aria label",
    vdG.includes('groupShuffleAria: "Shuffle a new group name"') &&
    vdG.includes('groupShuffleAria: "Generar otro nombre de grupo"') &&
    vdG.includes('groupShuffleAria: "Gerar outro nome de grupo"') &&
    vdG.includes('shuffleBtn.setAttribute("aria-label", S.groupShuffleAria)'));
  check("groupname: the field arrives prefilled, set directly (no event, no draft write)",
    vdG.includes("groupInput.value = genGroupNameFirst();") &&
    vdG.includes("var groupAuto = true;"));
  check("groupname: a generator-owned value is not draft content and the bridge can land over it",
    vdG.includes('group: groupAuto ? "" : (window.SS_CORE ? window.SS_CORE.stripInvisible(groupInput.value) : groupInput.value).trim()') &&
    vdG.includes("(p.groupForce || !groupInput.value || groupAuto)"));
  check("groupname: shuffle fires a counts-only event — the name never rides it",
    vdG.includes('track("group_name_shuffled", { tool: "secret-santa" })'));
  check("groupname: never labeled AI anywhere in the module",
    !/AI[- ](generated|generator|powered)/i.test(vdG));
  check("groupname: shuffle button geometry — 48px target at the field's right end, text padded clear",
    vdCssG.includes(".vd-groupwrap{position:relative}") &&
    vdCssG.includes(".vd-groupwrap .vd-input{padding-right:58px}") &&
    vdCssG.includes("width:48px;height:48px") &&
    vdCssG.includes(".vd-input.vd-rolling{animation:none}"));
}

// 26. Sample tappable links (SPEC-SS-SAMPLELINKS-01, Nov 23, 2026,
//     Billy's "make the sample show tappable links"): after the
//     sample draw runs, every row shows that person's sample
//     private link as a tappable element in the row itself;
//     tapping it opens the demo reveal sealed for that person
//     only. The Maya-only "Open Maya's sample link" line is
//     removed (one fact, one place); the disclaimer line stays.
//     HARD RULE: the list never displays a pairing — each row's
//     markup names exactly one person, its own. Behavioral
//     proofs (each link opens the correct person's reveal and
//     no one else's, targets >=44px, ES/PT identical behavior)
//     live in the lane's rendered walk; here the wiring and the
//     no-pairing rule are guarded.
{
  const readPg = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const enNames = ["Maya", "Diego", "Sam"];
  const listRows = (src) => {
    const ul = src.match(/<ul class="samplelist">([\s\S]*?)<\/ul>/);
    if (!ul) return [];
    return [...ul[1].matchAll(/<li class="locked">([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  };
  for (const pg of ["index.html", "draw-names-online.html", "secret-santa-generator.html"]) {
    const src = readPg(pg);
    check(`samplelinks ${pg}: all three rows carry a tappable sample link`,
      [0, 1, 2].every((i) => src.includes(`class="slink" data-giver="${i}"`)) &&
      src.includes("SPEC-SS-SAMPLELINKS-01"));
    check(`samplelinks ${pg}: the Maya-only line is gone, the disclaimer stays`,
      !src.includes('id="sampleOpen"') && !src.includes('class="sampleopen"') &&
      src.includes("This is a sample. Nothing here is a real link."));
    check(`samplelinks ${pg}: per-person peek wiring (fillPeek/openPeek, peek ids)`,
      src.includes("function fillPeek(giver)") && src.includes("function openPeek(giver)") &&
      src.includes("window.__SS_SAMPLE__") &&
      src.includes('id="samplePeekLab"') && src.includes('id="sampleFor"') && src.includes('id="sampleHi"'));
    check(`samplelinks ${pg}: link style carries the 44px target`,
      src.includes(".samplelist li .slink{") && src.includes("min-height:44px"));
    const rowsHtml = listRows(src);
    check(`samplelinks ${pg}: list rows never display a pairing`,
      rowsHtml.length === 3 && rowsHtml.every((row, i) =>
        enNames.filter((n) => row.includes(n)).length === 1 && row.includes(enNames[i])));
  }
  const landers = [
    { pg: "amigo-secreto.html", names: ["Valentina", "Diego", "Camila"], label: "Enlace privado de " },
    { pg: "amigo-secreto-online.html", names: ["Mariana", "Diego", "Camila"], label: "Link privado de " },
  ];
  for (const { pg, names, label } of landers) {
    const src = readPg(pg);
    check(`samplelinks ${pg}: all three rows carry a tappable sample link in the page language`,
      [0, 1, 2].every((i) => src.includes(`class="slink" data-giver="${i}"`)) &&
      names.every((n) => src.includes(label + n)) &&
      src.includes("SPEC-SS-SAMPLELINKS-01"));
    check(`samplelinks ${pg}: per-person peek table + wiring (seed-7 MATCH, fillPeek)`,
      src.includes("var MATCH = [1, 2, 0];") && src.includes("function fillPeek(giver)") &&
      src.includes('id="samplePeekLab"') && src.includes('id="sampleMatch"') && src.includes('id="sampleGiftName"'));
    check(`samplelinks ${pg}: link style carries the 44px target`,
      src.includes(".samplelist li .slink{") && src.includes("min-height:44px"));
    const rowsHtml = listRows(src);
    check(`samplelinks ${pg}: list rows never display a pairing`,
      rowsHtml.length === 3 && rowsHtml.every((row, i) =>
        names.filter((n) => row.includes(n)).length === 1 && row.includes(names[i])));
  }
}

// ---------- 27. SPEC-SS-MEASURE-02: measurement gaps closed (Nov 23, 2026) ----------
// The all-buttons engagement audit found: link_copied's kind was
// the channel ("clipboard") for most per-person copies, so they
// could not be counted alone; the start-from-sample press and
// the Draw press were invisible; failed draw validations left
// no trace; the reveal's interests block and gift list had no
// presentation events. These guards pin the instrumentation
// (source level; the hermetic walk proves the live fires).
{
  const readSrc = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const vd = readSrc("variant-draw.js");
  const app = readSrc("app.js");
  // Item 1 — kind taxonomy, module side.
  check("27a vd link_copied kind comes from the copy target", vd.includes('kind: target || "clipboard"'));
  check("27b vd per-person copies pass person-link", (vd.match(/trackShareVia\("clipboard", "person-link"\)/g) || []).length === 2);
  check("27c vd group message maps to all-links", vd.includes('kind === "message" ? "all-links" : kind'));
  // Item 1 — kind taxonomy, app.js side (single funnel).
  check("27d copyKindFor maps every copy kind", app.includes("function copyKindFor(kind, name)") &&
    app.includes('if (name != null) return "person-link";') &&
    app.includes('return "all-links";') && app.includes('return "manage-link";') &&
    app.includes('return "organizer-link";') && app.includes("return null;"));
  check("27e trackShare routes link_copied through copyKindFor", app.includes("var lcKind = copyKindFor(kind, name);") &&
    app.includes("if (lcKind) {"));
  // Item 2 — sample-start press on the button, both handlers.
  check("27f sample_start_pressed fires in both sample-start handlers",
    (app.match(/fleetTrack\("sample_start_pressed", \{ tool: "secret-santa" \}\)/g) || []).length === 2);
  // Item 3 — draw press + validation failures, module form.
  check("27g vd draw_pressed fires at doDraw entry", vd.includes('track("draw_pressed", { tool: "secret-santa" });'));
  check("27h vd validation reasons are the coarse set", vd.includes('reason: "too-few-names"') &&
    vd.includes('reason: "other"') && vd.includes('reason: "exclusions-conflict"'));
  check("27i vd draw_pressed precedes the first validation", vd.indexOf('track("draw_pressed"') < vd.indexOf('reason: "too-few-names"'));
  // Item 3 — draw press + validation failures, wizard (legacy surface).
  check("27j wizard draw presses route through trackDrawPress", (app.match(/trackDrawPress\(\)/g) || []).length >= 4);
  check("27k wizard validation reasons wired", app.includes('trackDrawInvalid("too-few-names")') &&
    app.includes('trackDrawInvalid("exclusions-conflict")') &&
    (app.match(/trackDrawInvalid\("other"\)/g) || []).length === 2);
  check("27l press/invalid helpers fire the exact event names", app.includes('fleetTrack("draw_pressed", { tool: "secret-santa" })') &&
    app.includes('fleetTrack("draw_validation_failed", { tool: "secret-santa", reason: reason })'));
  // Item 4 — reveal section presentation, once per view.
  check("27m gift list + interests presentation events fire at unwrap", app.includes('fleetTrack("gift_list_viewed"') &&
    app.includes('fleetTrack("interests_section_viewed"') && app.includes("sectionViewsFired"));
  // Item 5 — nudge event spellings at their fire sites (code-side
  // confirmation; production firing was proven live Nov 23).
  check("27n manage_nudge fires at its one remaining fire site (the row Nudge, Nov 30 dedupe)",
    (app.match(/fleetTrack\("manage_nudge"/g) || []).length === 1 &&
    !app.includes('surface: "still_waiting"'));
  check("27o manage_group_reminder fire site intact", (app.match(/fleetTrack\("manage_group_reminder"/g) || []).length === 1);
  // Payload hygiene: none of the new events carries a name-shaped prop.
  check("27p new events carry counts/enums only", !/draw_pressed[\s\S]{0,120}(name|link|token)/.test(app) &&
    !/draw_pressed[\s\S]{0,120}(name|link|token)/.test(vd));
}

// ---------- 28. SPEC-SS-REVEALBATCH-01: reveal batch + handback landing (Nov 23, 2026) ----------
// Item 1: gift ideas directly under the match; the organize card
// after them. Item 2: a persistent saved line under the interest
// chips. Item 3: an already-unwrapped link skips the ceremony.
// Item 4: the hand-back landing puts the clicker inside an EMPTY
// form (no roster prefill through a recipient link, ever), in
// view and focused, and the draw it leads to carries
// start_source "handback" so click->start is countable.
{
  const readSrc = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const idx = readSrc("index.html");
  const app = readSrc("app.js");
  const vd = readSrc("variant-draw.js");
  const es = readSrc("i18n-es.js");
  const pt = readSrc("i18n-pt.js");
  // Item 1 — order (the section-17/item-2 guards pin the full
  // chain; here: gifts precede the card, card precedes the doors).
  check("28a gift label sits directly under the match, card after the all-ideas list",
    idx.indexOf('id="giftLabel"') > idx.indexOf('id="gotName"') &&
    idx.indexOf('id="giftLabel"') < idx.indexOf('id="ownDrawAfterGifts"') &&
    idx.indexOf('id="allPicks"') < idx.indexOf('id="ownDrawAfterGifts"'));
  // Item 2 — saved line element + painter + localized strings.
  check("28b saved line element lives under the chips",
    idx.indexOf('id="interestSavedLine"') > idx.indexOf('id="interestChips"') &&
    idx.indexOf('id="interestSavedLine"') < idx.indexOf('id="interestSaveNote"'));
  check("28c paintSaved reflects picks, surprise, and the empty state",
    app.includes("function paintSaved()") && app.includes('savedLine.hidden = true; return;') &&
    app.includes('T("reveal.interests_saved_surprise")') && app.includes('TF("reveal.interests_saved", { list: list })'));
  check("28d saved-line strings exist in ES and PT packs",
    es.includes('"reveal.interests_saved"') && es.includes('"reveal.interests_saved_surprise"') && es.includes('"reveal.interests_saved_and": "y"') &&
    pt.includes('"reveal.interests_saved"') && pt.includes('"reveal.interests_saved_surprise"') && pt.includes('"reveal.interests_saved_and": "e"'));
  check("28e paint() drives the saved line (toggles + failure revert)",
    app.includes("paintSaved();\n      }"));
  // Item 3 — skip ceremony wiring.
  check("28f short reveal checks progress before rendering, fail-open",
    app.includes('PROGRESS_API + "?d=" + encodeURIComponent(trk.d) + "&ks=" + encodeURIComponent(trk.k)') &&
    app.includes("settle(!!(p && p.r))") && app.includes("setTimeout(function () { settle(false); }, 1500);"));
  check("28g initReveal runs doPeek directly when skipCeremony is set",
    app.includes("if (extra && extra.skipCeremony) {") && app.includes('el("revealCover").hidden = true;\n      doPeek();'));
  // Item 4 — no roster through a recipient link + landing + attribution.
  check("28h hand-back landings never apply names (stash or remote)",
    app.includes('var isHandback = effSource === "handback-roster"') && app.includes("if (!isHandback) {"));
  check("28i hand-back landing scrolls into the form and marks the source",
    app.includes('vdApply({ startSource: "handback" })') && app.includes("landInDrawForm();") &&
    app.includes("function landInDrawForm()") && app.includes('window.__SS_VDRAW_SCROLL__'));
  check("28j focus follows the sample-scroll discipline (fine pointer, 700ms settle)",
    app.includes('window.matchMedia("(pointer: fine)").matches') &&
    app.includes('document.querySelector("[data-vdraw] .vd-name")'));
  check("28k module claims the handback source on the first started draw only",
    vd.includes('if (p.startSource === "handback") pendingStartSource = "handback";') &&
    vd.includes('if (pendingStartSource) { drawSource = pendingStartSource; pendingStartSource = null; }') &&
    vd.includes('start_source: drawSource'));
  check("28l handback_clicked firing is unchanged (consumed landings only)",
    (app.match(/fleetTrack\("handback_clicked"/g) || []).length === 1);
}

// ---------- 29. SPEC-SS-GLIMPSE-01: sample interests glimpse (Nov 23, 2026) ----------
// The sample demo reveal gains a STATIC glimpse of the interests
// ask a real link carries (Part 4's shipped wording): heading,
// line, the 12 chip topics as plain spans — never buttons, never
// a save loop — plus one caption in the sample's aside voice,
// filled per sample person. The walk proves no /interests POST
// fires from the demo.
{
  const readSrc = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const enPages = ["index.html", "draw-names-online.html", "secret-santa-generator.html"];
  const enChips = ["Surprise me", "Cooking", "Tech", "Outdoors", "Games", "Fitness", "Travel", "Cozy things", "Books", "Science", "Music", "Gardening"];
  for (const f of enPages) {
    const src = readSrc(f);
    const block = src.slice(src.indexOf('class="intglimpse"'), src.indexOf('id="sampleIntCaption"') + 200);
    check("29 " + f + ": glimpse present with the real ask's wording",
      src.includes('id="sampleIntCaption"') && src.includes("Want gift ideas that fit you?") &&
      src.includes("The organizer can see that you added something, never what."));
    check("29 " + f + ": all 12 topics as static spans, no button in the glimpse",
      enChips.every((c) => block.includes("<span>" + c + "</span>")) && !block.includes("<button"));
    check("29 " + f + ": caption is filled per giver from NAMES",
      src.includes('"In a real link, " + NAMES[giver] + " also picks what they\'re into'));
    check("29 " + f + ": static chip styling shipped", src.includes(".intchips span{"));
  }
  const es = readSrc("amigo-secreto.html");
  const esChips = ["Sorpréndeme", "Cocina", "Tecnología", "Aire libre", "Juegos", "Ejercicio", "Viajes", "Cosas acogedoras", "Libros", "Ciencia", "Música", "Jardinería"];
  const esBlock = es.slice(es.indexOf('class="intglimpse"'), es.indexOf('id="sampleIntCaption"') + 200);
  check("29 ES: glimpse present with the shipped ES ask wording",
    es.includes('id="sampleIntCaption"') && es.includes("¿Quieres ideas de regalo pensadas para ti?") &&
    es.includes("El organizador puede ver que agregaste algo, nunca qué."));
  check("29 ES: all 12 topics as static spans, no button in the glimpse",
    esChips.every((c) => esBlock.includes("<span>" + c + "</span>")) && !esBlock.includes("<button"));
  check("29 ES: caption is filled per giver", es.includes('"En un enlace real, " + name + " también elige lo que le gusta'));
  const pt = readSrc("amigo-secreto-online.html");
  const ptChips = ["Me surpreenda", "Cozinha", "Tecnologia", "Ar livre", "Jogos", "Exercícios", "Viagens", "Coisas aconchegantes", "Livros", "Ciência", "Música", "Jardinagem"];
  const ptBlock = pt.slice(pt.indexOf('class="intglimpse"'), pt.indexOf('id="sampleIntCaption"') + 200);
  check("29 PT: glimpse present with the shipped PT ask wording",
    pt.includes('id="sampleIntCaption"') && pt.includes("Quer ideias de presente que combinam com você?") &&
    pt.includes("O organizador pode ver que você adicionou algo, nunca o quê."));
  check("29 PT: all 12 topics as static spans, no button in the glimpse",
    ptChips.every((c) => ptBlock.includes("<span>" + c + "</span>")) && !ptBlock.includes("<button"));
  check("29 PT: caption is filled per giver", pt.includes('"Num link real, " + name + " também escolhe do que gosta'));
  const llms = readSrc("llms-full.txt");
  check("29 llms-full mirrors the glimpse (heading, chips line, caption)",
    llms.includes("Want gift ideas that fit you?") &&
    llms.includes("Surprise me · Cooking · Tech · Outdoors") &&
    llms.includes("In a real link, Maya also picks what they're into, so their Santa sees gift ideas for them."));
}


// ---------- 30. SPEC-SS-INVITE-01: message family rewrite (Nov 23, 2026) ----------
// Billy approved the new per-person invite verbatim ("🎅 You're in!
// {group} Secret Santa is on…") and pre-approved same-pass rewrites
// of the group announcement, the per-person nudge/reminder, and the
// group reminder ("ship changes, don't wait for me"). Guards: the
// new text renders in all three languages and both builders; the
// honesty pair (shows only your match / anyone with the link can
// open it) survives in every per-person message; group-facing
// templates stay link-free; the unnamed-group fallbacks render
// cleanly (no dangling possessive, no double space); the old
// templates are gone from all four files.
// Nov 23 (later): Billy swapped the family's fixed opener from
// the tree to Santa (🎄 -> 🎅) across every template above; the
// group-name banks keep their own varied emoji, tree included.
{
  const appI = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const esI = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptI = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const vdI = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const raw = (src, key) => (src.match(new RegExp('"' + key.replace(/\./g, "\\.") + '": "([^"]*)"')) || [])[1] || "";

  check("30 invite: app.js both builders carry the personal-greeting invite fallback, named and unnamed",
    (appI.match(/Tap it to reveal who you got/g) || []).length === 4 &&
    (appI.match(/! 🎅 You're in — Secret Santa is on, budget/g) || []).length === 2 &&
    (appI.match(/! 🎅 You're in — /g) || []).length === 4 &&
    (appI.match(/TF\("messages\.per_person_with_group"/g) || []).length === 2 &&
    (appI.match(/TF\("messages\.per_person_no_group"/g) || []).length === 2);
  check("30 invite: packs open with the personal greeting, carry name/group/budget/link and the line breaks",
    ["messages.per_person_with_group", "messages.per_person_no_group"].every((k) => {
      const a = raw(esI, k), b = raw(ptI, k);
      return a.startsWith("Hola {name}!") && b.startsWith("Oi {name}!") &&
        a.includes("{budget}") && a.includes("{url}") && a.includes("{url}\\n") && a.includes("{name}") &&
        b.includes("{budget}") && b.includes("{url}") && b.includes("{url}\\n") && b.includes("{name}");
    }) && raw(esI, "messages.per_person_with_group").includes("{group}") &&
      raw(ptI, "messages.per_person_with_group").includes("{group}"));
  check("30 invite: honesty pair present in the packs (ES and PT)",
    raw(esI, "messages.per_person_with_group").includes("Solo muestra tu asignación") &&
    raw(esI, "messages.per_person_with_group").includes("quien tenga el enlace puede abrirlo") &&
    raw(ptI, "messages.per_person_with_group").includes("Ele mostra só a sua combinação") &&
    raw(ptI, "messages.per_person_with_group").includes("quem tiver o link pode abrir"));
  check("30 invite: variant personMsg carries the personal-greeting text in EN, ES and PT",
    vdI.includes("🎅 You're in — \" + g + \" Secret Santa is on, budget") &&
    (vdI.match(/" \+ name \+ "! 🎅/g) || []).length === 6 &&
    vdI.includes("Tap it to reveal who you got") &&
    vdI.includes("Tócalo para descubrir a quién te tocó") &&
    vdI.includes("Toque para descobrir quem você tirou"));
  check("30 invite: no share path passes the SEO page title (document.title) as the share title",
    !vdI.includes("title: document.title") && vdI.includes("title: SHARE_TITLE") &&
    !appI.includes("title: document.title"));
  check("30 announcement: link-free, names the group, tells the group to watch for their private link (all builders/languages)",
    appI.includes("Watch your messages: I'll send each of you your own private link") &&
    vdI.includes("Watch your messages: I'll send each of you your own private link") &&
    vdI.includes("Estén atentos a sus mensajes") && vdI.includes("Fiquem de olho nas mensagens") &&
    ["messages.group_message_with_group", "messages.group_message_no_group"].every((k) =>
      !/http|\{url\}/.test(raw(esI, k)) && !/http|\{url\}/.test(raw(ptI, k)) &&
      raw(esI, k).includes("{budget}") && raw(ptI, k).includes("{budget}")) &&
    raw(esI, "messages.group_message_with_group").includes("{group}") &&
    raw(ptI, "messages.group_message_with_group").includes("{group}"));
  check("30 nudge: warmer open, only that person's link, honesty pair (EN fallback + packs)",
    appI.includes("your private link is still waiting for you") &&
    appI.includes('TF("messages.nudge"') &&
    raw(esI, "messages.nudge").includes("{name}") && raw(esI, "messages.nudge").includes("{url}") &&
    raw(esI, "messages.nudge").includes("Solo muestra tu asignación") &&
    raw(esI, "messages.nudge").includes("quien tenga el enlace puede abrirlo") &&
    raw(ptI, "messages.nudge").includes("{name}") && raw(ptI, "messages.nudge").includes("{url}") &&
    raw(ptI, "messages.nudge").includes("Ele mostra só a sua combinação") &&
    raw(ptI, "messages.nudge").includes("quem tiver o link pode abrir"));
  check("30 group reminder: {names} kept, warmer wording, EN fallback updated",
    raw(esI, "messages.group_reminder").startsWith("Hola a todos 🎅") &&
    raw(ptI, "messages.group_reminder").startsWith("Olá a todos 🎅") &&
    appI.includes("still haven't opened their private links") &&
    !appI.includes("still need to open their private links"));
  const OLD = ["You're in a Secret Santa draw on Pick My Secret Santa",
    "Secret Santa draw on Pick My Secret Santa, budget",
    "Estás en el amigo secreto de", "Estás en un sorteo de amigo secreto en Pick My Secret Santa",
    "Você está no amigo secreto de", "Você está em um sorteio de amigo secreto no Pick My Secret Santa",
    "a nudge from your Secret Santa organizer", "Your private link is still unopened",
    "don't forward it",
    "Our Secret Santa draw on Pick My Secret Santa is done",
    "Nuestro sorteo de amigo secreto en Pick My Secret Santa ya está hecho",
    "Nosso sorteio de amigo secreto no Pick My Secret Santa já foi feito"];
  check("30 group-link share message: warm open, the group link only, tap-your-name instruction (fallback + packs)",
    appI.includes("🎅 Secret Santa is on! The names are drawn. Here is the group link: ") &&
    raw(esI, "group_link.share_msg").startsWith("🎅") && raw(esI, "group_link.share_msg").includes("{url}") &&
    raw(ptI, "group_link.share_msg").startsWith("🎅") && raw(ptI, "group_link.share_msg").includes("{url}"));
  check("30 nudge: the EN fallback itself carries the interests clause and the honesty pair",
    (() => { const s = appI.slice(appI.indexOf("function nudgeText"), appI.indexOf("function nudgeText") + 1200);
      return s.includes("add what you're into so your Santa gets gift ideas for you") &&
        s.includes("anyone with the link can open it"); })());
  check("30 old templates are gone from all four files",
    [appI, esI, ptI, vdI].every((s) => OLD.every((o) => !s.includes(o))));
  check("30 the Santa opener replaced the tree in every message template (banks and fixtures keep theirs)",
    (appI.match(/🎄/g) || []).length === 0 &&
    (esI.match(/🎄/g) || []).length === 0 &&
    (ptI.match(/🎄/g) || []).length === 0 &&
    // GROUPNAME-03 (later Nov 23): the tree also survives as the
    // keyword map's matched emoji for tinsel/Christmas-themed
    // group names — 3 bank entries + 3 map values, all bank-side.
    (vdI.match(/🎄/g) || []).length === 6 &&
    vdI.includes("🎄 Tinsel Trouble") && vdI.includes("🎄 Caos Navideño") && vdI.includes("🎄 Bagunça Natalina") &&
    vdI.includes('["Tinsel", "🎄"]') && vdI.includes('["Navideñ", "🎄"]') && vdI.includes('["Natalin", "🎄"]') &&
    appI.includes("Hi everyone 🎅 A quick Secret Santa reminder") &&
    appI.includes("🎅 A quick reminder from your Secret Santa organizer") &&
    raw(esI, "messages.nudge").includes("🎅") && raw(ptI, "messages.nudge").includes("🎅") &&
    raw(esI, "messages.group_reminder").includes("🎅") && raw(ptI, "messages.group_reminder").includes("🎅"));
}


// ---------- 31. SPEC-SS-GROUPNAME-02: family + office flavors, emoji sprinkle (Nov 23, 2026) ----------
// Billy, dogfooding the generator ("Rogue Plotters 2026"): group
// names should sometimes carry a matching emoji, and the banks
// should speak to family/friends groups AND company teams. The
// flavors interleave in one pool (the form cannot know the group
// type); a curated emoji set per language carries ONE matching
// emoji at the start; the picker takes that set about one roll
// in three. Behavioral proofs (sampled share in band, family and
// office names in sampled output, emoji intact in the field and
// inside a generated invite) live in the lane's rendered walk.
{
  const vd2 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const bankRegion = vd2.slice(vd2.indexOf("var GROUP_BANKS"), vd2.indexOf("function pickOf"));
  const emojiArrays = [...bankRegion.matchAll(/emoji: \[([\s\S]*?)\],/g)]
    .map((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((s) => s[1]));

  check("31 banks: family fixed entries ship in all three languages",
    ["Cousin Chaos", "The Sibling Syndicate", "Grandma's Cookie Crew", "The In-Law League",
     "Family Group Chat", "The Cousin Council", "Sibling Shenanigans",
     "Primos Traviesos", "El Consejo de Primos", "Hermanos del Lío", "La Mesa Familiar",
     "El Grupo de la Familia", "El Club de los Suegros", "Abuelos Traviesos",
     "Primos Sapecas", "O Conselho dos Primos", "Irmãos da Bagunça", "A Mesa da Família",
     "Grupo da Família", "O Clube dos Sogros", "Família do Panetone"]
      .every((n) => bankRegion.includes('"' + n + '"')));
  check("31 banks: office fixed entries ship in all three languages",
    ["Break Room Bandits", "Watercooler Wrappers", "The Standup Schemers", "Q4 Carolers",
     "The Paperclip Plotters", "Inbox Elves", "The Coffee Break Club",
     "La Pausa del Café", "Charlas del Dispensador", "La Reunión Exprés",
     "Villancicos de Oficina", "El Equipo del Viernes", "Correos Traviesos",
     "Turma do Cafezinho", "Papo do Bebedouro", "Reunião Relâmpago", "Clube do Grampeador",
     "Coral do Fim de Ano", "Turma do Fechamento", "E-mails Sapecas"]
      .every((n) => bankRegion.includes('"' + n + '"')));
  check("31 banks: combinatorial vocabulary carries the family and office flavors",
    ['"Cousins", "Siblings", "In-Laws", "Coworkers", "Teammates"',
     '"Watercooler", "Paperclip"', '"Coffee", "Inbox", "Q4"',
     '"Primos", "Hermanos", "Abuelos", "Suegros", "Compañeros", "Equipos"',
     '"Primos", "Irmãos", "Avós", "Sogros", "Colegas", "Times"']
      .every((s) => bankRegion.includes(s)));
  check("31 banks: office stays kind — no boss or named-role jokes anywhere in the banks",
    !/boss|jefe|chefe|manager|gerente/i.test(bankRegion));
  check("31 emoji: all three banks carry a curated emoji set of 12+ entries",
    emojiArrays.length === 3 && emojiArrays.every((a) => a.length >= 12),
    emojiArrays.map((a) => a.length));
  check("31 emoji: every entry starts with exactly one emoji, then a space, then the name",
    emojiArrays.every((a) => a.every((s) => {
      const chars = [...s];
      const pict = chars.filter((ch) => /\p{Extended_Pictographic}/u.test(ch)).length;
      let i = 1;
      if (chars[i] === "\uFE0F") i++;
      return pict === 1 && /\p{Extended_Pictographic}/u.test(chars[0]) && chars[i] === " ";
    })));
  check("31 emoji: the sets span the chaos, family and office flavors in every language",
    emojiArrays.every((a) =>
      a.some((s) => /🐧|🦌|🧝|⛄|🎅/.test(s)) &&
      a.some((s) => /📱|🏠/.test(s)) &&
      a.some((s) => /☕|💧|💻|📎|🗓️|📧/.test(s))));
  check("31 emoji: the picker takes the emoji set about one roll in three, inside the no-repeat build",
    vd2.includes("if (B.emoji && Math.random() < 1 / 3) { name = pickOf(B.emoji); }") &&
    vd2.includes('if (name.length <= 52 && Math.random() < 0.18) name += " " + year;'));
  check("31 emoji: representative matched pairs ship (penguin, reindeer, elf, snowman, paperclip)",
    ["🐧 Penguin Chaos", "🦌 Reindeer Games", "🧝 Elf Surveillance", "⛄ Snowman Shenanigans",
     "📎 Paperclip Plotters", "🐧 Pingüinos Traviesos", "🦌 Renos Locos", "🧝 Duendes en Fuga",
     "⛄ Muñecos de Nieve Traviesos", "📎 El Club del Clip", "🐧 Pinguins Doidos",
     "🦌 Renas Doidas", "🧝 Elfos em Fuga", "⛄ Bonecos de Neve Bagunceiros", "📎 Clube do Clipe"]
      .every((n) => bankRegion.includes('"' + n + '"')));
}

// 32. Sample link fix + sample-start press parity (SPEC-SS-SAMPLELINKFIX-01
//     + SPEC-SS-MEASURE-03, Nov 23, 2026). Bug: a sample run landing
//     after a mid-run link tap refilled the open peek with giver 0
//     (Maya) — finish() called fillPeek(0) unconditionally. And
//     sample_start_pressed fired only in app.js's Start-from-the-
//     sample handlers, never on a sample run itself.
{
  const readSite32 = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const enPages32 = ["index.html", "draw-names-online.html", "secret-santa-generator.html"];
  const enSrc32 = enPages32.map(readSite32);
  check("32a finish() refills the open peek for its own person on all EN sample pages",
    enSrc32.every((s) => s.includes("fillPeek(peek.hidden ? 0 : peekGiver);")));
  check("32b no EN sample page still refills giver 0 unconditionally",
    enSrc32.every((s) => !s.includes("fillPeek(0);")));
  check("32c each EN peek fill is parameterized by the tapped giver (greeting + match)",
    enSrc32.every((s) => s.includes("var receiver = curAssignment[giver];") &&
      s.includes('"Hi " + NAMES[giver]') && s.includes("NAMES[receiver]")));
  const seed7 = CORE.drawGroup(3, [], 7);
  check("32d the known dealt assignment (seed 7, 3 names) is the shipped [1,2,0]",
    JSON.stringify(seed7) === JSON.stringify([1, 2, 0]), seed7);
  const names32 = ["Maya", "Diego", "Sam"];
  check("32e under the known assignment every giver's reveal names that giver and only their match",
    names32.every((n, g) => seed7[g] !== g && names32[seed7[g]] !== n) &&
    JSON.stringify(names32.map((n, g) => names32[seed7[g]])) ===
    JSON.stringify(["Diego", "Sam", "Maya"]));
  check("32f the lander peek tables carry the same known assignment",
    ["amigo-secreto.html", "amigo-secreto-online.html"].every((f) =>
      readSite32(f).includes("var MATCH = [1, 2, 0];")));
  check("32g sample_start_pressed fires at the sample run's fire site on every EN page",
    enSrc32.every((s) => {
      const demo = s.indexOf('fleetTrack("sample_demo_start", { tool: "secret-santa", demo: true, people_count: 3 });');
      const press = s.indexOf('fleetTrack("sample_start_pressed", { tool: "secret-santa" });');
      return demo > -1 && press > demo && press - demo < 800 &&
        s.lastIndexOf('if (!auto && typeof fleetTrack === "function") {', demo) > -1 &&
        s.lastIndexOf('if (!auto && typeof fleetTrack === "function") {', demo) ===
        s.lastIndexOf('if (!auto && typeof fleetTrack === "function") {', press);
    }));
  check("32h the query pages' own Start-from-the-sample wiring fires it too (homepage rides the app.js bridge)",
    ["draw-names-online.html", "secret-santa-generator.html"].every((f) => {
      const s = readSite32(f);
      return (s.match(/fleetTrack\("sample_start_pressed", \{ tool: "secret-santa" \}\)/g) || []).length === 2 &&
        s.includes('startBtn.addEventListener("click", function () {\n    /* SPEC-SS-MEASURE-03');
    }) &&
    (readSite32("index.html").match(/fleetTrack\("sample_start_pressed", \{ tool: "secret-santa" \}\)/g) || []).length === 1);
}

// 33. SPEC-SS-GROUPNAME-03: deterministic keyword-matched emoji +
//     emoji-first initial prefill + group-name hint (Nov 23, 2026).
//     Billy, after three emoji-less prefills in a row ("Claus and
//     Effect", "Secret Santa Society", "Rogue Reindeer"): "But
//     shouldn't a penguin name get a penguin emoji?" Pairing is
//     now a rule, not pool luck: a keyword map per language pairs
//     a name's own theme with its emoji, and every generated name
//     carrying a mapped keyword leaves the picker wearing it.
//     The initial prefill always carries an emoji (re-roll the
//     full pool, then the curated set, then a plain name rather
//     than a blank). Shuffles keep rolling the full pool. The
//     keyword→emoji map is encoded HERE as well as in the module,
//     so a future bank edit that adds a themed name without its
//     pairing fails this suite.
{
  const vd3 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCss3 = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  const region3 = vd3.slice(vd3.indexOf("var GROUP_BANKS"), vd3.indexOf("var LINKS_API"));
  const load3 = (PT, ES) => new Function("PT", "ES",
    region3 + "\nreturn { banks: GROUP_BANKS, map: GROUP_EMOJI_MATCH, next: genGroupName, first: genGroupNameFirst, matchName: matchGroupEmoji };")(PT, ES);
  const LANGS3 = [["EN", false, false], ["ES", false, true], ["PT", true, false]];
  const MAPS3 = {
    EN: [["Paperclip", "📎"], ["Inbox", "📧"], ["Watercooler", "💧"], ["Standup", "💻"],
      ["Break Room", "☕"], ["Coffee", "☕"], ["Q4", "🗓️"], ["Reindeer", "🦌"],
      ["Penguin", "🐧"], ["Snowm", "⛄"], ["Elves", "🧝"], ["Elf", "🧝"],
      ["Cookie", "🍪"], ["Gingerbread", "🍪"], ["Sleigh", "🛷"], ["Jingl", "🔔"],
      ["Tinsel", "🎄"], ["Gift", "🎁"], ["Star", "⭐"], ["Snowflake", "❄️"],
      ["Claus", "🎅"], ["Santa", "🎅"]],
    ES: [["Grapadora", "📎"], ["Clip", "📎"], ["Correos", "📧"], ["Dispensador", "💧"],
      ["Reunión", "💻"], ["Café", "☕"], ["Renos", "🦌"], ["Pingüinos", "🐧"],
      ["Muñecos de Nieve", "⛄"], ["Duendes", "🧝"], ["Elfos", "🧝"], ["Galletas", "🍪"],
      ["Calcetín", "🧦"], ["Navideñ", "🎄"], ["Papá Noel", "🎅"], ["Santa", "🎅"]],
    PT: [["Grampeador", "📎"], ["Clipe", "📎"], ["E-mail", "📧"], ["Bebedouro", "💧"],
      ["Reunião", "💻"], ["Cafezinho", "☕"], ["Café", "☕"], ["Renas", "🦌"],
      ["Pinguins", "🐧"], ["Bonecos de Neve", "⛄"], ["Elfos", "🧝"], ["Duendes", "🧝"],
      ["Biscoito", "🍪"], ["Trenó", "🛷"], ["Natalin", "🎄"], ["Noel", "🎅"]]
  };
  const pict3 = /^\p{Extended_Pictographic}/u;
  const bare3 = (n) => n.replace(/^\p{Extended_Pictographic}\uFE0F? /u, "").replace(/ \d{4}$/, "");
  const mapped3 = (bare, map) => { for (const [kw, em] of map) if (bare.includes(kw)) return em; return ""; };

  check("33 map: the shipped keyword→emoji map equals the test-encoded map in all three languages",
    LANGS3.every(([lang, PT, ES]) => JSON.stringify(load3(PT, ES).map) === JSON.stringify(MAPS3[lang])));
  check("33 banks: the matched-emoji additions ship in the curated sets",
    ["🧝 Elf Chaos", "🛷 Sleigh All Day", "🎅 Claus and Effect", "🔔 Jingle Squad",
     "⭐ Wrap Stars", "🦌 The Reindeer Union", "🎅 Santa's Accomplices", "🍪 The Cookie Crew",
     "🎅 Secret Santa Society", "🧝 Feral Elves",
     "🧝 Elfos Descontrolados", "🧝 Duendes Anónimos", "🧝 Los Duendes Glotones",
     "🎅 Santa y los Sospechosos", "🧦 El Club del Calcetín",
     "🛷 A Gangue do Trenó", "🛷 A Turma do Trenó", "🎅 Noel e Seus Cúmplices",
     "🧝 Sindicato dos Elfos", "🧝 Duendes Anônimos"]
      .every((n) => region3.includes('"' + n + '"')));
  check("33 banks: no bank entry carrying a mapped keyword ships without its matched emoji",
    LANGS3.every(([lang, PT, ES]) => {
      const M = load3(PT, ES), map = MAPS3[lang];
      const entries = [...M.banks.fixed, ...M.banks.emoji, ...M.banks.adj, ...M.banks.noun,
        ...M.banks.stem, ...M.banks.possNoun];
      return entries.every((e) => {
        const em = mapped3(e, map);
        return !em || M.matchName(e).startsWith(em);
      }) && M.banks.emoji.every((e) => {
        const em = mapped3(bare3(e), map);
        return !em || e.startsWith(em);
      });
    }));
  check("33 picker: every sampled roll carrying a mapped keyword wears its matched emoji (3,000 rolls per language)",
    LANGS3.every(([lang, PT, ES]) => {
      const M = load3(PT, ES), map = MAPS3[lang];
      for (let i = 0; i < 3000; i++) {
        const n = M.next(null), em = mapped3(bare3(n), map);
        if (em && !n.startsWith(em)) return false;
        if (pict3.test(bare3(n))) return false; // never a second emoji behind the first
      }
      return true;
    }));
  check("33 prefill: the first name always carries an emoji (300 per language)",
    LANGS3.every(([lang, PT, ES]) => {
      const M = load3(PT, ES);
      for (let i = 0; i < 300; i++) if (!pict3.test(M.first())) return false;
      return true;
    }));
  check("33 prefill: the fallback chain ships (curated set direct, never a blank field)",
    vd3.includes("if (!startsWithEmoji(name) && GROUP_BANKS.emoji && GROUP_BANKS.emoji.length)") &&
    vd3.includes("name = pickOf(GROUP_BANKS.emoji);") &&
    vd3.includes("groupInput.value = genGroupNameFirst();"));
  check("33 shuffle: the full pool still rolls — plain names still land and the 1-in-3 curated branch is untouched",
    vd3.includes("if (B.emoji && Math.random() < 1 / 3) { name = pickOf(B.emoji); }") &&
    vd3.includes("var next = genGroupName(groupInput.value || null);") &&
    LANGS3.every(([lang, PT, ES]) => {
      const M = load3(PT, ES);
      let plain = 0, emojiN = 0;
      for (let i = 0; i < 3000; i++) { if (pict3.test(M.next(null))) emojiN++; else plain++; }
      return plain > 100 && emojiN > 900;
    }));
  check("33 hint: the group-name hint line RENDERS under the group field in all three packs (restored by SPEC-SS-GROUPHINT-02, Dec 6, 2026 — Billy circled the field and asked for the guidance back; the Dec 5 retirement is reversed)",
    vd3.includes('groupHint: "Your family, team, or company name — or roll the dice for a fun one."') &&
    vd3.includes('groupHint: "El nombre de tu familia, equipo o empresa — o toca el dado para uno divertido."') &&
    vd3.includes('groupHint: "O nome da sua família, equipe ou empresa — ou toque no dado para um divertido."') &&
    vd3.includes('form.appendChild(el("p", "vd-grouphint", S.groupHint));') &&
    vdCss3.includes(".vd-grouphint{font-size:15px;color:var(--muted,#5c6650)"));
}

// 34. Form friction + quotable block + private-link checkmark
//     (Nov 24, 2026, Billy's dogfood + Copilot pass): the group-name
//     hint grows to 15px; the paste placeholders say lines OR commas
//     (the parser already split on both); the paste button and panel
//     move above the name rows (REVERSED Dec 6, 2026 — they sit
//     below the rows again, see the paste check in this block and
//     block 40); the two money pages gain one
//     quotable how-it-works Q as the FIRST FAQ schema item, storage
//     sentence included; and the shared claim strip gains the
//     private-link checkmark in all three languages.
{
  const vd34 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCss34 = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("34 hint: the group-name hint renders at 15px",
    vdCss34.includes(".vd-grouphint{font-size:15px;color:var(--muted,#5c6650)"));
  check("34 paste: placeholders name lines or commas in all three packs",
    vd34.includes('pastePh: "Paste the names here, one on each line or separated by commas"') &&
    vd34.includes('pastePh: "Pega los nombres aquí, uno por línea o separados por comas"') &&
    vd34.includes('pastePh: "Cole os nomes aqui, um por linha ou separados por vírgulas"'));
  check("34 paste: button and panel sit BELOW the name rows, right after add-person (SPEC-SS-PASTEBELOW-01, Dec 6, 2026 — Billy's annotated screenshot reversed the Nov 24 above-rows placement: typing first, paste underneath)",
    vd34.includes("form.insertBefore(pasteBtn, addBtn.nextSibling);") &&
    vd34.includes("form.insertBefore(pastePanel, pasteBtn.nextSibling);") &&
    !vd34.includes("form.insertBefore(pasteBtn, peopleBox);") &&
    !vd34.includes("form.insertBefore(pastePanel, peopleBox);") &&
    vd34.includes("form.appendChild(addBtn);") &&
    vd34.includes("form.appendChild(peopleBox);"));
  const ANS34 = "One person adds the names and runs the draw. Each person then gets a private link that shows only their own match, so the organizer can join the draw without seeing anyone's match. There is no sign-up and no email from anyone. To make the private links work, the names and matches are stored on our server, in a form we can read. Each short link deletes itself after 13 months.";
  const faqOf = (f) => {
    const h = fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
    for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      let ld; try { ld = JSON.parse(m[1]); } catch { continue; }
      const nodes = Array.isArray(ld?.["@graph"]) ? ld["@graph"] : [ld];
      for (const n of nodes) if (n && n["@type"] === "FAQPage") return n.mainEntity;
    }
    return null;
  };
  const genFaq = faqOf("secret-santa-generator.html");
  check("34 quote: generator FAQ opens with the how-it-works Q and the mandated answer",
    !!genFaq && genFaq[0].name === "How does this Secret Santa generator work?" &&
    genFaq[0].acceptedAnswer.text === ANS34 &&
    genFaq.filter((q) => q.name === "How does this Secret Santa generator work?").length === 1);
  const dnoFaq = faqOf("draw-names-online.html");
  check("34 quote: draw-names FAQ opens with the how-it-works Q and the mandated answer",
    !!dnoFaq && dnoFaq[0].name === "How does drawing names online work?" &&
    dnoFaq[0].acceptedAnswer.text === ANS34 &&
    dnoFaq.filter((q) => q.name === "How does drawing names online work?").length === 1);
  const stripOf = (f) => {
    const h = fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
    const m = h.match(/<p class="claimstrip">([\s\S]*?)<\/p>/);
    return m ? m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
  };
  check("34 strip: EN pages carry the private-link checkmark before the organizer check",
    ["index.html", "share.html", "draw-names-online.html", "secret-santa-generator.html"]
      .every((f) => stripOf(f) === "✓ No sign-up · ✓ No emails · ✓ Private link per person · ✓ Organizer can join without seeing the matches"));
  check("34 strip: ES and PT landers carry their private-link checkmark",
    stripOf("amigo-secreto.html") === "✓ Sin registro · ✓ Sin correos · ✓ Enlace privado por persona · ✓ El organizador puede participar sin ver las asignaciones" &&
    stripOf("amigo-secreto-online.html") === "✓ Sem cadastro · ✓ Sem e-mails · ✓ Link privado por pessoa · ✓ O organizador pode participar sem ver as combinações");
  const es34 = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const pt34 = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  check("34 strip: both packs carry the new strip and no pack keeps the old one",
    es34.includes("✓ Enlace privado por persona") && pt34.includes("✓ Link privado por pessoa") &&
    !es34.includes("✓ Sin correos · ✓ El organizador") && !pt34.includes("✓ Sem e-mails · ✓ O organizador"));
}

// 35. SPEC-SS-CIRC-02 (Nov 29, 2026): the variant pages' return
// path — a saved-draw restore strip on the module that runs the
// draw on every generator page, plus the still-to-send names line
// in the variant kit (homepage-kit parity). The strip is the
// second session's door for draws whose links never landed: the
// forensic's first opens all arrive within hours or never, and
// the manage page alone was returning only ~1 in 5 organizers.
{
  const vd35 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCss35 = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("35: variant kit names who is still to send in EN/ES/PT",
    vd35.includes('stillToSend: function (names) { return "Still to send: " + names + "."; }') &&
    vd35.includes('stillToSend: function (names) { return "Aún por enviar: " + names + "."; }') &&
    vd35.includes('stillToSend: function (names) { return "Ainda por enviar: " + names + "."; }'));
  check("35: restore strip strings exist in EN/ES/PT",
    vd35.includes('savedTitle: "Your draw is saved on this device"') &&
    vd35.includes('savedTitle: "Tu sorteo está guardado en este dispositivo"') &&
    vd35.includes('savedTitle: "Seu sorteio está salvo neste aparelho"') &&
    vd35.includes('savedKeep: "Keep sending links"') &&
    vd35.includes('savedKeep: "Seguir enviando enlaces"') &&
    vd35.includes('savedKeep: "Continuar enviando os links"'));
  check("35: strip never renders where the homepage saved-draw section owns the return (one door per page)",
    vd35.includes('if (document.getElementById("savedDraw")) return;'));
  check("35: strip lazy-loads core.js on surfaces that ship without it, like the draw does",
    vd35.includes('loadScript("/core.js").then(function () { paintRestoreStrip(); })'));
  check("35: strip loads the record only when every token parses and names its owner",
    vd35.includes('function loadSavedDraw()') &&
    vd35.includes('var C = window.SS_CORE;') &&
    vd35.includes('p = C.parseToken(l.token)') &&
    vd35.includes('if (!p || p.you !== l.for) return null;'));
  check("35: Keep sending re-renders the kit from the record with the mint settled",
    vd35.includes('restoredRec.mintSettled = true;') &&
    vd35.includes('renderShare(restoredRec);'));
  check("35: a fresh kit render retires the strip",
    vd35.includes('if (restoreStripEl) { restoreStripEl.remove(); restoreStripEl = null; }'));
  check("35: paintKit paints the still-to-send names into the kit",
    vd35.includes('share.querySelector(".vd-still")') &&
    vd35.includes('S.stillToSend(leftNames.join(", "))') &&
    vd35.includes('share.appendChild(el("p", "vd-still", ""));'));
  check("35: strip + still styles exist in variant-draw.css",
    vdCss35.includes('.vd-restore{') && vdCss35.includes('.vd-still{') &&
    vdCss35.includes('.vd-restore-hide{'));
  check("35: all 16 variant surfaces carry the tm8 stylesheet pin too",
    ["amigo-invisible.html", "amigo-secreto-online.html", "amigo-secreto-sin-correo.html",
     "amigo-secreto.html", "draw-names-online.html", "gift-exchange-name-draw.html", "kris-kringle-generator.html",
     "secret-santa-for-remote-teams.html", "secret-santa-generator-for-classroom.html", "secret-santa-generator-no-sign-up.html",
     "secret-santa-generator-with-exclusions.html", "secret-santa-generator-without-email.html", "secret-santa-generator.html",
     "secret-santa-name-picker.html", "secret-snowflake-generator.html", "virtual-secret-santa.html"]
      .every(f => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8").includes('href="/variant-draw.css?v=tm8"')));
}


// 36. Wrapped tally (SPEC-SS-WRAPPED-01, Nov 29, 2026): the
//     recipient marks their gift wrapped on their own link;
//     the organizer's surfaces show a boolean chip + an
//     "X of N gifts wrapped" count, from the wrapped-status
//     endpoint only. Wiring checks (the worker round-trip is
//     covered by the lane's worker tests; the rendered walk
//     by the lane's funnel walk).
{
  const appSrc36 = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const idxSrc36 = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const esSrc36 = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptSrc36 = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const privSrc36 = fs.readFileSync(new URL("../site/privacy.html", import.meta.url), "utf8");
  check("36: reveal carries the wrapped block in the card",
    idxSrc36.includes('id="wrappedBlock"') && idxSrc36.includes('id="wrappedBtn"') &&
    idxSrc36.includes('id="wrappedHead"') && idxSrc36.includes('id="wrappedLine"'));
  check("36: app.js writes through the own-code wrapped endpoint",
    appSrc36.includes("/wrapped") && appSrc36.includes("recipient_wrapped_marked"));
  check("36: reveal toggle reads the holder's own ow state",
    appSrc36.includes("extra.ow === true") && appSrc36.includes("ow: data.ow === true") &&
    appSrc36.includes('T("reveal.wrapped_btn")'));
  check("36: manage surfaces read the wrapped-status booleans",
    appSrc36.includes("/wrapped-status") && appSrc36.includes("manage_view.wrapped_chip") &&
    appSrc36.includes("manage_view.wrapped_summary"));
  check("36: both organizer renderers take the wrapped booleans",
    appSrc36.includes("function renderManageRows(box, code, rec, byKey, failed, hasInt, hasWrap)") &&
    appSrc36.includes("function buildOpensInto(box, rec, byKey, failed, hasInt, hasWrap)"));
  check("36: ES pack carries the wrapped strings",
    esSrc36.includes('"reveal.wrapped_btn"') && esSrc36.includes('"manage_view.wrapped_summary"') &&
    esSrc36.includes('"manage_view.wrapped_chip"'));
  check("36: PT pack carries the wrapped strings",
    ptSrc36.includes('"reveal.wrapped_btn"') && ptSrc36.includes('"manage_view.wrapped_summary"') &&
    ptSrc36.includes('"manage_view.wrapped_chip"'));
  check("36: privacy discloses the wrapped mark in all three languages",
    privSrc36.includes("mark your gift as wrapped") &&
    privSrc36.includes("marcas tu regalo como envuelto") &&
    privSrc36.includes("marcar seu presente como embrulhado"));
  check("36: the wrapped chip has its own style",
    idxSrc36.includes(".pchip.wrapped{"));
}

// 37. Ask-your-match questions (SPEC-SS-ASKQ-01, Nov 29,
//     2026): the giver asks their match from their own reveal
//     page; the match answers on theirs. Wiring checks (the
//     worker round-trip is covered by the lane's worker tests;
//     the rendered walk by the lane's funnel walk).
{
  const appSrc37 = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const idxSrc37 = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const esSrc37 = fs.readFileSync(new URL("../site/i18n-es.js", import.meta.url), "utf8");
  const ptSrc37 = fs.readFileSync(new URL("../site/i18n-pt.js", import.meta.url), "utf8");
  const privSrc37 = fs.readFileSync(new URL("../site/privacy.html", import.meta.url), "utf8");
  const claims37 = fs.readFileSync(new URL("../site/claims.json", import.meta.url), "utf8");
  check("37: reveal carries the question block in the card",
    idxSrc37.includes('id="questionBlock"') && idxSrc37.includes('id="questionChips"') &&
    idxSrc37.includes('id="questionText"') && idxSrc37.includes('id="questionAskBtn"') &&
    idxSrc37.includes('id="incomingQuestions"'));
  check("37: app.js writes through the own-code questions and answers endpoints",
    appSrc37.includes("/questions") && appSrc37.includes("/answers") &&
    appSrc37.includes("recipient_question_asked") && appSrc37.includes("recipient_question_answered"));
  check("37: reveal reads qo and qi from the link response",
    appSrc37.includes("qo: Array.isArray(data.qo)") && appSrc37.includes("qi: Array.isArray(data.qi)"));
  check("37: the four quick questions are the proven set",
    appSrc37.includes("What size are you?") && appSrc37.includes("Any allergies?") &&
    appSrc37.includes("Favourite colour?") && appSrc37.includes("Sweet or savoury?"));
  check("37: honesty line says the match sees the question, not the name",
    appSrc37.includes("Your match sees the question, not your name"));
  check("37: receiving side names the asker as your Santa",
    appSrc37.includes("Your Santa asks"));
  check("37: ES pack carries the askq strings",
    esSrc37.includes('"reveal.askq_heading"') && esSrc37.includes('"reveal.askq_chip_size"') &&
    esSrc37.includes('"reveal.askq_answer_btn"'));
  check("37: PT pack carries the askq strings",
    ptSrc37.includes('"reveal.askq_heading"') && ptSrc37.includes('"reveal.askq_chip_size"') &&
    ptSrc37.includes('"reveal.askq_answer_btn"'));
  check("37: privacy discloses question and answer storage in all three languages",
    privSrc37.includes("ask the person you drew a question") &&
    privSrc37.includes("haces una pregunta a la persona que te tocó") &&
    privSrc37.includes("fizer uma pergunta à pessoa que tirou"));
  check("37: claims registry carries the ask_your_match fact",
    claims37.includes('"ask_your_match"'));
  check("37: question items have their own style",
    idxSrc37.includes(".qitem{"));
}

// 38. Finality warning (SPEC-SS-FINALITY-01, Nov 29, 2026):
//     a same-group redraw after links already went out warns
//     BEFORE the new kit, with resume as the primary path.
//     Wiring checks (the behavior is covered by the lane's
//     hermetic finality walk).
{
  const vd38 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCss38 = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("38: finality strings live in all three variant string tables",
    (vd38.match(/finalityBody:/g) || []).length === 3 &&
    (vd38.match(/finalityKeep:/g) || []).length === 3 &&
    (vd38.match(/finalityAgain:/g) || []).length === 3 &&
    vd38.includes("You already handed out links for this group. A new draw gives everyone new matches, and the old links still work.") &&
    vd38.includes("Keep sending the first draw's links") &&
    vd38.includes("Draw again anyway"));
  check("38: the gate reads the saved record and the kit's own handed-off count",
    vd38.includes("function finalityPrev(people)") &&
    vd38.includes("var prev = loadSavedDraw();") &&
    vd38.includes("if (handedOthers(prev).length < 1) return null;"));
  check("38: the roster threshold is the documented one (symdiff <= 2, else 80% each way)",
    vd38.includes("if (symdiff <= 2) return true;") &&
    vd38.includes("inter >= 0.8 * newNames.length && inter >= 0.8 * prevNames.length"));
  check("38: doDraw holds the completed-draw tail behind the warning",
    vd38.includes("pendingDraw = { CORE: CORE, BANK: BANK, people: people, match: match, apartIdx: apartIdx, drawSource: drawSource, isRedraw: isRedraw, prev: prevFinal };") &&
    vd38.includes("renderFinalityWarning(prevFinal);") &&
    vd38.includes("finishDraw(CORE, BANK, people, match, apartIdx, drawSource, isRedraw);") &&
    vd38.includes("function finishDraw(CORE, BANK, people, match, apartIdx, drawSource, isRedraw)"));
  check("38: the warning renders in place of the kit, with the saved progress restated",
    vd38.includes('el("div", "vd-finality")') &&
    vd38.includes('box.appendChild(el("p", "vd-finality-line", S.finalityBody));') &&
    vd38.includes("S.sharedOf(sent.length, total)") &&
    vd38.includes("S.stillToSend(left.join(\", \"))"));
  check("38: resume re-renders the first draw's kit with the CIRC-02 mint posture",
    vd38.includes("prev.mintSettled = true;") &&
    vd38.includes("lastRec = prev;") &&
    vd38.includes("renderShare(prev);"));
  check("38: proceed runs the held tail verbatim and never hard-blocks",
    vd38.includes("function proceedPendingDraw()") &&
    vd38.includes("finishDraw(p.CORE, p.BANK, p.people, p.match, p.apartIdx, p.drawSource, p.isRedraw);"));
  check("38: telemetry is the three counts-only warning events",
    vd38.includes('track("redraw_warning_shown"') &&
    vd38.includes('track("redraw_warning_resumed"') &&
    vd38.includes('track("redraw_warning_proceeded"'));
  check("38: warning styles exist in variant-draw.css",
    vdCss38.includes(".vd-finality{") && vdCss38.includes(".vd-finality-line{"));
}

// 39. One-screen draw form (SPEC-SS-ONESCREEN-01, Dec 5, 2026,
//     Billy's dogfood): the whole card fits one phone screen in
//     the default state (4 rows then; 3 since SPEC-SS-ROWS3-01,
//     Dec 6, 2026). The compact rhythm lives in one
//     max-width:640px block; controls settle at the 44px floor
//     there; the group-name hint line renders again since
//     SPEC-SS-GROUPHINT-02 (block 33 carries the assertion);
//     the storage note under Draw stays the claims-model
//     sentence verbatim.
{
  const vd39 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCss39 = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("39: the one-screen compact block exists, scoped to small screens",
    vdCss39.includes("SPEC-SS-ONESCREEN-01") &&
    vdCss39.includes("@media (max-width:640px){") &&
    vdCss39.includes(".vd-card .vd-input,.vd-card .vd-select{min-height:44px"));
  check("39: the storage note under Draw is the claims sentence verbatim",
    vd39.includes('note: "Names and matches are stored on our server for the short links, in a form we can read."') &&
    vd39.includes('form.appendChild(el("p", "vd-note", S.note));'));
}

// 40. Dec 6 form spec (Billy's annotated screenshot, Dec 6, 2026):
//     the group-name hint is back in compact form
//     (SPEC-SS-GROUPHINT-02, block 33 carries the string/render
//     assertions), a fresh form opens with exactly 3 empty name
//     rows (SPEC-SS-ROWS3-01 — init and Start-fresh alike), and
//     Paste a list of names sits below the rows next to
//     + Add a person (SPEC-SS-PASTEBELOW-01, block 34 carries
//     the placement assertions). The one-screen bar is
//     re-verified rendered with all three in place; the saved-
//     roster restore still grows rows to match the record.
{
  const vd40 = fs.readFileSync(new URL("../site/variant-draw.js", import.meta.url), "utf8");
  const vdCss40 = fs.readFileSync(new URL("../site/variant-draw.css", import.meta.url), "utf8");
  check("40 rows: fresh form and Start-fresh both seed exactly 3 rows, never 4",
    (vd40.match(/for \(var i = 0; i < 3; i\+\+\) addRow\(\);/g) || []).length === 2 &&
    !vd40.includes("for (var i = 0; i < 4; i++) addRow();"));
  check("40 rows: the saved-roster restore still grows rows to match the record",
    vd40.includes("while (peopleBox.children.length < clean.length) addRow();"));
  check("40 hint: the compact block carries the tightened hint rule (13px on phones)",
    vdCss40.includes(".vd-grouphint{font-size:13px;line-height:1.35;margin-top:4px}"));
  check("40 pins: the Dec 6 form ships as css tm8 / js tm12 on the homepage too",
    fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8").includes('href="/variant-draw.css?v=tm8"') &&
    fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8").includes('src="/variant-draw.js?v=tm12"'));
}

// 41. Mobile surfacing (SPEC-SS-SURFACE-01, Dec 6, 2026, Billy:
//     "double down on getting surfaced"): the Dec 5 visual audit
//     found the sample draw sliced at the fold on phones and the
//     recipient reveal moment shown nowhere. Guards: the glimpse
//     exists inside the homepage sample card between the list and
//     the actions, built from the recipient card's own components
//     and carrying the seed-7 sample the peek opens to;
//     fillGlimpse refills it from the same run data in finish();
//     the language entry points live in .langrow under the sample
//     card, not in the hero; the portrait compression block and
//     the desktop language-row rule exist; the two sample actions
//     share the .sampleactions wrapper.
{
  const idx40 = fs.readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  check("41: the glimpse sits inside the sample card, after the list, before the actions",
    idx40.includes('class="sampleglimpse"') &&
    idx40.indexOf('class="sampleglimpse"') > idx40.indexOf('class="samplelist"') &&
    idx40.indexOf('class="sampleglimpse"') < idx40.indexOf('class="sampleactions"'));
  check("41: the glimpse wears the recipient card's components with the seed-7 sample",
    idx40.includes('id="glimpseMatch">Diego<') &&
    idx40.includes('id="glimpseGiftName">Insulated steel water bottle, 32 oz<') &&
    idx40.includes('<span class="budgetchip">Budget: $25-$50</span>') &&
    idx40.includes("Example preview: inside Maya's link"));
  check("41: fillGlimpse refills the glimpse from the run data in finish()",
    idx40.includes("function fillGlimpse()") &&
    idx40.includes("fillPeek(peek.hidden ? 0 : peekGiver);\n    fillGlimpse();"));
  check("41: the language entry points live under the sample card, not in the hero",
    idx40.includes('class="langrow"') &&
    idx40.indexOf('class="langrow"') > idx40.indexOf('block samplecard') &&
    !idx40.slice(idx40.indexOf('<div class="hero">'), idx40.indexOf('block samplecard')).includes('href="/amigo-secreto"'));
  check("41: portrait compression + desktop row rules exist",
    idx40.includes("@media (max-width:640px) and (orientation:portrait)") &&
    idx40.includes(".sampleactions{display:flex;gap:8px;margin-top:8px}") &&
    idx40.includes(".langrow{display:flex;justify-content:center;align-items:center;gap:2px 12px;flex-wrap:wrap;margin-top:10px}"));
}


// 42. Sample roster 4 -> 3 (SPEC-SS-SAMPLE3-01, Dec 6, 2026,
//     Billy: "should the try a sample draw only have 3 names
//     too? For simplicity" — then, on the Spanish-audience data
//     (37.3% of audience, 38.5% of draws, 49.6% of recipient
//     views are Spanish-speaking), Tom's slot became Diego):
//     the sample now mirrors the draw form's 3-row default.
//     EN roster Maya / Diego / Sam everywhere the sample lives
//     (homepage + both query pages + the Start-from-the-sample
//     draft in app.js); Priya is gone from the sample entirely.
//     ES/PT landers cut their fourth name the same way
//     (Andrés / André out; their rosters were already Spanish /
//     Portuguese names). The seed-7 run for 3 is [1,2,0] —
//     Maya drew Diego — and every count copy (intro line, pack
//     strings, demo events, progress line, llms dump) says 3.
{
  const rd42 = (f) => fs.readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
  const en42 = ["index.html", "draw-names-online.html", "secret-santa-generator.html"].map(rd42);
  check("42: every EN sample page carries the 3-name roster, Priya gone",
    en42.every((s) => s.includes('var NAMES = ["Maya", "Diego", "Sam"];') && !s.includes("Priya")));
  check("42: the EN intro line counts three on every sample page",
    en42.every((s) => s.includes("Three friends in. Three private links out.") && !s.includes("Four friends in.")));
  check("42: the sample demo events count 3 people / 3 results on every EN page",
    en42.every((s) => s.includes("people_count: 3") && s.includes("results_count: 3") &&
      s.includes('sent + " of 3 links ready"')));
  check("42: Start-from-the-sample drafts the same three names (app.js)",
    rd42("app.js").includes('var SAMPLE_DRAFT_NAMES = ["Maya", "Diego", "Sam"];'));
  check("42: the packs' sample lines count three in ES and PT",
    rd42("i18n-es.js").includes("Entran tres amigos. Salen tres enlaces privados.") &&
    rd42("i18n-pt.js").includes("Entram três amigos. Saem três links privados.") &&
    !rd42("i18n-es.js").includes("cuatro amigos") && !rd42("i18n-pt.js").includes("quatro amigos"));
  check("42: the ES lander sample is Valentina / Diego / Camila with the [1,2,0] table",
    rd42("amigo-secreto.html").includes('var NAMES = ["Valentina", "Diego", "Camila"];') &&
    rd42("amigo-secreto.html").includes("var MATCH = [1, 2, 0];") &&
    !rd42("amigo-secreto.html").includes("Andrés"));
  check("42: the PT lander sample is Mariana / Diego / Camila with the [1,2,0] table",
    rd42("amigo-secreto-online.html").includes('var NAMES = ["Mariana", "Diego", "Camila"];') &&
    rd42("amigo-secreto-online.html").includes("var MATCH = [1, 2, 0];") &&
    !rd42("amigo-secreto-online.html").includes("André"));
  check("42: the llms dump matches the shipped samples (3-count, no Priya)",
    rd42("llms-full.txt").includes("Three friends in. Three private links out.") &&
    !rd42("llms-full.txt").includes("Priya") &&
    !rd42("llms-full.txt").includes("Four friends in."));
  check("42: giver 0's peek gift stream is the glimpse's stream (rng(curSeed + 7), no appended 0)",
    en42.every((s) => s.includes("rng(giver ? curSeed + 7 + giver * 13 : curSeed + 7)") &&
      !s.includes("rng(curSeed + 7 + (giver ? giver * 13 : 0))")));
  check("42: pins bumped for the changed versioned assets (app rk59, es rk73, pt rk75)",
    rd42("index.html").includes('src="app.js?v=rk59"') &&
    rd42("index.html").includes('src="i18n-es.js?v=rk73"') &&
    rd42("index.html").includes('src="i18n-pt.js?v=rk75"'));
}


console.log(`\ncore tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
