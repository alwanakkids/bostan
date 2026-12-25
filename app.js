/* ============================================================
   بستان — تطبيق المذاكرة واللعب
   كل حاجة هنا بتشتغل من غير إنترنت بعد أول تحميل.
   ============================================================ */
(() => {
  "use strict";

  const D = window.BOSTAN;
  const app = document.getElementById("app");
  const KEY = "bostan.v1";
  const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  const ar = n => String(n).replace(/[0-9]/g, d => AR_DIGITS[+d]);
  const NUMERALS = ["١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩", "١٠"];
  const AR_LETTERS = ["أ", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي"];
  const EN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

  /* ---------------- التخزين: كل حاجة على جهاز صاحب التطبيق ---------------- */
  const blank = () => ({ pts: 0, levels: {}, act: {}, stickers: {}, sound: true, last: null });
  let S;
  try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { S = blank(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

  /* ---------------- أدوات صغيرة ---------------- */
  const hashStr = s => { let h = 5381; for (const c of String(s)) h = (h * 33 + c.codePointAt(0)) >>> 0; return h >>> 0; };
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(arr, r) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const sample = (arr, n, r) => shuffle(arr, r).slice(0, n);
  const uniq = arr => [...new Set(arr)];
  const starsFor = (score, total) => { const q = total ? score / total : 0; return q >= 0.9 ? 3 : q >= 0.7 ? 2 : q >= 0.5 ? 1 : 0; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  /* ---------------- البحث في المحتوى ---------------- */
  const allGrades = () => D.stages.flatMap(st => st.grades.map(g => Object.assign({ stage: st }, g)));
  function findGrade(gid) { return allGrades().find(g => g.id === gid); }
  function findSubject(gid, sid) { const g = findGrade(gid); return g && (g.subjects || []).find(s => s.id === sid); }
  function findLesson(lid) {
    for (const g of allGrades()) for (const s of (g.subjects || [])) for (const l of s.lessons) if (l.id === lid) return { grade: g, subject: s, lesson: l };
    return null;
  }
  const lessonCount = g => (g.subjects || []).reduce((n, s) => n + s.lessons.length, 0);

  /* ---------------- الأصوات (من غير أي ملفات) ---------------- */
  let actx = null;
  function tone(freq, dur, when, type) {
    if (!S.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "sine"; o.frequency.value = freq;
      const t0 = actx.currentTime + (when || 0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(actx.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) {}
  }
  const sndGood = () => { tone(660, 0.14, 0); tone(880, 0.16, 0.1); };
  const sndBad = () => { tone(220, 0.18, 0, "triangle"); };
  const sndWin = () => { tone(660, 0.14, 0); tone(880, 0.14, 0.12); tone(1100, 0.22, 0.24); };

  /* ---------------- بناء أسئلة الدرس ----------------
     كل سؤال بيتولّد من كروت الدرس نفسها + أسئلة مكتوبة عندنا.
     ١٠٠ سؤال على ١٠ مستويات لكل درس. ---------------- */
  const pools = new Map();
  function firstLetter(w) {
    const c = String(w).trim()[0];
    return c === "ا" ? "أ" : c;
  }
  function buildPool(subject, lesson) {
    const r = rng(hashStr(lesson.id));
    const out = [], seen = new Set();
    const add = q => {
      if (out.length >= 100) return;
      if (!q.opts || q.opts.length < 2 || q.ai < 0) return;
      const sig = q.t + "|" + JSON.stringify(q.v || null) + "|" + q.opts.map(o => o.t).join("~");
      if (seen.has(sig)) return;
      seen.add(sig); out.push(q);
    };

    const cards = (lesson.cards || []).filter(c => c.e || c.shape);
    const wordCards = cards.filter(c => c.w && c.e && !c.n);
    const countCards = cards.filter(c => c.n);
    const shapeCards = cards.filter(c => c.shape);
    const siblings = subject.lessons.flatMap(l => l.cards || []);
    const wordPool = uniq(siblings.filter(c => c.w && c.e).map(c => c.w));
    const picPool = [];
    siblings.filter(c => c.w && c.e).forEach(c => { if (!picPool.some(p => p.t === c.w)) picPool.push({ t: c.w, e: c.e }); });
    const shapePool = [];
    siblings.filter(c => c.shape).forEach(c => { if (!shapePool.some(p => p.t === c.w)) shapePool.push({ t: c.w, shape: c.shape, color: c.color }); });
    const letters = lesson.letter ? AR_LETTERS : (lesson.lang === "en" ? EN_LETTERS : null);
    const maxN = countCards.length ? Math.max.apply(null, countCards.map(c => c.n)) : 10;
    const NPOOL = NUMERALS.slice(0, Math.max(3, Math.min(10, maxN + 3)));

    /* أسئلة مكتوبة بإيدينا */
    (lesson.extras || []).forEach(x => {
      const rr = rng(hashStr(lesson.id + "|" + x.q));
      const opts = shuffle(x.options.map(t => ({ t })), rr);
      add({ t: x.q, v: null, om: "text", opts, ai: opts.findIndex(o => o.t === x.a) });
    });

    for (let round = 0; round < 26 && out.length < 100; round++) {
      /* الصورة ← الكلمة */
      wordCards.forEach(c => {
        const near = sample(wordCards.filter(x => x.w !== c.w).map(x => ({ t: x.w })), 4, r);
        const far = sample(wordPool.filter(w => w !== c.w && !near.some(n => n.t === w)).map(w => ({ t: w })), 4 - near.length, r);
        const opts = shuffle([{ t: c.w }].concat(near, far), r);
        add({ t: lesson.prompt || (lesson.lang === "en" ? "إيه ده بالإنجليزي؟" : "إيه اللي في الصورة؟"), v: { kind: "emoji", e: c.e }, om: "text", opts, ai: opts.findIndex(o => o.t === c.w) });
      });
      /* الكلمة ← الصورة */
      wordCards.forEach(c => {
        const near = sample(wordCards.filter(x => x.w !== c.w).map(x => ({ t: x.w, e: x.e })), 4, r);
        const far = sample(picPool.filter(p => p.t !== c.w && !near.some(n => n.t === p.t)), 4 - near.length, r);
        const opts = shuffle([{ t: c.w, e: c.e }].concat(near, far), r);
        add({ t: "اختار الصورة اللي اسمها «" + c.w + "»", v: null, om: "emoji", opts, ai: opts.findIndex(o => o.t === c.w) });
      });
      /* الحرف الأول */
      if (letters) wordCards.forEach(c => {
        const good = firstLetter(c.w);
        const nearL = uniq(wordCards.map(x => firstLetter(x.w)).filter(l => l !== good)).map(l => ({ t: l }));
        const opts = shuffle([{ t: good }].concat(sample(nearL, 3, r), sample(letters.filter(l => l !== good && !nearL.some(n => n.t === l)).map(l => ({ t: l })), 4 - Math.min(3, nearL.length), r)), r);
        add({ t: "كلمة «" + c.w + "» بتبدأ بحرف إيه؟", v: { kind: "word", t: c.w }, om: "text", opts, ai: opts.findIndex(o => o.t === good) });
      });
      /* العدّ */
      countCards.forEach(c => {
        const good = NUMERALS[c.n - 1];
        const opts = shuffle([{ t: good }].concat(sample(NPOOL.filter(x => x !== good).map(x => ({ t: x })), 4, r)), r);
        add({ t: "كام حاجة في الصورة؟", v: { kind: "count", e: c.e, n: c.n }, om: "text", opts, ai: opts.findIndex(o => o.t === good) });
      });
      countCards.forEach(c => {
        const good = NUMERALS[c.n - 1];
        const pool = [];
        countCards.filter(x => x !== c).forEach(x => pool.push({ t: NUMERALS[x.n - 1], e: x.e, n: x.n }));
        NPOOL.forEach(x => { if (x !== good && !pool.some(p => p.t === x)) pool.push({ t: x, e: c.e, n: NUMERALS.indexOf(x) + 1 }); });
        const opts = shuffle([{ t: good, e: c.e, n: c.n }].concat(sample(pool, 4, r)), r);
        add({ t: "اختار الصورة اللي فيها " + good + " حاجة", v: { kind: "num", t: good }, om: "count", opts, ai: opts.findIndex(o => o.t === good) });
      });
      /* أسئلة أرقام: اللي بعد واللي قبل والأكبر */
      countCards.forEach(c => {
        const good = NUMERALS[c.n - 1];
        const after = NUMERALS[c.n];
        const before = NUMERALS[c.n - 2];
        const others = sample(NPOOL.filter(x => x !== good && x !== after && x !== before).map(x => ({ t: x })), 6, r);
        if (after) {
          const opts = shuffle([{ t: after }].concat(sample(NPOOL.filter(x => x !== after).map(x => ({ t: x })), 4, r)), r);
          add({ t: "إيه الرقم اللي بعد " + good + "؟", v: { kind: "num", t: good }, om: "text", opts, ai: opts.findIndex(o => o.t === after) });
          const o2 = shuffle([{ t: after }].concat(sample(NPOOL.filter(x => x !== after).map(x => ({ t: x })), 4, r)), r);
          add({ t: good + " وزود واحد يبقى كام؟", v: null, om: "text", opts: o2, ai: o2.findIndex(o => o.t === after) });
        }
        if (before) {
          const opts = shuffle([{ t: before }].concat(sample(NPOOL.filter(x => x !== before).map(x => ({ t: x })), 4, r)), r);
          add({ t: "إيه الرقم اللي قبل " + good + "؟", v: { kind: "num", t: good }, om: "text", opts, ai: opts.findIndex(o => o.t === before) });
        }
        const rival = others[0] && others[0].t;
        if (rival) {
          const bigger = NUMERALS.indexOf(good) > NUMERALS.indexOf(rival) ? good : rival;
          const rest = sample(NUMERALS.filter(x => x !== good && x !== rival).map(x => ({ t: x })), 3, r);
          const opts = shuffle([{ t: bigger }, { t: bigger === good ? rival : good }].concat(rest), r);
          add({ t: "إيه الرقم الأكبر: " + good + " ولا " + rival + "؟", v: null, om: "text", opts, ai: opts.findIndex(o => o.t === bigger) });
        }
      });

      /* الأشكال */
      shapeCards.forEach(c => {
        const opts = shuffle([{ t: c.w }].concat(sample(shapePool.filter(s => s.t !== c.w).map(s => ({ t: s.t })), 4, r)), r);
        add({ t: "إيه اسم الشكل ده؟", v: { kind: "shape", shape: c.shape, color: c.color }, om: "text", opts, ai: opts.findIndex(o => o.t === c.w) });
      });
      shapeCards.forEach(c => {
        const opts = shuffle([{ t: c.w, shape: c.shape, color: c.color }].concat(sample(shapePool.filter(s => s.t !== c.w), 4, r)), r);
        add({ t: "اختار الشكل اللي اسمه «" + c.w + "»", v: null, om: "shape", opts, ai: opts.findIndex(o => o.t === c.w) });
      });
    }

    const ordered = shuffle(out, rng(hashStr(lesson.id + "|levels")));
    const levels = [];
    for (let i = 0; i < 10; i++) levels.push([]);
    ordered.forEach(q => {
      const sig = q.t + "|" + JSON.stringify(q.v || null);
      let slot = levels.find(l => l.length < 10 && !l.some(x => x.__sig === sig));
      if (!slot) slot = levels.find(l => l.length < 10);
      if (!slot) return;
      q.__sig = sig;
      slot.push(q);
    });
    levels.forEach(l => l.forEach(q => { delete q.__sig; }));
    const res = { levels, total: ordered.length };
    pools.set(lesson.id, res);
    return res;
  }
  function poolFor(subject, lesson) { return pools.get(lesson.id) || buildPool(subject, lesson); }

  /* ---------------- رسم الأشكال ---------------- */
  function shapeHTML(shape, color, cls) {
    const c = color || "#16755C";
    const common = 'viewBox="0 0 100 100" class="shape ' + (cls || "") + '" aria-hidden="true"';
    if (shape === "circle") return '<svg ' + common + '><circle cx="50" cy="50" r="42" fill="' + c + '"/></svg>';
    if (shape === "square") return '<svg ' + common + '><rect x="10" y="10" width="80" height="80" rx="8" fill="' + c + '"/></svg>';
    if (shape === "triangle") return '<svg ' + common + '><path d="M50 10 L92 88 H8 Z" fill="' + c + '" stroke-linejoin="round"/></svg>';
    if (shape === "rect") return '<svg ' + common + '><rect x="6" y="26" width="88" height="48" rx="6" fill="' + c + '"/></svg>';
    if (shape === "star") return '<svg ' + common + '><path d="M50 6 L61 38 H95 L67 58 L78 92 L50 72 L22 92 L33 58 L5 38 H39 Z" fill="' + c + '"/></svg>';
    return "";
  }

  /* ---------------- رسم أي عنصر بصري ---------------- */
  function visual(v, cls) {
    if (!v) return "";
    if (v.kind === "emoji") return '<div class="vis ' + (cls || "") + '"><span class="emo">' + v.e + "</span></div>";
    if (v.kind === "word") return '<div class="vis ' + (cls || "") + '"><span class="visword">' + esc(v.t) + "</span></div>";
    if (v.kind === "num") return '<div class="vis ' + (cls || "") + '"><span class="visnum">' + v.t + "</span></div>";
    if (v.kind === "shape") return '<div class="vis ' + (cls || "") + '">' + shapeHTML(v.shape, v.color) + "</div>";
    if (v.kind === "count") {
      let items = "";
      for (let i = 0; i < v.n; i++) items += '<span class="emo sm">' + v.e + "</span>";
      return '<div class="vis count ' + (cls || "") + '">' + items + "</div>";
    }
    return "";
  }

  /* ---------------- شاشة الرئيسية ---------------- */
  function starsLine(n) {
    return '<span class="stars">' + [0, 1, 2].map(i => '<span class="' + (i < n ? "on" : "off") + '">★</span>').join("") + "</span>";
  }
  function totalStars() {
    let t = 0;
    Object.keys(S.levels).forEach(lid => Object.values(S.levels[lid]).forEach((sc, i) => {
      const f = findLesson(lid); if (!f) return;
      const p = poolFor(f.subject, f.lesson);
      const total = (p.levels[i] || []).length || 10;
      t += starsFor(sc, total);
    }));
    return t;
  }
  function gradeProgress(g) {
    const subjects = g.subjects || [];
    const lessons = subjects.reduce((n, s) => n + s.lessons.length, 0);
    const done = subjects.reduce((n, s) => n + s.lessons.filter(l => S.stickers[l.id]).length, 0);
    return { lessons, done };
  }

  function header(back) {
    return '<header class="topbar">' +
      (back ? '<a class="iconbtn" href="' + back + '" aria-label="رجوع">›</a>' : '<span class="brandmark" aria-hidden="true">🌿</span>') +
      '<a class="brand" href="#/">بستان</a>' +
      '<div class="topright">' +
        '<span class="pill pts" title="نقطك">⭐ <b id="pts">' + ar(S.pts) + "</b></span>" +
        '<button class="iconbtn sound" data-act="sound" aria-label="الصوت">' + (S.sound ? "🔊" : "🔇") + "</button>" +
      "</div></header>";
  }

  function viewHome() {
    const kg = findGrade("kg1");
    const last = S.last && findLesson(S.last.lid);
    const p = gradeProgress(kg);
    let html = header("");
    html += '<section class="hero">' +
      '<div class="hero-art" aria-hidden="true"><span>⭐</span><span>📚</span><span>🎈</span></div>' +
      '<h1>اتعلّم، العب،<br>واجمع ملصقات</h1>' +
      '<p>دروس بالصور، وأسئلة بعد كل درس، وملصق بتاخده لما تخلص.</p>' +
      '<a class="btn big" href="#/g/kg1">ابدأ من كي جي ١</a>' +
      '<div class="herochips"><span>🎯 ١٠٠ سؤال لكل درس</span><span>⭐ ' + ar(totalStars()) + ' نجمة</span></div>' +
      "</section>";

    if (last) {
      html += '<a class="card continue" href="#/l/' + last.lesson.id + '">' +
        '<span class="continue-ico">' + last.lesson.icon + "</span>" +
        '<span class="grow"><b>كمّل من حيث وقفت</b><small>' + esc(last.lesson.title) + "</small></span>" +
        '<span class="chev">‹</span></a>';
    }

    html += '<h2 class="sec">المراحل</h2>';
    D.stages.forEach(st => {
      html += '<h3 class="stagehead">' + st.icon + " " + esc(st.name) + "</h3><div class=\"grid grades\">";
      st.grades.forEach(g => {
        if (!g.ready) {
          html += '<div class="card grade locked"><span class="gnum">' + esc(g.name) + '</span><small>قريبًا</small></div>';
        } else {
          const pr = gradeProgress(g);
          const pct = pr.lessons ? Math.round((pr.done / pr.lessons) * 100) : 0;
          html += '<a class="card grade" href="#/g/' + g.id + '">' +
            '<span class="gnum">' + esc(g.name) + "</span>" +
            '<small>' + ar(pr.lessons) + " درس · " + ar(pr.done) + " ملصق</small>" +
            '<span class="bar"><i style="width:' + pct + '%"></i></span></a>';
        }
      });
      html += "</div>";
    });

    html += '<details class="card block backup"><summary>📲 انقل تقدّمك لجهاز تاني</summary>' +
      "<p>نجومك وملصقاتك محفوظة على الجهاز ده بس. اعمل كود، والصقه على الجهاز التاني.</p>" +
      '<textarea id="code" class="field" dir="ltr" rows="3" placeholder="الكود هنا"></textarea>' +
      '<div class="row"><button class="btn" data-act="code-out">اعمل كود</button><button class="btn ghost" data-act="code-in">رجّع تقدّمي</button></div>' +
      '<p id="codemsg" class="msg" role="status"></p></details>';
    html += '<p class="foot">تقدّمك محفوظ على جهازك · بستان</p>';
    return html;
  }

  function viewGrade(gid) {
    const g = findGrade(gid);
    if (!g || !g.ready) return viewMissing();
    let html = header("#/");
    html += '<h1 class="pagetitle">' + esc(g.name) + "</h1>";
    const pr = gradeProgress(g);
    html += '<p class="lead">' + ar(pr.lessons) + " درس في " + ar((g.subjects || []).length) + " مواد · خدت " + ar(pr.done) + " ملصق</p>";
    html += '<a class="card albumcard" href="#/album/' + g.id + '">' +
      '<span class="album-ico">🏅</span><span class="grow"><b>ألبوم الملصقات</b><small>' + ar(pr.done) + " من " + ar(pr.lessons) + "</small></span><span class=\"chev\">‹</span></a>";
    html += '<div class="grid subj">';
    (g.subjects || []).forEach(s => {
      const done = s.lessons.filter(l => S.stickers[l.id]).length;
      const pct = Math.round((done / s.lessons.length) * 100);
      html += '<a class="card subject" href="#/s/' + g.id + "/" + s.id + '" style="--c:' + s.color + '">' +
        '<span class="sicon">' + s.icon + "</span>" +
        "<h3>" + esc(s.name) + "</h3>" +
        "<small>" + esc(s.full) + "</small>" +
        '<span class="bar"><i style="width:' + pct + '%"></i></span>' +
        "<small>" + ar(s.lessons.length) + " دروس · " + ar(done) + " ملصق</small></a>";
    });
    html += "</div>";
    return html;
  }

  function viewSubject(gid, sid) {
    const g = findGrade(gid), s = findSubject(gid, sid);
    if (!g || !s) return viewMissing();
    let html = header("#/g/" + gid);
    html += '<h1 class="pagetitle"><span style="color:' + s.color + '">' + s.icon + "</span> " + esc(s.name) + "</h1>";
    html += '<p class="lead">' + esc(s.full) + " · " + esc(g.name) + "</p>";
    html += '<div class="lessonlist">';
    s.lessons.forEach((l, i) => {
      const got = S.levels[l.id] || {};
      const p = poolFor(s, l);
      let st = 0;
      Object.keys(got).forEach(k => { st += starsFor(got[k], (p.levels[k] || []).length || 10); });
      const hasSticker = !!S.stickers[l.id];
      html += '<a class="card lessonrow" href="#/l/' + l.id + '">' +
        '<span class="lnum">' + ar(i + 1) + "</span>" +
        '<span class="lico">' + l.icon + "</span>" +
        '<span class="grow"><b>' + esc(l.title) + "</b><small>" + ar(p.total) + " سؤال · ١٠ مستويات</small></span>" +
        '<span class="lstat">' + (hasSticker ? '<span class="sticker-mini">' + l.sticker.e + "</span>" : starsLine(st > 0 ? Math.min(3, Math.ceil(st / 3)) : 0)) + "</span>" +
        "</a>";
    });
    html += "</div>";
    return html;
  }

  function viewLesson(lid) {
    const f = findLesson(lid);
    if (!f) return viewMissing();
    const { grade, subject, lesson } = f;
    const p = poolFor(subject, lesson);
    const got = S.levels[lid] || {};
    let html = header("#/s/" + grade.id + "/" + subject.id);
    html += '<h1 class="pagetitle">' + lesson.icon + " " + esc(lesson.title) + "</h1>";
    html += '<p class="lead">' + esc(lesson.intro) + "</p>";

    html += '<div class="cards">';
    (lesson.cards || []).forEach(c => {
      let vis = "";
      if (c.n) {
        let items = "";
        for (let i = 0; i < c.n; i++) items += '<span class="emo">' + c.e + "</span>";
        vis = '<span class="cardvis countvis">' + items + "</span>";
      } else if (c.shape) {
        vis = '<span class="cardvis">' + shapeHTML(c.shape, c.color) + "</span>";
      } else {
        vis = '<span class="cardvis"><span class="emo">' + c.e + "</span></span>";
      }
      html += '<div class="card pcard">' + vis + "<b>" + esc(c.w) + "</b><small>" + esc(c.note || "") + "</small></div>";
    });
    html += "</div>";

    html += '<div class="cta">' +
      '<a class="btn big" href="#/a/' + lid + '">نشاط سريع · ٥ أسئلة</a>' +
      '<small class="hint">خلّص النشاط وهتاخد ملصق الدرس ' + lesson.sticker.e + "</small></div>";

    html += '<h2 class="sec">الاختبار · ١٠ مستويات</h2><div class="levels">';
    p.levels.forEach((lv, i) => {
      const best = got[i];
      html += '<a class="card level" href="#/q/' + lid + "/" + i + '">' +
        '<span class="lnum">' + ar(i + 1) + "</span>" +
        starsLine(best == null ? 0 : starsFor(best, lv.length)) +
        "<small>" + (best == null ? "لسه" : ar(best) + " / " + ar(lv.length)) + "</small></a>";
    });
    html += "</div>";
    return html;
  }

  function viewAlbum(gid) {
    const g = findGrade(gid);
    if (!g || !g.ready) return viewMissing();
    const total = (g.subjects || []).reduce((n, s) => n + s.lessons.length, 0);
    const have = (g.subjects || []).reduce((n, s) => n + s.lessons.filter(l => S.stickers[l.id]).length, 0);
    let html = header("#/g/" + gid);
    html += '<h1 class="pagetitle">🏅 ألبوم الملصقات</h1>';
    html += '<p class="lead">' + ar(have) + " من " + ar(total) + " ملصق</p>";
    (g.subjects || []).forEach(s => {
      html += '<h2 class="sec">' + s.icon + " " + esc(s.name) + "</h2><div class=\"albumgrid\">";
      s.lessons.forEach(l => {
        const got = !!S.stickers[l.id];
        html += '<a class="sticker ' + (got ? "got" : "lock") + '" href="#/l/' + l.id + '" style="--c:' + s.color + '">' +
          '<span class="se">' + (got ? l.sticker.e : "🔒") + "</span>" +
          "<small>" + (got ? esc(l.sticker.n) : "لسه") + "</small></a>";
      });
      html += "</div>";
    });
    return html;
  }

  function viewMissing() {
    return header("#/") + '<div class="empty"><div class="big">🚧</div><p>الصفحة دي مش موجودة.</p><a class="btn" href="#/">ارجع للرئيسية</a></div>';
  }

  /* ---------------- التشغيل: اختبار أو نشاط ---------------- */
  let run = null;
  function startQuiz(lid, levelIdx, mode) {
    const f = findLesson(lid);
    if (!f) { location.hash = "#/"; return; }
    const p = poolFor(f.subject, f.lesson);
    let items;
    if (mode === "act") {
      const r = rng(hashStr(lid + "|act"));
      items = shuffle(p.levels[0] || [], r).slice(0, 5);
      if (items.length < 5) items = (p.levels[0] || []).slice(0, 5);
    } else {
      items = p.levels[levelIdx] || [];
    }
    run = { lid, levelIdx, mode, items, i: 0, score: 0, locked: false, f };
    paintQuiz();
  }

  function paintQuiz() {
    const { f, items, i, mode } = run;
    const q = items[i];
    const pct = Math.round((i / items.length) * 100);
    let html = '<div class="quiztop">' +
      '<button class="iconbtn" data-act="quit" aria-label="اقفل">✕</button>' +
      '<div class="qprog"><i style="width:' + pct + '%"></i></div>' +
      '<span class="qcount">' + ar(i + 1) + " / " + ar(items.length) + "</span></div>";
    html += '<div class="quizbody">';
    html += '<p class="qask">' + esc(q.t) + "</p>";
    html += visual(q.v);
    html += '<div class="opts ' + (q.om || "text") + '">';
    q.opts.forEach((o, k) => {
      let inner;
      if (q.om === "emoji") inner = '<span class="emo">' + o.e + "</span>";
      else if (q.om === "shape") inner = shapeHTML(o.shape, o.color, "opt");
      else if (q.om === "count") {
        let s = "";
        for (let z = 0; z < o.n; z++) s += '<span class="emo sm">' + o.e + "</span>";
        inner = '<span class="countopt">' + s + "</span>";
      } else inner = "<b>" + esc(o.t) + "</b>";
      html += '<button class="opt" data-opt="' + k + '">' + inner + "</button>";
    });
    html += "</div></div>";
    html += '<div class="qfeed" id="qfeed" aria-live="polite"></div>';
    app.innerHTML = html;
    app.scrollTop = 0;
    window.scrollTo(0, 0);
  }

  function answer(k) {
    if (!run || run.locked) return;
    run.locked = true;
    const q = run.items[run.i];
    const ok = k === q.ai;
    const btns = app.querySelectorAll(".opt");
    btns.forEach((b, idx) => {
      b.disabled = true;
      if (idx === q.ai) b.classList.add("right");
      if (idx === k && !ok) b.classList.add("wrong");
    });
    const feed = document.getElementById("qfeed");
    if (ok) { run.score++; sndGood(); feed.className = "qfeed show good"; feed.textContent = "أحسنت! ✅"; }
    else { sndBad(); feed.className = "qfeed show bad"; feed.textContent = "الإجابة الصح: " + q.opts[q.ai].t; }
    setTimeout(() => {
      run.locked = false;
      run.i++;
      if (run.i >= run.items.length) finishQuiz();
      else paintQuiz();
    }, ok ? 750 : 1250);
  }

  function finishQuiz() {
    const { f, items, score, mode, levelIdx, lid } = run;
    const total = items.length;
    const st = starsFor(score, total);
    const gained = score * 10 + (st === 3 ? 30 : 0);
    S.pts += gained;
    if (mode === "act") {
      const prev = S.act[lid] || 0;
      S.act[lid] = Math.max(prev, score);
      const pass = score >= 4;
      if (pass && !S.stickers[lid]) { S.stickers[lid] = 1; S.pts += 50; }
    } else {
      S.levels[lid] = S.levels[lid] || {};
      const prev = S.levels[lid][levelIdx];
      if (prev == null || score > prev) S.levels[lid][levelIdx] = score;
    }
    S.last = { lid, lvl: mode === "act" ? 0 : levelIdx };
    save();
    if (st === 3 || (mode === "act" && score >= 4)) sndWin();

    let html = '<div class="quiztop"><button class="iconbtn" data-act="quit" aria-label="اقفل">✕</button><div class="qprog"><i style="width:100%"></i></div><span class="qcount">خلصت</span></div>';
    html += '<div class="result">';
    html += '<div class="rstars">' + [0, 1, 2].map(i => '<span class="' + (i < st ? "on" : "off") + '">★</span>').join("") + "</div>";
    html += "<h2>" + (st === 3 ? "ممتاز!" : st === 2 ? "حلو أوي" : st === 1 ? "كويس" : "خلّينا نجرّب تاني") + "</h2>";
    html += '<p class="rscore">' + ar(score) + " صح من " + ar(total) + "</p>";
    html += '<p class="rgain">+' + ar(gained) + " نقطة</p>";

    if (mode === "act") {
      const pass = score >= 4;
      if (pass && S.stickers[lid]) {
        html += '<div class="stickerbig"><span>' + f.lesson.sticker.e + "</span><b>خدت ملصق " + esc(f.lesson.sticker.n) + "!</b></div>";
      } else if (!pass) {
        html += '<p class="msg">لازم ٤ إجابات صح على الأقل عشان تاخد الملصق. جرّب تاني.</p>';
      }
    }
    html += '<div class="rbtns">';
    if (mode === "act") {
      html += '<a class="btn big" href="#/l/' + lid + '">رجوع للدرس</a>';
      html += '<button class="btn ghost" data-act="again">أعيد النشاط</button>';
    } else {
      const next = levelIdx + 1;
      const hasNext = run.f && poolFor(run.f.subject, run.f.lesson).levels[next];
      if (hasNext) html += '<a class="btn big" href="#/q/' + lid + "/" + next + '">المستوى اللي بعده</a>';
      else html += '<a class="btn big" href="#/l/' + lid + '">رجوع للدرس</a>';
      html += '<button class="btn ghost" data-act="again">أعيد المستوى</button>';
      html += '<a class="btn ghost" href="#/l/' + lid + '">كل المستويات</a>';
    }
    html += "</div></div>";
    app.innerHTML = html;
    if (st === 3 || (mode === "act" && score >= 4)) confetti();
    window.scrollTo(0, 0);
  }

  function confetti() {
    const box = document.createElement("div");
    box.className = "confetti";
    const bits = ["⭐", "🎉", "✨", "🌟", "🎈"];
    for (let i = 0; i < 24; i++) {
      const s = document.createElement("span");
      s.textContent = bits[Math.floor(Math.random() * bits.length)];
      s.style.left = Math.random() * 100 + "%";
      s.style.animationDelay = (Math.random() * 0.6).toFixed(2) + "s";
      s.style.fontSize = (14 + Math.random() * 18).toFixed(0) + "px";
      box.appendChild(s);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 2600);
  }

  /* ---------------- نسخ احتياطي ---------------- */
  function codeOut() {
    try {
      const code = btoa(unescape(encodeURIComponent(JSON.stringify(S))));
      const ta = document.getElementById("code");
      ta.value = code;
      ta.select();
      document.execCommand && document.execCommand("copy");
      document.getElementById("codemsg").textContent = "الكود جاهز ومتنسخ. الصقه في الجهاز التاني.";
    } catch (e) {
      document.getElementById("codemsg").textContent = "معرفتش أعمل الكود.";
    }
  }
  function codeIn() {
    const ta = document.getElementById("code");
    try {
      const obj = JSON.parse(decodeURIComponent(escape(atob(ta.value.trim()))));
      if (!obj || typeof obj !== "object") throw new Error("bad");
      S = Object.assign(blank(), obj);
      save();
      route();
    } catch (e) {
      document.getElementById("codemsg").textContent = "الكود مش صح. اتأكد إنك نسخته كله.";
    }
  }

  /* ---------------- الراوتر ---------------- */
  function route() {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    run = null;
    window.scrollTo(0, 0);
    if (!parts.length) { app.innerHTML = viewHome(); return; }
    if (parts[0] === "g") { app.innerHTML = viewGrade(parts[1]); return; }
    if (parts[0] === "s") { app.innerHTML = viewSubject(parts[1], parts[2]); return; }
    if (parts[0] === "l") { app.innerHTML = viewLesson(parts[1]); return; }
    if (parts[0] === "album") { app.innerHTML = viewAlbum(parts[1]); return; }
    if (parts[0] === "q") { app.innerHTML = ""; startQuiz(parts[1], parseInt(parts[2], 10) || 0, "level"); return; }
    if (parts[0] === "a") { app.innerHTML = ""; startQuiz(parts[1], 0, "act"); return; }
    app.innerHTML = viewMissing();
  }

  /* ---------------- الأحداث ---------------- */
  document.addEventListener("click", e => {
    const opt = e.target.closest("[data-opt]");
    if (opt) { answer(+opt.dataset.opt); return; }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const a = el.dataset.act;
    if (a === "sound") { S.sound = !S.sound; save(); el.textContent = S.sound ? "🔊" : "🔇"; }
    if (a === "quit") { if (run) location.hash = run.mode === "act" ? "#/l/" + run.lid : "#/l/" + run.lid; }
    if (a === "again") { if (run) startQuiz(run.lid, run.levelIdx, run.mode); }
    if (a === "code-out") codeOut();
    if (a === "code-in") codeIn();
  });
  window.addEventListener("hashchange", () => { route(); });

  /* ---------------- تشغيل ---------------- */
  route();
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
