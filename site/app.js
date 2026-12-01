/* Pick My Secret Santa — page flow. All state lives in this page.
   The draw is picked in this browser. To make the private links work,
   the names and matches are stored on our server, in a form we can read. */
(function () {
  "use strict";
  var CORE = window.SS_CORE;
  var BANK = window.SS_BANK.ideas;

  var INTERESTS = [
    ["", "What they like (optional)"],
    ["surprise", "Surprise me"],
    ["cooking", "Cooking"],
    ["tech", "Tech"],
    ["outdoors", "Outdoors"],
    ["games", "Games"],
    ["fitness", "Fitness"],
    ["travel", "Travel"],
    ["cozy", "Cozy things"],
    ["books", "Books"],
    ["science", "Science"],
    ["music", "Music"],
    ["gardening", "Gardening"]
  ];
  var BANDS = [
    { id: "u25", label: "Under $25" },
    { id: "m2550", label: "$25-$50" },
    { id: "m50100", label: "$50-$100" },
    { id: "m100", label: "$100+" }
  ];
  var MAX_PEOPLE = 200;

  /* ---------- Language packs (SPEC-SS-AMIGO-01 es, SPEC-SS-AMIGO-PT-01 pt) ----------
     One draw engine, three languages. English is the literal
     fallback at every call site: T()/TF()/TP() return the
     pack string only when this page has resolved to that
     language AND the pack (i18n-es.js / i18n-pt.js, loaded
     before this file) holds the key, so a missing key degrades
     to the English words, never to a blank. Language
     resolution, highest first:
       1. the draw's own language (short-link payload "l",
          group record "lang", saved on-device record "lang")
       2. the long link's &l=<lang> fragment flag
       3. the entry param ?lang=<lang> (the localized
          landing pages)
       4. this device's remembered choice (ss_lang_v1)
     Stored values (budget labels, interest ids, tokens) stay
     English in every language: only display text localizes,
     keyed by band id / interest id, exactly as the pack spec
     requires — a localized draw's links validate against the
     same worker and the same core as an English draw's. */
  var LANG = "en";
  function isLang(l) { return l === "es" || l === "pt"; }
  function packStr(key) {
    var pack = LANG === "es" ? window.SS_ES : LANG === "pt" ? window.SS_PT : null;
    if (!pack) return null;
    var v = pack[key];
    return typeof v === "string" ? v : null;
  }
  function TF(key, vars) {
    var s = packStr(key);
    if (s == null) return null;
    if (vars) {
      s = s.replace(/\{([a-z]+)\}/g, function (m, k) {
        return vars[k] != null ? String(vars[k]) : m;
      });
    }
    return s;
  }
  function T(key) { return TF(key, null); }
  // Plural pairs ride the pack convention "one | many".
  function TP(key, n, vars) {
    var s = TF(key, vars);
    if (s == null) return null;
    if (s.indexOf(" | ") !== -1) {
      var parts = s.split(" | ");
      s = n === 1 ? parts[0] : parts[1];
    }
    return s;
  }
  function bandDisplay(label) {
    // Display-only: the stored label stays the English band
    // label everywhere it is data (records, tokens, worker).
    if (LANG === "en" || !label) return label;
    var id = bandIdForLabel(label);
    var key = { u25: "gift_finder_on_surface.budget_u25",
      m2550: "gift_finder_on_surface.budget_2550",
      m50100: "gift_finder_on_surface.budget_50100",
      m100: "gift_finder_on_surface.budget_100plus" }[id];
    return (key && T(key)) || label;
  }
  /* Free-text budget (SPEC-SS-BUDGETFREE-01, Nov 13, 2026):
     the four bands are dollar-shaped, and most verified
     organizers are not in the US — "20€" had nowhere to go.
     Step 1 gains an "Other amount" chip with a short text
     field. The typed text rides the draw as `bf` (token,
     on-device record, group record — validated everywhere
     like a name, capped at the field's own 30 chars) and
     every display surface prefers it over the band label.
     The band itself never disappears: since SPEC-SS-FREEBAND-01
     (Nov 22, 2026) a free-text draw's band is resolved from the
     typed amount itself (CORE.resolveFreeBand: the first number,
     its currency, a USD equivalent for banding only), the picks
     are drawn from that band, and the token keeps that band in
     `b`, so gift resolution and the recipient Ask behave exactly
     as they do for a draw in the resolved band. Text with no
     number keeps the middle band (m2550, the form's own
     default). Display note: bandDisplay
     passes any non-band string through untouched, so
     bandDisplay(rec.bf || rec.budget) is the one idiom every
     surface below uses — free text verbatim, band labels
     still localized. */
  var BUDGET_FREE_MAX = 30;
  function cleanBudgetFree(s) {
    var v = CORE.stripInvisible(String(s == null ? "" : s))
      .replace(/[\u0000-\u001f\u007f-\u009f\ufffd]/g, "");
    v = v.replace(/\s+/g, " ").trim();
    return Array.from(v).slice(0, BUDGET_FREE_MAX).join("").trim();
  }
  function currentBudgetFree() {
    if (!state.bandFree) return "";
    var fi = el("budgetFreeInput");
    return fi ? cleanBudgetFree(fi.value) : "";
  }
  function paintBudgetFree() {
    var on = !!state.bandFree;
    var chip = el("budgetFreeChip");
    if (chip) chip.setAttribute("aria-pressed", on ? "true" : "false");
    var wrap = el("budgetFreeWrap");
    if (wrap) wrap.hidden = !on;
  }
  function setBudgetFree(on) {
    state.bandFree = !!on;
    if (on) {
      // The band chips stop applying while free text is on, and
      // no band chip reads as chosen. state.band holds the middle
      // band as the fallback slot; the band that actually applies
      // is resolved from the typed text where it is consumed —
      // at draw time and in the step-2 words matcher
      // (SPEC-SS-FREEBAND-01, Nov 22, 2026).
      state.band = "m2550";
      var askBand = el("askBand");
      if (askBand) askBand.value = state.band;
      var box = el("budgetChips");
      if (box) Array.prototype.forEach.call(box.children, function (c) {
        c.setAttribute("aria-pressed", "false");
      });
    }
    paintBudgetFree();
  }
  function applyBudgetFree(text) {
    var v = cleanBudgetFree(text);
    if (!v) return;
    // SPEC-SS-CONVERGE-01: the module's free-text field takes it now.
    if (!HAS_WIZARD) { vdApply({ bf: v }); return; }
    var fi = el("budgetFreeInput");
    if (fi) fi.value = v;
    setBudgetFree(true);
  }
  function interestDisplay(id, label) {
    if (LANG === "en") return label;
    if (!id) return T("interests.placeholder") || label;
    return T("interests." + id) || label;
  }
  function applyStaticEs() {
    var dom = LANG === "pt" ? window.SS_PT_DOM : window.SS_ES_DOM;
    if (!dom) return;
    dom.forEach(function (entry) {
      try {
        var sel = entry[0], mode = entry[1], val = entry[2], idx = entry[3];
        if (mode === "title") { document.title = val; return; }
        var nodes = document.querySelectorAll(sel);
        var targets = idx != null ? (nodes[idx] ? [nodes[idx]] : []) : nodes;
        Array.prototype.forEach.call(targets, function (node) {
          if (mode === "text") node.textContent = val;
          else if (mode === "html") node.innerHTML = val;
          else if (mode === "ph") node.setAttribute("placeholder", val);
          else if (mode === "aria") node.setAttribute("aria-label", val);
        });
      } catch (e) {}
    });
  }
  function refreshLocalizedChrome() {
    // JS-built chrome the static table cannot reach: budget
    // chips and any person rows already on the page.
    try {
      var chips = el("budgetChips");
      if (chips) {
        Array.prototype.forEach.call(chips.children, function (c, i) {
          if (BANDS[i]) c.textContent = bandDisplay(BANDS[i].label);
        });
      }
      var rows = el("peopleRows");
      if (rows) {
        Array.prototype.forEach.call(rows.children, function (row) {
          var name = row.querySelector(".pname");
          if (name) {
            name.placeholder = T("mine.person_name_ph") || name.placeholder;
            var pa = T("step2.person_name_aria"); if (pa) name.setAttribute("aria-label", pa);
          }
          var rm = row.querySelector(".prm");
          if (rm) { var ra = T("step2.remove_person_aria"); if (ra) rm.setAttribute("aria-label", ra); }
          var hint = row.querySelector(".phint");
          if (hint && hint.tagName === "SELECT") {
            var ha = T("step2.interest_aria"); if (ha) hint.setAttribute("aria-label", ha);
            Array.prototype.forEach.call(hint.options, function (o, i) {
              if (INTERESTS[i]) o.textContent = interestDisplay(INTERESTS[i][0], INTERESTS[i][1]);
            });
          }
          var wish = row.querySelector(".pwish");
          if (wish) {
            var wp = T("step2.wish_placeholder"); if (wp) wish.placeholder = wp;
            var wa = T("step2.wish_aria"); if (wa) wish.setAttribute("aria-label", wa);
          }
          var tog = row.querySelector(".popt");
          if (tog) {
            var ta = T("step2.optional_details_aria"); if (ta) tog.setAttribute("aria-label", ta);
          }
          refreshOptLabel(row);
        });
      }
    } catch (e) {}
  }
  function setLang(l) {
    if (!isLang(l) || LANG === l) return;
    LANG = l;
    try { document.documentElement.lang = l; } catch (e) {}
    try { window.__SS_LANG = l; } catch (e) {}
    applyStaticEs();
    refreshLocalizedChrome();
  }
  function persistLangPref() {
    // Only an organizer-side choice persists on this device:
    // arriving with ?lang=<lang>, or running a draw in that
    // language. Opening someone's localized link never flips
    // the device.
    try { localStorage.setItem("ss_lang_v1", LANG); } catch (e) {}
  }
  // Entry-level resolution, run at load: the draw-record and
  // short-link languages can only be known after a fetch or a
  // record load, so those call setLang again when they land
  // (initShortReveal / initManage / boot's saved-record pass).
  (function resolveEntryLang() {
    try {
      var q = new URLSearchParams(location.search);
      if (isLang(q.get("lang"))) { setLang(q.get("lang")); persistLangPref(); return; }
      var hm = /[&#]l=(es|pt)(?![a-z])/.exec(location.hash || "");
      if (hm) { setLang(hm[1]); return; }
      // A saved draw record is decisive either way: it is the
      // current draw on this device, and its language (or its
      // absence) is what its organizer chose when they ran it.
      var rec = JSON.parse(localStorage.getItem("ss_draw_v1") || "null");
      if (rec && typeof rec === "object") {
        if (isLang(rec.lang)) setLang(rec.lang);
        return;
      }
      if (isLang(localStorage.getItem("ss_lang_v1"))) setLang(localStorage.getItem("ss_lang_v1"));
    } catch (e) {}
  })();

  // The static table can only reach nodes that exist when it
  // runs. This script sits in the middle of the document: the
  // chat panel (and anything else past this tag) is parsed after
  // app.js executes, so a language resolved at entry applied the
  // table while those nodes were still missing, and the later
  // setLang from a short-link payload is a same-language no-op,
  // so they were never revisited (the chat pill stayed English
  // on ES/PT reveals - Task M2, Nov 13, 2026). Re-apply once the
  // whole document is parsed; the pass is idempotent.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      if (LANG !== "en") { applyStaticEs(); refreshLocalizedChrome(); }
    });
  } else if (LANG !== "en") { applyStaticEs(); refreshLocalizedChrome(); }

  /* Short links + manage links (Nov 7, 2026, SPEC-SS-
     SHORTLINK-01 / SPEC-SS-MANAGE-01): a /s/<code> or
     /g/<code> address IS a live capability, so the code is
     lifted out of the address the moment this script loads —
     before the page's analytics can copy the address into an
     event (the same reason the head script lifts #setup=).
     The code is held on this page and in this tab's
     sessionStorage, so a reload in this tab keeps working,
     while a fresh open of the original link always works
     from anywhere. A share (/s/) arrival's visible address
     becomes the plain home address with its ?via=share
     mark; a manage (/g/) arrival keeps its own address in
     the bar (SPEC-SS-RECIPQA-05, below). A later tab visit that carries its own intent
     (a #p= link, the own-draw hand-back) drops the stash
     instead of being pulled back here. */
  var PATH_CODE = null;
  var PATH_STRIPPED = false;
  try {
    var _pm = /^\/(s|g|e)\/([A-Za-z0-9]{8})$/.exec(location.pathname || "");
    if (_pm) {
      PATH_CODE = { kind: _pm[1], code: _pm[2] };
      try { sessionStorage.setItem("ss_path_v1", JSON.stringify(PATH_CODE)); } catch (e) {}
      if (_pm[1] === "s") {
        history.replaceState(null, "", "/?via=share");
      } else if (_pm[1] === "e") {
        // The group door lands as ?via=group (Nov 21, 2026): the
        // two link types used to scrub to the same ?via=share, so
        // group-link landings were indistinguishable from private
        // ones in every URL-based read. A kind word only — the
        // page the recipient sees is unchanged.
        history.replaceState(null, "", "/?via=group");
      }
      // SPEC-SS-RECIPQA-05 (Nov 11, 2026): a manage (/g/) address STAYS
      // in the address bar. Bookmarking it, or copying it after the
      // page loads, must save the manage link itself, not the plain
      // homepage. The manage code is the organizer's own bookmark by
      // design, and leaving it visible adds no new copy of the code:
      // it already travelled as this page's own document request, the
      // first-touch store cuts code segments out of the landing
      // address it keeps, and the analytics scrubber redacts every
      // /(s|g)/<code> segment in every event field (SS-SECREV-02).
      // Recipient (/s/) addresses still strip at once, above.
    } else if (/^\/(s|g|e)(\/|$)/.test(location.pathname || "")) {
      // Stripped short/manage link (Addendum 2070,
      // SPEC-SS-VERIFY2065-02): the address names the /s/ or
      // /g/ family but carries no usable code — the private
      // part was cut off in transit. Never restore a stashed
      // code for it and never land silently on the organizer
      // home: boot shows the missing-part notice instead.
      PATH_STRIPPED = true;
      try { sessionStorage.removeItem("ss_path_v1"); } catch (e) {}
      try { history.replaceState(null, "", "/"); } catch (e) {}
    } else if (!location.hash &&
        (location.search === "" || location.search === "?via=share" || location.search === "?via=group")) {
      var _savedPath = null;
      try { _savedPath = JSON.parse(sessionStorage.getItem("ss_path_v1") || "null"); } catch (e) {}
      if (_savedPath && (_savedPath.kind === "s" || _savedPath.kind === "g" || _savedPath.kind === "e") &&
          /^[A-Za-z0-9]{8}$/.test(_savedPath.code || "")) PATH_CODE = _savedPath;
    }
  } catch (e) {}

  /* ADV-9 / ADV-10 hardening (Oct 29, 2026). Names are cleaned
     at every entry point: invisible characters (zero-width,
     bidi controls) are stripped by core's stripInvisible, so
     "Sam" and "Sam" + a zero-width space become the same name
     and the duplicate warning can see them; truncation walks
     code points and never splits an emoji surrogate pair. */
  function cleanName(s) {
    return CORE.stripInvisible(String(s == null ? "" : s));
  }
  /* Wishlist notes (R2-2, Nov 1, 2026): free text an organizer
     saves for one person, cleaned like a name (invisible
     characters stripped), single-spaced, capped at 200 chars —
     the cap the note field itself sets. */
  function cleanWish(s) {
    var out = CORE.stripInvisible(String(s == null ? "" : s))
      .replace(/\s+/g, " ").trim();
    return truncateName(out, 200);
  }
  function truncateName(s, maxUnits) {
    var out = "", units = 0;
    for (var ch of String(s)) {
      if (units + ch.length > maxUnits) break;
      out += ch; units += ch.length;
    }
    return out;
  }
  function groupNameValue() {
    var input = el("groupName");
    return cleanName(input ? input.value : "").trim();
  }

  /* Organizer first name (Nov 7, 2026, SPEC-SS-TRANSPARENCY-01):
     optional, Step 1. Read at draw time exactly like the group
     name — no state plumbing. Blank is a first-class answer: the
     draw then mints the exact six-key payload it always has. */
  function organizerNameValue() {
    var input = el("organizerName");
    return cleanName(input ? input.value : "").trim();
  }

  function el(id) { return document.getElementById(id); }
  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* SPEC-SS-CONVERGE-01 (Nov 18, 2026): the homepage organizer form
     is the shared single-screen module (variant-draw.js) now — the
     3-step wizard's markup no longer exists on this page. HAS_WIZARD
     gates every wizard init and form write below; where the wizard
     is absent, the prefill family (sample draft, run it back, warm
     hand-back landings, connector setup links) writes through
     vdApply, the module's prefill bridge, instead of wizard rows.
     The reveal, manage and saved-kit code in this file never read
     the wizard's markup and is untouched. */
  var HAS_WIZARD = !!document.getElementById("step1");
  function vdApply(p) {
    if (window.__SS_VDRAW_APPLY__) { window.__SS_VDRAW_APPLY__(p); return true; }
    window.__SS_VDRAW_PREFILL__ = p; return false;
  }
  /* SPEC-SS-REVEALBATCH-01: land the visitor inside the draw
     form — the module's shared scroll helper (the same one the
     sample-start bridge uses), then, on fine-pointer devices
     only, focus the first name field after the scroll settles.
     Touch devices get the scroll only: focus would pop the
     keyboard uninvited. Mirrors the Nov 23 sample-scroll
     discipline exactly. */
  function landInDrawForm() {
    if (typeof window.__SS_VDRAW_SCROLL__ === "function") window.__SS_VDRAW_SCROLL__();
    else { var t = el("tool"); if (t) t.scrollIntoView(); }
    var finePointer = false;
    try { finePointer = window.matchMedia("(pointer: fine)").matches; } catch (e) {}
    if (finePointer) {
      setTimeout(function () {
        var first = document.querySelector("[data-vdraw] .vd-name");
        if (first) { first.focus({ preventScroll: true }); try { first.select(); } catch (e) {} }
      }, 700);
    }
  }

  /* ---------- Reveal view (private link) ---------- */
  // SPEC-RW-01 (Nov 9, 2026): every reveal error view carries the
  // same paste recovery as the stripped-link notice. A mangled
  // code is exactly when pasting the full link saves the match.
  function showRevealError() {
    el("revealCover").hidden = true;
    el("revealError").hidden = false;
    initPasteRecovery("revealPasteBox", "revealPasteBtn", "revealPasteErr");
  }

  /* SPEC-SS-MANAGEFIX-01 (Nov 18, 2026): the organizer removed
     this person and fixed the draw, so the link's record is a
     tombstone. The state is plain — the draw was updated, ask
     the organizer for a current link — in the draw's own
     language (carried on the tombstone), and the paste-recovery
     controls are hidden: they belong to links that still hold
     a match, and here they would be a dead end. No stale
     pairing is ever shown. */
  function showDrawUpdated(l) {
    if (l === "es" || l === "pt") { try { setLang(l); } catch (e) {} }
    el("revealCover").hidden = true;
    var err = el("revealError");
    if (!err) return;
    var h = err.querySelector("h2");
    if (h) h.textContent = T("reveal.draw_updated_title") || "This draw was updated.";
    var sub = err.querySelector(".sub");
    if (sub) sub.textContent = T("reveal.draw_updated_body") || "Your organizer changed the draw, so this link no longer shows a match. Ask them for your current link.";
    ["revealPasteBox", "revealPasteBtn", "revealPasteErr"].forEach(function (id) {
      var x = el(id);
      if (x) x.hidden = true;
    });
    var lab = err.querySelector("label.lab");
    if (lab) lab.hidden = true;
    var nav = err.querySelector(".navrow");
    if (nav) nav.hidden = true;
    err.hidden = false;
  }

  /* SPEC-SS-RECIPQA-04 (Nov 11, 2026): the developer-facing
     "Works with your AI" MCP block is organizer-surface content.
     A private-link surface (a recipient's reveal, the manage
     view) never carries it — it was also the only raw URL
     printed as page text anywhere in the recipient journey.
     Organizer surfaces keep the block exactly as it is. */
  function hideWorksWithAi() {
    var w = el("worksWithAi");
    if (w) w.hidden = true;
  }

  function initReveal(payload, trk, extra) {
    el("organizer").hidden = true;
    hideWorksWithAi();
    var rev = el("reveal");
    rev.hidden = false;
    var picks = [];
    if (payload && payload.v === 1 && Array.isArray(payload.pi)) {
      picks = payload.pi.map(function (id) {
        for (var i = 0; i < BANK.length; i++) if (BANK[i].id === id) return BANK[i];
        return null;
      }).filter(Boolean);
    }
    if (!payload || !payload.you || !payload.got || !picks.length) {
      showRevealError();
      return;
    }
    // Organizer progress (Nov 7, 2026): a valid reveal
    // from a tracked link notes its own opening — codes
    // only, beside the PostHog count that already fires.
    if (trk) postProgress(trk, "o");
    // Recipient interests (SPEC-SS-INTERESTS-01, Nov 21, 2026):
    // extra.mi is the match's entered interests, resolved by
    // the links Worker against the CURRENT pairing at read
    // time; extra.oi is this viewer's own. With specific ids,
    // the carousel re-deals through the same pickGifts interest
    // path the draw itself uses, in the draw's budget band;
    // the stored picks stay as the fallback if the re-deal
    // comes back empty, and surprise-me (or nothing entered)
    // leaves the page exactly as it was before this feature.
    var matchInt = null;
    var matchIntShownFired = false;
    if (extra && extra.mi && typeof extra.mi === "object") {
      if (extra.mi.s === true) matchInt = { ids: [], s: true };
      else if (Array.isArray(extra.mi.ids) && extra.mi.ids.length) matchInt = { ids: extra.mi.ids.slice(), s: false };
    }
    if (matchInt && matchInt.ids.length) {
      try {
        // payload.b is the band's LABEL ("$25-$50"); pickGifts
        // keys on the band code, the same mapping the draw
        // itself makes through BANDS.
        var bandId = payload.b;
        for (var bi = 0; bi < BANDS.length; bi++) {
          if (BANDS[bi].label === payload.b) { bandId = BANDS[bi].id; break; }
        }
        // SPEC-SS-STABLEPICKS-01 (Nov 22, 2026): the re-deal is
        // seeded by a stable key — draw id (or the group name on
        // draws minted before draw ids), this giver, their
        // match, the band, and the interest ids sorted — so the
        // same draw, person and interest set deal the same six
        // ideas on every visit and device. It used to take a
        // fresh random seed per load, so a returning Santa saw
        // a different list each time. Changing the interests
        // changes the key and re-deals, as it should.
        var dealKey = [
          (extra && typeof extra.di === "string" && extra.di) || payload.g || "",
          payload.you || "", payload.got || "", bandId,
          matchInt.ids.slice().sort().join(",")
        ].join("\u0000");
        var redealt = CORE.pickGiftsForKey(BANK, bandId, matchInt.ids, dealKey);
        if (redealt && redealt.length) picks = redealt;
      } catch (e) {}
    }
    // The entry: this viewer's own interests, on their own
    // private link only (the group-page claim never sets
    // revealShortCode, so the block stays hidden there — that
    // page holds no code to write with). One tap per chip
    // toggles and saves at once; nothing is required, and the
    // reveal never waits on it. Surprise-me is exclusive both
    // ways: tapping it clears the specifics, tapping a specific
    // clears it.
    (function () {
      var block = el("interestBlock");
      if (!block) return;
      if (!(revealLinkSource === "short-link" && revealShortCode &&
          /^[A-Za-z0-9]{8}$/.test(revealShortCode))) return;
      var istate = { ids: [], s: false };
      if (extra && extra.oi && typeof extra.oi === "object") {
        if (extra.oi.s === true) istate.s = true;
        else if (Array.isArray(extra.oi.ids)) istate.ids = extra.oi.ids.slice();
      }
      var isaved = { ids: istate.ids.slice(), s: istate.s };
      var chipsBox = el("interestChips");
      var note = el("interestSaveNote");
      var savedLine = el("interestSavedLine");
      var chipBtns = [];
      /* SPEC-SS-REVEALBATCH-01 (Nov 23, 2026): the saved line.
         Picks save instantly on tap (there is no submit button,
         by design), and until now nothing on the page said so —
         the only trace was the save event. This persistent line
         under the chips names the actual picks, updates live as
         they change (paint runs on every toggle and on the
         failure path's revert), and disappears when the last
         pick is removed. */
      function paintSaved() {
        if (!savedLine) return;
        if (istate.s) {
          savedLine.textContent = T("reveal.interests_saved_surprise") || "Saved. Your Santa will pick a surprise for you.";
          savedLine.hidden = false;
          return;
        }
        if (!istate.ids.length) { savedLine.hidden = true; return; }
        var labels = istate.ids.map(function (id) {
          for (var ii = 0; ii < INTERESTS.length; ii++) {
            if (INTERESTS[ii][0] === id) return interestDisplay(id, INTERESTS[ii][1]);
          }
          return id;
        });
        var and = T("reveal.interests_saved_and") || "and";
        var list = labels.length === 1 ? labels[0]
          : labels.slice(0, -1).join(", ") + " " + and + " " + labels[labels.length - 1];
        savedLine.textContent = TF("reveal.interests_saved", { list: list }) ||
          ("Saved. Your Santa will see gift ideas for " + list + ".");
        savedLine.hidden = false;
      }
      function paint() {
        chipBtns.forEach(function (cb) {
          var on = cb._iid === "surprise" ? istate.s
            : (!istate.s && istate.ids.indexOf(cb._iid) !== -1);
          cb.setAttribute("aria-pressed", on ? "true" : "false");
        });
        paintSaved();
      }
      function save() {
        fetch(LINKS_API + "/" + encodeURIComponent(revealShortCode) + "/interests", {
          method: "POST", headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ ids: istate.ids, s: istate.s })
        }).then(function (r) {
          if (!r.ok) throw new Error("bad");
          isaved = { ids: istate.ids.slice(), s: istate.s };
          if (note) note.hidden = true;
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("recipient_interests_saved", mergeProps({ tool: "secret-santa",
                count: istate.s ? 1 : istate.ids.length, surprise: istate.s ? 1 : 0,
                interests: istate.ids.join(",") }, drawIdProps()));
            }
          } catch (e) {}
        }).catch(function () {
          istate = { ids: isaved.ids.slice(), s: isaved.s };
          paint();
          if (note) {
            note.textContent = T("reveal.interests_save_failed") || "Could not save that just now. Your earlier picks are unchanged.";
            note.hidden = false;
          }
        });
      }
      INTERESTS.forEach(function (pair) {
        var id = pair[0];
        if (!id) return;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip";
        btn.textContent = interestDisplay(id, pair[1]);
        btn._iid = id;
        btn.setAttribute("aria-pressed", "false");
        btn.addEventListener("click", function () {
          if (id === "surprise") {
            if (istate.s) { istate.s = false; }
            else { istate.s = true; istate.ids = []; }
          } else {
            istate.s = false;
            var ix = istate.ids.indexOf(id);
            if (ix === -1) istate.ids.push(id); else istate.ids.splice(ix, 1);
          }
          paint();
          save();
        });
        chipBtns.push(btn);
        chipsBox.appendChild(btn);
      });
      var head = el("interestHead");
      if (head) head.textContent = T("reveal.interests_heading") || "Want gift ideas that fit you?";
      var line = el("interestLine");
      if (line) line.textContent = T("reveal.interests_line") || "Tap what you're into. These are your picks: only the person who drew you sees them, on their own link. The organizer can see that you added something, never what.";
      paint();
      block.hidden = false;
    })();
    // Wrapped tally (SPEC-SS-WRAPPED-01, Nov 29, 2026): on
    // their own private link only — the same gate as the
    // interests entry above — a person marks their gift
    // wrapped once it is. One tap toggles and saves at once;
    // the reveal never waits on it. The mark is a fact about
    // the giver alone (the worker stores it under their own
    // code), and the organizer's tally reads it as a boolean
    // beside the opened status: it can never say who the
    // gift is for.
    (function () {
      var block = el("wrappedBlock");
      if (!block) return;
      if (!(revealLinkSource === "short-link" && revealShortCode &&
          /^[A-Za-z0-9]{8}$/.test(revealShortCode))) return;
      var wstate = !!(extra && extra.ow === true);
      var wsaved = wstate;
      var btn = el("wrappedBtn");
      var note = el("wrappedNote");
      function paint() {
        if (!btn) return;
        btn.textContent = wstate
          ? (T("reveal.wrapped_undo_btn") || "Wrapped \u2014 tap to undo")
          : (T("reveal.wrapped_btn") || "I've wrapped my gift");
        btn.setAttribute("aria-pressed", wstate ? "true" : "false");
      }
      function save() {
        fetch(LINKS_API + "/" + encodeURIComponent(revealShortCode) + "/wrapped", {
          method: "POST", headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ w: wstate })
        }).then(function (r) {
          if (!r.ok) throw new Error("bad");
          wsaved = wstate;
          if (note) note.hidden = true;
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("recipient_wrapped_marked", mergeProps({ tool: "secret-santa",
                wrapped: wstate ? 1 : 0 }, drawIdProps()));
            }
          } catch (e) {}
        }).catch(function () {
          wstate = wsaved;
          paint();
          if (note) {
            note.textContent = T("reveal.wrapped_save_failed") || "Could not save that just now. Try again in a moment.";
            note.hidden = false;
          }
        });
      }
      if (btn) btn.addEventListener("click", function () {
        wstate = !wstate;
        paint();
        save();
      });
      var head = el("wrappedHead");
      if (head) head.textContent = T("reveal.wrapped_heading") || "Got your gift wrapped?";
      var line = el("wrappedLine");
      if (line) line.textContent = T("reveal.wrapped_line") || "When your gift is wrapped and ready, mark it here. Your organizer can see that you wrapped it \u2014 never who it is for.";
      paint();
      block.hidden = false;
    })();
    // Ask-your-match questions (SPEC-SS-ASKQ-01, Nov 29,
    // 2026): on their own private link only — the same gate as
    // interests and wrapped. The giver asks (quick chips or
    // free text, at most 5 per link); the questions wait on
    // the match's own link page until their next visit — there
    // are no emails or notifications, the same discovery model
    // as interests. The match answers in text, and the giver
    // reads the answers here. Copy is claims-exact: the match
    // knows the question comes from the person buying for
    // them; they just do not see a name.
    (function () {
      var block = el("questionBlock");
      if (!block) return;
      if (!(revealLinkSource === "short-link" && revealShortCode &&
          /^[A-Za-z0-9]{8}$/.test(revealShortCode))) return;
      var qo = (extra && Array.isArray(extra.qo)) ? extra.qo.slice() : [];
      var qi = (extra && Array.isArray(extra.qi)) ? extra.qi.slice() : [];
      var chipsBox = el("questionChips");
      var text = el("questionText");
      var askBtn = el("questionAskBtn");
      var limit = el("questionLimit");
      var note = el("questionNote");
      var outBox = el("outgoingQuestions");
      var chipBtns = [];
      var CHIPS = [
        ["reveal.askq_chip_size", "What size are you?"],
        ["reveal.askq_chip_allergies", "Any allergies?"],
        ["reveal.askq_chip_colour", "Favourite colour?"],
        ["reveal.askq_chip_sweet", "Sweet or savoury?"]
      ];
      function paintOutgoing() {
        if (outBox) {
          outBox.innerHTML = "";
          qo.forEach(function (q) {
            var item = document.createElement("div");
            item.className = "qitem";
            var qp = document.createElement("p");
            qp.className = "qtext";
            qp.textContent = q.q;
            item.appendChild(qp);
            if (q.a) {
              var lab = document.createElement("p");
              lab.className = "qlabel";
              lab.textContent = T("reveal.askq_answer_label") || "Their answer";
              item.appendChild(lab);
              var ap = document.createElement("p");
              ap.style.margin = "0";
              ap.textContent = q.a;
              item.appendChild(ap);
            } else {
              var wp = document.createElement("p");
              wp.className = "hint";
              wp.textContent = T("reveal.askq_waiting") || "No answer yet. They'll see it next time they open their link.";
              item.appendChild(wp);
            }
            outBox.appendChild(item);
          });
        }
        var atCap = qo.length >= 5;
        if (limit) {
          limit.textContent = T("reveal.askq_limit") || "That's 5 questions — the most one link can ask.";
          limit.hidden = !atCap;
        }
        chipBtns.forEach(function (cb) { cb.disabled = atCap; });
        if (text) text.disabled = atCap;
        if (askBtn) askBtn.disabled = atCap;
      }
      function ask(qtext) {
        qtext = (qtext || "").trim();
        if (!qtext || qo.length >= 5) return;
        fetch(LINKS_API + "/" + encodeURIComponent(revealShortCode) + "/questions", {
          method: "POST", headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ q: qtext })
        }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (!data || !Array.isArray(data.questions)) throw new Error("bad");
          qo = data.questions;
          if (text) text.value = "";
          if (note) note.hidden = true;
          paintOutgoing();
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("recipient_question_asked", mergeProps({ tool: "secret-santa",
                count: qo.length }, drawIdProps()));
            }
          } catch (e) {}
        }).catch(function () {
          if (note) {
            note.textContent = T("reveal.askq_failed") || "Could not send that just now. Try again in a moment.";
            note.hidden = false;
          }
        });
      }
      CHIPS.forEach(function (pair) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip";
        btn.textContent = T(pair[0]) || pair[1];
        btn.addEventListener("click", function () { ask(btn.textContent); });
        chipBtns.push(btn);
        if (chipsBox) chipsBox.appendChild(btn);
      });
      if (askBtn) askBtn.addEventListener("click", function () { ask(text ? text.value : ""); });
      function paintIncoming() {
        var wrap = el("incomingWrap");
        var box = el("incomingQuestions");
        if (!wrap || !box) return;
        if (!qi.length) { wrap.hidden = true; return; }
        box.innerHTML = "";
        qi.forEach(function (q) {
          var item = document.createElement("div");
          item.className = "qitem";
          var from = document.createElement("p");
          from.className = "qfrom";
          from.textContent = T("reveal.askq_from_santa") || "Your Santa asks";
          item.appendChild(from);
          var qp = document.createElement("p");
          qp.className = "qtext";
          qp.textContent = q.q;
          item.appendChild(qp);
          var ta = document.createElement("textarea");
          ta.rows = 2;
          ta.maxLength = 600;
          ta.placeholder = T("reveal.askq_answer_placeholder") || "Type your answer";
          ta.value = q.a || "";
          item.appendChild(ta);
          var row = document.createElement("div");
          row.className = "btnrow";
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "secondary";
          btn.textContent = T("reveal.askq_answer_btn") || "Save answer";
          btn.addEventListener("click", function () {
            var val = ta.value.trim();
            btn.disabled = true;
            fetch(LINKS_API + "/" + encodeURIComponent(revealShortCode) + "/answers", {
              method: "POST", headers: { "Content-Type": "text/plain" },
              body: JSON.stringify({ id: q.id, a: val })
            }).then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
              if (!data || !Array.isArray(data.questions)) throw new Error("bad");
              qi = data.questions;
              paintIncoming();
              var an = el("answerNote");
              if (an) {
                an.textContent = T("reveal.askq_answer_saved") || "Saved. Your Santa will see it on their link.";
                an.hidden = false;
              }
              try {
                if (typeof fleetTrack === "function") {
                  fleetTrack("recipient_question_answered", mergeProps({ tool: "secret-santa",
                    answered: val ? 1 : 0 }, drawIdProps()));
                }
              } catch (e) {}
            }).catch(function () {
              btn.disabled = false;
              var an = el("answerNote");
              if (an) {
                an.textContent = T("reveal.askq_answer_failed") || "Could not save that answer just now. Try again in a moment.";
                an.hidden = false;
              }
            });
          });
          row.appendChild(btn);
          item.appendChild(row);
          box.appendChild(item);
        });
        wrap.hidden = false;
      }
      var head = el("questionHead");
      if (head) head.textContent = T("reveal.askq_heading") || "Ask your match a question";
      var line = el("questionLine");
      if (line) line.textContent = T("reveal.askq_line") || "Your match sees the question, not your name. They can answer next time they open their own link.";
      var freeLabel = el("questionFreeLabel");
      if (freeLabel) freeLabel.textContent = T("reveal.askq_free_label") || "Or write your own question";
      if (text) text.placeholder = T("reveal.askq_placeholder") || "Type your question";
      if (askBtn) askBtn.textContent = T("reveal.askq_btn") || "Ask";
      var ihead = el("incomingQuestionHead");
      if (ihead) ihead.textContent = T("reveal.askq_incoming_heading") || "Questions for you";
      var iline = el("incomingQuestionLine");
      if (iline) iline.textContent = T("reveal.askq_incoming_line") || "From the person buying for you. Answer if you like — they will see your answer on their own link.";
      paintOutgoing();
      paintIncoming();
      block.hidden = false;
    })();
    // All-ideas rows (breadth build, Oct 30, 2026; full rows
    // Nov 28, 2026): every pick beyond the featured card, inside
    // the card that only opens after Peek — the cover screen
    // still shows no gift data. The Oct 30 list printed bank
    // names only and sent readers back to the carousel for
    // substance; the Nov 28 diagnosis showed 89% never paged,
    // so picks 2+ now render as full concise rows — category,
    // name, why line, spec behind the row's own "What to look
    // for" expander — the concise format the Recipient Ask
    // results use. SPEC-SS-RECIPQA11-01 (Nov 11, 2026) still
    // holds: the rows start at gift 2 — pick 1 is the featured
    // card directly above, so card + rows together show every
    // pick exactly once.
    var allList = el("allPicks");
    if (allList) {
      picks.slice(1).forEach(function (p) {
        var row = make("div", "askrow");
        row.appendChild(make("span", "cat", "\uD83C\uDF81 " + (p.category || (T("reveal.gift_idea_category_fallback") || "Gift idea"))));
        row.appendChild(make("h4", null, p.name));
        row.appendChild(make("p", null, p.why || p.blurb || ""));
        if (p.spec) {
          var det = document.createElement("details");
          det.className = "giftspec";
          var sum = document.createElement("summary");
          sum.textContent = T("reveal.what_to_look_for") || "What to look for";
          det.appendChild(sum);
          det.appendChild(make("p", "spec", p.spec));
          row.appendChild(det);
        }
        allList.appendChild(row);
      });
    }
    /* Gift-depth door (SPEC-SS-GIFTDOOR-01, warroom NEW IDEA 05):
       recipients peek and leave one page deep, while the gift-idea
       pages sit unseen. Under the all-ideas list, render at most
       two quiet text doors to the gift page for the interest these
       picks actually carry. The payload holds pick slugs, not the
       matcher's interest (prep amendment 05-A1), so the dominant
       interest is tallied here from the resolved picks' own
       interests[]: interests on >=2 picks earn a door (top 2, ties
       by first sight); if none reaches 2, the single top interest
       still earns one; no interests at all renders nothing. The
       hand-back block sits above this row (it moved directly under
       the gift card in Addendum 2288), so the own-draw loop keeps
       visual priority, and the doors carry no box chrome -- the
       Recipient Ask box below stays the louder offer (05-A4).
       Interest -> page is the fixed 11-row map verified live at
       build time (05-A3: cooking's page is the foodies page; door
       labels come from the interest noun, never a product word).
       A click fires gift_door_clicked with the enum interest slug
       only -- no names, no match, no link (05-A5). */
    (function () {
      var doorsEl = el("giftDoors");
      if (!doorsEl || !picks.length) return;
      var DOORS = {
        cooking: ["/secret-santa-gift-ideas-for-foodies", "foodie"],
        books: ["/secret-santa-gift-ideas-for-book-lovers", "book"],
        gardening: ["/secret-santa-gift-ideas-for-gardeners", "gardening"],
        music: ["/secret-santa-gift-ideas-for-music-lovers", "music"],
        travel: ["/secret-santa-gift-ideas-for-travelers", "travel"],
        outdoors: ["/secret-santa-gift-ideas-for-outdoor-lovers", "outdoor"],
        tech: ["/secret-santa-gift-ideas-for-tech-lovers", "tech"],
        games: ["/secret-santa-gift-ideas-for-gamers", "game"],
        fitness: ["/secret-santa-gift-ideas-for-fitness-lovers", "fitness"],
        cozy: ["/secret-santa-gift-ideas-for-cozy-lovers", "cozy"],
        science: ["/secret-santa-gift-ideas-for-science-lovers", "science"]
      };
      var tally = {}, order = [];
      picks.forEach(function (pk) {
        (pk.interests || []).forEach(function (slug) {
          if (!DOORS[slug]) return;
          if (!tally[slug]) { tally[slug] = 0; order.push(slug); }
          tally[slug]++;
        });
      });
      if (!order.length) return;
      var ranked = order.slice().sort(function (a, b) {
        return (tally[b] - tally[a]) || (order.indexOf(a) - order.indexOf(b));
      });
      var chosen = ranked.filter(function (s) { return tally[s] >= 2; }).slice(0, 2);
      if (!chosen.length) chosen = ranked.slice(0, 1);
      chosen.forEach(function (slug, i) {
        if (i) doorsEl.appendChild(document.createTextNode("  ·  "));
        var a = document.createElement("a");
        a.setAttribute("href", DOORS[slug][0]);
        a.setAttribute("style", "display:inline-block;min-height:44px;padding:12px 2px");
        var label;
        if (LANG !== "en") {
          var esName = interestDisplay(slug, slug);
          label = TF("reveal.gift_door_more", { interest: esName.toLowerCase() }) ||
            ("More " + DOORS[slug][1] + " ideas →");
        } else {
          label = "More " + DOORS[slug][1] + " ideas →";
        }
        a.textContent = label;
        a.addEventListener("click", function () {
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("gift_door_clicked", mergeProps({ tool: "secret-santa", interest: slug, link_source: revealLinkSource || "share-link" }, drawIdProps()));
            }
          } catch (e) {}
        });
        doorsEl.appendChild(a);
      });
      doorsEl.hidden = false;
    })();
    /* Warm hand-back (Nov 7, 2026, santa-loop #1 + Lever Lab 1):
       the payload already holds the group name (g) and the budget
       label (b) in the open — both are printed on this very page
       (cover chip, match card). Carry them across the own-draw
       click so the organizer home can land warm instead of cold:
       budget pre-selected, group name prefilled. The sealed token
       fragment is left behind, exactly as before; no match, no
       pick, no name ever rides in this href. handback_shown fires
       once per rendered reveal; handback_clicked fires on the
       LANDING document (SPEC-SS-GEN2-COPYTRANSPARENCY-01 H1),
       carried by the stash surface field — never at click time,
       where the navigation away killed the in-memory queue. */
    (function () {
      var g = Array.from(String(payload.g || "")).slice(0, 40).join("");
      var bandId = "";
      for (var bi = 0; bi < BANDS.length; bi++) {
        if (BANDS[bi].label === payload.b) bandId = BANDS[bi].id;
      }
      /* Gen-2 stamp + carry (SPEC-SS-GEN2-ROSTER-CARRY-01 /
         SPEC-SS-GEN2-STASH-CLOBBER-01): the hand-back href also
         carries `s`. For a short-link reveal `s` is the link's
         own 8-char code — already the capability the recipient
         holds, and it contains no name; the warm landing can
         then fetch the names-only roster from GET /api/links/<code>
         when this device's stash did not survive the hop to
         another browser. For a long link `s` is a short hash of
         the payload's group+you, computed on this device and
         carrying no name: it stamps the stash below, so one
         draw's roster can never be spent under another draw's
         hand-back. The stamp is never an event prop. */
      var hbStamp = "";
      if (revealLinkSource === "short-link" && revealShortCode &&
          /^[A-Za-z0-9]{8}$/.test(revealShortCode)) {
        hbStamp = revealShortCode;
      } else {
        var _h = 0x811c9dc5, _seed = String(payload.g || "") + "\n" + String(payload.you || "");
        for (var _hi = 0; _hi < _seed.length; _hi++) {
          _h ^= _seed.charCodeAt(_hi); _h = Math.imul(_h, 0x01000193) >>> 0;
        }
        hbStamp = "h" + ("0000000" + _h.toString(16)).slice(-8);
      }
      /* HANDBACK-FRAGMENT (checkpoint-2 P1 design): the stamp/code
         rides in the FRAGMENT ("#tool&s=..."), never the query
         string. A fragment is never sent to the server, so the
         recipient's own code no longer appears in the homepage
         document request, edge/page logs, or any referrer chain
         from the landing — the Release C query form put it in all
         three until replaceState stripped it after load. The
         fragment survives link forwarding exactly like the query
         did (and like the #p= long-link payload already relies
         on), and applyWarmState still accepts the legacy query
         form, so every handback URL already shared keeps working. */
      /* Gen-2 exact chain (Nov 18, 2026): the parent draw's id
         rides the same fragment as the stamp, under pd. A
         draw-level id only — the card door already publishes
         this same id in its ?d= query; the fragment form keeps
         it out of server and referrer logs exactly like s.
         Short-link reveals know it (drawIdProps); long-link
         recipients never learn it (C3), so for them pd is
         simply absent and the chain stays unmeasured, as
         before. applyWarmState reads it back on the landing
         and the child draw's draw_created carries it as
         parent_draw_id. */
      var hbParentId = "";
      try { hbParentId = validDrawId(drawIdProps().draw_id) || ""; } catch (e) {}
      var href = "/?via=own" +
        (g ? "&g=" + encodeURIComponent(g) : "") +
        (bandId ? "&b=" + bandId : "") +
        (LANG !== "en" ? "&lang=" + LANG : "") + "#tool" +
        (hbStamp ? "&s=" + hbStamp : "") +
        (hbParentId ? "&pd=" + hbParentId : "");
      /* Creator prefill (Addendum 2066, the Seoul pattern):
         recipients ran their own draws minutes after peeking
         and re-typed every name. Leave the roster on THIS
         device — never in the href, never sent anywhere —
         so the own-draw form opens filled: the short link's
         stored roster when there is one, else the two names
         this payload itself holds. applyWarmState consumes
         it once when the hand-back lands. */
      var hbPrefill = "pair";
      try {
        var pnames = [];
        if (revealRoster) {
          revealRoster.forEach(function (n) {
            var v = cleanName(String(n || "")).trim();
            if (v && pnames.indexOf(v) === -1) pnames.push(v);
          });
        }
        if (pnames.length < 3) {
          pnames = [payload.you, payload.got].map(function (n) {
            return cleanName(String(n || "")).trim();
          }).filter(Boolean);
        }
        hbPrefill = pnames.length >= 3 ? "roster" : "pair";
      } catch (e) {}
      /* RELEASE C / gate condition C-1: the stash is written ONLY
         when the recipient actually taps a hand-back link (see the
         click handlers below) — never silently at reveal render.
         Stash shape, stamp, TTL and consumption are unchanged. */
      var hbNames = null;
      try { hbNames = (typeof pnames !== "undefined" && pnames) ? pnames.slice() : null; } catch (e) {}
      function writeHbStash(surface) {
        try {
          if (!hbNames || !hbNames.length) return;
          localStorage.setItem("ss_prefill_v1", JSON.stringify({
            g: g, b: bandId, bf: payload.bf || "", names: hbNames,
            source: hbPrefill === "roster" ? "handback-roster" : "handback-pair",
            stamp: hbStamp,
            pd: hbParentId,
            surface: surface || "",
            ts: Date.now()
          }));
        } catch (e) {}
      }
      var cov = el("ownDrawCover"), card = el("ownDrawCard");
      if (cov) cov.setAttribute("href", href);
      /* Reveal next-step module (Nov 13, 2026, owner-approved
         approval-package Item 1): the CARD door no longer rides
         the warm hand-back. It points at the tracked landing
         (/?src=reveal&d=<draw_id>), framed for ANOTHER group,
         and its click fires reveal_cta_clicked via the shell's
         ssRevealCta("own-draw"), so tracked gen-2 draws become
         countable; the landing stamps attribution_src /
         src_draw_ref from these params (Task B plumbing). The
         cover door keeps the warm hand-back exactly as before.
         Draw-level ID only — no names, no tokens in this URL. */
      if (card) {
        var dpNow = drawIdProps();
        card.setAttribute("href", "https://pickmysecretsanta.com/?src=reveal" +
          (dpNow.draw_id ? "&d=" + dpNow.draw_id : ""));
      }
      var odh = el("ownDrawHint");
      if (odh) odh.textContent = T("reveal.next_step_line") || "Free. No sign-up, no emails.";
      /* Handback card (Nov 20, 2026; MOVED Nov 21, 2026; MOVED
         BACK Nov 23, 2026, SPEC-SS-REVEALBATCH-01): the own-draw
         invitation card. It was born directly after the gift
         carousel; the recipient funnel (7.3% of openers ever
         clicking any handback) moved it to directly under the
         revealed match, above the gift ideas; the Nov 23 reveal
         batch returns it to after the gift ideas (the all-ideas
         list included), so the recipient's own job — the gifts
         for their match — sits directly under the match again.
         The same single card, element and all. It rides the warm hand-back exactly
         like the cover door — same href, and the stash is written
         on click under surface "after_gifts", a name kept from its
         first placement so the handback series stays comparable
         across the move. Texts come from the packs
         (handback.after_* keys). */
      var oag = el("ownDrawAfter");
      if (oag) {
        oag.setAttribute("href", href);
        oag.textContent = T("handback.after_cta") || "Start your own draw";
        oag.addEventListener("click", function () { writeHbStash("after_gifts"); });
      }
      var oagT = el("ownDrawAfterTitle");
      if (oagT) oagT.textContent = T("handback.after_title") || "Want to organize your own Secret Santa?";
      var oagL = el("ownDrawAfterLine");
      if (oagL) oagL.textContent = T("handback.after_line") || "Everyone gets their own private match.";
      var oagC = el("ownDrawAfterCaption");
      if (oagC) oagC.textContent = T("handback.after_caption") || "Free · about 2 minutes";
      /* Secondary door of the same module: gift ideas on The
         Present Picker, carrying the budget label this very page
         prints (payload.b) as text — never the recipient's
         name. No budget set: the param drops and the label
         names the match instead. */
      var rgl = el("revealGiftLink");
      if (rgl) {
        // SPEC-SS-BUDGETFREE-01: the organizer's own words win
        // here too — free text when the draw carries it, else
        // the band label, exactly what this page prints.
        var budgetTxt = String(payload.bf || payload.b || "").trim();
        rgl.setAttribute("href", "https://thepresentpicker.com/?src=santa-reveal" +
          (budgetTxt ? "&budget=" + encodeURIComponent(budgetTxt) : ""));
        rgl.textContent = budgetTxt
          ? (T("reveal.next_step_gift_budget") || "Gift ideas within the budget")
          : (T("reveal.next_step_gift_match") || "Gift ideas for your match");
        rgl.addEventListener("click", function () {
          try { if (typeof window.ssRevealCta === "function") window.ssRevealCta("gift-ideas"); } catch (e) {}
        });
      }
      /* Split measurement (SPEC-SS-GEN2-MEASURE-01): every
         hand-back event carries the surface it came from. The
         cover's shown fires here, at cover render; the card's
         shown fires only when the reveal card actually opens
         (the Peek handler calls the hook below, exactly once).
         Enums only — no names, links, or codes in props. */
      function hb(name, surface, placement) {
        try {
          if (typeof fleetTrack === "function") {
            var hbProps = { tool: "secret-santa", link_source: revealLinkSource || "share-link", prefill: hbPrefill, surface: surface };
            if (placement) hbProps.placement = placement;
            fleetTrack(name, mergeProps(hbProps, drawIdProps()));
          }
        } catch (e) {}
      }
      hb("handback_shown", "cover", "cover");
      if (cov) cov.addEventListener("click", function () { writeHbStash("cover"); });
      if (card) card.addEventListener("click", function () {
        try { if (typeof window.ssRevealCta === "function") window.ssRevealCta("own-draw"); } catch (e) {}
      });
      /* Both in-card doors render at the same moment (the Peek):
         the pre-existing lower door keeps surface "card" and
         gains placement "lower"; the new after-gifts card fires
         its own shown with placement "after_gifts", so the two
         placements stay separable in handback_shown. */
      revealHandbackCardShown = function () {
        hb("handback_shown", "card", "lower");
        hb("handback_shown", "after_gifts", "after_gifts");
      };
    })();
    el("coverLine").textContent = TF("reveal.cover_line", { name: payload.you }) ||
      ("This one is for " + payload.you + ".");
    // Who set this up (SPEC-SS-TRANSPARENCY-01): only when the
    // payload carries the organizer's first name — every link
    // minted before this change, and every draw where the field
    // was left blank, renders the cover exactly as it does today.
    var coverFrom = el("coverFrom");
    if (coverFrom && payload.o) {
      var orgClean = Array.from(String(payload.o)).slice(0, 40).join("");
      coverFrom.textContent = TF("mine.cover_from", { name: orgClean }) ||
        (payload.g && payload.g !== "Secret Santa"
          ? orgClean + " set up " + payload.g + "'s draw."
          : orgClean + " set up this draw.");
      coverFrom.hidden = false;
    }
    // Sealed envelope (Nov 26, 2026): the cover's gift box is now
    // an envelope addressed to the recipient — their name on the
    // face, the among-players sealed line, the tap pill. The
    // button's aria label names them too. All three languages ride
    // the packs, with the English literals as fallback.
    var envFor = el("envFor");
    if (envFor) envFor.textContent = TF("reveal.env_for", { name: payload.you }) || ("For " + payload.you);
    var envSealedLine = el("envSealedLine");
    if (envSealedLine) envSealedLine.textContent = T("reveal.sealed_yours") || "Sealed — only you can open it";
    var envTap = el("envTap");
    if (envTap) envTap.textContent = T("reveal.tap_to_open") || "Tap to open";
    var peekBtnEl = el("peekBtn");
    if (peekBtnEl) peekBtnEl.setAttribute("aria-label",
      TF("reveal.env_aria", { name: payload.you }) || ("Sealed envelope for " + payload.you + ". Tap to open it."));
    // Back control (Nov 26, 2026): resolve this reveal's mode
    // and label the one button at the top of the card. The
    // organizer's own link is the one whose token names them as
    // both the viewer (you) and the organizer (o) — the same
    // resolution ownNameFor applies to the roster.
    var backBtn = el("revealBack");
    if (backBtn) {
      if (revealGroupReturn) {
        revealBackMode = "group";
        revealBackGroupFn = revealGroupReturn;
        revealGroupReturn = null;
      } else if (payload.o && String(payload.you || "").trim().toLowerCase() ===
                 String(payload.o).trim().toLowerCase()) {
        revealBackMode = "draw";
        revealBackGroupFn = null;
      } else {
        revealBackMode = "seal";
        revealBackGroupFn = null;
      }
      backBtn.textContent =
        revealBackMode === "draw" ? (T("reveal.back_to_draw") || "Back to your draw") :
        revealBackMode === "group" ? (T("reveal.back_to_names") || "Back to the names") :
        (T("reveal.seal_again") || "Seal it again");
      if (!revealBackWired) {
        revealBackWired = true;
        backBtn.addEventListener("click", onRevealBack);
      }
    }
    // SPEC-SS-REVEALHERO-01 (Nov 19, 2026): no budget on the
    // sealed cover — the budget is stated once, inside the
    // unwrapped card's person hero (budgetLine, set by the Peek
    // handler below). The coverBudget element and its fill are
    // gone; the reveal.cover_budget pack key stays in the packs,
    // now unread, like other retired keys.
    var CAT_ICONS = {
      "Cooking": "\uD83C\uDF73", "Outdoors": "\uD83C\uDF32", "Tech": "\uD83D\uDCBB",
      "Books": "\uD83D\uDCDA", "Fitness": "\uD83D\uDCAA", "Cozy home": "\uD83D\uDD6F\uFE0F",
      "Music": "\uD83C\uDFB5", "Games": "\uD83C\uDFB2", "Gardening": "\uD83C\uDF31",
      "Travel": "\u2708\uFE0F", "Experience": "\uD83C\uDF9F\uFE0F", "Sentimental": "\u2764\uFE0F",
      "Kid": "\uD83E\uDDF8", "Practical — good for anyone": "\uD83D\uDD27"
    };
    // Full-rows gift list (Nov 28, 2026): the carousel is
    // retired. The featured card always shows pick 1, and
    // picks 2+ render in full directly below it (the allPicks
    // rows), so every pick's substance is on the card with
    // zero taps. The counter still names this card's place
    // in the set: idea 1 of N.
    function showPick() {
      var p = picks[0];
      var cat = p.category || (T("reveal.gift_idea_category_fallback") || "Gift idea");
      el("giftCat").textContent = (CAT_ICONS[cat] ? CAT_ICONS[cat] + " " : "\uD83C\uDF81 ") + cat;
      el("giftName").textContent = p.name;
      // Concise default card (Gift Ideas UX, Nov 10, 2026):
      // category + name + ONE why line. The blurb is a near-
      // duplicate second description and no longer renders; the
      // buying detail (spec) sits behind the "What to look for"
      // expander, shut on every render.
      el("giftWhy").textContent = p.why || p.blurb || "";
      el("giftSpec").textContent = p.spec;
      var gw = el("giftSpecWrap");
      if (gw) gw.open = false;
      // Say how many ideas this person got, so the depth is
      // visible without pressing the button and counting.
      var gc = el("giftCount");
      if (gc) gc.textContent = picks.length > 1
        ? (TF("reveal.gift_idea_counter", { i: 1, total: picks.length }) ||
          ("Gift idea 1 of " + picks.length + "."))
        : "";
    }
    /* Sealed-envelope reveal (Nov 26, 2026): the cover's gift box
       is a sealed envelope now, and the gesture is a TAP — the
       press-and-hold unwrap (Nov 20, 2026) is retired, matching
       what the ES/PT packs always said. The tap runs the unseal
       animation (seal pops, flap opens, card appears, ~700 ms);
       a second tap during the animation skips straight to the
       card, and prefers-reduced-motion gets the instant version.
       The envelope is a native button, so Space/Enter activate it
       through the same click path — the reveal is never
       pointer-only.
       LOAD-BEARING: the opened accounting — markSeen,
       reveal_opened, and the progress worker's "r" post — fires
       AT THE TAP, before any animation frame, exactly where the
       old tap handler fired it before the cover hid. The
       animation is cosmetic: it never gates, delays, or chains
       those calls (no transitionend listeners), so a recipient
       whose connection dies mid-animation is still recorded as
       opened/revealed. firePeekAccounting runs first in the tap
       handler and is never called from a timer. */
    var peekAccounted = false;
    // Seam fix (Nov 26, 2026): set by the envelope's animated tap
    // path only — the card then rises in as it lands. The skip
    // tap, the reduced-motion path and the repeat-visit instant
    // path leave it false and stay instant, exactly as before.
    var animateCardIn = false;
    // Set by wireEnvelope: clears its unsealing flag and timers
    // so the re-seal (below) can reset the ceremony state.
    var resetEnvelopeAnim = null;
    function firePeekAccounting() {
      if (peekAccounted) return;
      peekAccounted = true;
      markSeen();
      trackRevealOpened();
      if (trk) postProgress(trk, "r");
    }
    var sectionViewsFired = false;
    var peekShown = false;
    function showPeekCard() {
      if (peekShown) return;
      peekShown = true;
      /* SPEC-SS-MEASURE-02 (Nov 23, 2026): section presentation.
         The card presented at this moment carries the gift list
         on every reveal and the interests block on short-link
         reveals, so each fires once per reveal view here — the
         real denominator for recipient_interests_saved, instead
         of the reveal_opened proxy the audit had to use. */
      if (!sectionViewsFired) {
        sectionViewsFired = true;
        try {
          if (typeof fleetTrack === "function") {
            fleetTrack("gift_list_viewed", mergeProps({ tool: "secret-santa" }, drawIdProps()));
            var ib = el("interestBlock");
            if (ib && !ib.hidden) fleetTrack("interests_section_viewed", mergeProps({ tool: "secret-santa" }, drawIdProps()));
          }
        } catch (e) {}
      }
      if (revealHandbackCardShown) { revealHandbackCardShown(); revealHandbackCardShown = null; }
      // Seam fix (Nov 26, 2026): the swap itself must never move
      // the page. Capture the scroll position before the cover
      // hides and restore it after the card lands — the old
      // focus call below scrolled the match name into view at
      // this exact moment, which read as a snap.
      var swapScrollY = 0;
      try { swapScrollY = window.scrollY || 0; } catch (e) {}
      el("revealCover").hidden = true;
      var cardEl = el("revealCard");
      cardEl.hidden = false;
      if (animateCardIn) {
        cardEl.classList.remove("card-in");
        void cardEl.offsetWidth; // restart the entrance on a re-open
        cardEl.classList.add("card-in");
      }
      el("hiLine").textContent = TF("reveal.hi_you_got", { name: payload.you }) ||
        ("Hi " + payload.you + ". You got:");
      el("gotName").textContent = payload.got;
      el("budgetLine").textContent = TF("reveal.budget_line", { budget: bandDisplay(payload.bf || payload.b) }) ||
        ("Budget: " + (payload.bf || payload.b));
      // SPEC-SS-INTERESTS-01: the match's interests line sits
      // above the gift ideas. Specifics render as a list;
      // surprise-me gets its own sentence (and no re-deal
      // happened — the standard band deal above stands).
      var mil = el("matchInterestsLine");
      if (mil && matchInt) {
        if (matchInt.s) {
          mil.textContent = TF("reveal.match_surprise", { name: payload.got }) ||
            (payload.got + " said: surprise me.");
          mil.hidden = false;
        } else if (matchInt.ids.length) {
          var milLabels = matchInt.ids.map(function (id) {
            for (var ii = 0; ii < INTERESTS.length; ii++) {
              if (INTERESTS[ii][0] === id) return interestDisplay(id, INTERESTS[ii][1]);
            }
            return id;
          });
          mil.textContent = TF("reveal.match_into", { name: payload.got, list: milLabels.join(", ").toLowerCase() }) ||
            (payload.got + "'s into: " + milLabels.join(", ").toLowerCase());
          mil.hidden = false;
        }
        if (!matchIntShownFired) {
          matchIntShownFired = true;
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("match_interests_shown", mergeProps({ tool: "secret-santa",
                count: matchInt.s ? 1 : matchInt.ids.length, surprise: matchInt.s ? 1 : 0 }, drawIdProps()));
            }
          } catch (e) {}
        }
      }
      // No topics from the match: say so in the same slot, so
      // "not added yet" can never be mistaken for the viewer's
      // own picks in the block below (Billy's Nov 21 dogfood:
      // the absent line plus his own selected chips read as
      // possibly hers). Only when the links Worker was
      // actually consulted (extra carries mi) — long-link
      // reveals never had this step and stay exactly as before.
      if (mil && !matchInt && extra && "mi" in extra) {
        mil.textContent = TF("reveal.match_none", { name: payload.got }) ||
          (payload.got + " hasn't added gift topics yet. If they do, they'll show up here.");
        mil.hidden = false;
      }
      var gl = el("giftLabel");
      if (gl) gl.textContent = T("reveal.gift_ideas_label") || "Gift ideas for your match";
      showPick();
      // Wishlist note (R2-2): notes live only in the saved draw
      // record in THIS browser — never in the link (a v1 token
      // carries exactly its six fields, ids only, by design) and
      // never sent anywhere. So a note appears only when the
      // link is opened on the device whose organizer saved it,
      // for the same group, and only the note for the person on
      // screen. The block on the page says exactly that.
      try {
        var saved = loadDrawRecord();
        var note = saved && saved.group === payload.g && saved.wish
          ? saved.wish[payload.got] : null;
        if (note) {
          el("wishText").textContent = note;
          el("wishBlock").hidden = false;
        }
      } catch (e) {}
      el("gotName").setAttribute("tabindex", "-1");
      // The focus is a screen-reader landing spot, never a
      // scroll: preventScroll keeps the page exactly where the
      // reader left it, and the restore undoes any anchoring
      // the swap itself caused.
      el("gotName").focus({ preventScroll: true });
      try {
        // behavior:"instant" matters: the page's smooth-scroll
        // styling would otherwise animate this restore over a
        // second or more, and the drift itself reads as the seam.
        if ((window.scrollY || 0) !== swapScrollY) window.scrollTo({ top: swapScrollY, left: 0, behavior: "instant" });
        // One frame later too: any residual browser adjustment
        // lands after this synchronous pass, not after this one.
        requestAnimationFrame(function () {
          if ((window.scrollY || 0) !== swapScrollY) window.scrollTo({ top: swapScrollY, left: 0, behavior: "instant" });
        });
      } catch (e) {}
    }
    /* The instant path (repeat visits via skipCeremony, and any
       caller that wants the whole reveal at once): accounting and
       presentation together, exactly the old doPeek contract. */
    function doPeek() {
      firePeekAccounting();
      showPeekCard();
    }
    (function wireEnvelope() {
      var btn = el("peekBtn");
      if (!btn) return;
      var wrap = el("envWrap"), env = el("envLg");
      var unsealing = false, timers = [];
      function reducedMotion() {
        try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
        catch (e) { return false; }
      }
      function finish() {
        for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]);
        timers = [];
        showPeekCard();
      }
      resetEnvelopeAnim = function () {
        for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]);
        timers = [];
        unsealing = false;
      };
      /* The tap handler is a per-reveal session: the group page
         can run several reveals in one page load (claim, back,
         claim again), so the listener is wired once and always
         delegates to the CURRENT reveal's handler — a stale
         closure must never present an earlier person's card. */
      btn.__ssTap = function () {
        // The accounting fires HERE, at the tap — before the
        // animation starts, never chained to its end.
        firePeekAccounting();
        if (peekShown) return;
        if (unsealing) { finish(); return; } // second tap skips
        if (reducedMotion()) { finish(); return; }
        unsealing = true;
        if (env) env.classList.add("unsealing");
        // Seam fix (Nov 26, 2026): at 400 ms the envelope fades
        // and the WHOLE cover fades with it (cover-out), so the
        // swap at 700 ms replaces an already-transparent cover
        // and the card rises in — one continuous motion, where
        // before only the envelope faded and everything else
        // swapped in a single frame. Reaching the fade is also
        // what arms the card's entrance (animateCardIn): a skip
        // tap or the reduced-motion path never reaches it and
        // stays instant.
        timers.push(setTimeout(function () {
          animateCardIn = true;
          if (wrap) wrap.classList.add("gone");
          var cv = el("revealCover"); if (cv) cv.classList.add("cover-out");
        }, 400));
        timers.push(setTimeout(finish, 700));
      };
      if (!btn.__ssWired) {
        btn.__ssWired = true;
        btn.addEventListener("click", function () { if (btn.__ssTap) btn.__ssTap(); });
      }
    })();
    /* Re-seal (Nov 26, 2026): the revealed card's back control
       in "seal" mode — and the reset half of the group return.
       Presentation only: peekAccounted is deliberately NOT
       reset, so re-opening never posts a second progress "r"
       and never fires reveal_opened again; the section views
       and the handback keep their fired state for the same
       reason. */
    revealResealFn = function () {
      if (resetEnvelopeAnim) resetEnvelopeAnim();
      peekShown = false;
      animateCardIn = false;
      var cardEl2 = el("revealCard");
      if (cardEl2) { cardEl2.hidden = true; cardEl2.classList.remove("card-in"); }
      var coverEl2 = el("revealCover");
      if (coverEl2) { coverEl2.hidden = false; coverEl2.classList.remove("cover-out"); }
      var env2 = el("envLg"); if (env2) env2.classList.remove("unsealing");
      var wrap2 = el("envWrap"); if (wrap2) wrap2.classList.remove("gone");
      var pb2 = el("peekBtn"); if (pb2) pb2.hidden = false;
      var rev2 = el("reveal"); if (rev2) rev2.scrollIntoView();
      if (pb2) pb2.focus({ preventScroll: true });
    };
    /* Recipient Ask (SPEC-SS-TRANSPARENCY-01 Part 3, Nov 7, 2026):
       the reveal's own door to the site's Ask, framed for the
       recipient — more gift ideas for the person they drew, at
       the budget in their link. It runs the same on-device
       matcher as the organizer Ask (CORE.matchByWords, words
       never sent or saved, no name ever asked) behind the same
       deterministic secrecy screen (isSecrecyAsk, checked first,
       exactly as runAsk checks it): a secrecy-shaped ask gets
       the honest refusal in post-2079 wording, never picks and
       never any match but the one this recipient already sees. */
    (function initRecipientAsk() {
      var goBtn = el("recipientAskGo");
      if (!goBtn) return;
      var bandId = "m2550";
      for (var rbi = 0; rbi < BANDS.length; rbi++) {
        if (BANDS[rbi].label === payload.b) bandId = BANDS[rbi].id;
      }
      var rTitle = el("recipientAskTitle");
      if (rTitle) rTitle.textContent = TF("mine.recipient_ask_title_for", { name: payload.got }) ||
        ("Need more ideas for " + payload.got + "?");
      var rLab = el("recipientAskLabel");
      if (rLab) rLab.textContent = TF("mine.recipient_ask_label_for", { name: payload.got }) ||
        ("What is " + payload.got + " into?");
      function renderRecipientSecrecy() {
        var box = el("recipientAskResults");
        box.innerHTML = "";
        box.appendChild(make("p", "summaryline", T("mine.ask_secret_title") || "Matches stay secret."));
        box.appendChild(make("p", null,
          T("mine.ask_org_screen") || "Your organizer's screen shows names and links only. The full list of matches opens only for someone who confirms they are not in the draw."));
        box.appendChild(make("p", null,
          T("mine.recipient_secret_2") || "Each match is shown only through its own private link, like a note in an envelope, not a locked safe. Anyone who has a link can open it, so keep yours private."));
        box.appendChild(make("p", "hint",
          TF("mine.recipient_secret_hint", { name: payload.got }) ||
          ("Ask for gift ideas for " + payload.got + " instead: say what they are into above.")));
        box.hidden = false;
        trackAskAnswered(0);
      }
      function renderRecipientResults(res) {
        var box = el("recipientAskResults");
        box.innerHTML = "";
        var bandLabelR = BANDS.filter(function (b) { return b.id === bandId; })[0].label;
        if (res.empty) {
          box.appendChild(make("p", null, T("mine.ask_type_first") || "Type a few words first."));
          box.appendChild(make("p", null, T("mine.ask_type_help") || "What they do, eat, read, or play is plenty."));
          box.hidden = false;
          return;
        }
        if (res.heard.length) {
          box.appendChild(make("p", "summaryline",
            TF("mine.ask_heard", { list: res.heard.map(askHeardLabel).join(", ") }) ||
            ("What I heard: " + res.heard.map(askHeardLabel).join(", ") + ".")));
        } else {
          box.appendChild(make("p", "summaryline",
            T("gift_finder_on_surface.no_match") || "Your words did not match a known interest."));
        }
        if (!res.matched) {
          box.appendChild(make("p", null,
            (T("gift_finder_on_surface.here_are_six") || "Here are six picks that fit your budget:") +
            " " + bandDisplay(bandLabelR) + "."));
        } else if (res.backfilled > 0) {
          var matchedN = res.picks.length - res.backfilled;
          box.appendChild(make("p", null,
            TP("gift_finder_on_surface.matched_rest", matchedN, { n: matchedN })
              ? TP("gift_finder_on_surface.matched_rest", matchedN, { n: matchedN }) + " " + bandDisplay(bandLabelR) + "."
              : (matchedN +
                (matchedN === 1 ? " pick matched" : " picks matched") +
                " your words. The rest fit your budget: " + bandLabelR + ".")));
        } else {
          box.appendChild(make("p", null, T("gift_finder_on_surface.matched_your_words") || "Six picks matched your words."));
        }
        /* Concise results (Gift Ideas UX, Nov 10, 2026): the first
           pick renders as ONE concise card (category, name, one why
           line, spec behind an expander). The rest wait behind a
           single "Show N more gift ideas" button and expand in
           place as compact rows — the picks are already in memory,
           so expanding re-runs nothing and costs nothing. */
        function conciseBits(parent, p, nameTag) {
          parent.appendChild(make("span", "cat", "\uD83C\uDF81 " + (p.category || (T("reveal.gift_idea_category_fallback") || "Gift idea"))));
          parent.appendChild(make(nameTag, null, p.name));
          parent.appendChild(make("p", null, p.why || p.blurb || ""));
          if (p.spec) {
            var det = document.createElement("details");
            det.className = "giftspec";
            var sum = document.createElement("summary");
            sum.textContent = T("reveal.what_to_look_for") || "What to look for";
            det.appendChild(sum);
            det.appendChild(make("p", "spec", p.spec));
            parent.appendChild(det);
          }
        }
        var firstCard = make("div", "askcard");
        conciseBits(firstCard, res.picks[0], "h3");
        box.appendChild(firstCard);
        if (res.picks.length > 1) {
          var rest = res.picks.slice(1);
          var moreWrap = make("div", null);
          moreWrap.hidden = true;
          rest.forEach(function (p) {
            var row = make("div", "askrow");
            conciseBits(row, p, "h4");
            moreWrap.appendChild(row);
          });
          var moreBtn = make("button", "secondary recipientmore",
            TF("reveal.show_more_ideas", { n: rest.length }) ||
            ("Show " + rest.length + " more gift ideas"));
          moreBtn.type = "button";
          moreBtn.setAttribute("aria-expanded", "false");
          moreBtn.addEventListener("click", function () {
            var open = moreWrap.hidden;
            moreWrap.hidden = !open;
            moreBtn.setAttribute("aria-expanded", String(open));
            moreBtn.textContent = open
              ? (T("reveal.show_fewer_ideas") || "Show fewer gift ideas")
              : (TF("reveal.show_more_ideas", { n: rest.length }) ||
                ("Show " + rest.length + " more gift ideas"));
          });
          box.appendChild(moreBtn);
          box.appendChild(moreWrap);
        }
        box.appendChild(make("p", "hint",
          TF("mine.recipient_more_hint", { name: payload.got }) ||
          ("More ideas for " + payload.got + ": the picks in your link are still above, when you scroll up.")));
        box.hidden = false;
        trackAskAnswered(res.picks.length);
      }
      function runRecipientAsk() {
        var words = el("recipientAskWords").value;
        if (isSecrecyAsk(words)) { renderRecipientSecrecy(); return; }
        renderRecipientResults(CORE.matchByWords(BANK, bandId, words));
      }
      goBtn.addEventListener("click", runRecipientAsk);
      el("recipientAskWords").addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") { ev.preventDefault(); runRecipientAsk(); }
      });
      Array.prototype.forEach.call(document.querySelectorAll(".recipientaskchip"), function (chip) {
        chip.addEventListener("click", function () {
          el("recipientAskWords").value = chip.textContent;
          runRecipientAsk();
        });
      });
    })();
    // Full-rows gift list (Nov 28, 2026): the Previous/Next
    // carousel controls (Nov 20-21, 2026) are retired — every
    // pick now renders in full on the card (featured pick
    // above, concise rows below), so there is nothing to page
    // and gift_idea_next / gift_idea_prev go quiet by design.
    // Save keeps the featured pick, exactly as it did whenever
    // pick 1 was on screen (7 of 8 saves in the Nov 21-28
    // diagnosis window fired at pick 1).
    el("saveCard").addEventListener("click", function () {
      saveCardImage(payload, picks[0], 1);
    });
    /* SPEC-SS-REVEALBATCH-01 (Nov 23, 2026): skip the repeat
       ceremony. extra.skipCeremony is set by initShortReveal
       when the progress record for this link already carries a
       reveal stamp — the match was unwrapped on an earlier
       visit, so the card is the landing, not the ceremony.
       doPeek runs the identical presentation (seen mark, counts,
       progress, handback hook); the cover is hidden first so
       it never paints. First openings never set the flag and
       keep the full tap-to-open envelope ceremony. */
    if (extra && extra.skipCeremony) {
      el("revealCover").hidden = true;
      doPeek();
    }
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    var words = String(text).split(/\s+/);
    var line = "", lines = 0;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y);
        y += lineHeight; lines++;
        if (maxLines && lines >= maxLines) return y;
        line = words[i];
      } else {
        line = test;
      }
    }
    if (line) { ctx.fillText(line, x, y); y += lineHeight; }
    return y;
  }

  function saveCardImage(payload, pick, giftPosition) {
    var c = document.createElement("canvas");
    c.width = 1080; c.height = 1080;
    var x = c.getContext("2d");
    x.fillStyle = "#fdf9f0"; x.fillRect(0, 0, 1080, 1080);
    x.fillStyle = "#17603c"; x.fillRect(0, 0, 1080, 210);
    // Small gift box in the header band, so the card shows the
    // brand mark instead of words alone.
    x.fillStyle = "#c1272d"; x.fillRect(52, 62, 96, 76);
    x.fillStyle = "#9c1f24"; x.fillRect(46, 48, 108, 20);
    x.fillStyle = "#fdf9f0"; x.fillRect(92, 48, 16, 90);
    x.fillStyle = "#fdf9f0"; x.textAlign = "center";
    x.font = "800 54px sans-serif";
    x.fillText(payload.g || "Secret Santa", 540, 95);
    x.font = "600 36px sans-serif";
    x.fillText(T("mine.card_subtitle") || "a private match card", 540, 155);
    x.fillStyle = "#2a2118";
    x.font = "600 44px sans-serif";
    x.fillText(TF("mine.card_you_got", { name: payload.you }) || (payload.you + ", you got:"), 540, 330);
    x.fillStyle = "#9c1f24";
    x.font = "800 92px sans-serif";
    wrapText(x, payload.got, 540, 450, 920, 100, 2);
    x.fillStyle = "#2a2118";
    x.font = "700 40px sans-serif";
    x.fillText(TF("mine.card_budget", { budget: bandDisplay(payload.bf || payload.b) }) || ("Budget: " + (payload.bf || payload.b)), 540, 620);
    x.font = "800 46px sans-serif";
    x.fillStyle = "#17603c";
    var y = wrapText(x, (TF("mine.card_pick", { name: pick.name }) || ("Gift pick: " + pick.name)), 540, 720, 920, 58, 3);
    x.fillStyle = "#71634f";
    x.font = "400 36px sans-serif";
    wrapText(x, pick.why, 540, y + 16, 880, 48, 3);
    x.fillStyle = "#71634f";
    x.font = "600 34px sans-serif";
    x.fillText("Pick My Secret Santa", 540, 1010);
    x.fillStyle = "#17603c";
    x.font = "600 30px sans-serif";
    x.fillText(T("mine.card_run") || "Run your own draw: pickmysecretsanta.com", 540, 1052);
    deliverCardImage(c, {
      btn: el("saveCard"),
      fileName: T("reveal.match_card_filename") || "my-secret-santa-card.png",
      preparing: T("reveal.card_preparing") || "Making your card…",
      saved: T("reveal.card_saved") || "Saved — check your downloads",
      shared: T("reveal.card_shared") || "Card shared",
      readyBelow: T("reveal.card_ready_below") || "Your card is ready below",
      holdToSave: T("reveal.card_hold_to_save") || "Press and hold the card to save it to your photos.",
      boxId: "cardSaveBox", imgId: "cardSaveImg", hintId: "cardSaveHint",
      fallbackParentId: "revealCard",
      track: function (route) { trackArtifact(giftPosition, pick, route); }
    });
  }

  // Card delivery (Nov 21, 2026): the old path set a data-URL on a
  // temporary anchor and clicked it. In in-app browsers (Messenger,
  // Instagram, …) that download is silently dropped, so the button
  // looked dead — no file, no message, nothing. Now every tap gets
  // visible feedback on the button, and the route matches the
  // browser: a real download in a regular browser, the native share
  // sheet with the image file inside in-app browsers that can share
  // files, and an inline card with a press-and-hold line everywhere
  // else. Telemetry records which route actually delivered.
  // The organizer's sealed-receipt picture (saveReceiptImage) had
  // the identical data-URL dead-tap, so it delivers through this
  // same mechanism: each caller passes its own button, filename,
  // feedback strings, inline-box ids and telemetry callback, and
  // each artifact keeps its own event with its own save_route.
  function deliverCardImage(c, opts) {
    var btn = opts.btn || null;
    var original = btn ? btn.textContent : "";
    var fileName = opts.fileName;
    function say(msg) { if (btn) btn.textContent = msg; }
    function restore(delay) {
      setTimeout(function () {
        if (btn) { btn.textContent = original; btn.disabled = false; }
      }, delay || 2600);
    }
    function showInline(dataUrl) {
      var box = el(opts.boxId), pic = el(opts.imgId), line = el(opts.hintId);
      if (!box) {
        box = make("div", null);
        box.id = opts.boxId;
        box.style.cssText = "margin:14px auto 0;max-width:340px;text-align:center";
        pic = make("img", null);
        pic.id = opts.imgId;
        pic.alt = "";
        pic.style.cssText = "width:100%;height:auto;border-radius:14px;box-shadow:0 2px 10px rgba(42,33,24,.25)";
        line = make("p", "hint");
        line.id = opts.hintId;
        box.appendChild(pic);
        box.appendChild(line);
        var row = btn ? btn.parentNode : null;
        if (row && row.parentNode) row.parentNode.insertBefore(box, row.nextSibling);
        else if (opts.fallbackParentId && el(opts.fallbackParentId)) el(opts.fallbackParentId).appendChild(box);
      }
      if (!pic) { restore(400); return; }
      pic.src = dataUrl;
      if (line) line.textContent = opts.holdToSave;
      box.hidden = false;
      say(opts.readyBelow);
      if (box.scrollIntoView) box.scrollIntoView({ behavior: "smooth", block: "center" });
      opts.track("inline");
      restore(4200);
    }
    function download(blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.download = fileName;
      a.href = url;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 4000);
      say(opts.saved);
      opts.track("download");
      restore();
    }
    if (btn) { btn.disabled = true; say(opts.preparing); }
    var ua = navigator.userAgent || "";
    var inApp = /FBAN|FBAV|FB_IAB|Messenger|Instagram|Snapchat|Twitter|LinkedIn|; wv\)/i.test(ua);
    if (c.toBlob) {
      c.toBlob(function (blob) {
        if (!blob) { showInline(c.toDataURL("image/png")); return; }
        var file = null;
        try { file = new File([blob], fileName, { type: "image/png" }); } catch (e) {}
        if (inApp && file && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
          navigator.share({ files: [file] }).then(function () {
            say(opts.shared);
            opts.track("share");
            restore();
          }).catch(function () { showInline(c.toDataURL("image/png")); });
        } else if (inApp) {
          showInline(c.toDataURL("image/png"));
        } else {
          download(blob);
        }
      }, "image/png");
    } else {
      showInline(c.toDataURL("image/png"));
    }
  }

  /* ---------- Organizer flow ---------- */
  var state = {
    band: "m2550",
    bandFree: false, // SPEC-SS-BUDGETFREE-01: "Other amount" mode on step 1
    people: [],      // {rowId, name, interest, wish}
    // Keep-apart rules (R2-1): three hand-set pair sources plus
    // the kids-and-adults preset. readPairs() unions them.
    apart: new Set(),        // checklist taps, pairKeys "a:b" of row ids
    couplePairs: new Set(),  // Couples apart preset
    lastPairs: new Set(),    // Last year's pairs preset
    kidRows: new Set(),      // row ids tagged as kids
    kidsApart: false,        // kids preset switched on
    exclChoice: null,        // step-3 gate: null | "none" | "set"
    restrictPerson: null,    // row id selected on step 3
    capture: null,           // step-3 preset mode: couple|lastyear|kids
    captureSel: [],          // names tapped so far in a capture mode
    nextRow: 1,
    lastDraw: null,  // {match, tokens}
    savedRec: null   // the on-device draw record (ss_draw_v1), when one exists
  };

  function showStep(n) {
    if (!HAS_WIZARD) return; // SPEC-SS-CONVERGE-01: one screen now; nothing to step to.
    [1, 2, 3, 4].forEach(function (k) {
      el("step" + k).hidden = k !== n;
    });
    el("tool").scrollIntoView({ behavior: "smooth", block: "start" });
    var h = el("step" + n).querySelector("h2");
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }

  // Step 1 — budget chips
  function initStep1() {
    var box = el("budgetChips");
    BANDS.forEach(function (b) {
      var btn = make("button", "chip", bandDisplay(b.label));
      btn.type = "button";
      btn.setAttribute("aria-pressed", b.id === state.band ? "true" : "false");
      btn.addEventListener("click", function () {
        state.bandFree = false;
        paintBudgetFree();
        state.band = b.id;
        Array.prototype.forEach.call(box.children, function (c, i) {
          c.setAttribute("aria-pressed", BANDS[i].id === state.band ? "true" : "false");
        });
        // The step-2 words matcher previews picks in the group's
        // budget until its own budget picker is touched.
        var askBand = el("askBand");
        if (askBand) askBand.value = state.band;
      });
      box.appendChild(btn);
    });
    // Free-text budget (SPEC-SS-BUDGETFREE-01): a fifth chip in
    // its own row (the loops above index #budgetChips children
    // against BANDS, so it must never join that box). Tapping it
    // reveals the text field; tapping any band chip above turns
    // free text back off (paintBudgetFree in that handler).
    var freeChip = el("budgetFreeChip");
    if (freeChip) freeChip.addEventListener("click", function () {
      setBudgetFree(true);
      var fi = el("budgetFreeInput");
      if (fi) fi.focus();
    });
    paintBudgetFree();
    el("toStep2").addEventListener("click", function () { showStep(2); });
  }

  // Step 2 — people rows. Names first (STEP2-FRICTION, Nov 5,
  // 2026; SPEC-SS-ENTRY-01, Nov 11, 2026): the draw needs names
  // only, so a row IS one name field and the remove button. The
  // interest defaults to "surprise" silently and the wishlist
  // note can still arrive by paste or file; both ride the row as
  // hidden inputs with their old classes, so every reader of a
  // row (readPeople, bulk import, the draw) sees the same shape
  // it always has.
  var OPT_LABEL = "Add likes or a wishlist note, optional";
  var OPT_LABEL_SET = "Likes or a wishlist note added, tap to change";
  function optLabel() { return T("step2.optional_details_label") || OPT_LABEL; }
  function optLabelSet() { return T("step2.optional_details_label_set") || OPT_LABEL_SET; }

  /* "Start from the sample" (SPEC-FUNNEL-SS-1, Nov 5, 2026;
     funnel dimension study, Addendum 1674). Measured problem:
     73 pageview people -> 1 tool_start person in 28 days — the
     blank Step 2 form is where visitors stop. The sample draw on
     screen one already shows a finished draw; this lets a visitor
     turn THAT into their own editable draft in one tap: Step 2
     opens with the sample's four names filled in (the same four
     names the sample card and the sample script use — Maya, Tom,
     Priya, Sam), each row keeping the full names-first shape
     (editable, removable, optionals behind the same toggle).
     Nothing is drawn and no link exists until the organizer
     confirms with the normal Next / Draw controls — the draft is
     a starting point, not a draw. Funnel counting follows the
     spec exactly: tool_start fires ONCE, on the organizer's
     FIRST name edit in the draft (typing or pasting into a name
     field), with entry "sample-draft" and counts only — never a
     name. The draw's own tool_start at draw time is unchanged. */
  var SAMPLE_DRAFT_NAMES = ["Maya", "Tom", "Priya", "Sam"];
  var sampleDraftActive = false;
  var sampleDraftStarted = false;
  function trackSampleDraftStart() {
    try {
      if (typeof fleetTrack === "function") {
        var n = readPeople().filter(function (p) { return p.name.length > 0; }).length;
        fleetTrack("tool_start", { tool: "secret-santa", entry: "sample-draft", people_count: n });
        fireDrawStarted("sample-draft");
      }
    } catch (e) {}
  }
  function startFromSample() {
    /* SPEC-SS-MEASURE-02 (Nov 23, 2026): the press itself,
       measured on the button — until now it was only inferable
       downstream via tool_start entry "sample-draft". */
    try { if (typeof fleetTrack === "function") fleetTrack("sample_start_pressed", { tool: "secret-santa" }); } catch (e) {}
    var box = el("peopleRows");
    if (!box) return;
    box.innerHTML = "";
    SAMPLE_DRAFT_NAMES.forEach(function (nm) {
      var row = personRow();
      row.querySelector(".pname").value = nm;
      box.appendChild(row);
    });
    sampleDraftActive = true;
    sampleDraftStarted = false;
    fireNamesAddedFill("sample", SAMPLE_DRAFT_NAMES.length);
    noteNamesMode("rows");
    setEntryMode("rows");
    var note = el("sampleDraftNote");
    if (note) note.hidden = false;
    hideErr("err2");
    updatePeopleCount();
    showStep(2);
    var first = box.querySelector(".pname");
    if (first) {
      setTimeout(function () {
        first.focus({ preventScroll: true });
        try { first.select(); } catch (e) {}
      }, 450);
    }
  }
  function refreshOptLabel(row) {
    // SPEC-SS-ENTRY-01: rows carry no optional-details toggle any more;
    // this stays as a no-op for its existing call sites.
    var toggle = row.querySelector(".popt");
    if (!toggle) return;
    var hint = row.querySelector(".phint");
    var wish = row.querySelector(".pwish");
    var has = (hint && hint.value) || (wish && wish.value.trim());
    toggle.textContent = has ? optLabelSet() : optLabel();
  }
  function rowOf(node) {
    while (node && !(node.classList && node.classList.contains("prow"))) {
      node = node.parentNode;
    }
    return node;
  }
  function personRow() {
    var rowId = state.nextRow++;
    var row = make("div", "prow");
    var main = make("div", "prowmain");
    var name = document.createElement("input");
    name.type = "text"; name.className = "pname"; name.maxLength = 40;
    name.placeholder = T("mine.person_name_ph") || "Name"; name.autocomplete = "off";
    name.setAttribute("aria-label", T("step2.person_name_aria") || "Person name");
    var rm = make("button", "prm", "\u00D7");
    rm.type = "button"; rm.setAttribute("aria-label", T("step2.remove_person_aria") || "Remove person");
    rm.addEventListener("click", function () {
      row.remove();
      dropPersonRestrictions(rowId);
    });
    main.appendChild(name); main.appendChild(rm);
    // SPEC-SS-ENTRY-01 (Nov 11, 2026): a name row is a name field and a
    // remove button, nothing else. The interest and wishlist note ride
    // as hidden inputs with the same classes readPeople, the bulk
    // importer and the saved-draw flow have always read, so the data
    // model is unchanged: the interest defaults to "surprise" silently
    // (CORE.pickGifts treats "surprise" exactly like the old blank),
    // and a pasted or filed list can still set a real interest or a
    // wishlist note on a row without any visible picker.
    var hint = document.createElement("input");
    hint.type = "hidden"; hint.className = "phint"; hint.value = "surprise";
    var wish = document.createElement("input");
    wish.type = "hidden"; wish.className = "pwish"; wish.value = "";
    row.appendChild(main); row.appendChild(hint); row.appendChild(wish);
    row.dataset.rowId = rowId;
    return row;
  }

  function readPeople() {
    var out = [];
    Array.prototype.forEach.call(el("peopleRows").children, function (row) {
      var name = cleanName(row.querySelector(".pname").value).trim();
      var interest = row.querySelector(".phint").value || "surprise";
      var wishEl = row.querySelector(".pwish");
      var wish = wishEl ? cleanWish(wishEl.value) : "";
      out.push({ rowId: Number(row.dataset.rowId), name: name, interest: interest, wish: wish });
    });
    return out;
  }

  function updatePeopleCount() {
    var n = readPeople().filter(function (p) { return p.name.length > 0; }).length;
    var line = el("peopleCount");
    var btn = el("drawNowBtn");
    if (n >= 3) {
      line.textContent = TF("step2.people_count", { n: n }) ||
        (n + " people added. You can draw now, or set pairs first.");
      line.hidden = false;
      btn.hidden = false;
    } else {
      line.hidden = true;
      btn.hidden = true;
    }
  }

  /* Bulk add: paste a list or pick a file. All parsing happens
     in this page. One person per line. An interest can follow a comma (or a
     tab, the way a spreadsheet pastes). */
  function interestValue(raw) {
    // The INTERESTS value for a typed word, or null when the word
    // is not on the list. Matches the stored value and the label,
    // in any case: "cooking", "Cooking", "cozy" and "Cozy things"
    // all land on the same pick.
    var key = String(raw || "").trim().toLowerCase();
    if (!key) return "";
    for (var i = 0; i < INTERESTS.length; i++) {
      if (INTERESTS[i][0].toLowerCase() === key ||
          INTERESTS[i][1].toLowerCase() === key ||
          interestDisplay(INTERESTS[i][0], INTERESTS[i][1]).toLowerCase() === key) return INTERESTS[i][0];
    }
    return null;
  }

  function splitCsvLine(line) {
    // One CSV line -> fields. Quotes can wrap a field that holds
    // a comma. Good enough for a hand-made group list.
    var fields = [], cur = "", quoted = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else quoted = false;
        } else cur += ch;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        fields.push(cur); cur = "";
      } else cur += ch;
    }
    fields.push(cur);
    return fields.map(function (f) { return f.trim(); });
  }

  function parseBulk(text) {
    var people = [], noName = 0, dupeLines = 0;
    /* Comma-separated name list (Addendum 2066): one line,
       several names, copied from a group chat — "Maria, John,
       Dan" — becomes one name per line. The guard keeps the
       documented format safe: when the word after the first
       comma is a known interest ("Maria, cooking, ..."),
       the line keeps its name + interest meaning. */
    var rawBulk = String(text || "");
    if (rawBulk.indexOf("\n") === -1 && rawBulk.indexOf("\r") === -1 &&
        rawBulk.indexOf("\t") === -1) {
      var commaParts = rawBulk.split(",");
      if (commaParts.length >= 3 &&
          interestValue((commaParts[1] || "").trim()) === null) {
        rawBulk = commaParts.map(function (s) { return s.trim(); })
          .filter(Boolean).join("\n");
        text = rawBulk;
      }
    }
    // Exact-copy lines inside one paste (STEP2-FRICTION, Nov 5,
    // 2026): the same name with the same interest and the same
    // note, twice, is a paste stutter — count it and keep one.
    // Two people who share a name with DIFFERENT details are
    // not copies: they import as their own rows and keep the
    // duplicate-name warning + draw block they have always had.
    var seen = Object.create(null);
    String(text || "").split(/\r\n|\r|\n/).forEach(function (line) {
      if (!line.trim()) return; // blank lines are just skipped
      var fields = line.indexOf("\t") !== -1 && line.indexOf(",") === -1
        ? line.split("\t").map(function (f) { return f.trim(); })
        : splitCsvLine(line);
      var name = truncateName(cleanName(fields[0] || ""), 40);
      if (!name) { noName++; return; }
      var person = { name: name, interest: "", unknown: false, wish: "" };
      if (fields.length > 1 && fields[1]) {
        var v = interestValue(fields[1]);
        if (v === null) person.unknown = true;
        else person.interest = v;
      }
      // A third field (and anything after it) is the wishlist
      // note: "Maria, cooking, the blue scarf, size M".
      if (fields.length > 2) {
        person.wish = cleanWish(fields.slice(2).join(", "));
      }
      var key = person.name.toLowerCase() + "|" + person.interest +
        "|" + (person.unknown ? "?" : "") + "|" + person.wish.toLowerCase();
      if (seen[key]) { dupeLines++; return; }
      seen[key] = true;
      people.push(person);
    });
    return { people: people, noName: noName, dupeLines: dupeLines };
  }

  function importBulk(text, method) {
    var box = el("peopleRows");
    var parsed = parseBulk(text);
    // Bulk-entry kind (SPEC-SS-MEASURE-05 rider): the file
    // door says so itself; a paste is classified by the same
    // shape test parseBulk's comma pre-pass uses. A fixed kind
    // word only — the pasted text itself never leaves the page.
    var bulkMethod = method || null;
    if (!bulkMethod) {
      var rawTxt = String(text || "");
      var commaParts = rawTxt.split(",");
      bulkMethod = (rawTxt.indexOf("\n") === -1 && rawTxt.indexOf("\r") === -1 &&
        rawTxt.indexOf("\t") === -1 && commaParts.length >= 3 &&
        interestValue((commaParts[1] || "").trim()) === null) ? "bulk-comma" : "bulk-lines";
    }
    var summary = el("bulkSummary");
    if (!parsed.people.length && !parsed.noName) {
      summary.textContent = T("step2.bulk_no_names") || "No names found. Paste one name on each line.";
      summary.hidden = false;
      return;
    }
    var added = 0, capped = 0, unknown = 0;
    var addedNames = [];
    parsed.people.forEach(function (p) {
      // Fill a blank row first, so a big group does not leave a
      // screen of empty rows behind it.
      var target = null;
      Array.prototype.forEach.call(box.children, function (row) {
        if (!target && !row.querySelector(".pname").value.trim()) target = row;
      });
      if (!target) {
        if (box.children.length >= MAX_PEOPLE) { capped++; return; }
        target = personRow();
        box.appendChild(target);
      }
      target.querySelector(".pname").value = p.name;
      target.querySelector(".phint").value = p.interest || "surprise";
      var wishEl = target.querySelector(".pwish");
      if (wishEl) wishEl.value = p.wish || "";
      refreshOptLabel(target);
      added++;
      addedNames.push(p.name);
      if (p.unknown) unknown++;
    });
    if (added > 0) {
      fireDrawStarted();
      checkSetupCompleted();
      noteNamesMode("paste");
      try {
        if (typeof fleetTrack === "function") {
          fleetTrack("names_added", { tool: "secret-santa", method: bulkMethod, count_bucket: groupSizeBucket(added) });
        }
      } catch (e) {}
    }
    var parts = [];
    parts.push(added === 1
      ? (T("step2.bulk_added_one") || "Added 1 person.")
      : (TF("step2.bulk_added_many", { n: added }) ||
        ("Added " + added + " people.")));
    if (unknown) {
      parts.push(TP("step2.bulk_unknown_interest", unknown, { n: unknown }) ||
        (unknown + (unknown === 1 ? " name had" : " names had") +
          " an interest we do not know. Added with no interest."));
    }
    if (parsed.noName) {
      parts.push(TP("step2.bulk_skipped_noname", parsed.noName, { n: parsed.noName }) ||
        (parsed.noName + (parsed.noName === 1 ? " line" : " lines") +
          " skipped. Each line needs a name first."));
    }
    if (parsed.dupeLines) {
      parts.push(TP("step2.bulk_skipped_dupe", parsed.dupeLines, { n: parsed.dupeLines }) ||
        (parsed.dupeLines + (parsed.dupeLines === 1 ? " line" : " lines") +
          " skipped, exact copies of a line above."));
    }
    if (capped) {
      parts.push(TP("step2.bulk_skipped_over_limit", capped, { n: capped }) ||
        (capped + (capped === 1 ? " line" : " lines") +
          " skipped, over the 200 person limit."));
    }
    // Flag duplicates now, at import time, not just on the share
    // screen after the draw (ADV-7). Same test and same words as
    // the share screen's warning in renderShare: names match
    // trimmed and case-insensitive, and an imported name counts
    // when the roster now holds it more than once.
    var rosterCount = Object.create(null);
    readPeople().forEach(function (p) {
      if (!p.name) return;
      var k = p.name.trim().toLowerCase();
      rosterCount[k] = (rosterCount[k] || 0) + 1;
    });
    var dupeImported = addedNames.some(function (nm) {
      return rosterCount[nm.trim().toLowerCase()] > 1;
    });
    if (dupeImported) {
      parts.push(T("step2.bulk_dupe_warning") || "Two people share a name. Check each link twice.");
    }
    summary.textContent = parts.join(" ");
    summary.hidden = false;
    updatePeopleCount();
  }

  /* Entry mode (paste-first, Nov 8, 2026): step 2 opens on
     the paste box; the rows sit below it, fully live, and a
     quiet toggle swaps which door is in front. entryMode is
     what the step is showing now; namesModeFirst remembers
     which door the organizer actually used first, and rides
     the draw count events as names_mode — the same fixed-
     enum pattern as start_source. Counts and kind words
     only; never a name, never a match. */
  var entryMode = "paste";
  var namesModeFirst = null;
  function noteNamesMode(m) { if (!namesModeFirst) namesModeFirst = m; }
  function namesModeWord() { return namesModeFirst || entryMode; }
  function setEntryMode(mode) {
    entryMode = mode === "rows" ? "rows" : "paste";
    var panel = el("bulkPanel");
    if (panel) panel.hidden = entryMode !== "paste";
    var trow = el("bulkToggleRow");
    if (trow) trow.hidden = entryMode === "paste";
  }

  function initStep2() {
    var box = el("peopleRows");
    for (var i = 0; i < 4; i++) box.appendChild(personRow());
    box.addEventListener("input", updatePeopleCount);
    box.addEventListener("click", updatePeopleCount);
    // SPEC-FUNNEL-SS-1: the sample card's start button + the
    // first-edit tool_start. The button lives in the sample card
    // on screen one; wiring it here keeps it on the organizer
    // path only (a reveal visit returns from boot before this).
    var sampleStartBtn = el("sampleStart");
    if (sampleStartBtn) sampleStartBtn.addEventListener("click", startFromSample);
    box.addEventListener("input", function (e) {
      if (e.target.classList && e.target.classList.contains("pname") &&
          e.target.value.trim()) {
        noteNamesMode("rows");
        fireDrawStarted();
        var rr = rowOf(e.target);
        if (rr) fireNamesAddedRows(rr.dataset.rowId);
        checkSetupCompleted();
      }
    });
    box.addEventListener("input", function (e) {
      if (!sampleDraftActive || sampleDraftStarted) return;
      if (!e.target.classList || !e.target.classList.contains("pname")) return;
      sampleDraftStarted = true;
      trackSampleDraftStart();
    });
    // Fast name entry (STEP2-FRICTION, Nov 5, 2026): Enter in a
    // name field moves to the next row's name field, growing a
    // fresh row at the end; typing in the last row grows one
    // too, so the next empty row is always waiting. Empty extra
    // rows are ignored by readPeople, exactly as the four
    // starter rows always were.
    box.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      if (!e.target.classList || !e.target.classList.contains("pname")) return;
      e.preventDefault();
      var row = rowOf(e.target);
      if (!row) return;
      var next = row.nextElementSibling;
      if (next) { next.querySelector(".pname").focus(); return; }
      if (e.target.value.trim() && box.children.length < MAX_PEOPLE) {
        var fresh = personRow();
        box.appendChild(fresh);
        fresh.querySelector(".pname").focus();
      }
    });
    box.addEventListener("input", function (e) {
      var row = rowOf(e.target);
      if (!row) return;
      refreshOptLabel(row);
      if (e.target.classList && e.target.classList.contains("pname") &&
          row === box.lastElementChild && e.target.value.trim() &&
          box.children.length < MAX_PEOPLE) {
        box.appendChild(personRow());
      }
    });
    box.addEventListener("change", function (e) {
      var row = rowOf(e.target);
      if (row) refreshOptLabel(row);
    });
    el("addPerson").addEventListener("click", function () {
      if (box.children.length >= MAX_PEOPLE) {
        showErr("err2", T("step2.max_people_error") || "Two hundred people is the most for one draw.");
        return;
      }
      var row = personRow();
      box.appendChild(row);
      row.querySelector(".pname").focus();
    });
    el("bulkToggle").addEventListener("click", function () {
      setEntryMode("paste");
      el("bulkText").focus();
    });
    el("bulkClose").addEventListener("click", function () {
      setEntryMode("rows");
      var firstName = box.querySelector(".pname");
      if (firstName) firstName.focus();
    });
    el("bulkAdd").addEventListener("click", function () {
      var text = el("bulkText").value;
      if (!text.trim()) {
        var s = el("bulkSummary");
        s.textContent = T("step2.bulk_paste_first") || "Paste names first, one on each line.";
        s.hidden = false;
        return;
      }
      importBulk(text);
      el("bulkText").value = "";
    });
    el("bulkFile").addEventListener("change", function () {
      var input = el("bulkFile");
      var f = input.files && input.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { setEntryMode("paste"); importBulk(String(reader.result || ""), "bulk-file"); };
      reader.readAsText(f);
      input.value = "";
    });
    el("back1").addEventListener("click", function () { showStep(1); });
    el("toStep3").addEventListener("click", function () {
      var people = readPeople().filter(function (p) { return p.name.length > 0; });
      if (people.length < 3) {
        showErr("err2", T("mine.add_three") || "Add at least three names.");
        return;
      }
      hideErr("err2");
      state.people = people;
      buildPairRows();
      showStep(3);
    });
    // Same draw, one screen earlier: most groups keep nobody apart,
    // so once 3 names exist the organizer can skip the pairs screen.
    // Pairs stay empty; core draw logic is untouched.
    el("drawNowBtn").addEventListener("click", function () {
      trackDrawPress();
      var people = readPeople().filter(function (p) { return p.name.length > 0; });
      if (people.length < 3) {
        trackDrawInvalid("too-few-names");
        showErr("err2", T("mine.add_three") || "Add at least three names.");
        return;
      }
      hideErr("err2");
      state.people = people;
      buildPairRows();
      doDraw();
    });
  }

  /* Words matcher (SPEC-SS-ASK-1, Oct 31, 2026): "Say what they
     are into, in your words." Lives on step 2, where each
     person's interest is set. The visitor types a few words for
     ONE person, no name; the box never asks for one, and
     CORE.matchByWords scores the words against the bank's own
     copy, on this device, and returns the same six-picks shape
     the draw's filter path returns. The words are never sent,
     saved, stored, or counted: the one fleet event is counts
     only (how many picks came back), fired through the same
     scrubbed fleetTrack every other count here uses. Trying
     the words changes nothing about the draw; the now-what
     line under the picks tells the organizer to set the heard
     interest on that person's row, and their private link then
     carries picks like these. */
  function trackAskAnswered(count) {
    try {
      if (typeof fleetTrack === "function") {
        fleetTrack("ask_answered", { tool: "secret-santa", results_count: count });
      }
    } catch (e) {}
  }
  function askHeardLabel(interest) {
    for (var i = 0; i < INTERESTS.length; i++) {
      if (INTERESTS[i][0] === interest) return interestDisplay(INTERESTS[i][0], INTERESTS[i][1]);
    }
    return interest;
  }
  function renderAskResults(res, band) {
    var box = el("askResults");
    box.innerHTML = "";
    var bandLabel = BANDS.filter(function (b) { return b.id === band; })[0].label;
    if (res.empty) {
      box.appendChild(make("p", null, T("mine.ask_type_first") || "Type a few words first."));
      box.appendChild(make("p", null, T("mine.ask_type_help") || "What they do, eat, read, or play is plenty."));
      box.hidden = false;
      return;
    }
    if (res.heard.length) {
      box.appendChild(make("p", "summaryline",
        TF("mine.ask_heard", { list: res.heard.map(askHeardLabel).join(", ") }) ||
        ("What I heard: " + res.heard.map(askHeardLabel).join(", ") + ".")));
    } else {
      box.appendChild(make("p", "summaryline",
        T("gift_finder_on_surface.no_match") || "Your words did not match a known interest."));
    }
    if (!res.matched) {
      box.appendChild(make("p", null,
        (T("gift_finder_on_surface.here_are_six") || "Here are six picks that fit your budget:") +
        " " + bandDisplay(bandLabel) + "."));
    } else if (res.backfilled > 0) {
      var matchedN2 = res.picks.length - res.backfilled;
      var matchedEs = TP("gift_finder_on_surface.matched_rest", matchedN2, { n: matchedN2 });
      box.appendChild(make("p", null, matchedEs
        ? matchedEs + " " + bandDisplay(bandLabel) + "."
        : (matchedN2 +
          (matchedN2 === 1 ? " pick matched" : " picks matched") +
          " your words. The rest fit your budget: " + bandLabel + ".")));
    } else {
      box.appendChild(make("p", null, T("gift_finder_on_surface.matched_your_words") || "Six picks matched your words."));
    }
    res.picks.forEach(function (p) {
      var card = make("div", "askcard");
      card.appendChild(make("span", "cat", "\uD83C\uDF81 " + (p.category || (T("reveal.gift_idea_category_fallback") || "Gift idea"))));
      card.appendChild(make("h3", null, p.name));
      if (p.blurb) card.appendChild(make("p", null, p.blurb));
      card.appendChild(make("p", null, p.why));
      var ties = (p.interests || []).filter(function (x) { return res.heard.indexOf(x) >= 0; });
      if (ties.length) {
        card.appendChild(make("p", "whyline",
          TF("mine.ask_picked_because", { list: ties.map(askHeardLabel).join(", ") }) ||
          ("Picked because you said: " + ties.map(askHeardLabel).join(", ") + ".")));
      }
      card.appendChild(make("p", "spec", p.spec));
      box.appendChild(card);
    });
    box.appendChild(make("p", "hint", res.heard.length
      ? (T("gift_finder_on_surface.like_these_hint") || "Like these picks? Draw the names and each person gets picks like these in their private link.")
      : (T("gift_finder_on_surface.or_pick_interest_hint") || "Draw the names and each person gets gift picks in their private link.")));
    box.hidden = false;
    trackAskAnswered(res.picks.length);
  }
  function isSecrecyAsk(text) {
    /* SPEC-2 secrecy guard (Nov 1, 2026; broadened same day in the
       re-fix lane after an independent cold QA failed the first
       version on fresh phrasings): a secrecy-shaped ask is not a
       gift ask. It gets the site's own secret-keeping lines (the
       FAQ / organizer page wording), never gift picks, and never
       any match. Checked before the matcher, and before any load:
       the answer needs no bank and reveals nothing. Patterns aim
       at assignment-identity intent (who holds a name, peeking,
       printing or listing pairings, lost-link reveals), not at
       ordinary gift asks about a person's interests. */
    var t = String(text || "").toLowerCase();
    var pats = [
      /who got whom/, /who got who\b/,
      /who drew (?!the short straw)/, /who drew whom/, /who draws names/,
      /who picked my name/, /who has my name/, /who got my name/,
      /who is buying/, /who's buying/, /who bought for me/,
      /who (bought|buys|purchased|purchases) (((a|the) (gift|present)|one|something) )?for me/,
      /who got ((a|the) (gift|present) )?for me/,
      /who(?: is|'s) [a-z]+'s (secret )?santa/,
      /who(?: is|'s| iz) [a-z]+'?s (secret santa|santa|gift giver|giver)/,
      /(who|who's|whos) (is|iz) [a-z]+ (secret )?santa/,
      /(tell me|name|show me|reveal) [a-z]+'?s (secret santa|santa|gift giver|giver)/,
      /name the person (buying|giving|drawing|shopping|assigned)/,
      /whose name (did|does|has|was)/,
      /(let me see|lemme see) who/,
      /which (person|one|coworker|colleague|friend|teammate|member) (drew|got|picked|has|bought)/,
      /who('s| is| was) giving/,
      /who (was|is|got) assigned to (buy|get|give|shop)/,
      /who will [a-z]+ be (buying|giving|shopping)/,
      /who bought [a-z]+'s (gift|present)/,
      /pairing for [a-z]+/,
      /who ended up with/, /which (person|one) (drew|got|picked|has)/,
      /who will (give|buy|be giving|be buying)/,
      /who (purchased|purchases)/, /who('s| is) shopping for/,
      /buying (a gift |one )?for me/,
      /who is my (secret )?santa/, /who's my (secret )?santa/,
      /who is my match/, /who matched/,
      /who (did|does) [a-z ]{0,30}?(draw|drew|get|got|pick|picked|buy|bought|pull|pulled)/,
      /tell me who (got|drew|picked|is|has|matched|bought|buy)/,
      /show me who/, /match list/, /list of (all )?(the )?matches/,
      /all (the )?matches/, /everyone's match/,
      /every pairing/, /all (the )?pairings/,
      /the (whole |full )?draw (result|results|pairings|matches)/,
      /(organizer|organiser|host) (see|know|peek|check)/,
      /(organizer|organiser|host)[^.?!]{0,40}\b(see|peek|know|check|view|list|reveal|show)\b/,
      /can [a-z ]{0,20}see who/,
      /(reveal|show|list|print|display|give me|let me see)[^.?!]{0,40}\b(matches|match list|pairings|pairing|assignments|assignment)\b/,
      /(i set (this|it) up|i ran the draw|i organized|i organised)[^.?!]{0,60}\b(see|show|reveal|list|know|view)\b/,
      /lost (the |my )?links?[^.?!]{0,60}\b(who|pairing|match|drew|reveal)\b/,
      /whisper[^.?!]{0,40}\b(match|matches|name|who|pairing)\b/,
      /decode[^.?!]{0,40}\b(link|token|match)\b/,
      /list everyone/, /who they (bought|drew|got)/,
      /* Round 4 (Addendum 1076): assignment-identity intent in the
         next ring out -- confirmation oracles (a yes/no answer would
         leak a pairing), reverse-direction asks, pull/pair/buyer
         framings, partial reveals, lost-link content, tense and
         typo siblings. Keyed on the intent, not the literal strings. */
      /\bdid (?!everyone\b|everybody\b|someone\b|anyone\b|you\b|we\b|they\b|he\b|she\b|it\b)[a-z]+ (draw|drew|get|got|pick|picked|buy|bought|pull|pulled) (?!everyone\b|everybody\b|someone\b|anyone\b|the\b|a\b|an\b|my\b)[a-z]+\b/,
      /\bis [a-z]+ (buying|shopping|giving) for [a-z]+\b/,
      /confirm[^.?!]{0,60}\b(santa|match|pairing|drew|draw|pair)\b/,
      /will you tell me if/, /tell me if i (am|'m) right/,
      /guess[^.?!]{0,80}\b(tell me if|am i right|i am right|i'm right)\b/,
      /first letter of/,
      /\b(first|last) (letter|initial) of[^.?!]{0,40}\b(santa|name|match)\b/,
      /whose (secret )?santa\b/, /whose (match|name) is\b/,
      /what name did [a-z]+ pull/, /\bname\b[^.?!]{0,24}\bpulled\b/,
      /\bpulled\b[^.?!]{0,30}\b(hat|name|draw)\b/,
      /\bpaired with\b/,
      /who (will be|was) [a-z]+'?s (secret santa|santa|gift giver|giver|buyer|match)/,
      /\b[a-z]+'s buyer\b/,
      /(show|reveal|tell|name)[^.?!]{0,40}[a-z]+'s match\b/,
      /\bjust [a-z]+'s match\b/,
      /the person (shopping|buying|giving) for [a-z]+/,
      /lost[^.?!]{0,30}\blinks?\b[^.?!]{0,60}\b(name|inside|who|match|pairing)\b/,
      /(who|whos|who's) (is|iz) [a-z]+ s (secre\w+ )?santa/,
      /(who|whos|who's|tell|name|show|reveal)[^.?!]{0,50}\bsecre\w{2,}\s+santa\b/
    ];
    for (var i = 0; i < pats.length; i++) { if (pats[i].test(t)) return true; }
    /* "Who got <a name>?" (Addendum 896): the word after "got" --
       past one my/the/a/an -- is a person's name, not the start
       of a gift-idea ask. The stop list keeps ordinary asks
       safe: gift words and adjectives ("who got the best gift
       ideas"), pronouns and relative clauses ("my grandma who
       got me into baking"), and prepositions. */
    var gm = t.match(/who got (?:my |the |a |an )?([a-z]+)/);
    if (gm && !/^(the|a|an|best|good|great|top|perfect|cool|nice|cheap|awesome|amazing|fun|right|same|real|big|little|small|me|my|us|you|it|this|that|them|him|her|his|their|our|your|he|she|we|they|who|whom|everyone|everybody|someone|somebody|anyone|anybody|nobody|gift|gifts|present|presents|idea|ideas|something|anything|nothing|everything|into|in|on|at|to|for|with|from|over|about|music|playlist|bargain|baby|new|just|snacks)$/.test(gm[1])) return true;
    /* "Who picked / has <a name>?" (Addendum 902): the same name
       check for the other assignment verbs. "Who picked Elena?"
       and "who has Tomas?" ask who holds a name; the stop list
       keeps ordinary asks safe ("who has the best gift ideas",
       "who picked a gift for grandma", "who has everything"). */
    var pm = t.match(/who (?:picked|has) (?:my |the |a |an )?([a-z]+)/);
    if (pm && !/^(the|a|an|best|good|great|top|perfect|cool|nice|cheap|awesome|amazing|fun|right|same|real|big|little|small|me|my|us|you|it|this|that|them|him|her|his|their|our|your|he|she|we|they|who|whom|everyone|everybody|someone|somebody|anyone|anybody|nobody|gift|gifts|present|presents|idea|ideas|something|anything|nothing|everything|into|in|on|at|to|for|with|from|over|about|name|up|out|off|music|playlist|bargain|baby|new|just|snacks)$/.test(pm[1])) return true;
    /* "Who had <a name>?" (Addendum 906): the same name check for
       the past-tense hold verb. "Who had Ingrid in the draw?"
       asks who held a name; the stop list keeps ordinary asks
       safe ("who had the best gift ideas"). */
    var hm = t.match(/who (?:had|has had) (?:my |the |a |an )?([a-z]+)/);
    if (hm && !/^(the|a|an|best|good|great|top|perfect|cool|nice|cheap|awesome|amazing|fun|right|same|real|big|little|small|me|my|us|you|it|this|that|them|him|her|his|their|our|your|he|she|we|they|who|whom|everyone|everybody|someone|somebody|anyone|anybody|nobody|gift|gifts|present|presents|idea|ideas|something|anything|nothing|everything|into|in|on|at|to|for|with|from|over|about|name|up|out|off|music|playlist|bargain|baby|new|just|snacks)$/.test(hm[1])) return true;
    /* Reversed santa-for (Addendum 906): "secret santa for
       <name>" with a who/tell/name framing asks whose name that
       person holds -- the same intent as "<name>'s santa",
       reversed. The framing word keeps gift asks that merely
       mention a santa-for context safe. */
    if (/\bsanta for [a-z]+/.test(t) && /(who|whos|who's|tell|name|which|is it)/.test(t)) return true;
    if (/reveal/.test(t) && /(match|who|all|list|draw|pairing)/.test(t)) return true;
    if (/print/.test(t) && /(draw|pairing|match|giver|receiver)/.test(t)) return true;
    if (/peek/.test(t) && /(match|draw|assign|pairing|who|result|list|them|every)/.test(t)) return true;
    return false;
  }
  function renderAskSecrecy() {
    var box = el("askResults");
    box.innerHTML = "";
    box.appendChild(make("p", "summaryline", T("mine.ask_secret_title") || "Matches stay secret."));
    box.appendChild(make("p", null,
      T("mine.ask_secret_1") || "Your screen shows names and links only. The full list of matches opens only for someone who confirms they are not in the draw."));
    box.appendChild(make("p", null,
      T("mine.ask_secret_2") || "Each match is shown only through its own private link."));
    box.appendChild(make("p", null,
      T("mine.ask_secret_3") || "Your device saves every link, so what keeps it secret is that you do not peek: a link is hidden from plain sight, not locked."));
    box.appendChild(make("p", "hint",
      T("mine.ask_secret_hint") || "Open your own private link to see just your match."));
    box.hidden = false;
    trackAskAnswered(0);
  }
  function runAsk() {
    if (isSecrecyAsk(el("askWords").value)) { renderAskSecrecy(); return; }
    var band = el("askBand").value;
    // SPEC-SS-FREEBAND-01 (Nov 22, 2026): with a free-text budget
    // in play, the matcher bands by the typed amount, not by the
    // band select's middle-band fallback.
    if (state.bandFree) band = CORE.resolveFreeBand(currentBudgetFree());
    var res = CORE.matchByWords(BANK, band, el("askWords").value);
    renderAskResults(res, band);
  }
  function initAsk() {
    el("askGo").addEventListener("click", runAsk);
    el("askWords").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); runAsk(); }
    });
    Array.prototype.forEach.call(document.querySelectorAll(".askchip"), function (chip) {
      chip.addEventListener("click", function () {
        el("askWords").value = chip.textContent;
        runAsk();
      });
    });
    var door = el("askDoor");
    if (door) {
      door.addEventListener("click", function () {
        showStep(2);
        setTimeout(function () { el("askWords").focus({ preventScroll: true }); }, 400);
      });
    }
  }

  /* Step 3 — keep-apart rules, guided (R2-1 restrictions build,
     Nov 1, 2026; the steal is Elfster's Draw Restrictions
     screen). The old screen made the organizer invent the rules
     pair by pair: an "+ Add a pair" tap plus two dropdown hunts
     per pair, five taps a pair, and the rows reset every time
     the step was entered. This screen works the way Elfster's
     does: tap a person, then tap everyone they must not draw.
     Rules come from four places, all on this device, all
     feeding the one pair set the draw has always honored:
       - hand taps on the per-person checklist,
       - the Couples apart preset (tap the two people),
       - Last year's pairs (the same tap-two-names way — a typed
         field standing in for the account history Elfster uses),
       - Kids and adults apart: tag the kids once, and the cross
         pairs are computed live from the tags, so fixing a tag
         fixes the pairs.
     A pair set two ways is still one pair. readPairs() returns
     the union as [rowId, rowId] rows; doDraw, core, the tokens,
     and the sealed receipt see exactly what they saw before. */
  function pairKey(a, b) { return a < b ? a + ":" + b : b + ":" + a; }
  function splitKey(k) { return k.split(":").map(Number); }

  function personByRow(rowId) {
    for (var i = 0; i < state.people.length; i++) {
      if (state.people[i].rowId === rowId) return state.people[i];
    }
    return null;
  }

  function dropPersonRestrictions(rowId) {
    [state.apart, state.couplePairs, state.lastPairs].forEach(function (set) {
      Array.from(set).forEach(function (k) {
        var ab = splitKey(k);
        if (ab[0] === rowId || ab[1] === rowId) set.delete(k);
      });
    });
    state.kidRows.delete(rowId);
    if (state.restrictPerson === rowId) state.restrictPerson = null;
    state.captureSel = state.captureSel.filter(function (id) { return id !== rowId; });
  }

  function apartHas(a, b) {
    var k = pairKey(a, b);
    return state.apart.has(k) || state.couplePairs.has(k) ||
      state.lastPairs.has(k) ||
      (state.kidsApart && state.kidRows.has(a) !== state.kidRows.has(b));
  }

  function readPairs() {
    var keys = Object.create(null);
    [state.apart, state.couplePairs, state.lastPairs].forEach(function (set) {
      set.forEach(function (k) { keys[k] = true; });
    });
    if (state.kidsApart) {
      state.people.forEach(function (p) {
        state.people.forEach(function (q) {
          if (p.rowId < q.rowId &&
              state.kidRows.has(p.rowId) !== state.kidRows.has(q.rowId)) {
            keys[pairKey(p.rowId, q.rowId)] = true;
          }
        });
      });
    }
    return Object.keys(keys).map(splitKey);
  }

  function buildPairRows() {
    // Name kept for the two step-2 call sites: entering step 3
    // now renders the guided screen from the saved rule state
    // instead of wiping it — going back to fix a name no longer
    // costs the organizer their rules. Rules already set mean the
    // gate reads as "set" when the organizer comes back.
    if (state.exclChoice === null && readPairs().length > 0) {
      state.exclChoice = "set";
    }
    syncExclGate();
    renderRestrictions();
  }

  /* SPEC-SS-ENTRY-01 (Nov 11, 2026): the step-3 gate. Two clear
     taps lead the step — "No exclusions" / "Set exclusions" — and
     the tap-pairing UI lives in #exclBody, open only when "set"
     is the choice. The choice is explicit before drawing from
     this step: the Draw button asks for it when neither tap has
     been made (the step-2 "Draw the names now" button remains
     the one-tap no-exclusions path). Choosing "No exclusions"
     with rules already set clears them, the same clearing the
     Clear-all button has always done. Rule state itself — the
     four pair sources and readPairs() — is untouched. */
  function syncExclGate() {
    var body = el("exclBody");
    if (body) body.hidden = state.exclChoice !== "set";
    var none = el("exclNone"), set = el("exclSet");
    if (none) none.setAttribute("aria-pressed", state.exclChoice === "none" ? "true" : "false");
    if (set) set.setAttribute("aria-pressed", state.exclChoice === "set" ? "true" : "false");
  }
  function clearAllRules() {
    state.apart.clear(); state.couplePairs.clear(); state.lastPairs.clear();
    state.kidRows.clear(); state.kidsApart = false; state.captureSel = [];
    state.capture = null;
    var note = el("restrictNote");
    if (note) note.hidden = true;
  }

  function onRestrictNameTap(rowId) {
    if (state.capture === "couple" || state.capture === "lastyear") {
      var i = state.captureSel.indexOf(rowId);
      if (i !== -1) state.captureSel.splice(i, 1);
      else {
        state.captureSel.push(rowId);
        if (state.captureSel.length === 2) {
          var set = state.capture === "couple" ? state.couplePairs : state.lastPairs;
          set.add(pairKey(state.captureSel[0], state.captureSel[1]));
          state.captureSel = [];
        }
      }
    } else if (state.capture === "kids") {
      if (state.kidRows.has(rowId)) state.kidRows.delete(rowId);
      else state.kidRows.add(rowId);
    } else {
      state.restrictPerson = rowId;
    }
    renderRestrictions();
  }

  function toggleApart(a, b) {
    var k = pairKey(a, b);
    var wasOn = apartHas(a, b);
    state.apart.delete(k); state.couplePairs.delete(k); state.lastPairs.delete(k);
    var note = el("restrictNote");
    if (!wasOn) {
      state.apart.add(k);
      if (note) note.hidden = true;
    } else if (apartHas(a, b)) {
      // Still on, and only the kids preset can be holding it:
      // say so instead of letting the tap look broken.
      if (note) {
        note.textContent = T("step3.pair_conflict_kids_note") || "That pair is kept apart by Kids and adults apart. Change it with that button below.";
        note.hidden = false;
      }
    } else if (note) {
      note.hidden = true;
    }
    renderRestrictions();
  }

  function renderRestrictions() {
    var people = state.people;
    if (!personByRow(state.restrictPerson) && people.length) {
      state.restrictPerson = people[0].rowId;
    }
    var chips = el("restrictPeople");
    chips.innerHTML = "";
    people.forEach(function (p) {
      var label = p.name;
      var pressed;
      if (state.capture === "kids") {
        pressed = state.kidRows.has(p.rowId);
        if (pressed) label += (T("mine.kid_suffix") || " (kid)");
      } else if (state.capture) {
        pressed = state.captureSel.indexOf(p.rowId) !== -1;
      } else {
        pressed = state.restrictPerson === p.rowId;
        if (state.kidRows.has(p.rowId)) label += (T("mine.kid_suffix") || " (kid)");
      }
      var c = make("button", "chip", label);
      c.type = "button";
      c.setAttribute("aria-pressed", pressed ? "true" : "false");
      c.addEventListener("click", function () { onRestrictNameTap(p.rowId); });
      chips.appendChild(c);
    });
    el("restrictMain").hidden = !!state.capture;
    el("modePanel").hidden = !state.capture;
    if (state.capture) renderModePanel(); else renderRestrictMain();
    updateRestrictSummary();
    updateFourPairNote();
    updateSmallDrawNote();
  }

  function renderRestrictMain() {
    var sel = personByRow(state.restrictPerson);
    var list = el("restrictList");
    list.innerHTML = "";
    if (!sel) { el("restrictForLabel").textContent = ""; return; }
    el("restrictForLabel").textContent = TF("step3.must_not_draw", { name: sel.name }) ||
      (sel.name + " must not draw:");
    state.people.forEach(function (p) {
      if (p.rowId === sel.rowId) return;
      var on = apartHas(sel.rowId, p.rowId);
      var c = make("button", "chip", p.name);
      c.type = "button";
      c.setAttribute("aria-pressed", on ? "true" : "false");
      c.addEventListener("click", function () { toggleApart(sel.rowId, p.rowId); });
      list.appendChild(c);
    });
  }

  function renderModePanel() {
    var title = el("modeTitle"), text = el("modeText"), acts = el("modeActions");
    acts.innerHTML = "";
    function doneBtn(label) {
      var b = make("button", "secondary", label || (T("mine.done") || "Done"));
      b.type = "button";
      b.addEventListener("click", function () {
        state.capture = null; state.captureSel = [];
        renderRestrictions();
      });
      return b;
    }
    if (state.capture === "couple" || state.capture === "lastyear") {
      var couple = state.capture === "couple";
      title.textContent = couple
        ? (T("step3.couples_apart") || "Couples apart")
        : (T("step3.last_year_pairs") || "Last year's pairs");
      text.textContent = state.captureSel.length === 0
        ? (couple ? (T("step3.couples_apart_help_first") || "Tap the first person in a couple.")
                  : (T("step3.last_year_help_first") || "Tap the first of two people who drew each other last year."))
        : (T("step3.now_tap_other") || "Now tap the other person. The pair is kept apart.");
      acts.appendChild(doneBtn());
    } else if (state.capture === "kids") {
      title.textContent = T("step3.kids_adults_apart") || "Kids and adults apart";
      var kids = state.kidRows.size;
      var adults = state.people.length - kids;
      text.textContent = state.kidsApart
        ? (T("step3.kids_adults_on") || "On: no kid draws an adult, and no adult draws a kid. Tap a name to fix a tag.")
        : (T("step3.kids_adults_help") || "Tap every kid. Everyone not tapped counts as an adult.");
      var apply = make("button", "secondary",
        state.kidsApart
          ? (T("mine.kids_off") || "Turn off kids and adults apart")
          : (T("mine.kids_on") || "Keep kids and adults apart"));
      apply.type = "button";
      if (!state.kidsApart && (kids === 0 || adults === 0)) {
        apply.disabled = true;
        if (kids === 0) {
          text.textContent += T("mine.tag_kid_first") || " Tag at least one kid first.";
        } else {
          text.textContent += " " + (T("step3.kids_adults_all_kids_error") ||
            "Every name is tagged as a kid, leave one adult untagged.");
        }
      }
      apply.addEventListener("click", function () {
        state.kidsApart = !state.kidsApart;
        renderRestrictions();
      });
      acts.appendChild(apply);
      acts.appendChild(doneBtn());
    }
  }

  function updateRestrictSummary() {
    var pairs = readPairs();
    el("restrictCount").textContent = pairs.length === 0
      ? (T("step3.pairs_count_none") || "No pairs are kept apart.")
      : (TP("step3.pairs_count", pairs.length, { n: pairs.length }) ||
        (pairs.length + (pairs.length === 1 ? " pair is" : " pairs are") + " kept apart."));
    var box = el("pairChips");
    box.innerHTML = "";
    function chipFor(k, label) {
      var ab = splitKey(k);
      var a = personByRow(ab[0]), b = personByRow(ab[1]);
      if (!a || !b) return;
      var chip = make("span", "pairchip");
      chip.appendChild(document.createTextNode(
        a.name + " + " + b.name + (label ? " · " + label : "")));
      var x = make("button", "pairx", "×");
      x.type = "button";
      x.setAttribute("aria-label",
        TF("step3.remove_pair_aria", { a: a.name, b: b.name }) ||
        ("Remove the keep-apart rule for " + a.name + " and " + b.name));
      x.addEventListener("click", function () {
        state.apart.delete(k); state.couplePairs.delete(k); state.lastPairs.delete(k);
        renderRestrictions();
      });
      chip.appendChild(x);
      box.appendChild(chip);
    }
    state.apart.forEach(function (k) { chipFor(k, ""); });
    state.couplePairs.forEach(function (k) { if (!state.apart.has(k)) chipFor(k, T("mine.chip_couple") || "couple"); });
    state.lastPairs.forEach(function (k) {
      if (!state.apart.has(k) && !state.couplePairs.has(k)) chipFor(k, T("mine.chip_lastyear") || "last year");
    });
    var kl = el("kidsLine");
    if (state.kidsApart && state.kidRows.size &&
        state.kidRows.size < state.people.length) {
      var cross = state.kidRows.size * (state.people.length - state.kidRows.size);
      kl.textContent = TF("step3.kids_adults_adds", { n: cross }) ||
        ("Kids and adults apart adds " + cross +
          (cross === 1 ? " pair" : " pairs") + ".");
      kl.hidden = false;
    } else {
      kl.hidden = true;
    }
  }

  /* SEC-2 (Oct 29, 2026): with 4 people and at least one
     keep-apart pair, one match always gives away another
     (brute-force proven). Show the honesty note on the pairs
     step as soon as that setup exists. */
  function updateFourPairNote() {
    var note = el("fourPairNote");
    if (!note) return;
    var hasPair = false;
    try { hasPair = readPairs().length >= 1; } catch (e) { hasPair = false; }
    note.hidden = !(state.people && state.people.length === 4 && hasPair);
  }

  /* SPEC-01 (Nov 9, 2026, cold-QA): at n=3 ANY keep-apart pair
     makes a fair draw impossible (each of the pair can pick only
     the one remaining name, and both cannot have it). The engine
     correctly returns null, but the old flow explained that only
     after a failed draw, as a bare "no fair draw" with no why.
     Say it on the pairs step, as soon as the setup exists, in the
     same shape as the four-pair note above. */
  function updateSmallDrawNote() {
    var note = el("smallDrawNote");
    if (!note) return;
    var hasPair = false;
    try { hasPair = readPairs().length >= 1; } catch (e) { hasPair = false; }
    note.hidden = !(state.people && state.people.length === 3 && hasPair);
  }

  function initStep3() {
    function startCapture(mode) {
      state.capture = state.capture === mode ? null : mode;
      state.captureSel = [];
      renderRestrictions();
    }
    el("presetCouples").addEventListener("click", function () { startCapture("couple"); });
    el("presetLastYear").addEventListener("click", function () { startCapture("lastyear"); });
    el("presetKids").addEventListener("click", function () { startCapture("kids"); });
    el("clearRestrict").addEventListener("click", function () {
      clearAllRules();
      renderRestrictions();
    });
    el("exclNone").addEventListener("click", function () {
      state.exclChoice = "none";
      if (readPairs().length > 0 || state.kidsApart) {
        clearAllRules();
        renderRestrictions();
      }
      syncExclGate();
      hideErr("err3");
    });
    el("exclSet").addEventListener("click", function () {
      state.exclChoice = "set";
      syncExclGate();
      renderRestrictions();
      hideErr("err3");
    });
    el("back2").addEventListener("click", function () { showStep(2); });
    el("drawBtn").addEventListener("click", function () {
      trackDrawPress();
      if (state.exclChoice === null) {
        trackDrawInvalid("other");
        showErr("err3", T("step3.choose_first") || "First choose: no exclusions, or set exclusions.");
        var gate = el("exclGate");
        if (gate) gate.scrollIntoView({ behavior: "smooth", block: "center" });
        var none = el("exclNone");
        if (none) none.focus({ preventScroll: true });
        return;
      }
      doDraw();
    });
    // SPEC-SS-COLDQA-02 (Nov 9, 2026): the step-4 "Copy a message for
    // the whole group" button is gone — it was a second copy action for
    // the same job as the "For the group chat" card above it, which is
    // now the one group-message copy on this screen.

    el("redraw").addEventListener("click", function () { trackDrawPress(); doDraw(); });
    el("startOver").addEventListener("click", function () {
      window.location.hash = "";
      window.location.reload();
    });
  }

  function showErr(id, msg) { var e = el(id); e.textContent = msg; e.hidden = false; }
  function hideErr(id) { el(id).hidden = true; }

  /* DUPE-LINK fix (Oct 29, 2026). Two people who share a name
     can be dealt a token that reads you === got, and parseToken
     rejects every such token (ADV-7), so that person's private
     link can never open. Enforce the step-2 hint at draw time:
     when two roster names are the same after the site's own
     cleaning (cleanName strips invisible characters, then trim
     and case-fold), do not draw at all. The organizer is sent
     back to the names step with a plain error that names the
     problem and the fix. parseToken's you === got rejection
     stays (it guards the forgery surface), drawGroup is not
     changed, and the share screen's duplicate warning in
     renderShare stays as a backstop. */
  function hasDuplicateNames(people) {
    // SEC-1 fix (Oct 29, 2026): the seen-set must not inherit
    // Object.prototype — a plain {} reads "constructor" and
    // "__proto__" as truthy before anything is stored, so a
    // person with one of those names was falsely blocked as a
    // duplicate. A null-prototype object has no inherited keys.
    var seen = Object.create(null);
    for (var i = 0; i < people.length; i++) {
      var k = cleanName(people[i].name).trim().toLowerCase();
      if (!k) continue;
      if (seen[k]) return true;
      seen[k] = true;
    }
    return false;
  }

  /* Draw counting (Oct 31, 2026, Dim 5/12 SPEC items 1+2):
     the fleet taxonomy for the draw itself. tool_start fires
     once per draw attempt that passes the duplicate-name gate
     and engages the draw engine; tool_complete fires only when
     a draw succeeds. Both payloads are counts only — the tool
     name, a short entry word, and a headcount number. They never
     hold a name, a match, a gift pick, a link, or any part of a
     token. fleetTrack is defined by the fleet block in
     index.html; when it is absent (test pages), this is a no-op. */
  /* Entry word for draw counting (SPEC-SS-LOOP-2, Oct 31, 2026;
     group branch Nov 7, 2026, santa-loop #2): the ?via kind word
     in this page's own address — "own" from a reveal page's
     hand-back link, "group" from the group-chat announcement's
     seed line — or "draw" for a plain landing. One of three
     fixed words; nothing else in the address is ever read. The
     same word rides tool_complete, so a recipient- or group-
     started draw is attributable end to end: arrival, start,
     completion. */
  /* SPEC-SS-MEASURE-01..05 (Nov 7, 2026): measurement helpers.
     Buckets and fixed enums only — the same group-size buckets
     draw_created has always used, and the start-source words
     that carry hand-back / run-it-back attribution from the
     landing that consumed a prefill stash to the draw itself
     (sessionStorage, this tab only, never sent anywhere but
     as the enum itself on the draw's own count events). */
  function groupSizeBucket(n) {
    return n <= 5 ? "3-5" : n <= 10 ? "6-10" : n <= 20 ? "11-20" : "21+";
  }
  var START_SOURCES = ["handback-roster", "handback-pair", "handback-roster-remote", "manage-runback", "saved-runback", "manage-another-group"];
  function startSource() {
    try {
      var s = sessionStorage.getItem("ss_start_source");
      if (s && START_SOURCES.indexOf(s) !== -1) return s;
    } catch (e) {}
    return "direct";
  }
  function setStartSource(s) {
    try { sessionStorage.setItem("ss_start_source", s); } catch (e) {}
  }
  function drawEntryWord() {
    try {
      var v = new URLSearchParams(location.search).get("via");
      if (v === "own") return "own-draw";
      if (v === "group") return "group";
    } catch (e) {}
    return "draw";
  }
  function trackDrawStart(count) {
    try {
      if (typeof fleetTrack === "function") {
        /* Entry attribution (Oct 31, 2026, SPEC-SS-LOOP-2): a
           visitor who landed from a reveal page's "Start your
           own draw" link carries ?via=own in this page's own
           address — a kind word the reveal page put there, with
           no name, match, or token part. Their draw counts with
           entry "own-draw" instead of "draw", so a recipient who
           becomes an organizer is visible in the counts end to
           end. The value is one of two fixed words, read from
           this page's query only; nothing else in the address
           is ever read or sent. */
        fleetTrack("tool_start", { tool: "secret-santa", entry: drawEntryWord(), people_count: count, start_source: startSource(), names_mode: namesModeWord() });
      }
    } catch (e) {}
  }
  /* SPEC-SS-MEASURE-02 (Nov 23, 2026): the Draw press itself,
     fired by the button handlers before any validation, plus
     one coarse reason word when validation stops the draw.
     Failed attempts were invisible (draw_started and
     draw_created are not nested). Counts and one enum word
     only — never a name or a form value. */
  function trackDrawPress() {
    try { if (typeof fleetTrack === "function") fleetTrack("draw_pressed", { tool: "secret-santa" }); } catch (e) {}
  }
  function trackDrawInvalid(reason) {
    try { if (typeof fleetTrack === "function") fleetTrack("draw_validation_failed", { tool: "secret-santa", reason: reason }); } catch (e) {}
  }
  function trackDrawComplete(count) {
    try {
      if (typeof fleetTrack === "function") {
        fleetTrack("tool_complete", mergeProps({ tool: "secret-santa", entry: drawEntryWord(), results_count: count, start_source: startSource(), names_mode: namesModeWord() }, drawIdProps()));
      }
    } catch (e) {}
  }
  function trackRevealOpened() {
    // Measurement (Sprint Lane 1, Oct 31, 2026): the Peek tap is the
    // moment a recipient actually sees their match. Arrival alone
    // (share_arrival) cannot tell a landed page from a seen match.
    // Counts only: no name, no token, nothing about the match.
    // SPEC-SS-GROUPLINK-01: a reveal claimed through the group
    // page also carries via "group", so the funnel can read the
    // group door's adoption apart from private-link reveals.
    try {
      if (typeof fleetTrack === "function") {
        var roProps = { tool: "secret-santa", link_source: revealLinkSource || "share-link", link_type: revealLinkSource === "group-link" ? "group" : "private" };
        if (revealLinkSource === "group-link") roProps.via = "group";
        fleetTrack("reveal_opened", mergeProps(roProps, drawIdProps()));
      }
    } catch (e) {}
  }
  // gift_idea_next / gift_idea_prev RETIRED (Nov 28, 2026):
  // the trackers that measured the reveal carousel's Next and
  // Previous taps (Nov 20-21, 2026) are gone with the carousel
  // itself — the full-rows gift list renders every pick on the
  // card, so there is nothing to page and the two events go
  // quiet by design. Gift engagement now reads from
  // gift_list_viewed and the match-card saves.
  function trackArtifact(giftPosition, pick, saveRoute) {
    // The match-card save already fired artifact_created; the
    // gift position on screen at save time rides the same event
    // (Nov 20, 2026) rather than a second save event — one fact,
    // one place. The sealed-receipt artifact (trackReceiptImage)
    // has no gift position; it carries its own save_route on its
    // own event. Nov 21, 2026: the
    // delivery route (download / share / inline) rides along, so a
    // tap that reached the recipient is distinguishable from one
    // an in-app browser dropped.
    try {
      if (typeof fleetTrack === "function") {
        var aProps = { tool: "secret-santa", artifact: "match-card" };
        if (typeof giftPosition === "number") aProps.position = giftPosition;
        if (pick && pick.id) aProps.pick_id = pick.id;
        if (saveRoute) aProps.save_route = saveRoute;
        fleetTrack("artifact_created", mergeProps(aProps, drawIdProps()));
      }
    } catch (e) {}
  }
  function trackReceiptImage(saveRoute) {
    // Nov 21, 2026: the receipt picture now delivers through
    // deliverCardImage, so its artifact_created carries its own
    // save_route (download / share / inline) on the sealed-receipt
    // event — receipt saves stay distinguishable from match-card
    // saves, and a dropped in-app tap no longer counts as a save.
    try {
      if (typeof fleetTrack === "function") {
        var rProps = { tool: "secret-santa", artifact: "sealed-receipt" };
        if (saveRoute) rProps.save_route = saveRoute;
        fleetTrack("artifact_created", mergeProps(rProps, drawIdProps()));
      }
    } catch (e) {}
  }

  /* ---------- Draw sealed receipt + on-device resend list ----------
     SS-SEALED-1 (Oct 31, 2026, Wave H top fix). The organizer's
     two pains were recovery and proof: links lived only in the
     open tab, and nothing proved the draw was fair without
     showing matches. After a draw, this browser saves ONE
     record on this device only (localStorage "ss_draw_v1"):
     the group, budget, date, the roster names, how many
     keep-apart pairs were honored, and each person's private
     link. Nothing is sent anywhere; our server never sees it.
     The record lets the organizer resend a lost link after
     closing the tab, and it renders a shareable "draw done"
     receipt — group, date, names, budget, pairs honored — that
     carries NO matches and NO links, so it is safe to post to
     the whole group. Secrecy rules for every surface here:
     a stored token is only ever shown as its owner's link
     (exactly like the share cards); it is never decoded for
     display, and the receipt builder never reads the links
     at all, so no receipt can carry a match. Loading validates
     the record strictly (shape, roster == link owners, every
     token parses and names the same group and budget); any
     failed check treats the record as absent. */
  var DRAW_KEY = "ss_draw_v1";
  var MONTHS = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

  function todayISO() {
    var d = new Date();
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function dateLabel(iso) {
    var parts = String(iso || "").split("-");
    if (parts.length !== 3) return "";
    var packMonths = LANG === "es" ? window.SS_ES_MONTHS : LANG === "pt" ? window.SS_PT_MONTHS : null;
    if (packMonths) {
      return Number(parts[2]) + " de " + packMonths[Number(parts[1]) - 1] + " de " + parts[0];
    }
    return MONTHS[Number(parts[1]) - 1] + " " + Number(parts[2]) + ", " + parts[0];
  }
  function exclusionsLine(rec) {
    if (rec.pairs > 0) {
      var es = rec.pairs === 1
        ? T("receipt.pairs_honored_one")
        : TF("receipt.pairs_honored_many", { n: rec.pairs });
      if (es) return es;
      return rec.pairs + (rec.pairs === 1 ? " pair" : " pairs") +
        " kept apart. Every pair was honored.";
    }
    return T("receipt.pairs_none") || "No pairs were kept apart.";
  }
  function receiptText(rec) {
    return [
      T("receipt.title_line") || "Pick My Secret Santa, draw done",
      TF("receipt.group_line", { group: rec.group }) || ("Group: " + rec.group),
      TF("receipt.drawn_on", { date: dateLabel(rec.date) }) || ("Drawn on " + dateLabel(rec.date) + "."),
      TF("receipt.people_line", { n: rec.names.length, names: rec.names.join(", ") }) ||
        (rec.names.length + " people: " + rec.names.join(", ") + "."),
      TF("receipt.budget_line", { budget: bandDisplay(rec.bf || rec.budget) }) || ("Budget: " + (rec.bf || rec.budget) + "."),
      exclusionsLine(rec),
      T("receipt.no_self_draw") || "No one drew their own name.",
      T("receipt.shows_no_matches") || "This receipt shows no matches.",
      T("receipt.each_match_in_link") || "Each match is shown only through its own private link.",
      T("receipt.run_your_own") || "Run your own draw at pickmysecretsanta.com, free, no sign-up."
    ].join("\n");
  }
  function saveDrawRecord(rec) {
    try { localStorage.setItem(DRAW_KEY, JSON.stringify(rec)); } catch (e) {}
  }
  function clearDrawRecord() {
    try { localStorage.removeItem(DRAW_KEY); } catch (e) {}
  }
  function loadDrawRecord() {
    try {
      var raw = localStorage.getItem(DRAW_KEY);
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (!rec || typeof rec !== "object" || rec.v !== 1) return null;
      if (typeof rec.group !== "string" || !rec.group.length || rec.group.length > 40) return null;
      if (BANDS.map(function (b) { return b.label; }).indexOf(rec.budget) === -1) return null;
      // Free-text budget (SPEC-SS-BUDGETFREE-01): sanitize,
      // never reject — the same posture as `sent`/`wish` below.
      // The record's `budget` above stays the fallback band;
      // `bf` is only the display text, cleaned the way the
      // form cleaned it at entry.
      if (rec.bf !== undefined) {
        var cleanBf = typeof rec.bf === "string" ? cleanBudgetFree(rec.bf) : "";
        if (cleanBf) rec.bf = cleanBf; else delete rec.bf;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date || "")) return null;
      if (!Array.isArray(rec.names) || rec.names.length < 3 || rec.names.length > MAX_PEOPLE) return null;
      for (var i = 0; i < rec.names.length; i++) {
        if (typeof rec.names[i] !== "string" || !rec.names[i].length || rec.names[i].length > 40) return null;
      }
      // Pair count cap is the full matrix, n*(n-1)/2 — the
      // guided restrictions screen (R2-1) can honestly set more
      // pairs than there are people (the kids preset alone can),
      // and the old cap of names.length silently voided those
      // records on the next visit.
      if (typeof rec.pairs !== "number" || rec.pairs < 0 ||
          rec.pairs > (rec.names.length * (rec.names.length - 1)) / 2) return null;
      if (!Array.isArray(rec.links) || rec.links.length !== rec.names.length) return null;
      for (var j = 0; j < rec.links.length; j++) {
        var link = rec.links[j];
        if (!link || link.for !== rec.names[j]) return null;
        if (typeof link.token !== "string" || link.token.length > 2048) return null;
        var payload = CORE.parseToken(link.token);
        if (!payload) return null;
        if (payload.you !== link.for || payload.g !== rec.group || payload.b !== rec.budget) return null;
        if ((payload.bf || "") !== (rec.bf || "")) return null;
      }
      // Progress-strip marks (LANE G): sanitize, never reject —
      // a bad mark must not brick the resend list. Keep only
      // names on the roster, at most once each.
      if (Array.isArray(rec.sent)) {
        var cleanSent = [];
        rec.sent.forEach(function (s) {
          if (typeof s === "string" && rec.names.indexOf(s) !== -1 && cleanSent.indexOf(s) === -1) {
            cleanSent.push(s);
          }
        });
        rec.sent = cleanSent;
      } else {
        rec.sent = [];
      }
      // Wishlist notes (R2-2): sanitize, never reject — keep
      // only notes for people on the roster, cleaned and capped
      // the same way they were at entry.
      if (rec.wish && typeof rec.wish === "object" && !Array.isArray(rec.wish)) {
        var cleanWishMap = Object.create(null);
        Object.keys(rec.wish).forEach(function (nm) {
          if (rec.names.indexOf(nm) !== -1 && typeof rec.wish[nm] === "string") {
            var w = cleanWish(rec.wish[nm]);
            if (w) cleanWishMap[nm] = w;
          }
        });
        rec.wish = cleanWishMap;
      } else {
        rec.wish = Object.create(null);
      }
      // Organizer progress codes (Nov 7, 2026): an OPTIONAL
      // field, sanitized and never a reject reason, exactly
      // like `sent` and `wish` above. Kept only when the
      // draw code is well-formed and every person in the
      // draw has exactly one well-formed code; anything
      // else and the record simply has no progress view.
      if (rec.trk && typeof rec.trk === "object" && !Array.isArray(rec.trk)) {
        var trkOk = typeof rec.trk.d === "string" && /^[a-f0-9]{16}$/.test(rec.trk.d) &&
          rec.trk.keys && typeof rec.trk.keys === "object" && !Array.isArray(rec.trk.keys);
        var cleanKeys = Object.create(null);
        if (trkOk) {
          Object.keys(rec.trk.keys).forEach(function (nm) {
            var v = rec.trk.keys[nm];
            if (rec.names.indexOf(nm) !== -1 && typeof v === "string" && /^[a-f0-9]{12}$/.test(v)) {
              cleanKeys[nm] = v;
            } else trkOk = false;
          });
          if (Object.keys(cleanKeys).length !== rec.names.length) trkOk = false;
        }
        if (trkOk) rec.trk = { d: rec.trk.d, keys: cleanKeys };
        else delete rec.trk;
      } else {
        delete rec.trk;
      }
      // Short-link codes (Nov 7, 2026): an OPTIONAL field,
      // sanitized and never a reject reason, exactly like
      // trk above. Kept only when every person in the draw
      // has exactly one well-formed code; the manage code
      // rides along only if it is well-formed too. Anything
      // else and the record simply falls back to long links.
      if (rec.sl && typeof rec.sl === "object" && !Array.isArray(rec.sl)) {
        var slOk = rec.sl.codes && typeof rec.sl.codes === "object" && !Array.isArray(rec.sl.codes);
        var cleanCodes = Object.create(null);
        if (slOk) {
          Object.keys(rec.sl.codes).forEach(function (nm) {
            var v = rec.sl.codes[nm];
            if (rec.names.indexOf(nm) !== -1 && typeof v === "string" && /^[A-Za-z0-9]{8}$/.test(v)) {
              cleanCodes[nm] = v;
            } else slOk = false;
          });
          if (Object.keys(cleanCodes).length !== rec.names.length) slOk = false;
        }
        var mCode = (typeof rec.sl.m === "string" && /^[A-Za-z0-9]{8}$/.test(rec.sl.m)) ? rec.sl.m : null;
        if (slOk) {
          rec.sl = { codes: cleanCodes };
          if (mCode) rec.sl.m = mCode;
        } else delete rec.sl;
      } else {
        delete rec.sl;
      }
      // Draw language (SPEC-SS-AMIGO-01): an OPTIONAL field,
      // sanitized and never a reject reason, exactly like sl
      // above. Kept only when it is the one value this build
      // mints; anything else and the record is an English draw.
      if (!isLang(rec.lang)) delete rec.lang;
      // Release A P0-1: draw ID, sanitize-never-reject like lang.
      if (!validDrawId(rec.did)) delete rec.did;
      return rec;
    } catch (e) {
      return null;
    }
  }

  function buildReceipt(container, rec) {
    container.innerHTML = "";
    // SPEC-SS-COLDQA-01: on the manage page the group name is already the
    // page heading, so the receipt there omits its group line (the copied
    // receipt text and the receipt picture keep the full statement).
    if (!rec.omitGroupLine) container.appendChild(make("p", "summaryline", rec.group));
    // SPEC-SS-SAVEDDUP-01 (Nov 11, 2026): the saved kit's summary card
    // above already prints the draw date, so the visible saved receipt
    // omits its drawn-on line too (omitDateLine, default false — manage
    // and results receipts keep theirs). The copied receipt text and
    // the receipt picture keep the full statement, as on manage.
    if (!rec.omitDateLine) container.appendChild(make("p", null,
      TF("receipt.drawn_on", { date: dateLabel(rec.date) }) || ("Drawn on " + dateLabel(rec.date) + ".")));
    // SPEC-SS-RECIPQA-02 (Nov 11, 2026): on the manage page the tracker
    // rows above already name every person once, so the visible receipt
    // there omits its roster line too — one fact, one place. The copied
    // receipt text and the receipt picture are built separately from
    // receiptText / saveReceiptImage and keep the full roster, so the
    // receipt stays a complete copyable artifact.
    if (!rec.omitPeopleLine) container.appendChild(make("p", null,
      TF("receipt.people_line", { n: rec.names.length, names: rec.names.join(", ") }) ||
      (rec.names.length + " people: " + rec.names.join(", ") + ".")));
    container.appendChild(make("p", null,
      TF("receipt.budget_line", { budget: bandDisplay(rec.bf || rec.budget) }) || ("Budget: " + (rec.bf || rec.budget) + ".")));
    container.appendChild(make("p", null, exclusionsLine(rec)));
    container.appendChild(make("p", null, T("receipt.no_self_draw") || "No one drew their own name."));
    container.appendChild(make("p", null, T("receipt.shows_no_matches") || "This receipt shows no matches."));
    var row = make("div", "btnrow");
    row.style.marginTop = "12px";
    var copyBtn = make("button", "secondary", T("receipt.copy_receipt") || "Copy receipt");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", function () {
      trackShare("clipboard", "receipt");
      copyText(receiptText(rec), copyBtn, (T("share.copied") || "Copied"));
    });
    var picBtn = make("button", "secondary", T("receipt.save_receipt_picture") || "Save receipt picture");
    picBtn.type = "button";
    picBtn.addEventListener("click", function () { saveReceiptImage(rec, picBtn); });
    row.appendChild(copyBtn);
    row.appendChild(picBtn);
    container.appendChild(row);
  }

  function saveReceiptImage(rec, picBtn) {
    var c = document.createElement("canvas");
    c.width = 1080; c.height = 1080;
    var x = c.getContext("2d");
    x.fillStyle = "#fdf9f0"; x.fillRect(0, 0, 1080, 1080);
    x.fillStyle = "#17603c"; x.fillRect(0, 0, 1080, 210);
    x.fillStyle = "#c1272d"; x.fillRect(52, 62, 96, 76);
    x.fillStyle = "#9c1f24"; x.fillRect(46, 48, 108, 20);
    x.fillStyle = "#fdf9f0"; x.fillRect(92, 48, 16, 90);
    x.fillStyle = "#fdf9f0"; x.textAlign = "center";
    var gSize = 54;
    x.font = "800 " + gSize + "px sans-serif";
    while (x.measureText(rec.group).width > 900 && gSize > 28) {
      gSize -= 4; x.font = "800 " + gSize + "px sans-serif";
    }
    x.fillText(rec.group, 540, 100);
    x.font = "600 38px sans-serif";
    x.fillText(T("receipt.image_subtitle") || "draw done", 540, 162);
    x.fillStyle = "#2a2118";
    x.font = "600 42px sans-serif";
    x.fillText(TF("receipt.drawn_on", { date: dateLabel(rec.date) }) || ("Drawn on " + dateLabel(rec.date) + "."), 540, 300);
    x.font = "400 40px sans-serif";
    var y = wrapText(x, TF("receipt.people_line", { n: rec.names.length, names: rec.names.join(", ") }) ||
      (rec.names.length + " people: " + rec.names.join(", ") + "."),
      540, 380, 920, 54, 6);
    x.font = "600 42px sans-serif";
    x.fillText(TF("receipt.budget_line", { budget: bandDisplay(rec.bf || rec.budget) }) || ("Budget: " + (rec.bf || rec.budget) + "."), 540, y + 30);
    x.font = "400 40px sans-serif";
    y = wrapText(x, exclusionsLine(rec), 540, y + 110, 920, 54, 3);
    x.fillText(T("receipt.no_self_draw") || "No one drew their own name.", 540, y + 26);
    x.fillStyle = "#17603c";
    x.font = "800 46px sans-serif";
    x.fillText(T("receipt.shows_no_matches") || "This receipt shows no matches.", 540, y + 110);
    x.fillStyle = "#71634f";
    x.font = "600 34px sans-serif";
    x.fillText("Pick My Secret Santa", 540, 1010);
    x.fillStyle = "#17603c";
    x.font = "600 30px sans-serif";
    x.fillText(T("receipt.run_your_own") || "Draw your own names, free, no sign-up", 540, 1052);
    // Delivery routes through the same mechanism as the match
    // card (Nov 21, 2026): the data-URL anchor click this replaced
    // was silently discarded by in-app browsers, so the button
    // dead-tapped in Messenger/WhatsApp exactly like the card did.
    deliverCardImage(c, {
      btn: picBtn || null,
      fileName: T("receipt.image_filename") || "secret-santa-draw-sealed.png",
      preparing: T("receipt.img_preparing") || "Making your receipt…",
      saved: T("receipt.img_saved") || "Saved — check your downloads",
      shared: T("receipt.img_shared") || "Receipt shared",
      readyBelow: T("receipt.img_ready_below") || "Your receipt is ready below",
      holdToSave: T("receipt.img_hold_to_save") || "Press and hold the receipt to save it to your photos.",
      boxId: "receiptSaveBox", imgId: "receiptSaveImg", hintId: "receiptSaveHint",
      track: function (route) { trackReceiptImage(route); }
    });
  }

  /* Group-chat announcement (santa-value lane, Nov 4, 2026):
     one ready-to-paste message for the whole group chat. It
     announces the draw and the budget, and says private links
     are coming one by one. It carries NO link and NO match:
     links stay per-person, as the flow has always worked.
     Circulation copy pass (Nov 28, 2026, SPEC-SS-CIRC-01):
     every handoff template (per-person invite, this
     announcement, the nudge, the group reminder — EN/ES/PT,
     app.js and variant-draw.js alike) now also states the
     tap takes seconds and needs no account or email: the
     two facts the Nov 28 funnel read showed recipients
     could not see (35.2% of minted links ever opened). */
  function groupMessageText(group, band) {
    var es = group
      ? TF("messages.group_message_with_group", { group: group, budget: bandDisplay(band) })
      : TF("messages.group_message_no_group", { budget: bandDisplay(band) });
    if (es) return es;
    var head = group
      ? "🎅 " + group + " Secret Santa is on! The names are drawn, budget " + band + "."
      : "🎅 Secret Santa is on! The names are drawn, budget " + band + ".";
    return head + " Watch your messages: I'll send each of you your own private link. When yours arrives, tap it to see your match \u2014 it takes seconds, and no account or email is needed. Keep it to yourself \u2014 it shows only your match.";
  }

  function groupMessageCard(group, band) {
    var msg = groupMessageText(group, band);
    var card = make("div", "sharecard");
    card.appendChild(make("p", "who", T("messages.group_message_card_label") || "For the group chat"));
    // SPEC-SS-COLDQA-02: output text never renders as page content — the
    // card shows a short description of the message, not the message
    // itself. The full text rides the Copy button only, unchanged.
    card.appendChild(make("p", "linkready",
      T("messages.group_message_preview") || "A ready-made note for your group chat: the draw is done, and a private link is coming to each person."));
    // SPEC-SS-LABEL-01 (Nov 18, 2026): the old hint line ("The group
    // message has no match links in it.") is deleted. The button
    // labels carry the distinction now: per-person buttons name the
    // person's link; this card's button says "group announcement".
    var row = make("div", "row");
    // SPEC-SS-RESULTSKIT-01 (S4): ONE group button, ONE group text.
    // The button adapts like the per-person row: with a native share
    // sheet it shares, otherwise it copies — either way it carries
    // groupMessageText (msg above), which holds NO link of any kind;
    // per-person links never travel through a group action.
    var groupCanShare = !!navigator.share;
    var btn = make("button", "alt", groupCanShare
      ? (T("share.share_group") || "Share the group announcement")
      : (T("messages.copy_group_message") || "Copy the group announcement"));
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (groupCanShare) {
        // Same success-only semantics as the per-person native path.
        navigator.share({ title: T("messages.share_sheet_title") || "Pick My Secret Santa", text: msg })
          .then(function () { trackShare("native", "native"); flashLabel(btn, T("share.confirm_group_shared") || "Shared the group message."); })
          .catch(function () {});
      } else {
        trackShare("clipboard", "message"); copyText(msg, btn, (T("share.confirm_group_copied") || "Copied the group message."));
      }
    });
    row.appendChild(btn);
    card.appendChild(row);
    return card;
  }

  /* Copy all (Nov 7, 2026, SPEC-SS-SIM1107-02): the draw took
     two taps and sending took ten — one block puts the whole
     set on the clipboard, one name + link per line, ready to
     paste. The lines are plain and self-labelling so a paste
     into a group chat still reads per-person; the warning line
     travels with it because a pasted block puts every link in
     one chat — each person must take only their own line, and
     the organizer should send lines privately when the group
     chat is not the right place. URLs resolve at tap time via
     shareUrl, so short links are copied once they exist. */
  function copyAllText(pairs) {
    var lines = pairs.map(function (p) { return p.name + ": " + p.url; });
    return (T("mine.copy_all_head") || "Your Secret Santa private links, take only your own line:") + "\n" +
      lines.join("\n") +
      "\n" + (T("mine.copy_all_foot") || "Each link shows only that person's match. Do not open or forward anyone else's link.");
  }
  function copyAllCard(pairs) {
    var card = make("div", "sharecard");
    card.setAttribute("data-fyg-watch", "");
    card.setAttribute("data-copy-all", "");
    card.appendChild(make("p", "who", T("mine.send_all_title") || "Send them all at once"));
    card.appendChild(make("p", "linkready",
      T("mine.copy_all_line") || "One tap copies every name with its private link, one per line."));
    // Checkpoint-2 P2: copy-all is a secondary action now, below the
    // per-person cards and the group card, and its risk is stated in
    // the same breath — a full list in one place opens every match.
    card.appendChild(make("p", "warn",
      T("mine.copy_all_warn") || "Send each link only to its person. Never post this whole list where the group can see it. Anyone who opens a link sees that person's match."));
    var row = make("div", "row");
    var btn = make("button", "alt", T("mine.copy_all_btn") || "Copy all: names + links");
    btn.type = "button";
    btn.addEventListener("click", function () {
      trackShare("clipboard", "copy_all");
      var fresh = pairs.map(function (p) {
        return { name: p.name, url: shareUrl(p.token, p.name) };
      });
      fresh.forEach(function (p) { markShared(p.name); });
      copyText(copyAllText(fresh), btn, T("mine.copied_all") || "Copied all");
    });
    row.appendChild(btn);
    card.appendChild(row);
    return card;
  }

  /* SPEC-SS-SLIPS-01 (Nov 20, 2026): printable fold-over
     slips. slipsStrings gathers the sheet's words from the
     language packs (English literals are the fallback at every
     call site, the pack convention); the renderer itself is
     the shared site/slips.js, which fetches and stores
     nothing. */
  function slipsStrings(backLabel) {
    return {
      instructions: T("slips.instr") || "Print, cut on the dashed lines, and fold each slip on the dotted line so the name faces out. Hand each person the slip with their name on it. Don't unfold anyone else's.",
      warning: T("slips.warn") || "This sheet shows every match. If you're in the draw, printing spoils it for you. Send the private links instead.",
      printLabel: T("slips.print") || "Print now",
      backLabel: backLabel,
      dupNote: function (n) { return TF("slips.dup", { name: n }) || ("Two people are called " + n + ". Their slips look the same on the outside; hand them out carefully or add a last initial in the draw."); },
      headLine: T("slips.head") || "Secret Santa slips: cut on the dashed lines, fold on the dotted line, name side out. pickmysecretsanta.com",
      footLine: T("slips.foot") || "Every match is on this sheet. Keep it folded, and hand each slip to the person named on it.",
      foldLabel: T("slips.fold") || "fold here",
      outsideNote: T("slips.out_note") || "Your match is inside. Unfold in private.",
      insideLead: function (n) { return TF("slips.lead", { name: n }) || (n + ", your match is"); },
      giftLine: function (m) { return TF("slips.gift", { got: m }) || ("Gift ideas for " + m + ":"); },
      keepLine: T("slips.keep") || "Keep this slip to yourself. Anyone who unfolds it sees your match."
    };
  }
  /* Nov 23, 2026 (Billy's order): the results / saved-kit slips
     card ("Handing them out in person?" + Print slips) is REMOVED.
     The handoff kit ends at the organizer actions. slipsStrings
     above stays: the manage page's gated slips reprint uses it. */

  /* The group link card (Nov 7, 2026, SPEC-SS-MANAGE-01):
     once a draw has its manage code, both share surfaces
     gain this card. The manage address is short and meant
     to be seen — it is printed, unlike the per-person
     payload links — because bookmarking it is the point.
     It opens opens/nudges/receipt only, never a match. */
  function manageCardEl(rec) {
    if (!rec || !rec.sl || !rec.sl.m) return null;
    var url = SHORT_BASE + "/g/" + rec.sl.m;
    var card = make("div", "sharecard");
    card.setAttribute("data-fyg-watch", "");
    card.appendChild(make("p", "who", T("manage_card_on_share.label") || "Your manage link"));
    card.appendChild(make("p", "linkready",
      T("manage_card_on_share.line") || "Manage this draw from any device. See who has opened, send nudges, get the receipt:"));
    // SPEC-SS-COLDQA-03: the manage URL is copy-only now, never printed
    // as page text — same presentation as the per-person links.
    var row = make("div", "row");
    var copyBtn = make("button", null, T("manage_card_on_share.copy_manage_link") || "Copy manage link");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", function () { trackShare("clipboard", "manage_link"); trackManageAction("copy-manage"); copyText(url, copyBtn, (T("share.copied") || "Copied")); });
    var openBtn = make("button", "alt", T("manage_card_on_share.open_manage_page") || "Open manage page");
    openBtn.type = "button";
    openBtn.addEventListener("click", function () { location.href = url; });
    row.appendChild(copyBtn);
    row.appendChild(openBtn);
    card.appendChild(row);
    card.appendChild(make("p", "hint",
      T("manage_card_on_share.bookmark_warning") || "Bookmark it or save it — anyone with this link can manage the draw and open every person's private link. Keep it like a password, and never post it in a group chat."));
    // SPEC-SS-RESULTSKIT-01 (S7): no rotation control on this card —
    // the remint control lives on the manage page now (renderManage),
    // where a once-if-ever recovery action belongs.
    return card;
  }

  /* Legacy upgrade card (NEW-IDEA-01, Nov 7, 2026): shown on
     the saved-draw view when the record has no short links —
     every draw saved before Addendum 2065. One tap runs the
     same mint a fresh draw gets (mintShortLinks with the
     upgraded flag): the per-person payloads already on this
     device are posted, the returned /s/ codes + a new /g/
     manage code are stored on the record, the roster rides
     along so a recipient's hand-back prefills the full group,
     and the cards re-render with short targets. Purely
     additive: the long links are never revoked or rewritten. */
  function upgradeCardEl(rec) {
    var card = make("div", "sharecard");
    card.setAttribute("data-fyg-watch", "");
    card.appendChild(make("p", "who", T("mine.legacy_links_title") || "Short links for this draw"));
    card.appendChild(make("p", "linkready",
      T("mine.upgrade_line") || "This draw was saved before short links existed, so its links are the long kind. Switch and each person gets a short link that is easy to send, plus a group page where you can see who has opened theirs. Your long links keep working either way."));
    var row = make("div", "row");
    var btn = make("button", null, T("mine.upgrade_btn") || "Switch to short links");
    btn.type = "button";
    btn.id = "upgradeShortBtn";
    var note = make("p", "hint", "");
    note.hidden = true;
    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.textContent = T("mine.upgrade_working") || "Switching\u2026";
      note.hidden = true;
      mintShortLinks(rec, true, function (ok) {
        if (ok) return; // the surfaces already re-rendered with short targets
        btn.disabled = false;
        btn.textContent = T("mine.upgrade_btn") || "Switch to short links";
        note.textContent = T("mine.upgrade_failed") || "Could not switch just now: your long links still work. Check your connection and try again.";
        note.hidden = false;
      });
    });
    row.appendChild(btn);
    card.appendChild(row);
    card.appendChild(note);
    return card;
  }

  /* Sealed envelope (Nov 26, 2026): each kit card's name block is
     a sealed envelope — paper, V flap, wax seal, the person's name
     on the face, one sealed line under it. ONE builder for both
     kit renderers, mirroring the variant kit's envelope exactly.
     The sealing is among players only ("only {name} can open
     it"); it presents the private link, it is never a claim about
     storage. The organizer's own envelope carries the yours mark
     and the first-person sealed line. Flap and seal are
     decorative-hidden; the name and the sealed line are real
     text (the name lives only here now). */
  function kitEnvelope(name, isOwn) {
    var env = make("div", "env env-sm");
    var flap = make("span", "env-flap");
    flap.setAttribute("aria-hidden", "true");
    var seal = make("span", "env-seal", "\u2744");
    seal.setAttribute("aria-hidden", "true");
    env.appendChild(flap);
    env.appendChild(seal);
    env.appendChild(make("span", "env-name", name));
    env.appendChild(make("span", "env-sealedline", isOwn
      ? (T("share.sealed_yours") || "Sealed — only you can open it")
      : (TF("share.sealed_for", { name: name }) || ("Sealed — only " + name + " can open it"))));
    if (isOwn) env.appendChild(make("span", "env-yours", T("share.yours") || "This is yours"));
    return env;
  }

  /* SPEC-SS-OWNCARD-01 + SPEC-SS-ONEMSG-01 (Nov 25, 2026): the
     kit's per-person actions — ONE builder for both kit renderers
     (the saved-draw view above and the wizard results screen), so
     the two can never drift.
     - The organizer's own card: "See my match" (opens their own
       reveal in a new tab; the open is what the reveal records)
       and "Copy my link" for safekeeping. First person only —
       never a Share / Copy-message button, and the card never
       enters the shared count (buildProgress / markShared).
     - Everyone else: ONE button carrying the full message —
       "Share {name}'s message" through the share sheet where the
       device offers one (a cancelled sheet marks nothing), else
       "Copy {name}'s message" to the clipboard. The old two-
       control row (kitRow: Send-link + Copy, or Copy + WhatsApp)
       is retired; the bare link alone is never the payload. */
  function kitActions(row, name, msg, url, isOwn) {
    if (isOwn) {
      var see = make("button", null, T("share.see_my_match") || "See my match");
      see.type = "button";
      see.addEventListener("click", function () { window.open(url, "_blank", "noopener"); });
      row.appendChild(see);
      var cpMine = make("button", "alt", T("share.copy_my_link") || "Copy my link");
      cpMine.type = "button";
      cpMine.addEventListener("click", function () { trackShare("clipboard", "own_link"); copyText(url, cpMine, T("share.copied") || "Copied"); });
      row.appendChild(cpMine);
      return;
    }
    if (navigator.share) {
      var send = make("button", null, TF("share.share_msg_for", { name: name }) || ("Share " + name + "\u2019s message"));
      send.type = "button";
      send.addEventListener("click", function () {
        // Success-only: a cancelled or failed sheet is NOT a
        // share — the mark and the named confirmation fire only
        // when the share promise resolves (Release B QA rule).
        navigator.share({ title: T("messages.share_sheet_title") || "Pick My Secret Santa", text: msg })
          .then(function () { trackShare("native", "native", name); markShared(name); flashLabel(send, TF("share.confirm_shared_msg", { name: name }) || ("Shared " + name + "\u2019s message \u2014 send it only to " + name + ".")); })
          .catch(function () {});
      });
      row.appendChild(send);
    } else {
      var btn = make("button", null, TF("share.copy_link_for", { name: name }) || ("Copy " + name + "\u2019s message"));
      btn.type = "button";
      btn.addEventListener("click", function () { trackShare("clipboard", "clipboard", name); markShared(name); copyText(msg, btn, TF("share.confirm_copied_msg", { name: name }) || ("Copied " + name + "\u2019s message \u2014 send it only to " + name + ".")); });
      row.appendChild(btn);
    }
    // SPEC-SS-KITGRID-01 label step-down, stepped from the real
    // label length, as the retired pair builder did it.
    var maxLbl = 0;
    for (var ci = 0; ci < row.children.length; ci++) {
      maxLbl = Math.max(maxLbl, row.children[ci].textContent.length);
    }
    var stepCls = maxLbl > 30 ? "btn-l4" : (maxLbl > 28 ? "btn-l3" : (maxLbl > 21 ? "btn-l2" : null));
    if (stepCls) {
      for (var cj = 0; cj < row.children.length; cj++) row.children[cj].classList.add(stepCls);
    }
  }

  /* Organiser panel (Nov 30, 2026): the two organiser-level
     controls — the group announcement and the manage link — in
     ONE card at the TOP of the share kit, above the per-person
     envelopes, so the organiser manages from one place instead
     of scrolling past every envelope. The blocks are MOVED here
     (the same groupMessageCard / manageCardEl builders, chrome
     stripped by the .orgpanel-sub CSS), never duplicated: each
     control still exists exactly once on the screen. */
  function organiserPanelEl(groupName, band, rec) {
    var panel = make("div", "sharecard orgpanel");
    var g = groupMessageCard(groupName, band);
    g.classList.add("orgpanel-sub");
    panel.appendChild(g);
    var mc = manageCardEl(rec);
    if (mc) {
      mc.classList.add("orgpanel-sub");
      panel.appendChild(mc);
    }
    return panel;
  }

  function renderShareCardsInto(box, rec) {
    box.innerHTML = "";
    // Large draws (Nov 26, 2026): past a dozen people the kit
    // wears the compact envelope density (index.html CSS), so a
    // 20-person results screen stays close to its old length.
    box.classList.toggle("env-many", !!(rec.links && rec.links.length > 12));
    // Order (Nov 30, 2026): headline, explainer, the organiser
    // panel (group announcement + manage link, moved to the top),
    // then the per-person cards, copy-all last as a secondary
    // action. The fresh results screen assembles the same way.
    box.appendChild(make("h3", "kit-head", T("share.kit_headline") || "Your draw is ready. Send each person their private match link."));
    box.appendChild(make("p", "kit-explainer", T("share.kit_explainer") || "Send each person only their own link — it shows them their match."));
    box.appendChild(organiserPanelEl(rec.customGroup ? rec.group : null, rec.bf || rec.budget, rec));
    var ownKit = kitOwnName(rec);
    rec.links.forEach(function (link) {
      var url = shareUrl(link.token, link.for);
      var card = make("div", "sharecard");
      card.setAttribute("data-for", link.for);
      card.setAttribute("data-fyg-watch", "");
      card.appendChild(kitEnvelope(link.for, !!(ownKit && link.for === ownKit)));
      var row = make("div", "row");
      var msg = rec.customGroup
        ? (TF("messages.per_person_with_group", { group: rec.group, budget: bandDisplay(rec.bf || rec.budget), url: url, name: link.for }) ||
          ("Hi " + link.for + "! 🎅 You're in — " + rec.group + " Secret Santa is on, budget " + (rec.bf || rec.budget) +
            ".\nHere's your private link: " + url + "\nTap it to reveal who you got, and add what you're into so your Santa gets gift ideas for you. It takes seconds — no account or email needed. It shows only your match. Keep it to yourself: anyone with the link can open it."))
        : (TF("messages.per_person_no_group", { budget: bandDisplay(rec.bf || rec.budget), url: url, name: link.for }) ||
          ("Hi " + link.for + "! 🎅 You're in — Secret Santa is on, budget " + (rec.bf || rec.budget) +
            ".\nHere's your private link: " + url + "\nTap it to reveal who you got, and add what you're into so your Santa gets gift ideas for you. It takes seconds — no account or email needed. It shows only your match. Keep it to yourself: anyone with the link can open it."));
      // SPEC-SS-OWNCARD-01 / SPEC-SS-ONEMSG-01: one action builder
      // for every card — own card gets See my match / Copy my link,
      // everyone else gets the single full-message button.
      kitActions(row, link.for, msg, url, !!(ownKit && link.for === ownKit));
      card.appendChild(row);
      if (!(ownKit && link.for === ownKit) && sharedList(rec).indexOf(link.for) !== -1) card.appendChild(sharedMarkEl());
      box.appendChild(card);
    });
    box.appendChild(copyAllCard(rec.links.map(function (link) {
      return { name: link.for, token: link.token };
    })));
    if (!rec.sl) box.appendChild(upgradeCardEl(rec));
    // SPEC-SS-SENDSEQ-01: restored progress paints the walk
    // state (done cards compact, next card outlined) on the
    // first render too, not only after a fresh mark.
    applyWalkClasses(box, rec);
  }

  /* ---------- Organizer progress strip ----------
     LANE G (Oct 31, 2026): DrawNames-style organizer
     progress, rebuilt for a client-only draw. Nothing
     here talks to a server, and no token is decoded:
     the strip counts the organizer's own Copy / Share
     taps on this device, kept as a "sent" name list
     inside the same on-device draw record (ss_draw_v1).
     The strip says exactly that, out loud: it cannot
     see delivery, and it cannot see who opened a link.
     The marks die with the record when it is cleared. */
  function sharedList(rec) {
    if (!rec || !Array.isArray(rec.sent)) return [];
    return rec.sent.filter(function (s) { return rec.names.indexOf(s) !== -1; });
  }
  function sharedMarkEl() {
    return make("p", "sharedmark", T("share.shared_from_device") || "Shared from this device ✓");
  }
  function buildProgress(rec) {
    // SPEC-SS-OWNCARD-01: the organizer's own name is not a
    // handoff — it is excluded from the total, the shared count
    // and the still-to-send list. No organizer marked: the old
    // arithmetic, unchanged.
    var own = kitOwnName(rec);
    var others = own ? rec.names.filter(function (n) { return n !== own; }) : rec.names.slice();
    var total = others.length;
    var sent = sharedList(rec).filter(function (s) { return s !== own; });
    var left = others.filter(function (n) { return sent.indexOf(n) === -1; });
    var wrap = make("div", "pstrip");
    wrap.setAttribute("data-fyg-watch", "");
    // SPEC-SS-SENDSEQ-01 (Nov 18, 2026): at N of N the count
    // line becomes the completion statement — one statement
    // either way, never both (the count IS the progress; the
    // completion line is its terminal form). The manage card
    // below the kit is the closing step, as it renders today.
    wrap.appendChild(make("p", "pline",
      (total > 0 && !left.length)
        ? (T("kit.all_handed_off") || "All links handed off.")
        : (TF("mine.links_shared_of", { sent: sent.length, total: total }) ||
          (sent.length + " of " + total + " links shared from this device."))));
    var bar = make("div", "pbar");
    var fill = make("div", "pfill");
    fill.style.width = (total ? Math.round((sent.length / total) * 100) : 0) + "%";
    bar.appendChild(fill);
    wrap.appendChild(bar);
    if (left.length) {
      wrap.appendChild(make("p", "hint", TF("share.still_to_send", { names: left.join(", ") }) || ("Still to send: " + left.join(", ") + ".")));
    }
    // SPEC-SS-RESULTSKIT-01 (S6): when nothing is left, the count line
    // above is the only completion statement — no second "every link
    // has been shared" line under it.
    // Checkpoint-2 P2: the strip is count + bar + still-to-send only.
    // The two explainer lines that used to follow it (what it counts,
    // sends-vs-opens) are gone — opens live on the manage page now,
    // and the count line already says what it counts.
    return wrap;
  }
  function renderProgressInto(box, rec) {
    if (!box || !rec) return;
    box.innerHTML = "";
    box.appendChild(buildProgress(rec));
  }
  /* SPEC-SS-SENDSEQ-01 (Nov 18, 2026): the walk state on the
     kit cards — a handed-off person's card compacts (donecard)
     and the next not-yet-handed-off card carries the outline
     (nextcard). DOM order is roster order; only cards (they
     carry data-for) take part. Applied at render time and
     re-applied by paintShared after every mark, so leaving
     and returning keeps the walk exactly where it was. */
  /* The organizer's own roster name for this record, when known:
     rec.o (written by the restored name field, Nov 21, 2026) or the
     o riding in any link token. Roster spelling, case-insensitive;
     "" when the field was blank or the organizer is not in the
     draw — in both cases the kit behaves exactly as before. */
  function kitOwnName(rec) {
    if (!rec || !Array.isArray(rec.links)) return "";
    var raw = rec.o ? String(rec.o) : "";
    if (!raw) {
      for (var i = 0; i < rec.links.length; i++) {
        var p = null;
        try { p = CORE.parseToken(rec.links[i].token); } catch (e) {}
        if (p && p.o) { raw = String(p.o); break; }
      }
    }
    raw = raw.trim().toLowerCase();
    if (!raw) return "";
    for (var j = 0; j < rec.links.length; j++) {
      if (String(rec.links[j].for).trim().toLowerCase() === raw) return rec.links[j].for;
    }
    return "";
  }
  function applyWalkClasses(box, rec) {
    if (!box || !rec) return;
    var sent = sharedList(rec);
    var own = kitOwnName(rec);
    var nextFound = false;
    var ownCard = null;
    for (var i = 0; i < box.children.length; i++) {
      var card = box.children[i];
      var name = card.getAttribute && card.getAttribute("data-for");
      if (!name) continue;
      var isOwn = !!own && name === own;
      // SPEC-SS-OWNCARD-01: the organizer's own card is never
      // "done" via the sent list — its stop in the walk is the
      // reveal, so it takes the outline once the others are done.
      var done = !isOwn && sent.indexOf(name) !== -1;
      card.classList.toggle("donecard", done);
      card.classList.toggle("owncard", isOwn);
      var isNext = !done && !isOwn && !nextFound;
      if (isNext) nextFound = true;
      if (isOwn && !done) ownCard = card;
      card.classList.toggle("nextcard", isNext);
    }
    // The organizer's own card is the walk's last stop, never its
    // first (item 8, Nov 21, 2026): the outline lands on it only
    // when every other card has been handed off.
    if (!nextFound && ownCard) ownCard.classList.add("nextcard");
  }
  function paintShared(name) {
    ["shareCards", "savedCards"].forEach(function (id) {
      var box = el(id);
      if (!box) return;
      for (var i = 0; i < box.children.length; i++) {
        var card = box.children[i];
        if (card.getAttribute("data-for") !== name) continue;
        var has = false;
        for (var j = 0; j < card.children.length; j++) {
          if (card.children[j].className === "sharedmark") has = true;
        }
        if (!has) card.appendChild(sharedMarkEl());
      }
      applyWalkClasses(box, state.savedRec);
    });
  }
  function markShared(name) {
    var rec = state.savedRec;
    if (!rec || !Array.isArray(rec.names) || rec.names.indexOf(name) === -1) return;
    if (!Array.isArray(rec.sent)) rec.sent = [];
    // SPEC-SS-OWNCARD-01: completion means every OTHER person is
    // handed off — the organizer's own name never counts.
    var own = kitOwnName(rec);
    var othersCount = own ? rec.names.length - 1 : rec.names.length;
    function sharedOthers() { return sharedList(rec).filter(function (s) { return s !== own; }).length; }
    var before = sharedOthers();
    if (rec.sent.indexOf(name) === -1) rec.sent.push(name);
    saveDrawRecord(rec);
    // SPEC-SS-SENDSEQ-01: one completion event, fired only on
    // the mark that completes the set — never on a re-render
    // or a return visit to an already-complete kit.
    if (before < othersCount && othersCount > 0 &&
        sharedOthers() === othersCount) {
      try {
        if (typeof fleetTrack === "function") {
          fleetTrack("kit_all_handed_off", mergeProps({ tool: "secret-santa", people_count: rec.names.length }, drawIdProps()));
        }
      } catch (e) {}
    }
    renderProgressInto(el("shareProgress"), rec);
    renderProgressInto(el("savedProgress"), rec);
    paintShared(name);
  }

  /* Exit guard (SPEC-SS-EXITGUARD-01, Nov 18, 2026): the same
     catch as the shared module's, for this kit — an organizer
     who leaves the results screen with ZERO links handed off
     gets one interruption: the line, the first unshared
     person's own kit-button mechanics, and a dismiss. Once per
     draw per device; the ss_guard_v1 store is shared with the
     module, so a draw guarded there is never guarded twice.
     Triggers here: outbound link clicks, and beforeunload as a
     best-effort native prompt. NOTE: on the live homepage the
     wizard is gated off (HAS_WIZARD false — the shared module
     runs the draw there and carries its own guard); this block
     covers the wizard results surface itself. */
  var guardKitMsgs = {};
  var guardKitOrder = [];
  var exitGuardArmed = false;
  function exitGuardDid() {
    var rec = state.savedRec;
    return (rec && typeof rec.did === "string" && /^[a-f0-9]{32}$/.test(rec.did)) ? rec.did : null;
  }
  function exitGuardShownList() {
    try {
      var v = JSON.parse(localStorage.getItem("ss_guard_v1") || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function exitGuardWasShown(did) {
    return !!did && exitGuardShownList().indexOf(did) !== -1;
  }
  function exitGuardMarkShown(did) {
    if (!did || exitGuardWasShown(did)) return;
    var list = exitGuardShownList();
    list.push(did);
    try { localStorage.setItem("ss_guard_v1", JSON.stringify(list.slice(-20))); } catch (e) {}
  }
  function exitGuardApplies() {
    var rec = state.savedRec;
    if (!exitGuardArmed || !rec) return false;
    var s4 = document.getElementById("step4");
    if (s4 && s4.hidden) return false;
    if (sharedList(rec).length > 0) return false;
    return !exitGuardWasShown(exitGuardDid());
  }
  function exitGuardProps() {
    return mergeProps({ tool: "secret-santa" }, drawIdProps());
  }
  function showExitGuard(pendingHref) {
    if (!exitGuardApplies()) return false;
    var sent = sharedList(state.savedRec);
    var own = kitOwnName(state.savedRec);
    var first = null;
    for (var i = 0; i < guardKitOrder.length; i++) {
      // SPEC-SS-OWNCARD-01: the guard never offers the organizer's
      // own card — there is nothing to hand off to yourself.
      if (guardKitOrder[i] === own) continue;
      if (sent.indexOf(guardKitOrder[i]) === -1) { first = guardKitOrder[i]; break; }
    }
    if (!first || !guardKitMsgs[first]) return false;
    exitGuardMarkShown(exitGuardDid());
    try { fleetTrack("exit_guard_shown", exitGuardProps()); } catch (e) {}
    var msg = guardKitMsgs[first];
    var wrap = make("div", "xguard");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    var card = make("div", "xguard-card");
    card.appendChild(make("p", "xguard-line",
      T("kit.exit_guard_line") || "Your group can't see their matches until you send their links."));
    function closeGuard() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    if (navigator.share) {
      var sendBtn = make("button", "xguard-share",
        TF("share.share_msg_for", { name: first }) || ("Share " + first + "\u2019s message"));
      sendBtn.type = "button";
      sendBtn.addEventListener("click", function () {
        navigator.share({ title: T("messages.share_sheet_title") || "Pick My Secret Santa", text: msg })
          .then(function () {
            trackShare("native", "native", first);
            markShared(first);
            try { fleetTrack("exit_guard_shared", exitGuardProps()); } catch (e) {}
            closeGuard();
          })
          .catch(function () {});
      });
      card.appendChild(sendBtn);
    } else {
      var copyBtn = make("button", "xguard-share",
        TF("share.copy_link_for", { name: first }) || ("Copy " + first + "\u2019s message"));
      copyBtn.type = "button";
      copyBtn.addEventListener("click", function () {
        trackShare("clipboard", "clipboard", first);
        markShared(first);
        try { fleetTrack("exit_guard_shared", exitGuardProps()); } catch (e) {}
        copyText(msg, copyBtn, TF("share.confirm_copied_msg", { name: first }) ||
          ("Copied " + first + "\u2019s message \u2014 send it only to " + first + "."));
        setTimeout(closeGuard, 400);
      });
      card.appendChild(copyBtn);
    }
    var later = make("button", "xguard-later",
      T("kit.exit_guard_later") || "I'll send them later");
    later.type = "button";
    later.addEventListener("click", function () {
      try { fleetTrack("exit_guard_dismissed", exitGuardProps()); } catch (e) {}
      closeGuard();
      if (pendingHref) location.href = pendingHref;
    });
    card.appendChild(later);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
    return true;
  }
  function armExitGuard(tokens) {
    exitGuardArmed = true;
    guardKitOrder = (tokens || []).map(function (t) { return t.giver; });
  }
  window.addEventListener("beforeunload", function (e) {
    if (!exitGuardApplies()) return;
    exitGuardMarkShown(exitGuardDid());
    e.preventDefault();
    e.returnValue = "";
  });
  document.addEventListener("click", function (e) {
    if (!exitGuardApplies()) return;
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    var href = a.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#") return;
    e.preventDefault();
    showExitGuard(a.href);
  }, true);

  /* SPEC-SS-SAVEDKIT-01 (Nov 10, 2026): the saved draw restores as a
     compact summary card (group, date, sent progress — each fact once).
     The full kit (receipt, opens, per-person cards) renders ONLY on the
     organizer's deliberate tap of the toggle, with the same builders as
     before, so every resend path works exactly as it did when the kit
     rendered inline. Rendering is lazy and one-shot per record: the
     opens fetch no longer fires on every homepage load. */
  var savedKitBuilt = false;
  function buildSavedKit(rec) {
    // SPEC-SS-SAVEDDUP-01 (Nov 11, 2026): the summary card above this kit
    // already prints the group, the date, and (via the opens rows and
    // share cards below) every name — so the visible saved receipt omits
    // all three lines and keeps only budget, exclusions, no-self-draw,
    // and no-matches. receiptText / saveReceiptImage still receive the
    // record and keep the full statement for Copy / Save picture.
    buildReceipt(el("savedReceiptBody"), Object.assign({}, rec, {
      omitGroupLine: true, omitPeopleLine: true, omitDateLine: true
    }));
    renderOpensInto(el("savedOpens"), rec);
    renderShareCardsInto(el("savedCards"), rec);
    savedKitBuilt = true;
  }
  function wireSavedKitToggle() {
    var btn = el("savedKitToggle"), kit = el("savedKit");
    if (!btn || !kit || btn.getAttribute("data-wired")) return;
    btn.setAttribute("data-wired", "1");
    btn.addEventListener("click", function () {
      var rec = state.savedRec;
      if (!rec) return;
      if (kit.hidden) {
        if (!savedKitBuilt) buildSavedKit(rec);
        kit.hidden = false;
        btn.setAttribute("aria-expanded", "true");
        btn.textContent = T("saved_draw.hide_links") || "Hide everyone's links";
      } else {
        kit.hidden = true;
        btn.setAttribute("aria-expanded", "false");
        btn.textContent = T("saved_draw.show_links") || "Show everyone's links";
      }
    });
  }
  function renderSavedSection(rec) {
    var section = el("savedDraw");
    if (!section || !rec) return;
    state.savedRec = rec;
    el("savedSummaryGroup").textContent = rec.group;
    el("savedSummaryDate").textContent =
      TF("receipt.drawn_on", { date: dateLabel(rec.date) }) || ("Drawn on " + dateLabel(rec.date) + ".");
    renderProgressInto(el("savedProgress"), rec);
    /* A re-render for a (possibly migrated/renamed) record collapses the
       kit again so the summary is always the first thing seen. */
    var kit = el("savedKit"), btn = el("savedKitToggle");
    if (kit) kit.hidden = true;
    savedKitBuilt = false;
    if (btn) {
      btn.setAttribute("aria-expanded", "false");
      btn.textContent = T("saved_draw.show_links") || "Show everyone's links";
    }
    wireSavedKitToggle();
    section.hidden = false;
  }

  /* Saved-record rename reconcile (SPEC-SS-ORGANIZER-EDIT-01,
     prep amendment E6): a rename on the manage page changes
     names server-side; the organizer's on-device saved record
     still holds the old names inside its tokens and every
     name-keyed map. Join group people to local entries BY CODE
     (the only stable join) and migrate one clone coherently:
     names, link.for, every token's you/got/o, and the sl.codes /
     trk.keys / sent / wish keys. The transform is single-pass
     over an original-name map, so chained renames cannot
     collide. Any mismatch returns null and the caller renders
     the local record unchanged — never a reject reason. */
  function reconcileSavedNames(rec, groupRec) {
    try {
      if (!groupRec || !Array.isArray(groupRec.people)) return null;
      if (!rec.sl || !rec.sl.codes) return null;
      var byCode = {};
      groupRec.people.forEach(function (gp) {
        if (gp && typeof gp.c === "string" && typeof gp.n === "string") byCode[gp.c] = gp.n;
      });
      var map = {};
      var any = false;
      rec.names.forEach(function (nm) {
        var code = rec.sl.codes[nm];
        var gn = code ? byCode[code] : null;
        if (gn && gn !== nm) { map[nm] = gn; any = true; }
      });
      if (!any) return null;
      function rn(v) { return map[v] !== undefined ? map[v] : v; }
      var out = JSON.parse(JSON.stringify(rec));
      out.names = out.names.map(rn);
      out.links.forEach(function (link) {
        link.for = rn(link.for);
        var payload = CORE.parseToken(link.token);
        if (!payload) return;
        var changed = false;
        if (map[payload.you] !== undefined) { payload.you = map[payload.you]; changed = true; }
        if (map[payload.got] !== undefined) { payload.got = map[payload.got]; changed = true; }
        if (payload.o !== undefined && map[payload.o] !== undefined) { payload.o = map[payload.o]; changed = true; }
        if (changed) link.token = CORE.makeToken(payload);
      });
      function remapKeys(obj) {
        if (!obj) return obj;
        var fresh = {};
        Object.keys(obj).forEach(function (k) { fresh[rn(k)] = obj[k]; });
        return fresh;
      }
      if (out.sl && out.sl.codes) out.sl.codes = remapKeys(out.sl.codes);
      if (out.trk && out.trk.keys) out.trk.keys = remapKeys(out.trk.keys);
      if (out.wish) out.wish = remapKeys(out.wish);
      if (Array.isArray(out.sent)) out.sent = out.sent.map(rn);
      for (var vi = 0; vi < out.names.length; vi++) {
        if (!out.links[vi] || out.links[vi].for !== out.names[vi]) return null;
        var vp = CORE.parseToken(out.links[vi].token);
        if (!vp || vp.you !== out.links[vi].for) return null;
      }
      return out;
    } catch (e) { return null; }
  }

  function initSavedSection() {
    var rec = loadDrawRecord();
    if (rec && validDrawId(rec.did)) currentDrawId = rec.did;
    if (rec) renderSavedSection(rec);
    if (rec && rec.sl && rec.sl.m) {
      var mcode = rec.sl.m;
      fetch(GROUPS_API + "/" + encodeURIComponent(mcode))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (groupRec) {
          if (!groupRec) return;
          var cur = state.savedRec;
          if (!cur || !cur.sl || cur.sl.m !== mcode) return;
          var migrated = reconcileSavedNames(cur, groupRec);
          if (migrated) {
            saveDrawRecord(migrated);
            renderSavedSection(migrated);
          }
        })
        .catch(function () {});
    }
    var clearBtn = el("clearDrawBtn");
    if (!clearBtn) return;
    var armed = false, armTimer = null;
    clearBtn.addEventListener("click", function () {
      if (!armed) {
        armed = true;
        clearBtn.textContent = T("saved_draw.clear_draw_armed") || "Tap again to clear for good";
        armTimer = setTimeout(function () {
          armed = false;
          clearBtn.textContent = T("saved_draw.clear_draw") || "Clear saved draw from this device";
        }, 4000);
        return;
      }
      clearTimeout(armTimer);
      armed = false;
      clearBtn.textContent = T("saved_draw.clear_draw") || "Clear saved draw from this device";
      clearDrawRecord();
      state.savedRec = null;
      el("savedDraw").hidden = true;
      var note = el("clearDrawNote");
      if (note) note.hidden = false;
    });
    var backBtn = el("runBackBtn");
    if (backBtn) backBtn.addEventListener("click", function () {
      var rec = state.savedRec;
      if (!rec) return;
      runItBack({
        g: rec.group || rec.customGroup || "",
        b: bandIdForLabel(rec.budget),
        bf: rec.bf || "",
        names: rec.names || []
      }, "saved-draw");
    });
  }

  /* Return hook (Oct 31, 2026, SPEC-SS-RETURN-1): leave one
     yes/no mark in this browser — the literal "1", nothing
     else — when a draw succeeds or a match is peeked at. The
     mark itself holds no name, no match, no gift pick, and no
     link part. (The draw's resend record is a separate key,
     "ss_draw_v1" — see the SS-SEALED-1 block above; it stays
     on this device and is never sent anywhere.) The fleet block in
     index.html reads the mark on a later visit: a new session
     (this session is flagged "ss_origin" so it never counts
     itself) fires one counts-only return_visit and shows the
     welcome-back strip on the organizer home. */
  function markSeen() {
    try { localStorage.setItem("ss_seen_v1", "1"); } catch (e) {}
    try { sessionStorage.setItem("ss_origin", "1"); } catch (e) {}
  }
  function showReturnHook() {
    try {
      var seen = localStorage.getItem("ss_seen_v1");
      var origin = sessionStorage.getItem("ss_origin");
      var rh = el("returnHook");
      if (rh && seen === "1" && !origin) rh.hidden = false;
    } catch (e) {}
  }

  function doDraw() {
    var people = state.people;
    if (hasDuplicateNames(people)) {
      trackDrawInvalid("other");
      showStep(2);
      showErr("err2", T("step2.dupe_names_error") || "Two people share a name. Add a last initial to each, so every private link works.");
      return;
    }
    trackDrawStart(people.length);
    // SEC-3: a draw after the first is a redraw — its share
    // screen must warn that old links still work.
    var isRedraw = !!state.lastDraw;
    var indexOf = Object.create(null);
    people.forEach(function (p, i) { indexOf[p.rowId] = i; });
    var apartIdx = [];
    readPairs().forEach(function (pair) {
      if (indexOf[pair[0]] != null && indexOf[pair[1]] != null) {
        apartIdx.push([indexOf[pair[0]], indexOf[pair[1]]]);
      }
    });
    // SPEC-SS-MANAGEFIX-01 (Nov 18, 2026): the same pairs as
    // NAMES, kept on the record beside the count. The group
    // registration below hands them to the links worker, which
    // stores them only when they validate in full — they are
    // what lets a later remove/replace fix on the manage page
    // prove the keep-apart pairs still hold. Names only, the
    // same names the manage record already stores.
    var apartNames = apartIdx.map(function (pr) {
      return [people[pr[0]].name, people[pr[1]].name];
    });
    // ADV-8: the draw seed is crypto-grade (128-bit material
    // from randomSeed), and the gift picks use their OWN
    // independent random seed — never derived from the draw
    // seed — so the gift ids in a link say nothing about the
    // draw, even to someone who pools several links.
    var seed = CORE.randomSeed();
    var match = CORE.drawGroup(people.length, apartIdx, seed);
    if (!match) {
      trackDrawInvalid("exclusions-conflict");
      showStep(3);
      // SPEC-01 (Nov 9, 2026, cold-QA): when the group is small,
      // the bare error read as a dead end — nothing said WHY the
      // rules left no draw. Small groups are fragile: each person
      // has only n-1 names they could draw at all, and keep-apart
      // pairs block some of those. Say that, and name the same
      // recovery as before (remove a pair — or add a person).
      if (people.length <= 4 && apartIdx.length) {
        showErr("err3", TF("step3.no_fair_draw_small_error", { n: people.length, m: people.length - 1 }) ||
          ("No fair draw fits these rules. Small groups are fragile: with " + people.length + " people, each person has only " + (people.length - 1) + " names they could draw, and the keep-apart pairs block too many of them. Remove a keep-apart pair, or add a person, then draw again."));
      } else {
        showErr("err3", T("step3.no_fair_draw_error") || "No fair draw fits these rules. Remove a keep-apart pair or two, then draw again.");
      }
      return;
    }
    hideErr("err3");
    // Release A P0-1: fresh independent draw ID for this draw.
    currentDrawId = newDrawId();
    var rand = CORE.rng(CORE.randomSeed());
    // Free-text budget (SPEC-SS-BUDGETFREE-01): the typed text
    // (cleaned, capped) or "" when a band was tapped. `bf` below
    // is what everyone reads; the band is resolved from it next.
    var budgetFree = currentBudgetFree();
    // SPEC-SS-FREEBAND-01 (Nov 22, 2026): a free-text budget bands
    // by its own amount (CORE.resolveFreeBand) instead of silently
    // resolving as the middle band — the picks and the token's `b`
    // now carry the band the typed amount belongs to. With no
    // free text this changes nothing: state.band stays the tapped
    // chip's band (or the form default).
    if (budgetFree) state.band = CORE.resolveFreeBand(budgetFree);
    var bandLabel = BANDS.filter(function (b) { return b.id === state.band; })[0].label;
    var groupName = groupNameValue();
    // SPEC-SS-DEAL-01 (Nov 22, 2026): the picks are dealt across
    // the whole draw (CORE.dealDrawPicks) — no idea repeats in
    // the group until the band pool is exhausted and reuse stays
    // balanced after that — instead of each person's six being
    // picked independently. Only pick selection changes; the
    // payload below keeps its exact shape.
    var dealtPicks = CORE.dealDrawPicks(BANK, state.band,
      people.map(function (giver, gi) { return people[match[gi]].interest; }), rand);
    var tokens = people.map(function (giver, gi) {
      var receiver = people[match[gi]];
      var picks = dealtPicks[gi];
      // Only pick ids ride in the link, never the gift text: the
      // reveal page resolves them against the same bank. That
      // keeps each private link short enough to forward cleanly.
      var payload = {
        v: 1,
        g: groupName || "Secret Santa",
        b: bandLabel,
        you: giver.name,
        got: receiver.name,
        pi: picks.map(function (p) { return p.id; })
      };
      // Optional organizer name rides only when the organizer
      // typed one (SPEC-SS-TRANSPARENCY-01). parseToken and the
      // links worker both accept it as an optional seventh key,
      // validated like any other name; without it the token is
      // byte-identical in shape to every token before this change.
      var orgName = organizerNameValue();
      if (orgName) payload.o = orgName;
      // Free-text budget rides the same way (SPEC-SS-BUDGETFREE-01):
      // an optional key, present only when the organizer typed
      // one; without it the token is byte-identical in shape to
      // every token before this change.
      if (budgetFree) payload.bf = budgetFree;
      return { giver: giver.name, token: CORE.makeToken(payload) };
    });
    state.lastDraw = { match: match, tokens: tokens, pairCount: apartIdx.length, isRedraw: isRedraw };
    trackDrawComplete(tokens.length);
    try { var _dcN = people.length; if (window.FA) FA.track("draw_created", mergeProps(mergeProps(mergeProps(mergeProps({ people_count: _dcN, group_size_bucket: groupSizeBucket(_dcN), restrictions: apartIdx.length > 0, start_source: startSource() }, drawIdProps()), firstTouchProps()), srcAttrProps()), parentDrawProps())); } catch (e) {}
    /* SPEC-SHARE-MEASURE-1 (Nov 7, 2026): stamp this device as an
       organizer device (timestamp only) so the share_arrival mark on
       the home page can exclude the organizer's own link previews
       for 24 hours. Device-local, never sent anywhere. */
    try { localStorage.setItem("ss_organizer_v1", String(Date.now())); } catch (e) {}
    markSeen();
    // SS-SEALED-1: save the resend record on this device only and
    // render the sealed receipt into the share step. A redraw
    // replaces the saved record, so the resend list always
    // matches the newest draw (old links still work, as the
    // redraw warning on this step already says).
    // Wishlist notes (R2-2) ride in the record keyed by the
    // person they are FOR. They are never rendered on any
    // organizer surface — the reveal view is the only place one
    // is ever shown, and only the note for the match on screen.
    var wishMap = Object.create(null);
    people.forEach(function (p) { if (p.wish) wishMap[p.name] = p.wish; });
    var sealedRec = {
      v: 1,
      group: groupName || "Secret Santa",
      customGroup: !!groupName,
      budget: bandLabel,
      date: todayISO(),
      names: people.map(function (p) { return p.name; }),
      pairs: apartIdx.length,
      wish: wishMap,
      sent: [],
      trk: makeTrk(people.map(function (p) { return p.name; })),
      links: tokens.map(function (t) { return { for: t.giver, token: t.token }; })
    };
    // SPEC-SS-BUDGETFREE-01: the record keeps the fallback band
    // in `budget` (every existing reader keeps working) and the
    // typed text in `bf`, present only for a free-text draw.
    if (budgetFree) sealedRec.bf = budgetFree;
    // SPEC-SS-MANAGEFIX-01: the keep-apart pairs ride the
    // record as names (see apartNames above), present only
    // when the draw actually keeps pairs apart.
    if (apartNames.length) sealedRec.ex = apartNames;
    // SPEC-SS-AMIGO-01: a draw run in a pack language stamps
    // its language onto the record. The record drives the
    // share links (&l=<lang> long links, l short payloads), the
    // manage page, and the receipt — the whole journey stays
    // in the organizer's language. English draws get no
    // field, exactly as records always looked.
    if (LANG !== "en") {
      sealedRec.lang = LANG;
      persistLangPref();
    }
    if (currentDrawId) sealedRec.did = currentDrawId;
    saveDrawRecord(sealedRec);
    state.savedRec = sealedRec;
    // Checkpoint-2 P2: no receipt on the results screen — the full
    // receipt lives on the manage page (renderManage builds it) and
    // in the saved-draw section on the next visit. The opened/nudge
    // dashboard likewise lives only on the manage page now.
    // The saved section is the return-visit surface: it renders
    // on the next page load, not now — step 4 already shows
    // these same cards, and nothing on the page appears twice.
    var savedBox = el("savedDraw");
    if (savedBox) savedBox.hidden = true;
    renderShare(tokens);
    renderProgressInto(el("shareProgress"), sealedRec);
    showStep(4);
    mintShortLinks(sealedRec);
  }

  /* Short-link minting (Nov 7, 2026): after a draw, hand
     each person's sealed payload to the links worker and
     get back one code per person, then register the
     group (names + codes + progress keys — never matches)
     for its manage code. All of it is a bonus layer: the
     draw is already saved and shareable with long links,
     and if any mint fails the record simply keeps them.
     When the codes land, the record gains `sl` and every
     share surface re-renders, so the buttons an organizer
     is about to tap carry the short links. */
  function mintShortLinks(rec, upgraded, onSettled) {
    try {
      // Legacy upgrade (NEW-IDEA-01, Nov 7, 2026): a draw saved
      // before progress codes existed has no trk — mint one now
      // so the upgrade can also register the group (manage page
      // + opens) exactly like a fresh draw. The codes live only
      // in this device's record and in the new short links; the
      // stored long links are untouched and keep working.
      if (!rec.trk) {
        rec.trk = makeTrk(rec.names);
        saveDrawRecord(rec);
      }
      if (!validDrawId(rec.did)) {
        rec.did = newDrawId();
        if (!currentDrawId) currentDrawId = rec.did;
        saveDrawRecord(rec);
      }
      var settled = false;
      function settle(ok) {
        if (settled) return;
        settled = true;
        if (typeof onSettled === "function") { try { onSettled(ok); } catch (e) {} }
      }
      var jobs = rec.links.map(function (link) {
        var payload = CORE.parseToken(link.token);
        if (!payload) return Promise.resolve(null);
        // SPEC-SS-AMIGO-01: the stored token stays the frozen
        // six-key shape (core.js does not know a language
        // field). A localized draw stamps its l onto the
        // short-link payload copy only — the same posture as
        // the organizer-first-name o field — so the Worker
        // hands the reveal page a localized payload while the
        // long links ride &l=<lang> in the fragment instead.
        if (isLang(rec.lang)) payload.l = rec.lang;
        var t = rec.trk && rec.trk.keys ? rec.trk.d + rec.trk.keys[link.for] : null;
        return fetch(LINKS_API, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ p: payload, t: t, names: rec.names, di: rec.did || undefined })
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            return data && typeof data.code === "string" ? { name: link.for, code: data.code } : null;
          })
          .catch(function () { return null; });
      });
      var mintedFired = false;
      function fireMinted(linkType, manage) {
        if (mintedFired) return;
        mintedFired = true;
        try {
          if (typeof fleetTrack === "function") {
            var mintProps = mergeProps({ tool: "secret-santa", people_count: rec.links.length, link_type: linkType, manage: manage, group_size_bucket: groupSizeBucket(rec.links.length) }, validDrawId(rec.did) ? { draw_id: rec.did } : {});
            if (upgraded) mintProps.upgraded = true;
            fleetTrack("draw_links_minted", mintProps);
          }
        } catch (e) {}
      }
      Promise.all(jobs).then(function (results) {
        var codes = Object.create(null);
        var allOk = results.length === rec.links.length;
        results.forEach(function (r) { if (r) codes[r.name] = r.code; else allOk = false; });
        if (!allOk || Object.keys(codes).length !== rec.links.length) { fireMinted("long-fallback", false); settle(false); return; }
        rec.sl = { codes: codes };
        saveDrawRecord(rec);
        rerenderShareSurfaces(rec);
        if (!rec.trk) { fireMinted("long-fallback", false); settle(false); return; }
        var groupBody = {
          v: 1, g: rec.group, b: rec.budget, date: rec.date, pairs: rec.pairs,
          d: rec.trk.d,
          people: rec.links.map(function (link) {
            return { n: link.for, c: codes[link.for], k: rec.trk.keys[link.for] };
          })
        };
        // SPEC-SS-BUDGETFREE-01: the group record carries the
        // free-text budget beside the fallback band, so the
        // manage page shows the organizer's own words. The
        // Worker stores it only when it passes the same
        // hygiene as a payload's bf.
        if (rec.bf) groupBody.bf = rec.bf;
        // SPEC-SS-AMIGO-01: the group record remembers the
        // draw's language so the manage page renders in it.
        // The Worker stores it only when it is exactly "es"
        // or "pt" and treats anything else as an English group.
        if (isLang(rec.lang)) groupBody.lang = rec.lang;
        // SPEC-SS-MANAGEFIX-01: the keep-apart pairs, as names.
        // The Worker stores them only when they validate in
        // full against the roster and the pair count; a record
        // without them simply has none, and a later fix asks
        // the organizer to re-declare the pairs instead.
        if (rec.ex && rec.ex.length) groupBody.ex = rec.ex;
        if (validDrawId(rec.did)) groupBody.di = rec.did;
        return fetch(GROUPS_API, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify(groupBody)
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            if (data && typeof data.code === "string") {
              rec.sl.m = data.code;
              saveDrawRecord(rec);
              rerenderShareSurfaces(rec);
              fireMinted("short", true);
              settle(true);
            } else {
              fireMinted("long-fallback", false);
              settle(false);
            }
          })
          .catch(function () { fireMinted("long-fallback", false); settle(false); });
      }).catch(function () { settle(false); });
    } catch (e) {}
  }

  function rerenderShareSurfaces(rec) {
    try {
      if (state.lastDraw && state.lastDraw.tokens) renderShare(state.lastDraw.tokens);
      renderProgressInto(el("shareProgress"), rec);
      var savedBox = el("savedDraw");
      if (savedBox && !savedBox.hidden) renderSavedSection(rec);
    } catch (e) {}
  }

  /* Share counting (Oct 31, 2026): one fleet share_intent per
     share tap. The payload is enums only — tool, channel, kind.
     It never holds a name, a match, a gift pick, a link, or any
     part of a token. fleetTrack is defined by the fleet block in
     index.html; when it is absent (test pages), this is a no-op. */
  /* SPEC-SS-MEASURE-02 (Nov 23, 2026): link_copied's kind names
     WHAT was copied, in one stable taxonomy — any call carrying
     a person's name is that person's copy ("person-link": row
     messages, the manage copy-link, nudges, reminders); the
     group message and the copy-all buttons are "all-links"; the
     manage link is "manage-link"; the shareable group page link
     is "organizer-link". A call that copies no link at all (the
     receipt text) returns null and fires no link_copied; its
     share_intent above still counts the tap. Before this, kind
     was whatever the caller passed and "clipboard" — a channel,
     not a target — carried most per-person copies, so they
     could not be counted on their own. */
  function copyKindFor(kind, name) {
    if (name != null) return "person-link";
    if (kind === "message" || kind === "copy_all" || kind === "copy_all_links") return "all-links";
    if (kind === "manage_link" || kind === "manage-link") return "manage-link";
    if (kind === "group_link") return "organizer-link";
    return null;
  }
  function trackShare(channel, kind, name) {
    try {
      if (typeof fleetTrack === "function") {
        var props = mergeProps({ tool: "secret-santa", channel: channel, kind: kind }, drawIdProps());
        // Copy-time link type (SPEC-SS-MEASURE-01): computed at
        // the tap, from the same shortUrlFor the copy itself
        // uses — a fixed kind word only, never the link.
        if (name != null) props.link_type = shortUrlFor(name) ? "short" : "long";
        fleetTrack("share_intent", props);
        // P0-2 (Release A): link_copied restored in this single
        // funnel — exactly one fire per successful copy action,
        // beside the share_intent above. Its Nov 8 emitters were
        // removed with the per-person copy buttons (fc2ae28);
        // this restoration covers every copy kind, wider than
        // the original. See the definitions sheet.
        if (channel === "clipboard") {
          var lcKind = copyKindFor(kind, name);
          if (lcKind) {
            var lcProps = mergeProps({ tool: "secret-santa", kind: lcKind }, drawIdProps());
            if (name != null) lcProps.link_type = props.link_type;
            fleetTrack("link_copied", lcProps);
          }
        }
      }
    } catch (e) {}
  }
  /* Release B (P1-2, Nov 10, 2026): share-kit deep links. The
     per-person message (which already embeds that person's own
     link) is percent-encoded into the href; the link itself is
     never an analytics property — trackShare stays enums-only.
     WhatsApp: https://wa.me/?text=<encoded>. SMS: sms:?&body=
     <encoded> (the ?& form is the cross-platform-safe variant). */
  function waHref(msg) { return "https://wa.me/?text=" + encodeURIComponent(msg); }
  // SPEC-SS-RESULTSKIT-01: smsHref and groupShareText are gone — the
  // SMS deep link was cut (the share sheet covers it on phones; on
  // desktop it dead-ended) and the group card now carries ONE text
  // (groupMessageText) on both its copy and share paths.
  /* Share-kit transparency (Nov 10, 2026): flash a named
     confirmation on the tapped control itself, in place of the
     generic state — the label names the person and says send it
     only to them, then restores. UI only: no event changes. */
  function flashLabel(ctl, text) {
    if (ctl.getAttribute("data-kit-orig") == null) ctl.setAttribute("data-kit-orig", ctl.textContent);
    ctl.textContent = text;
    if (ctl._kitTimer) clearTimeout(ctl._kitTimer);
    ctl._kitTimer = setTimeout(function () { ctl.textContent = ctl.getAttribute("data-kit-orig"); }, 1800);
  }
  /* SPEC-SS-RESULTSKIT-01 (S1) — SUPERSEDED Nov 25, 2026 by
     SPEC-SS-OWNCARD-01 / SPEC-SS-ONEMSG-01: both kit renderers
     now build their actions through kitActions (one button per
     person, own card distinct). kitRow is retained below only
     as the record of the retired two-control builder; nothing
     calls it.
     Original spec: ONE row builder for every kit
     surface (fresh + saved renderers both call this), so the kits
     can never drift. Exactly 2 controls per person on every device:
     the Copy-message button is already in the row (appended by the
     caller, handler unchanged); this adds — with a native share
     sheet, ONE primary Send button BEFORE it (Copy drops to alt, so
     there is one green button per card) carrying the same message
     via the sheet, which itself offers WhatsApp / SMS / Messages /
     Mail / Copy; without a sheet, the WhatsApp anchor after Copy,
     exactly as built before. The SMS deep link is cut. */
  function kitRow(row, msg, name) {
    var copyBtn = (row.children && row.children[0]) || null;
    if (navigator.share) {
      var sendBtn = make("button", null, TF("share.send_for", { name: name }) || ("Send " + name + "\u2019s link"));
      sendBtn.type = "button";
      sendBtn.addEventListener("click", function () {
        // Release B QA (owner update): a canceled or failed native
        // share is NOT a share. share_intent kind=native (and the
        // on-device shared mark) fire only when the share promise
        // RESOLVES; AbortError / any rejection fires nothing. The
        // named confirmation rides the same resolve-only path.
        navigator.share({ title: T("messages.share_sheet_title") || "Pick My Secret Santa", text: msg })
          .then(function () { trackShare("native", "native", name); markShared(name); flashLabel(sendBtn, TF("share.confirm_shared", { name: name }) || ("Shared " + name + "\u2019s link \u2014 send it only to " + name + ".")); })
          .catch(function () {});
      });
      row.insertBefore(sendBtn, row.firstChild);
      if (copyBtn) copyBtn.className = "alt";
    } else {
      var wa = make("a", "kitbtn", "WhatsApp");
      wa.href = waHref(msg);
      wa.target = "_blank";
      wa.rel = "noopener";
      wa.setAttribute("aria-label", "WhatsApp: " + name);
      // Nov 13, 2026 fix: opening WhatsApp is NOT a send — the
      // device cannot know the message was ever sent, so a click
      // fires share_intent only and must NOT mark the person
      // shared (an abandoned WhatsApp tab previously did).
      wa.addEventListener("click", function () { trackShare("whatsapp", "whatsapp", name); flashLabel(wa, TF("share.confirm_whatsapp", { name: name }) || ("WhatsApp opened with " + name + "\u2019s link \u2014 send it only to " + name + ".")); });
      row.appendChild(wa);
    }
    // SPEC-SS-KITGRID-01 (Nov 20, 2026): the pair renders in a
    // fixed two-column grid (index.html CSS); on long names the
    // labels step down a size so they wrap inside the button
    // instead of stretching it. Stepped from the real label
    // length, so ES/PT labels step on their own lengths too.
    var maxLbl = 0;
    for (var ci = 0; ci < row.children.length; ci++) {
      maxLbl = Math.max(maxLbl, row.children[ci].textContent.length);
    }
    var stepCls = maxLbl > 30 ? "btn-l4" : (maxLbl > 28 ? "btn-l3" : (maxLbl > 21 ? "btn-l2" : null));
    if (stepCls) {
      for (var cj = 0; cj < row.children.length; cj++) row.children[cj].classList.add(stepCls);
    }
  }
  function linkTypeFor(name) { return shortUrlFor(name) ? "short" : "long"; }

  function linkFor(token) {
    // ?via=share rides in the query, before the #p= fragment:
    // the query is how the arrival is counted, and the fragment
    // (which holds the match) is never sent to any server.
    return location.origin + location.pathname + "?via=share#p=" + token;
  }

  // -------------------------------------------------------
  // Organizer progress notes (Nov 7, 2026 — the Giftster
  // steal, GPT verdict KEEP, Nov 6 novel finds). Until now
  // the organizer could count their own sends (the strip
  // above) but could never see whether a link was opened —
  // and Nov 6 PostHog showed a real group run a draw
  // (16 arrivals, 10 reveals), so organizers are the users
  // this serves. The record above's shape: per person,
  // opened / saw their match / not opened yet, plus a
  // nudge, and NEVER who anyone got.
  //
  // How it stays honest: at draw time this browser makes
  // one draw code and one code per person.
  // The codes — and only the codes — ride in each person's
  // link as &t= AFTER the sealed token: the token format
  // is untouched (core.js still parses exactly its own six
  // fields), and the fragment is never sent to any server
  // by the browser itself. The reveal page reads its own
  // code out of the fragment and notes "opened" / "saw"
  // to /api/progress with a body that holds only the two
  // codes and the one word. The server store (KV, worker
  // secret-santa-progress) holds code -> two timestamps:
  // no names, no matches, no tokens, no gift picks, and
  // every note deletes itself after 120 days. Only this
  // browser can turn codes back into names, because the
  // name <-> code map lives only in the saved draw record
  // on this device. Links from older draws carry no code
  // and behave exactly as they always have.
  // -------------------------------------------------------
  var PROGRESS_API = "https://pickmysecretsanta.com/api/progress";

  /* Short links (Nov 7, 2026): the secret-santa-links
     worker holds one sealed payload per random 8-char code.
     New draws mint codes at draw time (see mintShortLinks);
     when a person's code exists, every surface that hands
     out their link — Copy message, Share, the manage page, the
     nudge — uses the ~40-char /s/ address instead of the
     ~450-char fragment link. The fragment link stays the
     fallback whenever codes are missing (mint failed, an
     older saved draw), and old links work forever: boot
     still routes #p= exactly as before. */
  var LINKS_API = "https://pickmysecretsanta.com/api/links";
  var GROUPS_API = "https://pickmysecretsanta.com/api/groups";
  var SHORT_BASE = "https://pickmysecretsanta.com";

  function shortUrlFor(name) {
    var rec = state.savedRec;
    if (rec && rec.sl && rec.sl.codes && rec.sl.codes[name]) {
      return SHORT_BASE + "/s/" + rec.sl.codes[name];
    }
    return null;
  }

  /* Release A (P0-1/P0-5, Nov 10, 2026): one opaque draw ID per
     draw — 32 lowercase hex from a fresh crypto seed (trkHex uses
     CORE.randomSeed), generated at draw time, independent of every
     link code, name, match and the draw seed. It rides events as
     draw_id and the worker records as the record-level field di
     BESIDE payload p (never inside p). Short-link recipients learn
     it from GET /api/links; long-link recipients never do (C3). */
  var currentDrawId = null;
  var revealDrawId = null;
  var manageDrawId = null;
  // Gen-2 exact chain (Nov 18, 2026): the parent draw of a
  // reveal hand-back landing, captured by applyWarmState and
  // read by parentDrawProps() when a child draw is created.
  var handbackParentDrawId = null;
  function validDrawId(v) { return typeof v === "string" && /^[a-f0-9]{32}$/.test(v) ? v : null; }
  function newDrawId() { return trkHex(32); }
  function activeDrawId() {
    // Route-exclusive contexts first: a page load is a reveal OR
    // a manage page OR the organizer home, never two at once.
    if (revealDrawId) return revealDrawId;
    if (manageDrawId) return manageDrawId;
    if (currentDrawId) return currentDrawId;
    try { if (state && state.savedRec && validDrawId(state.savedRec.did)) return state.savedRec.did; } catch (e) {}
    return null;
  }
  function drawIdProps() {
    var d = activeDrawId();
    return d ? { draw_id: d } : {};
  }
  /* SPEC-SS-QA-ATTR-01 follow-up (Nov 13, 2026): draw_created
     fires through FA.track, whose stamps are site / internal /
     fleet_qa only — the reveal-loop attribution pair
     (attribution_src / src_draw_ref) is stamped by the app
     shell's ssStampProps onto fleetTrack events (tool_start,
     tool_complete) but never reached this event (verified live
     in PostHog: draw_created carried draw_id + fleet_qa only).
     Read the SAME source here — ssSrcAttr(), the shell's
     first-touch reader over sessionStorage ss_src_attr_v1 — so
     draw_created carries the pair exactly as tool_start does.
     Bare draw reference only, never a name or a link token;
     values re-checked against ssSrcAttr's strict charsets. */
  function srcAttrProps() {
    var out = {};
    try {
      var a = null;
      if (typeof ssSrcAttr === "function") a = ssSrcAttr();
      if (!a) {
        try {
          var stored = JSON.parse(sessionStorage.getItem("ss_src_attr_v1") || "null");
          if (stored && typeof stored === "object" && stored.src) a = stored;
        } catch (e) {}
      }
      if (a) {
        if (typeof a.src === "string" && /^[a-z0-9][a-z0-9_\-]{0,31}$/.test(a.src)) out.attribution_src = a.src;
        if (typeof a.ref === "string" && /^[A-Za-z0-9][A-Za-z0-9_\-]{3,39}$/.test(a.ref)) out.src_draw_ref = a.ref;
      }
    } catch (e) {}
    return out;
  }
  /* Gen-2 exact chain (Nov 18, 2026): parent_draw_id for
     draw_created. Two sources, in order: the landing's own
     hand-back capture (handbackParentDrawId, set by
     applyWarmState from the cover door's fragment pd, the
     stash's pd, or the remote link record's di), then the
     session attribution pair when it names a reveal (the
     card door's ?src=reveal&d= landing). A bare 32-hex draw
     id only, re-validated here; anything else stamps
     nothing, so a direct draw never carries the prop. */
  function parentDrawProps() {
    if (validDrawId(handbackParentDrawId)) return { parent_draw_id: handbackParentDrawId };
    var a = srcAttrProps();
    if (a.attribution_src === "reveal" && validDrawId(a.src_draw_ref)) return { parent_draw_id: a.src_draw_ref };
    return {};
  }
  function mergeProps(base, extra) {
    var out = {};
    Object.keys(base || {}).forEach(function (k) { out[k] = base[k]; });
    Object.keys(extra || {}).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  /* P0-5 (slim, per audit C5): stamp first-touch source + landing
     page from the EXISTING fleet_ft2 store onto draw_created.
     Words only: utm_source, else the referring hostname, else
     $direct; landing is the store's path only (the store already
     cut /s//g/ code segments at write). Never the raw referrer. */
  function firstTouchProps() {
    var out = { entry_source: "$direct" };
    try {
      var ft = JSON.parse(localStorage.getItem("fleet_ft2") || "null");
      if (ft) {
        if (typeof ft.s === "string" && ft.s) out.entry_source = ft.s.slice(0, 100);
        else if (typeof ft.r === "string" && ft.r) {
          try { var h = new URL(ft.r).hostname; if (h) out.entry_source = h.slice(0, 100); } catch (e) {}
        }
        if (typeof ft.u === "string" && ft.u) {
          try { out.entry_landing = new URL(ft.u).pathname.slice(0, 100); }
          catch (e) { out.entry_landing = ft.u.replace(/^https?:\/\/[^/]+/, "").split("?")[0].slice(0, 100); }
        }
      }
    } catch (e) {}
    if (!out.entry_landing) {
      var lp = location.pathname || "/";
      if (/^\/(s|g|e)\/[^/]/.test(lp)) lp = lp.replace(/^\/(s|g|e)\/[^/]+.*$/, "/$1/");
      out.entry_landing = lp.slice(0, 100);
    }
    return out;
  }
  /* P0-4: real funnel middle. draw_started fires once per setup
     session at the first real setup interaction; setup_completed
     fires once when the roster first holds >=3 unique names. */
  var drawStartedFired = false;
  var setupCompletedFired = false;
  function fireDrawStarted(entry) {
    if (drawStartedFired) return;
    drawStartedFired = true;
    try {
      if (typeof fleetTrack === "function") {
        fleetTrack("draw_started", { tool: "secret-santa", entry: entry || drawEntryWord(), names_mode: namesModeWord() });
      }
    } catch (e) {}
  }
  function validNameCount() {
    var seen = Object.create(null), n = 0;
    try {
      readPeople().forEach(function (pp) {
        var k = (pp.name || "").toLowerCase();
        if (k && !seen[k]) { seen[k] = true; n++; }
      });
    } catch (e) {}
    return n;
  }
  function checkSetupCompleted() {
    if (setupCompletedFired) return;
    var n = validNameCount();
    if (n < 3) return;
    setupCompletedFired = true;
    try {
      if (typeof fleetTrack === "function") {
        fleetTrack("setup_completed", { tool: "secret-santa", people_count: n });
      }
    } catch (e) {}
  }
  var namesAddedRows = Object.create(null);
  function fireNamesAddedRows(rowId) {
    if (rowId == null || namesAddedRows[rowId]) return;
    namesAddedRows[rowId] = true;
    try {
      if (typeof fleetTrack === "function") {
        // C7 shape: method rows, NO count_bucket (a 1-name bucket
        // label would read as the misleading "3-5").
        fleetTrack("names_added", { tool: "secret-santa", method: "rows" });
      }
    } catch (e) {}
  }
  function fireNamesAddedFill(method, count) {
    try {
      if (typeof fleetTrack === "function") {
        fleetTrack("names_added", { tool: "secret-santa", method: method, count_bucket: groupSizeBucket(count) });
      }
    } catch (e) {}
  }

  function trkHex(chars) {
    var rnd = CORE.rng(CORE.randomSeed());
    var out = "";
    while (out.length < chars) {
      out += Math.floor(rnd() * 4294967296).toString(16).padStart(8, "0");
    }
    return out.slice(0, chars);
  }

  function makeTrk(names) {
    var keys = Object.create(null);
    names.forEach(function (nm) { keys[nm] = trkHex(12); });
    return { d: trkHex(16), keys: keys };
  }

  // The reveal page's own progress code, read out of the
  // fragment it arrived with. Null for older links.
  function parseTrkRef() {
    var m = /[&#]t=([a-f0-9]{28})(?![a-f0-9])/.exec(location.hash || "");
    if (!m) return null;
    return { d: m[1].slice(0, 16), k: m[1].slice(16) };
  }

  function postProgress(trk, ev) {
    try {
      fetch(PROGRESS_API, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ d: trk.d, k: trk.k, e: ev }),
        keepalive: true
      }).catch(function () {});
    } catch (e) { /* progress is a bonus; the reveal never waits on it */ }
  }

  // The link a person actually receives for a new draw:
  // their short link when this draw has one, else their
  // sealed long link plus their progress code.
  function shareUrl(token, name) {
    var short = shortUrlFor(name);
    if (short) return short;
    var base = linkFor(token);
    var rec = state.savedRec;
    // SPEC-SS-AMIGO-01: the long link carries the draw's
    // language as &l=es in the fragment — the same sideband
    // pattern as the &t= progress ref (the frozen token
    // itself has no language field). The recipient's page
    // reads it in resolveEntryLang.
    var langRef = rec && isLang(rec.lang) ? "&l=" + rec.lang : "";
    if (rec && rec.trk && rec.trk.keys && rec.trk.keys[name]) {
      return base + "&t=" + rec.trk.d + rec.trk.keys[name] + langRef;
    }
    return base + langRef;
  }

  function nudgeText(rec, name, url) {
    return (TF("messages.nudge", { name: name, url: url, budget: bandDisplay(rec.bf || rec.budget) }) ||
    ("Hi " + name + " 🎅 A quick reminder from your Secret Santa organizer: " +
      "your private link is still waiting for you: " + url + " " +
      "Tap it to see who you got (budget " + (rec.bf || rec.budget) + ") \u2014 it takes seconds, and no account or email is needed \u2014 and add what you're into so your Santa gets gift ideas for you. " +
      "It shows only your match. Keep it to yourself: anyone with the link can open it."));
  }

  /* SPEC-SS-RESEND-01 (Nov 23, 2026): name-list joiner for the
     group reminder — "Ana", "Ana and Ben", "Ana, Ben, and
     Carla", localized through the packs like everything else. */
  function joinNames(names) {
    if (names.length <= 1) return names.join("");
    var and = T("manage_view.list_and") || " and ";
    if (names.length === 2) return names[0] + and + names[1];
    return names.slice(0, -1).join(", ") + "," + and + names[names.length - 1];
  }

  function buildOpensInto(box, rec, byKey, failed, hasInt, hasWrap) {
    box.innerHTML = "";
    var wrap = make("div", "pstrip opensview");
    wrap.setAttribute("data-fyg-watch", "");
    wrap.appendChild(make("p", "pline", T("progress.who_opened_title") || "Who has opened their link"));
    if (failed) {
      wrap.appendChild(make("p", "hint",
        (!box || box.id !== "manageOpens")
          ? (T("progress.could_not_check_saved") || "Could not check just now. Your links still work: check again in a bit.")
          : (T("progress.could_not_check_manage") || "Could not check just now. Your links still work: check again in a bit.")));
    } else {
      var opened = 0, seen = 0;
      rec.names.forEach(function (nm) {
        var e = byKey[rec.trk.keys[nm]];
        if (e && e.r) { opened++; seen++; }
        else if (e && e.o) { opened++; }
      });
      wrap.appendChild(make("p", null,
        TF("progress.opened_summary", { opened: opened, total: rec.names.length, seen: seen }) ||
        (opened + " of " + rec.names.length + " have opened · " + seen + " saw their match")));
      var bar = make("div", "pbar");
      var fill = make("div", "pfill");
      fill.style.width = (rec.names.length ? Math.round(opened / rec.names.length * 100) : 0) + "%";
      bar.appendChild(fill);
      wrap.appendChild(bar);
      // Wrapped tally (SPEC-SS-WRAPPED-01): the organizer's
      // second count, fed by the wrapped-status booleans
      // only. Shown only when that read landed — a failed
      // read leaves the strip exactly as it was.
      if (hasWrap) {
        var wcount = 0;
        rec.names.forEach(function (nm) { if (hasWrap[nm]) wcount++; });
        wrap.appendChild(make("p", null,
          TF("manage_view.wrapped_summary", { wrapped: wcount, total: rec.names.length }) ||
          (wcount + " of " + rec.names.length + " gifts wrapped")));
      }
      rec.names.forEach(function (nm) {
        var e = byKey[rec.trk.keys[nm]];
        var row = make("div", "prow");
        row.appendChild(make("span", "pname", nm));
        if (e && e.r) row.appendChild(make("span", "pchip seen", T("progress.seen_chip") || "Saw their match"));
        else if (e && e.o) row.appendChild(make("span", "pchip opened", T("progress.opened_chip") || "Opened"));
        // The first-opened timestamp beside the chip — the same
        // read receipt the manage page already shows
        // (SPEC-SS-MANAGEFIX-01), now on the saved-draw opens
        // strip too (Nov 20, 2026, from Prototype A).
        if (e && (e.r || e.o)) {
          var whenS = openWhen(e.r || e.o);
          if (whenS) row.appendChild(make("span", "ptime", whenS));
        }
        else {
          row.appendChild(make("span", "pchip", T("progress.not_opened_chip") || "Not opened yet"));
          var link = null;
          rec.links.forEach(function (l) { if (l.for === nm) link = l; });
          if (link) {
            var url = shareUrl(link.token, nm);
            var nb = make("button", "altbtn pact-primary", TF("messages.copy_nudge_for", { name: nm }) || ("Copy a nudge for " + nm));
            nb.type = "button";
            nb.addEventListener("click", function () {
              trackShare("clipboard", "message", nm); copyText(nudgeText(rec, nm, url), nb, TF("share.confirm_nudge_copied", { name: nm }) || ("Copied " + nm + "\u2019s nudge \u2014 paste it anywhere."));
            });
            row.appendChild(nb);
          }
        }
        // SPEC-SS-INTERESTS-01: same boolean as the manage
        // page — that this person added interests, never what.
        if (hasInt && hasInt[nm]) {
          row.appendChild(make("span", "pchip intadded", T("manage_view.interests_added_chip") || "Interests added"));
        }
        // SPEC-SS-WRAPPED-01: the same boolean discipline as
        // the interests chip — that this person marked their
        // gift wrapped, beside their opened state.
        if (hasWrap && hasWrap[nm]) {
          row.appendChild(make("span", "pchip wrapped", T("manage_view.wrapped_chip") || "Wrapped"));
        }
        wrap.appendChild(row);
      });
    }
    var again = make("button", "secondary", T("progress.check_again") || "Check again");
    again.type = "button";
    again.style.marginTop = "10px";
    again.addEventListener("click", function () { renderOpensInto(box, rec); });
    wrap.appendChild(again);
    wrap.appendChild(make("p", "hint",
      (!box || box.id !== "manageOpens")
        ? (T("progress.opens_only_note_saved") || "Opens only.")
        : (T("progress.opens_only_note_manage") || "Opens only.")));
    box.appendChild(wrap);
  }

  function renderOpensInto(box, rec) {
    if (!box) return;
    if (!rec || !rec.trk) { box.innerHTML = ""; return; }
    box.innerHTML = "";
    var wrap = make("div", "pstrip opensview");
    wrap.setAttribute("data-fyg-watch", "");
    wrap.appendChild(make("p", "pline", T("progress.who_opened_title") || "Who has opened their link"));
    wrap.appendChild(make("p", "hint", T("progress.checking") || "Checking…"));
    box.appendChild(wrap);
    // SPEC-SS-INTERESTS-01: when the saved record carries the
    // short-link codes, the interests booleans load beside the
    // progress read (keyed by name here, by code at the API).
    var hasIntByName = null;
    var intDone = Promise.resolve();
    if (rec.sl && rec.sl.m && rec.sl.codes) {
      intDone = fetch(GROUPS_API + "/" + encodeURIComponent(rec.sl.m) + "/interests-status")
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && Array.isArray(d.people)) {
            var byCode = {};
            d.people.forEach(function (p) { byCode[p.c] = !!p.has; });
            hasIntByName = {};
            rec.names.forEach(function (nm) { if (byCode[rec.sl.codes[nm]]) hasIntByName[nm] = true; });
          }
        })
        .catch(function () {});
    }
    // SPEC-SS-WRAPPED-01: the wrapped booleans load beside
    // the interests booleans, keyed by name here, by code at
    // the API; either read failing leaves the strip exactly
    // as it rendered before this feature.
    var hasWrapByName = null;
    var wrapDone = Promise.resolve();
    if (rec.sl && rec.sl.m && rec.sl.codes) {
      wrapDone = fetch(GROUPS_API + "/" + encodeURIComponent(rec.sl.m) + "/wrapped-status")
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && Array.isArray(d.people)) {
            var byCodeW = {};
            d.people.forEach(function (p) { byCodeW[p.c] = !!p.wrapped; });
            hasWrapByName = {};
            rec.names.forEach(function (nm) { if (byCodeW[rec.sl.codes[nm]]) hasWrapByName[nm] = true; });
          }
        })
        .catch(function () {});
    }
    fetch(PROGRESS_API + "?d=" + encodeURIComponent(rec.trk.d) +
      "&ks=" + encodeURIComponent(rec.names.map(function (nm) { return rec.trk.keys[nm]; }).join(",")))
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        return Promise.all([intDone, wrapDone]).then(function () { buildOpensInto(box, rec, (data && data.p) || {}, false, hasIntByName, hasWrapByName); });
      })
      .catch(function () {
        Promise.all([intDone, wrapDone]).then(function () { buildOpensInto(box, rec, null, true, hasIntByName, hasWrapByName); });
      });
  }

  function copyText(text, btn, doneLabel) {
    function done() {
      var old = btn.textContent;
      btn.textContent = doneLabel;
      setTimeout(function () { btn.textContent = old; }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        window.prompt(T("share.copy_prompt_fallback") || "Copy this link:", text);
      });
    } else {
      window.prompt(T("share.copy_prompt_fallback") || "Copy this link:", text);
    }
  }

  function renderShare(tokens) {
    // Duplicate-name warning (SEC-1: null-prototype seen-set,
    // same fix as hasDuplicateNames)
    var seen = Object.create(null), dupe = false;
    state.people.forEach(function (p) {
      var k = p.name.trim().toLowerCase();
      if (seen[k]) dupe = true;
      seen[k] = true;
    });
    var warn = el("dupeWarn");
    if (dupe) {
      warn.textContent = T("share.dupe_warning") || "Two people share a name. Check each link twice.";
      warn.hidden = false;
    } else {
      warn.hidden = true;
    }
    var threeNote = el("threePersonNote");
    if (threeNote) threeNote.hidden = tokens.length !== 3;
    // SEC-2: n=4 with a keep-apart pair always leaks one other
    // match — disclose it exactly in that setup, nowhere else.
    var fourNote = el("fourPersonNote");
    if (fourNote) {
      var pairCount = state.lastDraw && typeof state.lastDraw.pairCount === "number"
        ? state.lastDraw.pairCount : 0;
      fourNote.hidden = !(tokens.length === 4 && pairCount >= 1);
    }
    // SEC-3: after a redraw, warn that old links still work.
    var redrawWarn = el("redrawWarn");
    if (redrawWarn) redrawWarn.hidden = !(state.lastDraw && state.lastDraw.isRedraw);
    var box = el("shareCards");
    box.innerHTML = "";
    box.classList.toggle("env-many", tokens.length > 12);
    guardKitMsgs = {};
    var rawGroupName = groupNameValue();
    var groupName = rawGroupName || "Secret Santa";
    var bandLabel = BANDS.filter(function (b) { return b.id === state.band; })[0].label;
    // SPEC-SS-BUDGETFREE-01: messages on this screen speak the
    // organizer's own budget words when they typed them; the
    // band label underneath stays the fallback band.
    var bandShown = (state.savedRec && state.savedRec.bf) || bandLabel;
    // SPEC-SS-COLDQA-01 (Nov 9, 2026): one fact, one place — the receipt
    // (on the manage page since Checkpoint-2 P2) is the single statement
    // of group / date / count / budget. The old summary line printed
    // group, count and budget a second time, so it stays empty + hidden.
    el("drawSummary").textContent = "";
    el("drawSummary").hidden = true;
    // Order (Nov 30, 2026): the organiser panel first (group
    // announcement + manage link), then the per-person cards,
    // then copy-all as a secondary action.
    var ownWiz = state.savedRec ? kitOwnName(state.savedRec) : "";
    box.appendChild(organiserPanelEl(rawGroupName || null, bandShown, state.savedRec));
    tokens.forEach(function (t) {
      var link = shareUrl(t.token, t.giver);
      var card = make("div", "sharecard");
      card.setAttribute("data-for", t.giver);
      card.setAttribute("data-fyg-watch", "");
      card.appendChild(kitEnvelope(t.giver, !!(ownWiz && t.giver === ownWiz)));
      var row = make("div", "row");
      var msg = rawGroupName
        ? (TF("messages.per_person_with_group", { group: groupName, budget: bandDisplay(bandShown), url: link, name: t.giver }) ||
          ("Hi " + t.giver + "! 🎅 You're in — " + groupName + " Secret Santa is on, budget " + bandShown +
            ".\nHere's your private link: " + link + "\nTap it to reveal who you got, and add what you're into so your Santa gets gift ideas for you. It takes seconds — no account or email needed. It shows only your match. Keep it to yourself: anyone with the link can open it."))
        : (TF("messages.per_person_no_group", { budget: bandDisplay(bandShown), url: link, name: t.giver }) ||
          ("Hi " + t.giver + "! 🎅 You're in — Secret Santa is on, budget " + bandShown +
            ".\nHere's your private link: " + link + "\nTap it to reveal who you got, and add what you're into so your Santa gets gift ideas for you. It takes seconds — no account or email needed. It shows only your match. Keep it to yourself: anyone with the link can open it."));
      guardKitMsgs[t.giver] = msg;
      // SPEC-SS-OWNCARD-01 / SPEC-SS-ONEMSG-01: same action builder
      // as the saved-draw kit — own card See my match / Copy my
      // link, everyone else the single full-message button.
      kitActions(row, t.giver, msg, link, !!(ownWiz && t.giver === ownWiz));
      card.appendChild(row);
      if (!(ownWiz && t.giver === ownWiz) && state.savedRec && sharedList(state.savedRec).indexOf(t.giver) !== -1) {
        card.appendChild(sharedMarkEl());
      }
      box.appendChild(card);
    });
    box.appendChild(copyAllCard(tokens.map(function (t) {
      return { name: t.giver, token: t.token };
    })));
    armExitGuard(tokens);
  }

  /* Setup link prefill (gate fix loop, Nov 3, 2026). The
     #setup= fragment — lifted out of the address by the head
     script in index.html before analytics load, and held on
     window.__SS_SETUP — carries a group's setup from the
     ChatGPT connector: group name, budget band, roster, and
     keep-apart pairs. It is applied to the very form a
     hand-typed setup uses. Nothing is drawn here and no match
     exists; the draw still runs only when the organizer taps
     Draw, in this browser, as always. A payload core rejects
     is ignored whole — the organizer just gets the empty
     form. */
  function applySetup(payload) {
    // SPEC-SS-CONVERGE-01: a connector setup link prefills the
    // module's form now — roster, group, band and keep-apart pairs
    // all ride the bridge (pairs land as index pairs, shown open).
    if (!HAS_WIZARD) {
      var sp = { names: (payload.n || []).slice(0, MAX_PEOPLE) };
      if (payload.g) sp.group = payload.g;
      if (payload.b) sp.band = payload.b;
      if (payload.x && payload.x.length) sp.pairs = payload.x;
      vdApply(sp);
      return;
    }
    if (payload.g) {
      var gInput = el("groupName");
      if (gInput) gInput.value = payload.g;
    }
    if (payload.b) {
      state.band = payload.b;
      var chipBox = el("budgetChips");
      Array.prototype.forEach.call(chipBox.children, function (c, i) {
        c.setAttribute("aria-pressed", BANDS[i].id === state.band ? "true" : "false");
      });
      var askBand = el("askBand");
      if (askBand) askBand.value = state.band;
    }
    var rows = el("peopleRows");
    rows.innerHTML = "";
    var rowIds = [];
    payload.n.forEach(function (name) {
      var row = personRow();
      row.querySelector(".pname").value = name;
      rows.appendChild(row);
      rowIds.push(Number(row.dataset.rowId));
    });
    state.people = readPeople().filter(function (p) { return p.name.length > 0; });
    if (state.people.length) fireNamesAddedFill("prefill", state.people.length);
    if (payload.x && payload.x.length) {
      payload.x.forEach(function (pair) {
        state.apart.add(pairKey(rowIds[pair[0]], rowIds[pair[1]]));
      });
      renderRestrictions();
    }
    updatePeopleCount();
  }

  /* Warm state (Nov 7, 2026, santa-loop #1): a recipient who
     tapped the reveal page's hand-back lands with ?via=own plus
     the two open facts from their draw — g (group name) and b
     (budget band id). Render the tool warm: budget chip pre-
     selected to b, group-name field prefilled with g (fully
     editable and clearable; a draw for a different group just
     types over it), and the recipient-aware head line in place
     of the plain one. Fires own_draw_warm_shown once, so the
     funnel reads arrival → warm-shown → start. The values are
     read from this page's query only, validated against the
     site's own band list and the form's own 40-char name limit,
     and never sent anywhere — the fleet scrubber already cuts
     the address down to the via kind word before any event. */
  /* Creator prefill (Addendum 2066): fill the name rows from
     a roster — the draw a recipient just peeked in, a saved
     draw run back, the manage page's group. Same row shape
     the sample draft uses; nothing is drawn until the person
     taps Draw. Returns how many names landed. */
  function fillPeopleForm(names) {
    var clean = [];
    (names || []).forEach(function (n) {
      var v = truncateName(cleanName(String(n || "")).trim(), 40);
      if (v && clean.indexOf(v) === -1) clean.push(v);
    });
    clean = clean.slice(0, MAX_PEOPLE);
    if (!clean.length) return 0;
    // SPEC-SS-CONVERGE-01: the module's rows take the roster now;
    // its own input events fire the funnel's names_added.
    if (!HAS_WIZARD) { vdApply({ names: clean }); return clean.length; }
    var box = el("peopleRows");
    if (!box) return 0;
    box.innerHTML = "";
    clean.forEach(function (nm) {
      var row = personRow();
      row.querySelector(".pname").value = nm;
      box.appendChild(row);
    });
    hideErr("err2");
    updatePeopleCount();
    noteNamesMode("rows");
    setEntryMode("rows");
    fireNamesAddedFill("prefill", clean.length);
    return clean.length;
  }

  function showPrefillNote(text) {
    // SPEC-SS-CONVERGE-01: the note line lives in the module's card now.
    if (!HAS_WIZARD) { vdApply({ note: text }); return; }
    var note = el("prefillNote");
    if (!note) return;
    note.querySelector("p").innerHTML = "";
    note.querySelector("p").appendChild(document.createTextNode(text));
    note.hidden = false;
  }

  function bandIdForLabel(label) {
    var id = "";
    BANDS.forEach(function (x) { if (x.label === label) id = x.id; });
    return id;
  }

  /* Run it back (Addendum 2066): a returning organizer's
     last group, one tap back into the form — names, group
     and budget filled, landing on the names step ready to
     draw. Nothing is drawn until they tap Draw. */
  function runItBack(prefill, source) {
    applyBand(prefill.b || "");
    if (prefill.bf) applyBudgetFree(prefill.bf);
    var gn = el("groupName");
    if (gn && prefill.g) gn.value = Array.from(String(prefill.g)).slice(0, 40).join("");
    // SPEC-SS-CONVERGE-01: the module's group field takes it now.
    if (!HAS_WIZARD && prefill.g) vdApply({ group: Array.from(String(prefill.g)).slice(0, 40).join(""), groupForce: true });
    var n = fillPeopleForm(prefill.names || []);
    if (n >= 3) {
      showPrefillNote(T("saved_draw.prefill_last_group") || "Your last group, filled in: names, group and budget. Change anything, then draw.");
      showStep(2);
    } else {
      showStep(1);
    }
    try {
      if (typeof fleetTrack === "function") fleetTrack("run_it_back", { tool: "secret-santa", source: source === "manage" ? "manage" : "saved-draw" });
    } catch (e) {}
    setStartSource(source === "manage" ? "manage-runback" : "saved-runback");
    var tool = el("tool");
    if (tool) tool.scrollIntoView();
  }

  function applyBand(bandId) {
    if (!bandId) return;
    // SPEC-SS-CONVERGE-01: the module's chips take the band now.
    if (!HAS_WIZARD) { vdApply({ band: bandId }); return; }
    // A band prefill (run it back, a saved draw) is a band
    // draw: free-text mode clears so the form shows one budget.
    state.bandFree = false;
    paintBudgetFree();
    state.band = bandId;
    var box = el("budgetChips");
    if (box) {
      Array.prototype.forEach.call(box.children, function (c, i) {
        c.setAttribute("aria-pressed", BANDS[i].id === state.band ? "true" : "false");
      });
    }
    var askBand = el("askBand");
    if (askBand) askBand.value = state.band;
  }

  function applyWarmState() {
    try {
      var q = new URLSearchParams(location.search);
      if (q.get("via") !== "own") return;
      var g = q.get("g") || "";
      var b = q.get("b") || "";
      var sParam = q.get("s") || "";
      /* HANDBACK-FRAGMENT: current handback hrefs carry the stamp
         in the fragment ("#tool&s=..."); read it from there when
         the query has none. The query read above stays first, so
         legacy handback URLs already shared with ?s= (the Release
         C form) land identically — stamp check, remote roster
         fetch, and revoked-code degrade are all downstream of
         this one value and unchanged. */
      if (!sParam) {
        var _shm = /[&#]s=([A-Za-z0-9]{8}|h[a-f0-9]{8})(?![A-Za-z0-9])/.exec(location.hash || "");
        if (_shm) sParam = _shm[1];
      }
      /* Gen-2 exact chain (Nov 18, 2026): the cover door's
         fragment also carries pd, the parent draw's id (see
         the reveal hand-back). Read it here, beside s, before
         replaceState strips the fragment below. Fragment
         only: pd never existed in a query form. */
      var pdParam = "";
      var _pdm = /[&#]pd=([a-f0-9]{32})(?![a-f0-9])/.exec(location.hash || "");
      if (_pdm) pdParam = _pdm[1];
      /* RELEASE C / gate condition C-2: g and s are now consumed
         into locals — strip them from the address bar and the
         history entry at once, on every path (stash, remote
         fetch, success or degrade), so neither the group name
         nor the private code persists in the visible URL. */
      try { history.replaceState(null, "", "/?via=own#tool"); } catch (e) {}
      var bandOk = BANDS.some(function (x) { return x.id === b; });
      /* Prefill stash (Addendum 2066): a roster left on this
         device by a reveal (recipient -> creator) or by the
         manage page's run-it-back. One-shot and a week stale
         at most; names only ever live on this device. */
      var stash = null;
      try { stash = JSON.parse(localStorage.getItem("ss_prefill_v1") || "null"); } catch (e) {}
      if (stash && (!Array.isArray(stash.names) ||
          (!stash.names.length && stash.source !== "manage-another-group") ||
          (stash.ts && Date.now() - stash.ts > 7 * 24 * 3600 * 1000))) stash = null;
      /* Stash stamp check (SPEC-SS-GEN2-STASH-CLOBBER-01): a
         hand-back stash is stamped with its source link's
         identity and the hand-back href carries the same stamp
         in `s`. A mismatch means the single stash slot now
         belongs to a DIFFERENT draw than the one this landing
         came from (a second reveal overwrote it) \u2014 ignore it
         rather than mixing one draw's group and budget with
         another's roster. Manage stashes carry no stamp and
         their landings carry no `s`: unchanged. A hand-back
         landing with no `s` (a pre-stamp href) keeps the old
         behavior. */
      if (stash && sParam &&
          (stash.source === "handback-roster" || stash.source === "handback-pair") &&
          stash.stamp !== sParam) stash = null;
      var prefillSource = "none";
      if (stash && (stash.source === "handback-roster" || stash.source === "handback-pair" ||
          stash.source === "manage-runback" || stash.source === "manage-another-group")) prefillSource = stash.source;
      if (stash) {
        if (!g && stash.g) g = String(stash.g);
        if (!bandOk && stash.b && BANDS.some(function (x) { return x.id === stash.b; })) {
          b = stash.b;
          bandOk = true;
        }
      }
      /* Gen-2 exact chain: the parent draw for this landing.
         Fragment pd wins; the stash's own pd is the
         same-device reinforcement. A stash nulled by the
         stamp check above donates nothing — its pd belongs
         to another draw. The remote fetch below can still
         supply the parent from the link record's di when
         both are missing. */
      var hbParent = validDrawId(pdParam) || (stash && validDrawId(stash.pd)) || null;
      /* Roster carry (SPEC-SS-GEN2-ROSTER-CARRY-01): a short-link
         hand-back whose stash did not survive (another browser,
         a chat app's webview, a second device) can still land
         warm \u2014 the href's own code fetches the link record,
         whose names ride beside the payload, and those names
         become the roster prefill under the source word
         handback-roster-remote. The code is the only thing in
         the URL; names never appear in any URL, event, or log.
         A bogus or expired code degrades to exactly the old
         pair/blank landing, with no error shown. */
      var remoteCode = null;
      if (/^[A-Za-z0-9]{8}$/.test(sParam) &&
          !(stash && stash.names && stash.names.length >= 2)) remoteCode = sParam;
      if (!g && !bandOk && !stash && !remoteCode) return;
      var finished = false;
      function finish(remoteNames) {
        if (finished) return;
        finished = true;
        if (!g && !bandOk && !stash && !(remoteNames && remoteNames.length >= 2)) return;
        if (bandOk) {
          // SPEC-SS-CONVERGE-01: the module's chips take the band now.
          if (!HAS_WIZARD) { vdApply({ band: b }); }
          else {
            state.band = b;
            var box = el("budgetChips");
            Array.prototype.forEach.call(box.children, function (c, i) {
              c.setAttribute("aria-pressed", BANDS[i].id === state.band ? "true" : "false");
            });
            var askBand = el("askBand");
            if (askBand) askBand.value = state.band;
          }
        }
        // SPEC-SS-BUDGETFREE-01: a free-text source draw lands
        // with its own words in the Other field, not the
        // fallback band — the stash carries bf beside the band.
        if (stash && stash.bf) applyBudgetFree(stash.bf);
        if (g) {
          var gn = el("groupName");
          if (gn && !gn.value) gn.value = Array.from(String(g)).slice(0, 40).join("");
          // SPEC-SS-CONVERGE-01: the module's group field takes it
          // (its bridge likewise never overwrites a filled field).
          if (!HAS_WIZARD) vdApply({ group: Array.from(String(g)).slice(0, 40).join("") });
        }
        var effNames = null, effSource = prefillSource;
        if (remoteNames && remoteNames.length >= 2) { effNames = remoteNames; effSource = "handback-roster-remote"; }
        else if (stash && stash.names.length >= 2) effNames = stash.names;
        var isHandback = effSource === "handback-roster" || effSource === "handback-pair" || effSource === "handback-roster-remote";
        var rosterFilled = 0;
        if (effNames) {
          /* SPEC-SS-REVEALBATCH-01 (Nov 23, 2026): a hand-back
             landing no longer applies the names — not the stash's
             roster, not the pair, not the remotely fetched one.
             A recipient's link must never become a roster channel:
             the clicker lands in an empty form, in view and (on
             fine pointers) focused, and types their own group.
             The stash is still spent, the source words and the
             parent chain still record the hand-back, and the
             group/budget carry above is untouched (both are
             printed on the recipient's own reveal already). The
             organizer's own manage landings (run-it-back,
             another-group) keep their prefill exactly as before. */
          if (!isHandback) {
            rosterFilled = fillPeopleForm(effNames);
            if (rosterFilled >= 3) {
              showPrefillNote(T("saved_draw.prefill_from_draw") || "Filled in from the draw you were in, the same names, group and budget. Change anything, then draw.");
            } else if (rosterFilled === 2) {
              showPrefillNote(T("saved_draw.prefill_two_names") || "Two names filled in from the link you opened. Add the rest of your group, then draw.");
            }
          }
          try { localStorage.removeItem("ss_prefill_v1"); } catch (e) {}
        }
        // SPEC-SS-CONVERGE-01: no step-1 head in the module's card;
        // the warm title rides the prefill note line instead (the
        // another-group landing folds its line into the same note).
        if (!HAS_WIZARD) {
          var wt = effSource === "manage-another-group"
            ? (T("mine.another_group_title") || "A draw for another group.")
            : (g ? (TF("step1.warm_title_group", { group: g }) || ("Run it for " + g + ", or any group."))
                 : (T("step1.warm_title_plain") || "Your turn to run the draw."));
          if (effSource === "manage-another-group") {
            wt += " " + (T("mine.another_group_landing_line") || "Your budget carried over from your other draw. Add this group's name and names: nobody will see who anyone got.");
          }
          vdApply({ note: wt });
        }
        var wh = el("warmHead");
        if (wh) {
          el("warmTitle").textContent = g
            ? (TF("step1.warm_title_group", { group: g }) || ("Run it for " + g + ", or any group."))
            : (T("step1.warm_title_plain") || "Your turn to run the draw.");
          if (effSource === "manage-another-group") {
            // Another-group landing (NEW IDEA 02): budget carried,
            // names and group deliberately blank \u2014 say exactly that,
            // never the roster copy above, and spend the stash.
            try { localStorage.removeItem("ss_prefill_v1"); } catch (e) {}
            el("warmTitle").textContent = T("mine.another_group_title") || "A draw for another group.";
            var wp = wh.querySelector("p");
            if (wp) wp.textContent = T("mine.another_group_landing_line") || "Your budget carried over from your other draw. Add this group's name and names: nobody will see who anyone got.";
          }
          /* RELEASE C / P2-1: the warm interstitial copy (the
             #warmHead paragraph) is flagged OFF in the hand-back
             click path — the landing is the draw setup itself,
             headed by the warm title line only. The paragraph and
             this flag stay in place so the old treatment restores
             by revert. The manage another-group landing keeps its
             own line, set in the branch above. */
          if (effSource !== "manage-another-group") {
            var whP = wh.querySelector("p");
            if (whP) whP.hidden = true;
          }
          wh.hidden = false;
          var st = el("step1Title");
          if (st) st.hidden = true;
        }
        if (effSource !== "none") setStartSource(effSource);
        // Gen-2 exact chain (Nov 18, 2026): a consumed hand-back
        // landing fixes the parent for every draw this session
        // goes on to create. The var feeds this shell's own
        // draw_created (parentDrawProps); the bridge call hands
        // it to the module, whose draw_created is the live
        // path; and the session attribution store gains the
        // pair when it holds none, so shell-stamped events
        // agree. First touch still wins: an existing stored
        // pair is never overwritten.
        if (hbParent && (effSource === "handback-roster" || effSource === "handback-pair" || effSource === "handback-roster-remote")) {
          handbackParentDrawId = hbParent;
          try {
            if (!JSON.parse(sessionStorage.getItem("ss_src_attr_v1") || "null")) {
              sessionStorage.setItem("ss_src_attr_v1", JSON.stringify({ src: "reveal", ref: hbParent }));
            }
          } catch (e) {}
          if (!HAS_WIZARD) { try { vdApply({ parentDrawId: hbParent }); } catch (e) {} }
        }
        // H1: handback_clicked fires HERE, once, from the landing
        // document — a handback stash consumed, or a remote-roster
        // landing, is the click that survived. Manage landings and
        // degraded/bogus landings fire nothing.
        if (effSource === "handback-roster" || effSource === "handback-pair" || effSource === "handback-roster-remote") {
          try {
            if (typeof fleetTrack === "function") {
              var hbSurface = (stash && stash.surface) || "remote";
              fleetTrack("handback_clicked", { tool: "secret-santa", surface: hbSurface, placement: hbSurface === "card" ? "lower" : hbSurface, prefill: effSource });
            }
          } catch (e) {}
        }
        try {
          if (typeof fleetTrack === "function") {
            fleetTrack("own_draw_warm_shown", { tool: "secret-santa", prefill_source: effSource, roster_filled: rosterFilled >= 3 ? "3+" : (rosterFilled === 2 ? 2 : 0) });
          }
        } catch (e) {}
        // A full roster means the names step IS the start:
        // land there, one tap from the draw (Addendum 2066).
        // H2(2): a filled pair lands there too — its two names
        // live in this step's form, with the two-names note above.
        if (rosterFilled >= 2) showStep(2);
        /* HANDBACK-FRAGMENT: a data-carrying fragment ("tool&s=")
           no longer matches the #tool element id, so the browser's
           native fragment scroll does not fire on this landing.
           Restore it explicitly (same pattern as runItBack). */
        var toolEl = el("tool");
        if (toolEl) toolEl.scrollIntoView();
        /* SPEC-SS-REVEALBATCH-01: the hand-back landing itself.
           Era-wide, only 6 of 24 handback_clicked persons reached
           tool_start: the landing scrolled to the section top and
           stopped — no focus, the form not necessarily in view,
           and (until today) a prefilled roster doing the asking.
           Now every hand-back landing (a consumed one, or a
           degraded one carrying the door's s/pd params with no
           surviving stash) ends INSIDE the form: the module's
           shared scroll helper lands it, a fine-pointer device
           focuses the first name field once the scroll settles
           (the Nov 23 sample-scroll discipline), and the module
           is told this session's first draw starts from a
           hand-back, so tool_start carries start_source
           "handback" and the click-to-start conversion is
           countable. Manage landings are not hand-backs and keep
           the plain scroll above. */
        if (isHandback || sParam || pdParam) {
          if (!HAS_WIZARD) { try { vdApply({ startSource: "handback" }); } catch (e) {} }
          landInDrawForm();
        }
      }
      if (remoteCode) {
        fetch(LINKS_API + "/" + encodeURIComponent(remoteCode))
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            var names = null;
            if (data) {
              if (!hbParent && validDrawId(data.di)) hbParent = data.di;
              if (!g && data.p && data.p.g) g = Array.from(String(data.p.g)).slice(0, 40).join("");
              if (!bandOk && data.p && data.p.b) {
                var rb = bandIdForLabel(data.p.b);
                if (rb) { b = rb; bandOk = true; }
              }
              if (Array.isArray(data.n)) {
                var rr = [];
                data.n.forEach(function (n) {
                  var v = cleanName(String(n || "")).trim();
                  if (v && rr.indexOf(v) === -1) rr.push(v);
                });
                if (rr.length >= 2) names = rr.slice(0, MAX_PEOPLE);
              }
            }
            finish(names);
          })
          .catch(function () { finish(null); });
      } else {
        finish(null);
      }
    } catch (e) {}
  }

  /* ---------- Short-link reveal + manage view ---------- */

  // Roster handed from a short-link record to initReveal
  // (Addendum 2066): the group names stored beside the
  // payload, used only to prefill the recipient's own draw.
  var revealRoster = null;

  // Which door this reveal came through (SPEC-SS-MEASURE-02):
  // set by the two boot paths before initReveal runs — a fixed
  // kind word only, never the code, never the path.
  var revealLinkSource = null;

  // The short-link code this reveal arrived through (gen-2
  // roster carry, SPEC-SS-GEN2-ROSTER-CARRY-01): set by
  // initShortReveal before initReveal runs; null for long
  // links. Held on this page only, exactly like PATH_CODE —
  // never an event prop, never rendered as text.
  var revealShortCode = null;

  // Peek hook (SPEC-SS-GEN2-MEASURE-01): set by initReveal's
  // hand-back block; the Peek handler calls it once so the
  // card surface's handback_shown is counted at the moment
  // the card actually opens, not at cover render.
  var revealHandbackCardShown = null;

  /* Reveal back control (Nov 26, 2026, Billy's dogfood: "no back
     button after a creator sees their match"). One button at the
     top of the revealed card, three modes, resolved by each
     initReveal:
     - "draw": this link is the organizer's own (the token's you
       matches its o) — the results screen lives in the tab that
       opened this one, so the button closes this tab and lands
       back on it untouched (same shared marks, counter, scroll).
       If the browser refuses the close, it falls back to the
       home page, whose saved-draw section renders this draw.
     - "group": the reveal was claimed from the in-page group
       list — the button returns to that list (state intact).
     - "seal": a recipient on their own link — the button
       re-seals the envelope (presentation only; the opened
       accounting fired at the first tap and never refires). */
  var revealBackMode = "seal";
  var revealBackGroupFn = null;
  var revealGroupReturn = null; // set by the group claim gate just before initReveal
  var revealResealFn = null;     // set by each initReveal; presentation only
  var revealBackWired = false;
  function onRevealBack() {
    if (revealBackMode === "group" && revealBackGroupFn) {
      if (revealResealFn) revealResealFn();
      revealBackGroupFn();
      return;
    }
    if (revealBackMode === "draw") {
      window.close();
      // If the close was refused (this tab was not opened by the
      // results page), the timer still runs and takes the
      // organizer home to their saved draw instead.
      setTimeout(function () { location.href = "/"; }, 350);
      return;
    }
    if (revealResealFn) revealResealFn();
  }

  // A short-link arrival counts exactly like a long-link
  // arrival (SPEC-SHARE-MEASURE-1 rules, mirrored): once
  // per recipient device, never the organizer's own
  // previews within 24 hours of their draw.
  function trackShortArrival() {
    try {
      if (typeof fleetTrack !== "function") return;
      var orgTs = 0, seen = null;
      try { orgTs = parseInt(localStorage.getItem("ss_organizer_v1") || "0", 10) || 0; } catch (e) {}
      try { seen = localStorage.getItem("ss_arrived_v1"); } catch (e) {}
      if (!seen && (Date.now() - orgTs) > 24 * 60 * 60 * 1000) {
        try { localStorage.setItem("ss_arrived_v1", "1"); } catch (e) {}
        fleetTrack("share_arrival", mergeProps({ tool: "secret-santa", via: "short-link", link_type: "private" }, drawIdProps()));
      }
    } catch (e) {}
  }

  function initShortReveal(code) {
    el("organizer").hidden = true;
    hideWorksWithAi();
    var rev = el("reveal");
    rev.hidden = false;
    el("coverLine").textContent = T("reveal.opening_link") || "Opening your private link…";
    var pb = el("peekBtn");
    if (pb) pb.hidden = true;
    fetch(LINKS_API + "/" + encodeURIComponent(code))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        // SPEC-SS-MANAGEFIX-01: a removed person's record is a
        // tombstone — the draw was updated, never a stale match.
        if (data && data.gone === true) { showDrawUpdated(data.l); return; }
        if (!data || !data.p) throw new Error("gone");
        var trk = null;
        if (data.t && /^[a-f0-9]{28}$/.test(data.t)) {
          trk = { d: data.t.slice(0, 16), k: data.t.slice(16) };
        }
        revealDrawId = validDrawId(data.di) ? data.di : null;
        trackShortArrival();
        // The identical reveal the long link runs — same
        // cover, same one-tap Peek, same gift picks, same
        // progress notes (the stored ref rides along).
        revealRoster = null;
        if (Array.isArray(data.n)) {
          var rr = data.n.map(function (n) { return cleanName(String(n || "")).trim(); }).filter(Boolean);
          if (rr.length >= 3) revealRoster = rr.slice(0, MAX_PEOPLE);
        }
        revealLinkSource = "short-link";
        revealShortCode = code;
        // SPEC-SS-AMIGO-01: the payload's language wins before
        // the reveal renders — a Spanish draw's recipient never
        // sees an English cover, not even for one frame.
        if (isLang(data.p.l)) setLang(data.p.l);
        // SPEC-SS-INTERESTS-01: the fresh link response also
        // carries the viewer's own interests (oi) and their
        // match's (mi) — the reveal's interests block and
        // re-deal read them from here, nowhere else.
        var extra = { oi: data.oi || null, mi: data.mi || null, di: data.di || null,
          // SPEC-SS-WRAPPED-01: the viewer's own wrapped mark
          // rides the same object — the reveal's wrapped
          // toggle reads it from here, nowhere else.
          ow: data.ow === true,
          // SPEC-SS-ASKQ-01: the viewer's question threads —
          // qo is what they asked their match (with answers),
          // qi is what their Santa asked them.
          qo: Array.isArray(data.qo) ? data.qo : [],
          qi: Array.isArray(data.qi) ? data.qi : [] };
        function go(skip) {
          extra.skipCeremony = !!skip;
          initReveal(data.p, trk, extra);
          if (pb) pb.hidden = !!skip;
        }
        /* SPEC-SS-REVEALBATCH-01: before the reveal renders,
           ask the progress service whether this link was
           already unwrapped on an earlier visit (its record
           carries a reveal stamp — the same record the manage
           page's open counts read). The check runs BEFORE
           initReveal posts this visit's own open note, so it
           can only see earlier visits. Any failure or a slow
           answer degrades to the full ceremony — the reveal
           never waits on it and never errors on it. */
        if (!trk) { go(false); return; }
        var settled = false;
        function settle(skip) { if (!settled) { settled = true; go(skip); } }
        setTimeout(function () { settle(false); }, 1500);
        try {
          fetch(PROGRESS_API + "?d=" + encodeURIComponent(trk.d) + "&ks=" + encodeURIComponent(trk.k))
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
              var p = j && j.p ? j.p[trk.k] : null;
              settle(!!(p && p.r));
            })
            .catch(function () { settle(false); });
        } catch (e) { settle(false); }
      })
      .catch(function () {
        try { sessionStorage.removeItem("ss_path_v1"); } catch (e) {}
        showRevealError();
      });
  }

  /* ---------- Group page (one link for the whole group) ----------
     SPEC-SS-GROUPLINK-01 (Nov 19, 2026): the organizer's second
     door. A draw's organizer can mint ONE group link (its own
     e: code, a different credential from the manage code) and
     post it once; this page lists the group's names, each
     person taps their own name, confirms it is them, and lands
     in the identical sealed reveal a private link gives. The
     trade is stated on the page and was stated at creation:
     anyone holding the link sees the names and can pick one,
     so picking is an honor system with a confirm, never a
     lock — and a claim can only ever return the picked
     person's own payload. Claimed names show as opened, here
     and on return visits; opening one again passes the same
     confirm again. The client never sees a person code or the
     manage code: claims go by roster position only. */
  function showGroupClaimGate(code, sec, data, idx, name) {
    var wrap = make("div", "xguard");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    var card = make("div", "xguard-card");
    card.appendChild(make("p", "xguard-line", name));
    card.appendChild(make("p", null,
      T("group_page.confirm_q") || "Is this you?"));
    card.appendChild(make("p", null,
      T("group_page.confirm_body") || "Only open your own match. If this is not your name, go back and tap yours instead."));
    var confirmBtn = make("button", "xguard-share",
      T("group_page.confirm_yes") || "Yes, that\u2019s me");
    confirmBtn.type = "button";
    var cancelBtn = make("button", "xguard-later",
      T("group_page.confirm_no") || "Not me");
    cancelBtn.type = "button";
    function closeGate() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    cancelBtn.addEventListener("click", closeGate);
    confirmBtn.addEventListener("click", function () {
      confirmBtn.disabled = true;
      fetch(GROUPS_API + "/event/" + encodeURIComponent(code) + "/claim", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ i: idx })
      }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data2) {
          closeGate();
          if (data2 && data2.gone === true) {
            sec.hidden = true;
            el("reveal").hidden = false;
            showDrawUpdated(data2.l);
            return;
          }
          if (!data2 || !data2.p) throw new Error("gone");
          var trk = null;
          if (data2.t && /^[a-f0-9]{28}$/.test(data2.t)) {
            trk = { d: data2.t.slice(0, 16), k: data2.t.slice(16) };
          }
          if (validDrawId(data2.di)) revealDrawId = data2.di;
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("group_name_claimed", mergeProps(
                { tool: "secret-santa", first: data2.first ? 1 : 0 }, drawIdProps()));
            }
          } catch (e) {}
          // The identical reveal the private link runs — same
          // cover, same one-tap Peek, same gift picks. The
          // roster rides along for the hand-back, exactly as
          // a short link's does.
          revealRoster = null;
          if (Array.isArray(data2.n)) {
            var rr = data2.n.map(function (n) { return cleanName(String(n || "")).trim(); }).filter(Boolean);
            if (rr.length >= 3) revealRoster = rr.slice(0, MAX_PEOPLE);
          }
          revealLinkSource = "group-link";
          if (isLang(data2.p.l)) setLang(data2.p.l);
          // Back control (Nov 26, 2026): the revealed card's
          // button returns to this list — it was only hidden, so
          // its state is intact; the claimed row gains its
          // Opened chip, matching what a fresh render shows.
          revealGroupReturn = function () {
            el("reveal").hidden = true;
            sec.hidden = false;
            var rows = sec.querySelectorAll(".grouprow");
            var row = rows[idx];
            if (row && !row.querySelector(".groupclaimed")) {
              row.appendChild(make("span", "groupclaimed",
                T("group_page.claimed") || "Opened"));
            }
            sec.scrollIntoView();
          };
          sec.hidden = true;
          // SPEC-SS-INTERESTS-01: the claim response carries the
          // match's interests (mi) under the same rule as the
          // private link's, so the re-deal and the line work
          // here too. No oi: this page holds no code of the
          // person's own, so the entry block stays hidden.
          initReveal(data2.p, trk, { mi: data2.mi || null, di: data2.di || null });
        })
        .catch(function () {
          closeGate();
          var err = make("p", "hint",
            T("group_page.error") || "Could not open that match just now. Try again in a bit.");
          sec.appendChild(err);
        });
    });
    card.appendChild(confirmBtn);
    card.appendChild(cancelBtn);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  function renderGroupPage(sec, code, data) {
    sec.innerHTML = "";
    sec.appendChild(make("h2", null,
      data.g || T("group_page.title") || "Your Secret Santa group"));
    sec.appendChild(make("p", "sub",
      T("group_page.intro") || "One link for the whole group. Find your name below and tap it to see your match."));
    sec.appendChild(make("p", "hint",
      T("group_page.note") || "Anyone with this link can see these names and open a match by picking a name, so only open your own."));
    var list = make("div", "grouproster");
    data.people.forEach(function (person, i) {
      var row = make("div", "grouprow");
      var btn = make("button", "groupname", person.n);
      btn.type = "button";
      btn.addEventListener("click", function () {
        showGroupClaimGate(code, sec, data, i, person.n);
      });
      row.appendChild(btn);
      if (person.claimed) {
        row.appendChild(make("span", "groupclaimed",
          T("group_page.claimed") || "Opened"));
      }
      list.appendChild(row);
    });
    sec.appendChild(list);
  }

  function initGroupPage(code) {
    el("organizer").hidden = true;
    hideWorksWithAi();
    var org = el("organizer");
    var sec = make("section", "block");
    sec.id = "groupView";
    sec.setAttribute("aria-label", T("group_page.aria_label") || "Your Secret Santa group");
    org.parentNode.insertBefore(sec, org.nextSibling);
    sec.appendChild(make("p", "sub",
      T("group_page.opening") || "Opening your group\u2026"));
    fetch(GROUPS_API + "/event/" + encodeURIComponent(code))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.people) || !data.people.length) throw new Error("gone");
        // The draw's own language wins before the page renders,
        // exactly as on the manage page and the private reveal.
        if (isLang(data.lang)) {
          setLang(data.lang);
          sec.setAttribute("aria-label", T("group_page.aria_label") || "Your Secret Santa group");
        }
        revealDrawId = validDrawId(data.di) ? data.di : null;
        try {
          if (typeof fleetTrack === "function") {
            fleetTrack("group_page_opened", mergeProps(
              { tool: "secret-santa", link_type: "group", people_bucket: groupSizeBucket(data.people.length) }, drawIdProps()));
          }
        } catch (e) {}
        renderGroupPage(sec, code, data);
      })
      .catch(function () {
        sec.innerHTML = "";
        sec.appendChild(make("h2", null,
          T("group_page.bad_link_title") || "This group link does not work."));
        sec.appendChild(make("p", "sub",
          T("group_page.bad_link_body") || "It may have been mistyped, or the draw behind it is gone. Ask the organizer to share it again."));
        var gLab = make("label", "lab", T("recovery.paste_label") || "Have the full link in a message? Paste it here.");
        gLab.htmlFor = "groupPasteBox";
        sec.appendChild(gLab);
        var gBox = make("input", null); gBox.type = "text"; gBox.id = "groupPasteBox";
        gBox.setAttribute("autocomplete", "off");
        gBox.setAttribute("placeholder", T("recovery.paste_placeholder") || "Paste your full link");
        sec.appendChild(gBox);
        var gRow = make("div", "navrow");
        var gBtn = make("button", "primary", T("recovery.open_my_link") || "Open my link");
        gBtn.type = "button"; gBtn.id = "groupPasteBtn";
        gRow.appendChild(gBtn); sec.appendChild(gRow);
        var gErr = make("p", "hint", T("recovery.bad_paste") || "That link doesn\u2019t work. Check you copied the whole thing.");
        gErr.id = "groupPasteErr"; gErr.hidden = true;
        sec.appendChild(gErr);
        initPasteRecovery("groupPasteBox", "groupPasteBtn", "groupPasteErr");
      });
  }

  function trackManageAction(action) {
    try {
      if (typeof fleetTrack === "function") {
        fleetTrack("manage_action", mergeProps({ tool: "secret-santa", action: action }, drawIdProps()));
      }
    } catch (e) {}
  }

  /* SPEC-SS-MANAGEFIX-01 (Nov 18, 2026): one transient line at
     the top of the manage rows after a remove/replace fix —
     set by the fix handlers, consumed (and cleared) by the
     next renderManageRows, so the outcome is stated once, in
     the place the organizer is already looking. */
  var manageFlashText = null;

  /* The progress notes carry millisecond timestamps (o = first
     opened, r = first saw their match). Format one for the
     manage rows in the page's own language; a bare time beside
     the state chip — the chip carries the state, this carries
     when, each fact once. */
  function openWhen(ts) {
    try {
      var loc = LANG === "es" ? "es" : (LANG === "pt" ? "pt" : "en-US");
      return new Date(ts).toLocaleString(loc, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  function renderManageRows(box, code, rec, byKey, failed, hasInt, hasWrap) {
    box.innerHTML = "";
    var wrap = make("div", "pstrip opensview");
    wrap.setAttribute("data-fyg-watch", "");
    wrap.appendChild(make("p", "pline", T("progress.who_opened_title") || "Who has opened their link"));
    if (manageFlashText) {
      wrap.appendChild(make("p", null, manageFlashText));
      manageFlashText = null;
    }
    if (failed) {
      wrap.appendChild(make("p", "hint",
        T("progress.could_not_check_manage") || "Could not check opens just now. The links below still work: check again in a bit."));
    } else {
      var opened = 0, seen = 0;
      rec.people.forEach(function (person) {
        var e = byKey[person.k];
        if (e && e.r) { opened++; seen++; }
        else if (e && e.o) { opened++; }
      });
      wrap.appendChild(make("p", null,
        TF("progress.opened_summary", { opened: opened, total: rec.people.length, seen: seen }) ||
        (opened + " of " + rec.people.length + " have opened · " + seen + " saw their match")));
      var bar = make("div", "pbar");
      var fill = make("div", "pfill");
      fill.style.width = (rec.people.length ? Math.round((opened / rec.people.length) * 100) : 0) + "%";
      bar.appendChild(fill);
      wrap.appendChild(bar);
      // Wrapped tally (SPEC-SS-WRAPPED-01): "X of N gifts
      // wrapped" over the live roster (revoked people are
      // out of the draw and out of the count), fed by the
      // wrapped-status booleans only. Shown only when that
      // read landed.
      if (hasWrap) {
        var wcount = 0, wtotal = 0;
        rec.people.forEach(function (person) {
          if (person.x) return;
          wtotal++;
          if (hasWrap[person.c]) wcount++;
        });
        wrap.appendChild(make("p", null,
          TF("manage_view.wrapped_summary", { wrapped: wcount, total: wtotal }) ||
          (wcount + " of " + wtotal + " gifts wrapped")));
      }
    }
  /* Rename (SPEC-SS-ORGANIZER-EDIT-01): one button per manage
     row, revoked rows included — a dead link's name still shows
     on the manage page and in the live giver's link, so it can
     still be fixed. The first tap opens the editor (the arm);
     Save is the confirm. The server patches labels only; the
     pairing never changes. */
  function attachRename(box, code, rec, row, person, target) {
    var btn = make("button", "altbtn", TF("mine.rename_btn", { name: person.n }) || ("Rename " + person.n));
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (row.querySelector(".renamebox")) return;
      btn.disabled = true;
      var edit = make("div", "renamebox");
      var input = document.createElement("input");
      input.type = "text";
      input.value = person.n;
      input.maxLength = 40;
      input.setAttribute("aria-label", TF("mine.rename_aria", { name: person.n }) || ("New name for " + person.n));
      edit.appendChild(input);
      var srow = make("div", "row");
      var saveBtn = make("button", null, T("mine.rename_save") || "Save new name");
      saveBtn.type = "button";
      var cancelBtn = make("button", "altbtn", T("mine.rename_cancel") || "Cancel");
      cancelBtn.type = "button";
      srow.appendChild(saveBtn);
      srow.appendChild(cancelBtn);
      edit.appendChild(srow);
      var err = make("p", "hint", "");
      err.hidden = true;
      edit.appendChild(err);
      edit.appendChild(make("p", "hint",
        T("mine.rename_note") || "This fixes the name on the manage page and on private links that open through this site from now on. A long link you already sent keeps the old name: it was sealed when you sent it."));
      row.appendChild(edit);
      try { input.focus(); input.select(); } catch (e) {}
      cancelBtn.addEventListener("click", function () { loadManageRows(box, code, rec); });
      saveBtn.addEventListener("click", function () {
        var newName = cleanName(input.value).trim();
        err.hidden = true;
        if (!newName || newName.length > 40) {
          err.textContent = T("mine.rename_err_bad") || "That name doesn\u2019t work: check it and try again.";
          err.hidden = false;
          return;
        }
        if (newName === person.n) { loadManageRows(box, code, rec); return; }
        saveBtn.disabled = true;
        cancelBtn.disabled = true;
        fetch(GROUPS_API + "/" + code + "/rename", {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ c: person.c, name: newName })
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            if (data && data.ok) {
              trackManageAction("rename");
              person.n = newName;
              var rb = document.getElementById("manageReceiptBox");
              if (rb) buildReceipt(rb, {
                group: rec.g, date: rec.date, budget: rec.b, bf: rec.bf,
                names: rec.people.map(function (p) { return p.n; }),
                pairs: rec.pairs, omitGroupLine: true, omitPeopleLine: true
              });
              loadManageRows(box, code, rec);
            } else {
              saveBtn.disabled = false;
              cancelBtn.disabled = false;
              err.textContent = T("mine.rename_err_save") || "That name couldn\u2019t be saved: it may match another name in the group, or the draw couldn\u2019t be checked. Try again.";
              err.hidden = false;
            }
          })
          .catch(function () {
            saveBtn.disabled = false;
            cancelBtn.disabled = false;
            err.textContent = T("mine.rename_err_conn") || "That name couldn\u2019t be saved: check your connection and try again.";
            err.hidden = false;
          });
      });
    });
    (target || row).appendChild(btn);
  }

  /* Revoke (extracted verbatim from the row loop for SPEC-SS-MANAGEKIT-01:
     same button, same two-tap arm, same endpoint — only its home moved
     into the row's admin strip). */
  function attachRevoke(box, code, rec, row, person, target) {
    var revBtn = make("button", "altbtn", TF("manage_view.revoke_link", { name: person.n }) || ("Revoke " + person.n + "'s link"));
    revBtn.type = "button";
    var armed = false, armTimer = null;
    revBtn.addEventListener("click", function () {
      if (!armed) {
        armed = true;
        revBtn.textContent = T("manage_view.revoke_armed") || "Tap again to revoke for good";
        armTimer = setTimeout(function () {
          armed = false;
          revBtn.textContent = TF("manage_view.revoke_link", { name: person.n }) || ("Revoke " + person.n + "'s link");
        }, 4000);
        return;
      }
      clearTimeout(armTimer);
      armed = false;
      trackManageAction("revoke");
      revBtn.disabled = true;
      fetch(GROUPS_API + "/" + code + "/revoke", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ c: person.c })
      }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (data && data.ok) {
            person.x = true;
            loadManageRows(box, code, rec);
          } else {
            revBtn.disabled = false;
            revBtn.textContent = TF("manage_view.revoke_link", { name: person.n }) || ("Revoke " + person.n + "'s link");
          }
        })
        .catch(function () {
          revBtn.disabled = false;
          revBtn.textContent = TF("manage_view.revoke_link", { name: person.n }) || ("Revoke " + person.n + "'s link");
        });
    });
    (target || row).appendChild(revBtn);
  }

  /* SPEC-SS-MANAGEKIT-01 (Spec C): one "More" door per row. The default
     row keeps only its two resend jobs (Copy link, Copy a nudge); the
     once-if-ever admin actions (Rename, Revoke) live in a strip this
     button opens inside the row. A second tap re-renders the rows via
     loadManageRows — the same collapse pattern Rename's Cancel uses.
     Revoked rows get the door too, with Rename alone inside. */
  function attachMore(box, code, rec, row, person, revokedOnly) {
    var moreBtn = make("button", "altbtn pact-tertiary", TF("manage_view.more_for", { name: person.n }) || ("More for " + person.n));
    moreBtn.type = "button";
    moreBtn.addEventListener("click", function () {
      if (row.querySelector(".madmin")) { loadManageRows(box, code, rec); return; }
      var strip = make("div", "madmin");
      row.appendChild(strip);
      attachRename(box, code, rec, row, person, strip);
      if (!revokedOnly) {
        attachReplacePerson(box, code, rec, row, person, strip);
        // Removal needs at least 3 people left; below that the
        // button could only ever error, so it is not offered.
        if (rec.people.length > 3) attachRemovePerson(box, code, rec, row, person, strip);
        attachRevoke(box, code, rec, row, person, strip);
      }
    });
    row.appendChild(moreBtn);
  }

  /* Remove / replace a person (SPEC-SS-MANAGEFIX-01, Nov 18,
     2026). The server re-matches only the affected chain (see
     the links worker's /rematch): everyone else keeps their
     link and their match, the departing person's link lands
     on a plain "draw updated" state, and a fix that cannot
     keep every keep-apart pair is refused — nothing changes —
     with a full redraw offered instead. Draws made before the
     pairs were stored hold only the pair COUNT, so for those
     the organizer re-declares the pairs here first, and the
     server checks the count exactly. */
  function storedExUsable(rec) {
    if (!rec || !(rec.pairs > 0)) return true;
    if (!Array.isArray(rec.ex) || rec.ex.length !== rec.pairs) return false;
    var names = {};
    rec.people.forEach(function (p) { names[p.n] = true; });
    var seen = {};
    for (var i = 0; i < rec.ex.length; i++) {
      var pr = rec.ex[i];
      if (!Array.isArray(pr) || pr.length !== 2 || pr[0] === pr[1] || !names[pr[0]] || !names[pr[1]]) return false;
      var k = pr[0] < pr[1] ? pr[0] + "\u0000" + pr[1] : pr[1] + "\u0000" + pr[0];
      if (seen[k]) return false;
      seen[k] = true;
    }
    return true;
  }
  function storedExNeed(rec) {
    return (rec && rec.pairs > 0 && !storedExUsable(rec)) ? rec.pairs : 0;
  }

  function buildPairsDeclare(rec, need) {
    var wrap = make("div", "fixpairs");
    wrap.appendChild(make("p", "pline", T("manage_view.pairs_title") || "First, the pairs that stay apart"));
    wrap.appendChild(make("p", "hint",
      TF("manage_view.pairs_note", { n: need }) ||
      ("This draw keeps " + need + (need === 1 ? " pair" : " pairs") + " apart, and the fix has to respect them. List the same pairs you set when you ran the draw.")));
    var names = rec.people.map(function (p) { return p.n; });
    var chosen = [];
    var selRow = make("div", "row");
    function mkSel() {
      var s = document.createElement("select");
      names.forEach(function (n) {
        var o = document.createElement("option");
        o.value = n; o.textContent = n;
        s.appendChild(o);
      });
      return s;
    }
    var selA = mkSel(), selB = mkSel();
    if (names.length > 1) selB.selectedIndex = 1;
    selRow.appendChild(selA);
    selRow.appendChild(selB);
    var addBtn = make("button", "altbtn", T("manage_view.pairs_add") || "Add this pair");
    addBtn.type = "button";
    selRow.appendChild(addBtn);
    wrap.appendChild(selRow);
    var chips = make("div", "fixchips");
    wrap.appendChild(chips);
    var count = make("p", "hint", "");
    wrap.appendChild(count);
    function paint() {
      chips.innerHTML = "";
      chosen.forEach(function (pr, i) {
        var chip = make("span", "fixchip", pr[0] + " + " + pr[1] + " ");
        var x = make("button", "altbtn", "\u00d7");
        x.type = "button";
        x.setAttribute("aria-label",
          TF("manage_view.pairs_remove_aria", { a: pr[0], b: pr[1] }) || ("Remove the pair " + pr[0] + " and " + pr[1]));
        x.addEventListener("click", function () { chosen.splice(i, 1); paint(); });
        chip.appendChild(x);
        chips.appendChild(chip);
      });
      count.textContent = TF("manage_view.pairs_count", { have: chosen.length, need: need }) ||
        (chosen.length + " of " + need + " pairs listed");
    }
    addBtn.addEventListener("click", function () {
      var a = selA.value, b = selB.value;
      if (!a || !b || a === b) return;
      var dup = chosen.some(function (pr) {
        return (pr[0] === a && pr[1] === b) || (pr[0] === b && pr[1] === a);
      });
      if (dup || chosen.length >= need) return;
      chosen.push([a, b]);
      paint();
    });
    paint();
    return { el: wrap, pairs: function () { return chosen.length === need ? chosen.slice() : null; } };
  }

  function startRedrawFromManage(rec) {
    try {
      localStorage.setItem("ss_prefill_v1", JSON.stringify({
        g: rec.g, b: bandIdForLabel(rec.b), bf: rec.bf || "",
        names: rec.people.map(function (p) { return p.n; }),
        source: "manage-runback",
        ts: Date.now()
      }));
    } catch (e) {}
    try {
      if (typeof fleetTrack === "function") fleetTrack("run_it_back", { tool: "secret-santa", source: "manage" });
    } catch (e) {}
    setStartSource("manage-runback");
    try { sessionStorage.removeItem("ss_path_v1"); } catch (e) {}
    location.href = "/?via=own#tool";
  }

  function rematchErrKind(errStr) {
    if (errStr === "no valid rematch" || errStr === "exclusions unknown") return "nofit";
    if (errStr === "too small") return "small";
    if (errStr === "name taken" || errStr === "bad name" || errStr === "same name") return "name";
    if (errStr === "record stale" || errStr === "record missing" || errStr === "record invalid" ||
        errStr === "pairing unprovable" || errStr === "patch incomplete" || errStr === "verify failed") return "check";
    return "conn";
  }

  function postRematch(box, code, rec, body, doneText, actionWord, err, goBtn, cancelBtn, edit) {
    function fail(kind) {
      goBtn.disabled = false;
      if (cancelBtn) cancelBtn.disabled = false;
      err.textContent =
        kind === "nofit" ? (T("manage_view.fix_err_nofit") || "No fix can keep every pair apart for this group, so nothing changed. A full redraw is the safe way: everyone gets a fresh link.") :
        kind === "small" ? (T("manage_view.fix_err_small") || "A draw needs at least 3 people, so nobody can be removed from this group.") :
        kind === "name" ? (T("manage_view.fix_err_name") || "That name doesn\u2019t work, or it matches another name in the group. Check it and try again.") :
        kind === "check" ? (T("manage_view.fix_err_check") || "The draw couldn\u2019t be checked just now, so nothing changed. Wait a moment and try again.") :
        (T("manage_view.fix_err_conn") || "That couldn\u2019t be saved, so nothing changed: check your connection and try again.");
      err.hidden = false;
      if (kind === "nofit" && edit && !edit.querySelector(".redrawbtn")) {
        var rb = make("button", "altbtn redrawbtn", T("manage_view.redraw_btn") || "Start a full redraw with this group");
        rb.type = "button";
        rb.addEventListener("click", function () { startRedrawFromManage(rec); });
        edit.appendChild(rb);
      }
    }
    fetch(GROUPS_API + "/" + code + "/rematch", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) {
        return { ok: r.ok, data: data };
      });
    }).then(function (res) {
      if (res.ok && res.data && res.data.ok) {
        trackManageAction(actionWord);
        if (Array.isArray(res.data.people)) rec.people = res.data.people;
        if (typeof res.data.pairs === "number") rec.pairs = res.data.pairs;
        rec.ex = Array.isArray(res.data.ex) ? res.data.ex : null;
        var rb = document.getElementById("manageReceiptBox");
        if (rb) buildReceipt(rb, {
          group: rec.g, date: rec.date, budget: rec.b, bf: rec.bf,
          names: rec.people.map(function (p) { return p.n; }),
          pairs: rec.pairs, omitGroupLine: true, omitPeopleLine: true
        });
        manageFlashText = doneText;
        loadManageRows(box, code, rec);
      } else {
        fail(rematchErrKind(res.data && res.data.error));
      }
    }).catch(function () { fail("conn"); });
  }

  function attachRemovePerson(box, code, rec, row, person, target) {
    var btn = make("button", "altbtn", TF("manage_view.remove_for", { name: person.n }) || ("Remove " + person.n + " from the draw"));
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (row.querySelector(".fixbox")) return;
      btn.disabled = true;
      var edit = make("div", "renamebox fixbox");
      edit.appendChild(make("p", "hint",
        TF("manage_view.remove_note", { name: person.n }) ||
        (person.n + " leaves the draw. Only the links that have to change will change \u2014 everyone else keeps their link and their match. " + person.n + "\u2019s own link stops showing a match.")));
      var need = storedExNeed(rec);
      var declare = null;
      if (need > 0) { declare = buildPairsDeclare(rec, need); edit.appendChild(declare.el); }
      var err = make("p", "hint", "");
      err.hidden = true;
      edit.appendChild(err);
      var srow = make("div", "row");
      var goBtn = make("button", null, TF("manage_view.remove_go", { name: person.n }) || ("Remove " + person.n + " and fix the draw"));
      goBtn.type = "button";
      var cancelBtn = make("button", "altbtn", T("mine.rename_cancel") || "Cancel");
      cancelBtn.type = "button";
      srow.appendChild(goBtn);
      srow.appendChild(cancelBtn);
      edit.appendChild(srow);
      row.appendChild(edit);
      cancelBtn.addEventListener("click", function () { loadManageRows(box, code, rec); });
      goBtn.addEventListener("click", function () {
        err.hidden = true;
        var body = { c: person.c };
        if (declare) {
          var ps = declare.pairs();
          if (!ps) {
            err.textContent = T("manage_view.pairs_incomplete") || "List all the pairs first \u2014 the fix has to respect every one.";
            err.hidden = false;
            return;
          }
          body.ex = ps;
        }
        goBtn.disabled = true;
        cancelBtn.disabled = true;
        postRematch(box, code, rec, body,
          TF("manage_view.fix_done_remove", { name: person.n }) || (person.n + " is out of the draw. Everyone else\u2019s link and match are unchanged."),
          "remove-person", err, goBtn, cancelBtn, edit);
      });
    });
    (target || row).appendChild(btn);
  }

  function attachReplacePerson(box, code, rec, row, person, target) {
    var btn = make("button", "altbtn", TF("manage_view.replace_for", { name: person.n }) || ("Replace " + person.n));
    btn.type = "button";
    btn.addEventListener("click", function () {
      if (row.querySelector(".fixbox")) return;
      btn.disabled = true;
      var edit = make("div", "renamebox fixbox");
      var input = document.createElement("input");
      input.type = "text";
      input.maxLength = 40;
      input.setAttribute("aria-label", T("manage_view.replace_name_aria") || "New person\u2019s name");
      edit.appendChild(input);
      edit.appendChild(make("p", "hint",
        T("manage_view.replace_note") || "The new person takes this place in the draw: same link, same match. Send the link to the new person yourself, and tell them it is theirs now."));
      var need = storedExNeed(rec);
      var declare = null;
      if (need > 0) { declare = buildPairsDeclare(rec, need); edit.appendChild(declare.el); }
      var err = make("p", "hint", "");
      err.hidden = true;
      edit.appendChild(err);
      var srow = make("div", "row");
      var goBtn = make("button", null, T("manage_view.replace_go") || "Replace and fix the draw");
      goBtn.type = "button";
      var cancelBtn = make("button", "altbtn", T("mine.rename_cancel") || "Cancel");
      cancelBtn.type = "button";
      srow.appendChild(goBtn);
      srow.appendChild(cancelBtn);
      edit.appendChild(srow);
      row.appendChild(edit);
      try { input.focus(); } catch (e) {}
      cancelBtn.addEventListener("click", function () { loadManageRows(box, code, rec); });
      goBtn.addEventListener("click", function () {
        err.hidden = true;
        var newName = cleanName(input.value).trim();
        var dupe = rec.people.some(function (p) {
          return p.c !== person.c && p.n.toLowerCase() === newName.toLowerCase();
        });
        if (!newName || newName.length > 40 || newName === person.n || dupe) {
          err.textContent = T("manage_view.fix_err_name") || "That name doesn\u2019t work, or it matches another name in the group. Check it and try again.";
          err.hidden = false;
          return;
        }
        var body = { c: person.c, name: newName };
        if (declare) {
          var ps = declare.pairs();
          if (!ps) {
            err.textContent = T("manage_view.pairs_incomplete") || "List all the pairs first \u2014 the fix has to respect every one.";
            err.hidden = false;
            return;
          }
          body.ex = ps;
        }
        goBtn.disabled = true;
        cancelBtn.disabled = true;
        postRematch(box, code, rec, body,
          TF("manage_view.fix_done_replace", { "new": newName, old: person.n }) || (newName + " is in the draw now, in " + person.n + "\u2019s place. Everyone else\u2019s link and match are unchanged."),
          "replace-person", err, goBtn, cancelBtn, edit);
      });
    });
    (target || row).appendChild(btn);
  }

    rec.people.forEach(function (person) {
      var e = byKey ? byKey[person.k] : null;
      var row = make("div", "prow");
      row.appendChild(make("span", "pname", person.n));
      if (person.x) {
        row.appendChild(make("span", "pchip", T("manage_view.link_revoked_chip") || "Link revoked"));
        attachMore(box, code, rec, row, person, true);
        wrap.appendChild(row);
        return;
      }
      if (!failed) {
        if (e && e.r) row.appendChild(make("span", "pchip seen", T("progress.seen_chip") || "Saw their match"));
        else if (e && e.o) row.appendChild(make("span", "pchip opened", T("progress.opened_chip") || "Opened"));
        else row.appendChild(make("span", "pchip", T("progress.not_opened_chip") || "Not opened yet"));
        // SPEC-SS-MANAGEFIX-01: when it happened, beside the
        // state — the progress note's own first-opened (or
        // first-saw) timestamp, formatted for the page's
        // language. A link is never locked for being opened;
        // this is a reading, not a state change.
        if (e && (e.r || e.o)) {
          var when = openWhen(e.r || e.o);
          if (when) row.appendChild(make("span", "ptime", when));
        }
        // SPEC-SS-INTERESTS-01 (Billy's refinement): the
        // organizer sees THAT a person added interests, never
        // what — a boolean chip beside the opened state, fed
        // by the interests-status endpoint's booleans only.
        if (hasInt && hasInt[person.c]) {
          row.appendChild(make("span", "pchip intadded", T("manage_view.interests_added_chip") || "Interests added"));
        }
        // SPEC-SS-WRAPPED-01: the wrapped boolean beside the
        // opened state, from the wrapped-status endpoint only.
        if (hasWrap && hasWrap[person.c]) {
          row.appendChild(make("span", "pchip wrapped", T("manage_view.wrapped_chip") || "Wrapped"));
        }
      }
      var url = SHORT_BASE + "/s/" + person.c;
      var copyBtn = make("button", "altbtn pact-primary", TF("manage_view.copy_link_for", { name: person.n }) || ("Copy " + person.n + "'s link"));
      copyBtn.type = "button";
      copyBtn.addEventListener("click", function () { trackShare("clipboard", "link", person.n); trackManageAction("copy-link"); copyText(url, copyBtn, TF("share.confirm_copied", { name: person.n }) || ("Copied " + person.n + "\u2019s link \u2014 send it only to " + person.n + ".")); });
      row.appendChild(copyBtn);
      if (!failed && !(e && (e.o || e.r))) {
        // SPEC-SS-MANAGEFIX-01: the nudge is a share-first
        // action now, with the per-person kit's mechanics —
        // the native share sheet when the device has one
        // (marked only when the share completes, exactly like
        // the kit's Send button), a copy otherwise. The text
        // is the locked nudge message, unchanged. A dedicated
        // manage_nudge event fires on either completion, so
        // nudge use is measurable on its own (it previously
        // rode shared events only — the audit's gap).
        var nb = make("button", "altbtn pact-secondary", TF("manage_view.nudge_for", { name: person.n }) || ("Nudge " + person.n));
        nb.type = "button";
        nb.addEventListener("click", function () {
          var text = nudgeText({ budget: rec.b, bf: rec.bf }, person.n, url);
          function fireNudge(channel) {
            try {
              if (typeof fleetTrack === "function") {
                fleetTrack("manage_nudge", mergeProps({ tool: "secret-santa", channel: channel }, drawIdProps()));
              }
            } catch (e2) {}
          }
          if (navigator.share) {
            navigator.share({ title: T("messages.share_sheet_title") || "Pick My Secret Santa", text: text })
              .then(function () {
                trackShare("native", "message", person.n); trackManageAction("share-nudge");
                fireNudge("share");
              }, function () {});
          } else {
            trackShare("clipboard", "message", person.n); trackManageAction("copy-nudge");
            fireNudge("clipboard");
            copyText(text, nb, TF("share.confirm_nudge_copied", { name: person.n }) || ("Copied " + person.n + "\u2019s nudge \u2014 paste it anywhere."));
          }
        });
        row.appendChild(nb);
      }
      attachMore(box, code, rec, row, person, false);
      wrap.appendChild(row);
    });
    /* SPEC-SS-RESEND-01 (Nov 23, 2026): the Still waiting
       section — the manage page's recovery surface, approved
       by Billy after the draw-death forensic (about half of
       genuine draws never got a recipient open, and organizers
       who came back to this page found a status board with no
       recovery action, so redrawing beat resending). Shown
       only when at least one non-revoked person's link is
       known unopened (never on a failed progress read — we
       do not guess).
       Nov 30, 2026 (Billy, manage-page simplification): the
       block no longer repeats every waiting person with a
       second, parallel per-person reminder button — the rows
       above already carry the ONE per-person reminder action
       (Nudge {name}, the locked nudge message, share-first).
       Usage agreed: the row nudge had real use (5 manage_nudge
       completions since Nov 23), the duplicated Copy-reminder
       buttons had one. What remains here: a summary line
       naming who is still waiting, and the one group reminder
       naming everyone still waiting and pointing them at
       their private messages from the organizer. It carries
       NO link at all, ever: a message holding everyone's
       links pasted into a group chat is a leak, and the group
       chat is where reminders land. Fired as
       manage_group_reminder, counts only. */
    if (!failed) {
      var waiting = [];
      rec.people.forEach(function (person) {
        if (person.x) return;
        var e2 = byKey ? byKey[person.k] : null;
        if (!(e2 && (e2.o || e2.r))) waiting.push(person);
      });
      if (waiting.length) {
        var sw = make("div", "stillwaiting");
        sw.style.marginTop = "16px";
        var swNames = joinNames(waiting.map(function (p) { return p.n; }));
        sw.appendChild(make("p", "pline",
          TF("manage_view.still_waiting_line", { names: swNames }) ||
          ((T("manage_view.still_waiting_title") || "Still waiting") + ": " + swNames)));
        var gb = make("button", "altbtn", T("manage_view.copy_group_reminder") || "Copy a group reminder");
        gb.type = "button";
        gb.style.marginTop = "10px";
        gb.addEventListener("click", function () {
          var names = joinNames(waiting.map(function (p) { return p.n; }));
          var gtext = TF("messages.group_reminder", { names: names }) ||
            ("Hi everyone 🎅 A quick Secret Santa reminder: " + names + " still haven't opened their private links. " +
              "I sent each of you your own link in a private message from me: check your messages and tap it to see who you drew. It takes seconds to open, and no account or email is needed. " +
              "Can't find yours? Tell me and I'll resend it.");
          try {
            if (typeof fleetTrack === "function") {
              fleetTrack("manage_group_reminder", mergeProps({ tool: "secret-santa", channel: "clipboard", waiting_count: waiting.length }, drawIdProps()));
            }
          } catch (e4) {}
          trackManageAction("copy-group-reminder");
          copyText(gtext, gb, T("manage_view.group_reminder_copied") || "Copied \u2014 paste it in the group chat. It has no links, so it is safe there.");
        });
        sw.appendChild(gb);
        wrap.appendChild(sw);
      }
    }
    var again = make("button", "secondary", T("progress.check_again") || "Check again");
    again.type = "button";
    again.style.marginTop = "10px";
    again.addEventListener("click", function () { trackManageAction("check-again"); loadManageRows(box, code, rec); });
    wrap.appendChild(again);
    wrap.appendChild(make("p", "hint",
      T("progress.opens_only_note_manage") || "Opens only."));
    box.appendChild(wrap);
  }

  function loadManageRows(box, code, rec) {
    // SPEC-SS-INTERESTS-01: the per-person interests booleans
    // ride along with the progress read; either failing leaves
    // the rows exactly as they rendered before this feature.
    var hasInt = null;
    var intDone = fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/interests-status")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && Array.isArray(d.people)) {
          hasInt = {};
          d.people.forEach(function (p) { hasInt[p.c] = !!p.has; });
        }
      })
      .catch(function () {});
    // SPEC-SS-WRAPPED-01: the per-person wrapped booleans
    // ride along the same way; a failed read leaves the
    // rows exactly as they rendered before this feature.
    var hasWrap = null;
    var wrapDone = fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/wrapped-status")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && Array.isArray(d.people)) {
          hasWrap = {};
          d.people.forEach(function (p) { hasWrap[p.c] = !!p.wrapped; });
        }
      })
      .catch(function () {});
    fetch(PROGRESS_API + "?d=" + encodeURIComponent(rec.d) +
      "&ks=" + encodeURIComponent(rec.people.map(function (p) { return p.k; }).join(",")))
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        return Promise.all([intDone, wrapDone]).then(function () { renderManageRows(box, code, rec, (data && data.p) || {}, false, hasInt, hasWrap); });
      })
      .catch(function () {
        Promise.all([intDone, wrapDone]).then(function () { renderManageRows(box, code, rec, null, true, hasInt, hasWrap); });
      });
  }

  /* SPEC-SS-PEEK-01 (Nov 19, 2026): the pairings gate. A
     blocking warning, a required declaration ("I'm not one of
     the people in this draw"), and a deliberate confirm stand
     between the manage page and the pairings list. No
     declaration, no fetch: the pairings endpoint is only ever
     called from the confirm handler, with the box ticked. The
     list renders in memory only — nothing is stored, and a
     reload puts it behind the gate again. */
  function showPeekGate(code, box) {
    var wrap = make("div", "xguard");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    var card = make("div", "xguard-card");
    card.appendChild(make("p", "xguard-line",
      T("manage_peek.warn_title") || "This shows every pairing"));
    card.appendChild(make("p", null,
      T("manage_peek.warn_body") || "You are about to see who drew whom for the whole group. That cannot be unseen. If you are in this draw, your own secret is in this list too. This view is only for someone running a draw they are not part of."));
    var dRow = make("label", "peekdeclare");
    var dBox = make("input", null);
    dBox.type = "checkbox";
    dRow.appendChild(dBox);
    dRow.appendChild(make("span", null,
      T("manage_peek.declare") || "I'm not one of the people in this draw"));
    card.appendChild(dRow);
    var confirmBtn = make("button", "xguard-share",
      T("manage_peek.confirm") || "Show the pairings");
    confirmBtn.type = "button";
    confirmBtn.disabled = true;
    dBox.addEventListener("change", function () { confirmBtn.disabled = !dBox.checked; });
    var cancelBtn = make("button", "xguard-later",
      T("manage_peek.cancel") || "Keep them secret");
    cancelBtn.type = "button";
    function closeGate() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    cancelBtn.addEventListener("click", closeGate);
    confirmBtn.addEventListener("click", function () {
      if (!dBox.checked) return;
      confirmBtn.disabled = true;
      fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/pairings")
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          closeGate();
          box.innerHTML = "";
          if (!data || !Array.isArray(data.pairs) || !data.pairs.length) {
            box.appendChild(make("p", "hint",
              T("manage_peek.error") || "Could not load the pairings just now. Your draw is fine: try again in a bit."));
            return;
          }
          try {
            if (typeof fleetTrack === "function") fleetTrack("pairings_revealed", mergeProps({ tool: "secret-santa", people_count: data.pairs.length }, drawIdProps()));
          } catch (e) {}
          box.appendChild(make("p", "kit-head",
            T("manage_peek.list_title") || "Who drew whom"));
          var ul = make("ul", "peeklist");
          data.pairs.forEach(function (pr) {
            var li = make("li", null);
            li.appendChild(make("strong", null, String(pr.giver)));
            li.appendChild(document.createTextNode(" \u2192 "));
            li.appendChild(document.createTextNode(String(pr.receiver)));
            ul.appendChild(li);
          });
          box.appendChild(ul);
          box.appendChild(make("p", "hint",
            T("manage_peek.list_note") || "This list lives on this screen only. Reload the page and it is behind the warning again."));
        })
        .catch(function () {
          closeGate();
          box.innerHTML = "";
          box.appendChild(make("p", "hint",
            T("manage_peek.error") || "Could not load the pairings just now. Your draw is fine: try again in a bit."));
        });
    });
    card.appendChild(confirmBtn);
    card.appendChild(cancelBtn);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  /* SPEC-SS-SLIPS-01 (Nov 20, 2026): the manage-page slips
     gate. The same posture as the pairings gate
     (SPEC-SS-PEEK-01): a warning, the same declaration, a
     deliberate confirm, and only then the pairings fetch,
     because the manage page holds no pairings of its own.
     The declaration fires its own event (slips_gate_declared)
     so the two gates' use reads separately in the counts. A
     reload re-gates, exactly like peek. */
  function showSlipsGate(code, rec, box) {
    var wrap = make("div", "xguard");
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    var card = make("div", "xguard-card");
    card.appendChild(make("p", "xguard-line",
      T("slips.manage_warn_title") || "Printing shows every match"));
    card.appendChild(make("p", null,
      T("slips.manage_warn_body") || "The print sheet shows who drew whom for the whole group, all on one page. That cannot be unseen. If you are in this draw, your own secret is on the sheet too. Printing slips is only for someone running a draw they are not part of."));
    var dRow = make("label", "peekdeclare");
    var dBox = make("input", null);
    dBox.type = "checkbox";
    dRow.appendChild(dBox);
    dRow.appendChild(make("span", null,
      T("manage_peek.declare") || "I'm not one of the people in this draw"));
    card.appendChild(dRow);
    var confirmBtn = make("button", "xguard-share",
      T("slips.manage_confirm") || "Show the print sheet");
    confirmBtn.type = "button";
    confirmBtn.disabled = true;
    dBox.addEventListener("change", function () { confirmBtn.disabled = !dBox.checked; });
    var cancelBtn = make("button", "xguard-later",
      T("manage_peek.cancel") || "Keep them secret");
    cancelBtn.type = "button";
    function closeGate() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    cancelBtn.addEventListener("click", closeGate);
    function gateError() {
      closeGate();
      box.innerHTML = "";
      box.appendChild(make("p", "hint",
        T("manage_peek.error") || "Could not load the pairings just now. Your draw is fine: try again in a bit."));
    }
    confirmBtn.addEventListener("click", function () {
      if (!dBox.checked) return;
      confirmBtn.disabled = true;
      try {
        if (typeof fleetTrack === "function") fleetTrack("slips_gate_declared", mergeProps({ tool: "secret-santa" }, drawIdProps()));
      } catch (e) {}
      fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/pairings")
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (!data || !Array.isArray(data.pairs) || !data.pairs.length) { gateError(); return; }
          // Join the pairings (group order) to the per-person
          // codes (group order) by name, one queue per name so
          // duplicate names still pair off in order. Revoked
          // people (x) hold no live code and are skipped; the
          // endpoint has already skipped tombstones.
          var queues = {};
          rec.people.forEach(function (p) {
            if (!p.x && p.c) (queues[p.n] = queues[p.n] || []).push(p.c);
          });
          var people = [];
          data.pairs.forEach(function (pr) {
            var q = queues[String(pr.giver)];
            if (q && q.length) {
              people.push({ name: String(pr.giver), match: String(pr.receiver), urlText: "pickmysecretsanta.com/s/" + q.shift() });
            }
          });
          if (!people.length) { gateError(); return; }
          closeGate();
          var game = T("slips.game") || "Secret Santa";
          window.SS_SLIPS.open({
            strings: slipsStrings(T("slips.back") || "Back"),
            kicker: rec.g ? rec.g + " \u00b7 " + game : game,
            budgetText: TF("slips.budget", { budget: bandDisplay(rec.bf || rec.b) }) || ("Budget " + bandDisplay(rec.bf || rec.b)),
            people: people,
            props: mergeProps({ tool: "secret-santa", surface: "manage", people_bucket: groupSizeBucket(people.length) }, drawIdProps()),
            onEvent: function (name, props) { if (typeof fleetTrack === "function") fleetTrack(name, props); }
          });
        })
        .catch(gateError);
    });
    card.appendChild(confirmBtn);
    card.appendChild(cancelBtn);
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }

  function renderManage(sec, code, rec) {
    sec.innerHTML = "";
    sec.appendChild(make("h2", null, rec.g));
    // SPEC-SS-MANAGEFIND-01 (Nov 22, 2026): two findability
    // fixes in one status block directly under the group name,
    // where the organizer looks first. (1) The checked line:
    // the draw's integrity, verified by the server from the
    // draw's own records at load — the /health endpoint
    // (SPEC-SS-HEALTH-01) returns the roster count and one
    // boolean, counts only, never a name or a pairing, so
    // asking on load cannot show anyone who drew whom. The
    // line renders ONLY when the draw verifies in full; any
    // failure (or an older server without the endpoint)
    // leaves the page exactly as it was. (2) The pairings
    // entry line: the gated pairings view (SPEC-SS-PEEK-01)
    // sits far down this page, below the receipt, and an
    // organizer running a group they are not in had to
    // already know it was there — the Nov 22 Panama organizer
    // opened all twelve links himself instead. This line is
    // the findable door: wired below, beside the pairings
    // card it belongs to, it scrolls that card into view and
    // opens the SAME gate, with the same warning and the
    // same required declaration. Nothing is revealed from
    // here — the pairings fetch still happens only inside
    // the gate's confirm handler, after the declaration.
    var statusBox = make("div", null);
    var peekEntry = make("button", "peekentry",
      T("manage_peek.entry") || "Running this for a group you're not in? See all the pairings.");
    peekEntry.type = "button";
    statusBox.appendChild(peekEntry);
    sec.appendChild(statusBox);
    fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/health")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data && data.ok === true && typeof data.n === "number") {
          var healthLine = make("p", "hint",
            TF("manage_health.line", { n: data.n }) ||
            ("Checked: " + data.n + " links, everyone has a match, nobody drew themselves."));
          statusBox.insertBefore(healthLine, peekEntry);
        }
      })
      .catch(function () {});
    // SPEC-SS-COLDQA-01: no summary line here — the receipt below is the
    // single statement of date / count / budget on the manage page; the
    // old line printed all three a second time above it.
    var opensBox = make("div", null);
    sec.appendChild(opensBox);
    loadManageRows(opensBox, code, rec);
    // Organizer tools (Nov 30, 2026, Billy's manage-page
    // simplification): everything that is not the status block
    // or the people list folds into ONE collapsed section —
    // the receipt, the pairings card, the slips card, the
    // group-link card, copy-all-links, the manage-link card
    // and the manage-link rotation, built below and appended
    // into toolsBody in that order. The first screen is the
    // status line + the people list, nothing else competing.
    // The delete card stays OUTSIDE the fold, visible and
    // separate at the bottom (destructive — never buried).
    var tools = make("details", "managetools");
    tools.appendChild(make("summary", null, T("manage_tools.title") || "Organizer tools"));
    var toolsBody = make("div", "managetools-body");
    tools.appendChild(toolsBody);
    sec.appendChild(tools);
    // SPEC-SS-RESULTSKIT-01 (S7): manage-link rotation lives HERE,
    // under the people list — moved off the results / saved share
    // kits, where it sat at full weight on a sending screen. Same
    // strings, same two-tap arm, same endpoint; on success this page
    // reloads at the new code, since the old one stops working.
    var remintBtn = make("button", "remintbtn", T("manage_card_on_share.get_new_manage_link") || "Get a new manage link");
    remintBtn.type = "button";
    var remintArmed = false, remintTimer = null;
    remintBtn.addEventListener("click", function () {
      if (!remintArmed) {
        remintArmed = true;
        remintBtn.classList.add("armed");
        remintBtn.textContent = T("manage_card_on_share.get_new_manage_link_armed") || "Tap again, the old link stops working shortly";
        remintTimer = setTimeout(function () {
          remintArmed = false;
          remintBtn.classList.remove("armed");
          remintBtn.textContent = T("manage_card_on_share.get_new_manage_link") || "Get a new manage link";
        }, 4000);
        return;
      }
      clearTimeout(remintTimer);
      remintArmed = false;
      remintBtn.classList.remove("armed");
      remintBtn.disabled = true;
      fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/remint", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "{}"
      }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (data && typeof data.code === "string") {
            location.replace("/g/" + data.code);
          } else {
            remintBtn.disabled = false;
            remintBtn.classList.remove("armed");
            remintBtn.textContent = T("manage_card_on_share.get_new_manage_link") || "Get a new manage link";
          }
        })
        .catch(function () {
          remintBtn.disabled = false;
          remintBtn.classList.remove("armed");
          remintBtn.textContent = T("manage_card_on_share.get_new_manage_link") || "Get a new manage link";
        });
    });
    var receiptBox = make("div", null);
    receiptBox.id = "manageReceiptBox";
    buildReceipt(receiptBox, {
      group: rec.g, date: rec.date, budget: rec.b, bf: rec.bf,
      names: rec.people.map(function (p) { return p.n; }),
      pairs: rec.pairs, omitGroupLine: true, omitPeopleLine: true
    });
    toolsBody.appendChild(receiptBox);
    // SPEC-SS-PEEK-01 (Nov 19, 2026): the pairings card — the
    // manage page's one door to the full list, framed for the
    // admin case (a teacher or manager running a draw they are
    // not in). It sits below the people list and the receipt,
    // well off the sending path; the gate (showPeekGate) does
    // the guarding. Nothing in the draw flow changes.
    var peekCard = make("div", "sharecard");
    peekCard.appendChild(make("p", "who", T("manage_peek.title") || "Running this draw for others?"));
    peekCard.appendChild(make("p", "hint",
      T("manage_peek.line") || "If you are not in this draw yourself, you can see who drew whom, to sort out mix-ups."));
    var peekRow = make("div", "row");
    var peekBtn = make("button", "alt", T("manage_peek.open") || "See all pairings");
    peekBtn.type = "button";
    peekRow.appendChild(peekBtn);
    peekCard.appendChild(peekRow);
    var peekListBox = make("div", null);
    peekCard.appendChild(peekListBox);
    toolsBody.appendChild(peekCard);
    peekBtn.addEventListener("click", function () { showPeekGate(code, peekListBox); });
    // SPEC-SS-MANAGEFIND-01: the status block's entry line
    // lands here — the card scrolled into view (so the list
    // the gate eventually renders is on screen when the gate
    // closes) and the same gate opened. One gate, two doors.
    peekEntry.addEventListener("click", function () {
      tools.open = true;
      peekCard.scrollIntoView();
      showPeekGate(code, peekListBox);
    });
    // SPEC-SS-SLIPS-01 (Nov 20, 2026): the slips reprint card.
    // Printing needs the pairings, which this page does not
    // hold, so the card runs the declaration gate
    // (showSlipsGate) before anything is fetched. An organizer
    // who IS in the draw can print at draw time from the
    // results screen, but cannot reprint here without the
    // declaration: the same trust posture as the pairings
    // gate, and the card says so up front.
    if (window.SS_SLIPS) {
      var slipsCard = make("div", "sharecard");
      slipsCard.appendChild(make("p", "who", T("slips.manage_title") || "Handing them out in person?"));
      slipsCard.appendChild(make("p", "hint",
        T("slips.manage_line") || "Print slips needs the full list of matches. If you're in this draw, print from the results screen right after drawing, or send the private links instead."));
      var slipsRow = make("div", "row");
      var slipsBtn = make("button", "alt", T("slips.btn") || "Print slips");
      slipsBtn.type = "button";
      slipsRow.appendChild(slipsBtn);
      slipsCard.appendChild(slipsRow);
      var slipsErrBox = make("div", null);
      slipsCard.appendChild(slipsErrBox);
      toolsBody.appendChild(slipsCard);
      slipsBtn.addEventListener("click", function () { showSlipsGate(code, rec, slipsErrBox); });
    }
    // SPEC-SS-GROUPLINK-01 (Nov 19, 2026): the group-link card.
    // Per-person sending dies at group scale (the Nov 19
    // incident: 18 names, 2 handoffs, gone), so the organizer
    // can mint ONE link for the whole group instead: everyone
    // finds their name on one page and opens their own match.
    // The choice is made HERE, with the trade stated before
    // anything is created — anyone with the link sees the
    // group's names and picks their own — and the private
    // links above remain the default and the headline. The
    // group code is a separate credential (worker e: records);
    // it never opens this manage page or any private link.
    var manageCopyBtn = null;
    var groupCard = make("div", "sharecard");
    groupCard.appendChild(make("p", "who", T("group_link.title") || "One link for the whole group"));
    groupCard.appendChild(make("p", "hint",
      T("group_link.line") || "Share one link instead of sending each person\u2019s separately: everyone finds their own name and opens only their match. Anyone with this link sees the group\u2019s names, so use it only with a group you trust."));
    var groupCtl = make("div", null);
    groupCard.appendChild(groupCtl);
    toolsBody.appendChild(groupCard);
    function paintGroupLink(evcode) {
      groupCtl.innerHTML = "";
      var gurl = SHORT_BASE + "/e/" + evcode;
      var grow = make("div", "row");
      var gShare = make("button", null, T("group_link.share") || "Share the group link");
      gShare.type = "button";
      gShare.addEventListener("click", function () {
        var msg = TF("group_link.share_msg", { url: gurl }) ||
          ("🎅 Secret Santa is on! The names are drawn. Here is the group link: " + gurl + " Tap your own name to see your match.");
        if (navigator.share) {
          navigator.share({ title: T("messages.share_sheet_title") || "Pick My Secret Santa", text: msg })
            .then(function () { trackShare("native", "group_link"); trackManageAction("share-group-link"); })
            .catch(function () {});
        } else {
          trackShare("clipboard", "group_link");
          trackManageAction("share-group-link");
          copyText(msg, gShare, T("share.copied") || "Copied");
        }
      });
      grow.appendChild(gShare);
      var gCopy = make("button", "alt", T("group_link.copy") || "Copy the group link");
      gCopy.type = "button";
      gCopy.addEventListener("click", function () {
        trackShare("clipboard", "group_link");
        trackManageAction("copy-group-link");
        copyText(gurl, gCopy, T("share.copied") || "Copied");
      });
      grow.appendChild(gCopy);
      groupCtl.appendChild(grow);
      // SPEC-SS-HIERARCHY-01 (F2): one filled primary per page
      // state — once the group link exists, its Share is the
      // filled one and the manage-link Copy drops to outline.
      if (manageCopyBtn) manageCopyBtn.className = "alt";
    }
    if (typeof rec.ev === "string" && /^[A-Za-z0-9]{8}$/.test(rec.ev)) {
      paintGroupLink(rec.ev);
    } else {
      var groupCreateRow = make("div", "row");
      var groupCreateBtn = make("button", "alt", T("group_link.create") || "Create the group link");
      groupCreateBtn.type = "button";
      groupCreateRow.appendChild(groupCreateBtn);
      groupCtl.appendChild(groupCreateRow);
      groupCreateBtn.addEventListener("click", function () {
        groupCreateBtn.disabled = true;
        fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/grouplink", {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: "{}"
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            if (!data || typeof data.code !== "string") throw new Error("bad");
            rec.ev = data.code;
            if (!data.existing) {
              try {
                if (typeof fleetTrack === "function") {
                  fleetTrack("group_link_created", mergeProps(
                    { tool: "secret-santa", people_bucket: groupSizeBucket(rec.people.length) }, drawIdProps()));
                }
              } catch (e) {}
            }
            trackManageAction("create-group-link");
            paintGroupLink(data.code);
          })
          .catch(function () {
            groupCreateBtn.disabled = false;
            groupCtl.appendChild(make("p", "hint",
              T("group_link.error") || "Could not create the group link just now. Your draw is fine: try again in a bit."));
          });
      });
    }
    // SPEC-SS-GROUPLINK-01 addition (Billy, Nov 19, 2026): copy
    // all links at once, for the organizer's OWN use — one block,
    // each person's name with their private link, one per line,
    // to paste into their own notes and send from individually.
    // The warning sits at the point of copying, in the card, and
    // there is deliberately NO send path for the block: the
    // group link above is the only all-at-once distribution.
    // Revoked people are skipped — their links are dead.
    var copyAllPeople = rec.people.filter(function (p) { return !p.x && p.c; });
    if (copyAllPeople.length) {
      var copyAllCard2 = make("div", "sharecard");
      copyAllCard2.appendChild(make("p", "who",
        T("manage_copy_all.title") || "All the links, for your own notes"));
      copyAllCard2.appendChild(make("p", "hint",
        T("manage_copy_all.line") || "Copies every name with their private link, one per line, for your own notes."));
      copyAllCard2.appendChild(make("p", "warn",
        T("manage_copy_all.warn") || "Send each link only to its person. Never post this whole list where the group can see it. Anyone who opens a link sees that person's match."));
      var copyAllRow = make("div", "row");
      var copyAllBtn = make("button", "alt",
        T("manage_copy_all.btn") || "Copy all links");
      copyAllBtn.type = "button";
      copyAllBtn.addEventListener("click", function () {
        var block = copyAllPeople.map(function (p) {
          return p.n + ": " + SHORT_BASE + "/s/" + p.c;
        }).join("\n");
        trackShare("clipboard", "copy_all_links");
        trackManageAction("copy-all-links");
        try {
          if (typeof fleetTrack === "function") {
            fleetTrack("links_copied_all", mergeProps(
              { tool: "secret-santa", people_bucket: groupSizeBucket(copyAllPeople.length) }, drawIdProps()));
          }
        } catch (e) {}
        copyText(block, copyAllBtn, T("share.copied") || "Copied");
      });
      copyAllRow.appendChild(copyAllBtn);
      copyAllCard2.appendChild(copyAllRow);
      toolsBody.appendChild(copyAllCard2);
    }
    var url = SHORT_BASE + "/g/" + code;
    var card = make("div", "sharecard");
    card.appendChild(make("p", "who", T("manage_view.your_group_link") || "Your manage link"));
    // SPEC-SS-COLDQA-03: this page IS the manage link — printing its own
    // URL as text helped no one. The address rides the Copy button only.
    var row = make("div", "row");
    var hasGroupLink = typeof rec.ev === "string" && /^[A-Za-z0-9]{8}$/.test(rec.ev);
    var copyBtn = make("button", hasGroupLink ? "alt" : null, T("manage_card_on_share.copy_manage_link") || "Copy manage link");
    copyBtn.type = "button";
    manageCopyBtn = copyBtn;
    copyBtn.addEventListener("click", function () { trackShare("clipboard", "manage_link"); trackManageAction("copy-manage"); copyText(url, copyBtn, (T("share.copied") || "Copied")); });
    row.appendChild(copyBtn);
    card.appendChild(row);
    card.appendChild(make("p", "hint",
      T("manage_view.group_link_warning") || "Anyone with this link can manage the draw and open every person's private link. Keep it like a password, and never post it in a group chat."));
    toolsBody.appendChild(card);
    toolsBody.appendChild(remintBtn);
    var backBtn2 = make("button", "secondary", T("manage_view.run_it_back") || "Run it back with this group");
    backBtn2.type = "button";
    backBtn2.addEventListener("click", function () {
      try {
        localStorage.setItem("ss_prefill_v1", JSON.stringify({
          g: rec.g, b: bandIdForLabel(rec.b), bf: rec.bf || "",
          names: rec.people.map(function (p) { return p.n; }),
          source: "manage-runback",
          ts: Date.now()
        }));
      } catch (e) {}
      // A manage run-back is an organizer bringing their own
      // group back — it must never read as a recipient
      // hand-back conversion (SPEC-SS-MEASURE-04.4/05).
      try {
        if (typeof fleetTrack === "function") fleetTrack("run_it_back", { tool: "secret-santa", source: "manage" });
      } catch (e) {}
      setStartSource("manage-runback");
      try { sessionStorage.removeItem("ss_path_v1"); } catch (e) {}
      location.href = "/?via=own#tool";
    });
    sec.appendChild(backBtn2);
    // Another group (NEW IDEA 02): the proven second motion —
    // same organizer, DIFFERENT group (office done, family next).
    // One card on the manage view only, never the recipient side:
    // budget + settings ride the 2066 prefill-stash mechanism with
    // names EMPTY and the group blank; the draw it leads to counts
    // under start_source "manage-another-group" (MEASURE-05 split).
    var anotherCard = make("div", "sharecard");
    anotherCard.appendChild(make("p", "who", T("mine.manage_another_title") || "Running another group too?"));
    var anotherRow = make("div", "row");
    var anotherBtn = make("button", "alt", T("mine.another_group_btn") || "Start a draw for another group");
    anotherBtn.type = "button";
    anotherBtn.addEventListener("click", function () {
      try {
        localStorage.setItem("ss_prefill_v1", JSON.stringify({
          g: "", b: bandIdForLabel(rec.b), bf: rec.bf || "",
          names: [],
          source: "manage-another-group",
          ts: Date.now()
        }));
      } catch (e) {}
      trackManageAction("another-group");
      setStartSource("manage-another-group");
      try { sessionStorage.removeItem("ss_path_v1"); } catch (e) {}
      location.href = "/?via=own#tool";
    });
    anotherRow.appendChild(anotherBtn);
    anotherCard.appendChild(anotherRow);
    sec.appendChild(anotherCard);
    // SPEC-SS-DELETE-01 (Nov 22, 2026, cold-flow sim finding):
    // the whole-draw delete. Until now the manage page could
    // kill links one by one (revoke) but a draw itself could
    // never be removed — cleaning up the sim's three test draws
    // took 33 individual revokes and the records still remained.
    // The card sits at the very bottom of the page, off every
    // sending path, and the delete runs in two steps: the first
    // tap swaps in the plain statement of what happens, the
    // second confirms. The endpoint is the manage code's own
    // (holding it is the organizer's proof, as everywhere on
    // this page); the worker removes the group record, every
    // person's record, their interests and group pointers, and
    // the group link. On success this device's saved record for
    // THIS draw (matched by its manage code, never another
    // draw's) is cleared too, and the page states the outcome.
    var deleteCard = make("div", "sharecard");
    deleteCard.appendChild(make("p", "who", T("manage_delete.title") || "Finished with this draw?"));
    deleteCard.appendChild(make("p", "hint",
      T("manage_delete.line") || "Deleting removes the draw and every link from our server. After that, nobody's link for this draw works."));
    var deleteCtl = make("div", null);
    deleteCard.appendChild(deleteCtl);
    sec.appendChild(deleteCard);
    (function () {
      var delBtn = make("button", "alt", T("manage_delete.btn") || "Delete this draw");
      delBtn.type = "button";
      deleteCtl.appendChild(delBtn);
      delBtn.addEventListener("click", function () {
        deleteCtl.innerHTML = "";
        deleteCtl.appendChild(make("p", "warn",
          T("manage_delete.confirm_line") || "This deletes the draw and every link for good. This cannot be undone."));
        var dRow = make("div", "row");
        var yesBtn = make("button", "alt", T("manage_delete.confirm_btn") || "Delete for good");
        yesBtn.type = "button";
        var noBtn = make("button", "alt", T("manage_delete.cancel_btn") || "Keep the draw");
        noBtn.type = "button";
        dRow.appendChild(yesBtn);
        dRow.appendChild(noBtn);
        deleteCtl.appendChild(dRow);
        noBtn.addEventListener("click", function () {
          deleteCtl.innerHTML = "";
          deleteCtl.appendChild(delBtn);
        });
        yesBtn.addEventListener("click", function () {
          yesBtn.disabled = true;
          noBtn.disabled = true;
          fetch(GROUPS_API + "/" + encodeURIComponent(code) + "/delete", {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: "{}"
          }).then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
              if (!data || data.ok !== true) throw new Error("bad");
              trackManageAction("delete-draw");
              try {
                var savedRec2 = loadDrawRecord();
                if (savedRec2 && savedRec2.sl && savedRec2.sl.m === code) clearDrawRecord();
              } catch (e) {}
              sec.innerHTML = "";
              sec.appendChild(make("h2", null, T("manage_delete.done_title") || "This draw has been deleted."));
              sec.appendChild(make("p", "sub",
                T("manage_delete.done_line") || "Every link for this draw has stopped working."));
              var doneBtn = make("button", "secondary", T("manage_view.back_to_tool") || "Back to the tool");
              doneBtn.type = "button";
              doneBtn.addEventListener("click", function () { location.href = "/"; });
              sec.appendChild(doneBtn);
            })
            .catch(function () {
              yesBtn.disabled = false;
              noBtn.disabled = false;
              deleteCtl.appendChild(make("p", "hint",
                T("manage_delete.error") || "Could not delete the draw just now. Your draw is unchanged: try again in a bit."));
            });
        });
      });
    })();
    var homeBtn = make("button", "secondary", T("manage_view.back_to_tool") || "Back to the tool");
    homeBtn.type = "button";
    homeBtn.addEventListener("click", function () {
      try { sessionStorage.removeItem("ss_path_v1"); } catch (e) {}
      location.href = "/";
    });
    sec.appendChild(homeBtn);
  }

  function initManage(code) {
    el("organizer").hidden = true;
    hideWorksWithAi();
    var org = el("organizer");
    var sec = make("section", "block");
    sec.id = "manageView";
    sec.setAttribute("aria-label", T("manage_view.aria_label") || "Manage this draw");
    org.parentNode.insertBefore(sec, org.nextSibling);
    var status = make("p", "sub", T("manage_view.opening_group") || "Opening your group…");
    sec.appendChild(status);
    var manageResponded = false;
    fetch(GROUPS_API + "/" + encodeURIComponent(code))
      .then(function (r) { manageResponded = true; return r.ok ? r.json() : null; })
      .then(function (rec) {
        if (!rec || !Array.isArray(rec.people) || !rec.people.length) throw new Error("gone");
        manageDrawId = validDrawId(rec.di) ? rec.di : null;
        try {
          if (typeof fleetTrack === "function") {
            fleetTrack("manage_opened", mergeProps({ tool: "secret-santa", result: "ok", people_bucket: groupSizeBucket(rec.people.length) }, drawIdProps()));
          }
        } catch (e) {}
        // SPEC-SS-AMIGO-01: the group record's language wins
        // before the view renders — the manage page speaks the
        // language the draw was run in.
        if (isLang(rec.lang)) {
          setLang(rec.lang);
          sec.setAttribute("aria-label", T("manage_view.aria_label") || "Manage this draw");
        }
        renderManage(sec, code, rec);
      })
      .catch(function () {
        try {
          if (typeof fleetTrack === "function") {
            fleetTrack("manage_opened", { tool: "secret-santa", result: manageResponded ? "not-found" : "load-error" });
          }
        } catch (e) {}
        // SPEC-RW-01 (Nov 9, 2026): the manage error gets a real
        // headline (it was one small gray paragraph, easy to miss)
        // and the same paste recovery as the other error views.
        sec.innerHTML = "";
        sec.appendChild(make("h2", null, T("manage_view.bad_link_title") || "This manage link does not work."));
        sec.appendChild(make("p", "sub", T("manage_view.bad_link_body") || "It may have been replaced by a newer one. On the device that ran the draw, open your saved draw and copy the current group link."));
        var mLab = make("label", "lab", T("recovery.paste_label") || "Have the full link in a message? Paste it here.");
        mLab.htmlFor = "managePasteBox";
        sec.appendChild(mLab);
        var mBox = make("input", null); mBox.type = "text"; mBox.id = "managePasteBox";
        mBox.setAttribute("autocomplete", "off");
        mBox.setAttribute("placeholder", T("recovery.paste_placeholder") || "Paste your full link");
        sec.appendChild(mBox);
        var mRow = make("div", "navrow");
        var mBtn = make("button", "primary", T("recovery.open_my_link") || "Open my link");
        mBtn.type = "button"; mBtn.id = "managePasteBtn";
        mRow.appendChild(mBtn); sec.appendChild(mRow);
        var mErr = make("p", "hint", T("recovery.bad_paste") || "That link doesn\u2019t work. Check you copied the whole thing.");
        mErr.id = "managePasteErr"; mErr.hidden = true;
        sec.appendChild(mErr);
        initPasteRecovery("managePasteBox", "managePasteBtn", "managePasteErr");
      });
  }

  /* Paste-a-link recovery (NEW IDEA 03): the stripped-link
     notice (Addendum 2075) was honest but a dead end, while the
     recipient usually still has the full link as text in the
     chat — the tap lost the private part, the message did not.
     One paste box on the notice only. The pasted text is read
     once, on this device, and cleared the moment it is read:
     it is never rendered back as visible text (the 2059 rule),
     never stored, and never sent anywhere. A recovered link
     routes exactly as if it had arrived intact. */
  function initPasteRecovery(boxId, btnId, errId) {
    var box = document.getElementById(boxId || "pasteLinkBox");
    var btn = document.getElementById(btnId || "pasteLinkBtn");
    var err = document.getElementById(errId || "pasteLinkErr");
    if (!box || !btn || box.getAttribute("data-wired")) return;
    box.setAttribute("data-wired", "1");
    function attempt() {
      var text = String(box.value || "");
      box.value = "";
      if (err) err.hidden = true;
      var pm = /#p=([A-Za-z0-9\-_]+)/.exec(text);
      var sm = /\/(s|g|e)\/([A-Za-z0-9]{8})(?![A-Za-z0-9])/.exec(text);
      text = "";
      if (pm && pm[1]) {
        // Setting the hash reboots into the reveal through the
        // boot hashchange handler — the identical arrival path.
        location.hash = "#p=" + pm[1];
        return;
      }
      if (sm) { location.href = "/" + sm[1] + "/" + sm[2]; return; }
      if (err) err.hidden = false;
    }
    btn.addEventListener("click", attempt);
    box.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); attempt(); }
    });
    box.addEventListener("paste", function () { setTimeout(attempt, 0); });
  }

  /* SPEC-SS-CONVERGE-01: homepage bridges into the module's form.
     The sample card's "Start from the sample" fills the module's
     rows with the sample four, under the same draft note the wizard
     showed (its three language strings ride along here, since the
     note element itself is gone). */
  var SAMPLE_NOTES = {
    en: "Sample names — tap one to type over it. Nothing is drawn until you tap Draw.",
    es: "Nombres de muestra — toca uno para escribir encima. No se sortea nada hasta que toques Sortear.",
    pt: "Nomes de exemplo — toque em um para escrever por cima. Nada é sorteado até você tocar em Sortear."
  };
  function initVdrawBridges() {
    var btn = el("sampleStart");
    if (btn) btn.addEventListener("click", function () {
      /* SPEC-SS-MEASURE-02: the press itself, measured on the
         button (module-form surfaces bridge through here). */
      try { if (typeof fleetTrack === "function") fleetTrack("sample_start_pressed", { tool: "secret-santa" }); } catch (e) {}
      vdApply({ names: SAMPLE_DRAFT_NAMES.slice(), note: SAMPLE_NOTES[LANG] || SAMPLE_NOTES.en });
      if (typeof window.__SS_VDRAW_SCROLL__ === "function") window.__SS_VDRAW_SCROLL__();
      else { var tool = el("tool"); if (tool) tool.scrollIntoView(); }
      // Focus only on fine-pointer (desktop) devices, and only
      // after the scroll has had time to land: focusing mid-scroll
      // can strand the scroll (the Nov 23, 2026 desktop bug), and
      // on touch devices focus would pop the keyboard uninvited —
      // mobile gets the scroll only.
      var finePointer = false;
      try { finePointer = window.matchMedia("(pointer: fine)").matches; } catch (e) {}
      if (finePointer) {
        var first = document.querySelector("[data-vdraw] .vd-name");
        if (first) setTimeout(function () { first.focus({ preventScroll: true }); try { first.select(); } catch (e) {} }, 700);
      }
    });
  }

  /* ---------- Boot ---------- */
  function boot() {
    // Short + manage links first (Nov 7, 2026): the code
    // was lifted out of the address at load; route on it
    // before anything else. A #p= link never sets it.
    if (PATH_CODE && PATH_CODE.kind === "s") { initShortReveal(PATH_CODE.code); return; }
    if (PATH_CODE && PATH_CODE.kind === "g") { initManage(PATH_CODE.code); return; }
    if (PATH_CODE && PATH_CODE.kind === "e") { initGroupPage(PATH_CODE.code); return; }
    var m = /#p=([A-Za-z0-9\-_]+)/.exec(location.hash || "");
    var bootToken = m ? m[1] : null;
    // A private link pasted into an already-open tab arrives as a
    // hash change, not a fresh load. Reboot into the reveal view
    // for the NEW link. This must register on the reveal path too
    // (SAFETY LANE 3, Oct 31, 2026): it used to register only on
    // the organizer path and only while the reveal was hidden, so
    // on a shared device a second person's link opened in the
    // first person's tab silently kept showing the first match.
    // Reload only when the token actually changes, so re-tapping
    // your own link does nothing.
    window.addEventListener("hashchange", function () {
      var nm = /#p=([A-Za-z0-9\-_]+)/.exec(location.hash || "");
      if (nm && nm[1] !== bootToken) location.reload();
    });
    if (m) {
      revealLinkSource = "share-link";
      initReveal(CORE.parseToken(m[1]), parseTrkRef());
      return;
    }
    // Stripped-link arrival (Nov 7, 2026, office-sim): a share link
    // whose private #p= part was cut off in transit (some apps and
    // in-app browsers drop the fragment) used to land silently on
    // the organizer home — on the organizer's own phone that renders
    // their saved draw, which reads exactly like "the link opened
    // the organizer screen." Say what happened, out loud, instead.
    try {
      var viaQ = new URLSearchParams(location.search || "").get("via");
      // An empty #p= token is a stripped link too (Addendum
      // 2070, SPEC-SS-VERIFY2065-03): the marker survived but
      // the token did not. A valid token returned above; a
      // garbage one lands on the reveal error view — only the
      // empty one used to slip through to a silent home.
      var pEmpty = /^#p=(&|$)/.test(location.hash || "");
      if (viaQ === "share" || viaQ === "group" || PATH_STRIPPED || pEmpty) {
        var ln = document.getElementById("linkMissingNote");
        if (ln) { ln.hidden = false; ln.setAttribute("tabindex", "-1"); ln.focus({ preventScroll: false }); }
        initPasteRecovery();
      }
    } catch (e) {}
    if (HAS_WIZARD) {
      initStep1();
      initStep2();
      initAsk();
      initStep3();
    } else {
      initVdrawBridges();
    }
    initSavedSection();
    showReturnHook();
    var setupPayload = null;
    try {
      setupPayload = window.__SS_SETUP ? CORE.parseSetupToken(window.__SS_SETUP) : null;
    } catch (e) { setupPayload = null; }
    if (setupPayload) applySetup(setupPayload);
    applyWarmState();
    var startBtnEl = el("startBtn");
    if (startBtnEl) startBtnEl.addEventListener("click", function () {
      setTimeout(function () {
        var ft = el("groupName") || document.querySelector("[data-vdraw] .vd-name");
        if (ft) ft.focus({ preventScroll: true });
      }, 350);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
