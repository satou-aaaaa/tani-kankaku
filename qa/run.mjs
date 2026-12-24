// 単位の感覚の検査。問題の作り方（14種類×2000問を、ゲームとは別に書いた表と分数の計算で解き直す・答えは1つ）・今日の5問と上級の組み方（3年分）・
// 出典・通しで遊ぶ・まちがい・ヒント・続きから・上級・練習・とことん（まちがえても続く・1回の中で同じ問題なし）・単位帳・実績・カレンダー・あとから・
// 文字の大きさ・スマホ幅・PWA・引き継ぎコード・見やすさを確かめる。
// 使い方: node qa/run.mjs   失敗があれば終了コード 1。結果は qa-report/report.md。
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { checkTransfer } from "./transfer-check.mjs";
import { checkSwStall } from "./sw-check.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) });
const firstClose = async (q) => { if (await q.locator("#howto[open]").count()) await q.click("#howto-ok"); if (await q.evaluate(() => !!(window.Core && Core.coach && Core.coach.active()))) { await q.evaluate(() => { Core.coach.leave(); scrollTo(0, 0); }); await q.waitForTimeout(100); } }; // はじめての練習の吹き出しをやめてホームへ（sync-template の migrateFirstQa が足した）
const G = createRequire(import.meta.url)(path.join(root, "gen.js"));

// ---- 1. 問題の作り方（ブラウザを使わない）----
// 答えを、ゲームとは別に書いた表と、別の計算のしかた（BigInt の分数）で出し直す。表は計量単位令・日本銀行の資料のとおり（README の出典）
// 単位：基の単位に対して 10 の何乗か（計量単位令 別表第一・第四・第五）
const UQ = { km: 3, m: 0, cm: -2, mm: -3, t: 6, kg: 3, g: 0, mg: -3, "m³": 3, L: 0, dL: -1, mL: -3, "cm³": -3, "km²": 6, ha: 4, a: 2, "m²": 0, "cm²": -4 };
const KIND_Q = { km: "長", m: "長", cm: "長", mm: "長", t: "重", kg: "重", g: "重", mg: "重", "m³": "体", L: "体", dL: "体", mL: "体", "cm³": "体", "km²": "面", ha: "面", a: "面", "m²": "面", "cm²": "面" };
const PRE_Q = { メガ: "100万倍", キロ: "1000倍", ヘクト: "100倍", デシ: "10分の1", センチ: "100分の1", ミリ: "1000分の1" };
const COIN_Q = { 1: ["1円玉", "1", "20.0"], 5: ["5円玉", "3.75", "22.0"], 10: ["10円玉", "4.5", "23.5"], 50: ["50円玉", "4.0", "21.0"], 100: ["100円玉", "4.8", "22.6"], 500: ["500円玉", "7.1", "26.5"] }; // [名前, g, 直径mm]（日本銀行）
const NOTE_Q = { 1000: 150, 5000: 156, 10000: 160 }; // 横の長さ mm（日本銀行。たては全部 76mm）
// 分数 [分子, 分母]（BigInt）で正確に
const frac = (str) => { const [i, f = ""] = String(str).replace(/,/g, "").split("."); return [BigInt(i + f), 10n ** BigInt(f.length)]; };
const pow10 = (k) => (k >= 0 ? [10n ** BigInt(k), 1n] : [1n, 10n ** BigInt(-k)]);
const mul = (a, b) => [a[0] * b[0], a[1] * b[1]], add = (a, b) => [a[0] * b[1] + b[0] * a[1], a[1] * b[1]];
const eq = (a, b) => a[0] * b[1] === b[0] * a[1], lt = (a, b) => a[0] * b[1] < b[0] * a[1];
const parseQ = (s) => { const m = String(s).match(/^([\d,]+(?:\.\d+)?)(.+)$/); return m ? { v: frac(m[1]), u: m[2] } : null; };
const base = (q) => mul(q.v, pow10(UQ[q.u])); // 基の単位の量
const fmtOK = (s) => /^(0|[1-9]\d{0,2}(,\d{3})*)(\.\d*[1-9])?[^\d.,]+$/.test(s); // 3けたごとの「,」・むだな0なし
function expect(P) {
  const c = P.chk;
  switch (c.t) {
    case "conv": { const sh = parseQ(P.show.split(" ＝ ")[0]); if (!sh || !eq(base(sh), mul([BigInt(c.n), 1n], pow10(c.e)))) return "問題の量が合わない";
      const hit = P.opts.filter((o) => { const q = parseQ(o); return q && q.u === c.to && eq(base(q), base(sh)); }); return hit.length === 1 ? hit[0] : "答えが1つでない:" + hit.length; }
    case "pre": return PRE_Q[c.p];
    case "w2c": { const hit = P.opts.filter((o) => Object.values(COIN_Q).some(([n, g]) => n === o && eq(frac(g), [BigInt(c.w), 100n]))); return hit.length === 1 ? hit[0] : "答えが1つでない"; }
    case "c2w": { const hit = P.opts.filter((o) => { const q = parseQ(o); return q && q.u === "g" && eq(q.v, frac(COIN_Q[c.coin][1])); }); return hit.length === 1 ? hit[0] : "答えが1つでない"; }
    case "csum": { const t = c.list.reduce((a, [id, n]) => add(a, mul(frac(COIN_Q[id][1]), [BigInt(n), 1n])), [0n, 1n]); const hit = P.opts.filter((o) => { const q = parseQ(o); return q && q.u === "g" && eq(q.v, t); }); return hit.length === 1 ? hit[0] : "答えが1つでない"; }
    case "note": { const want = [BigInt(NOTE_Q[c.note] * c.k), 10n]; const hit = P.opts.filter((o) => { const q = parseQ(o); return q && q.u === "cm" && eq(q.v, want); }); return hit.length === 1 ? hit[0] : "答えが1つでない"; }
    case "cmp": { const qs = P.opts.map(parseQ); if (qs.some((q) => !q) || new Set(qs.map((q) => KIND_Q[q.u])).size !== 1) return "くらべる量の種類がそろわない";
      let best = 0; for (let i = 1; i < qs.length; i++) if (c.hi ? lt(base(qs[best]), base(qs[i])) : lt(base(qs[i]), base(qs[best]))) best = i;
      return qs.filter((q) => eq(base(q), base(qs[best]))).length === 1 ? P.opts[best] : "いちばんが1つでない"; }
    case "ccount": { const tot = base(parseQ(c.shown)), one = frac(COIN_Q[c.coin][1]), k = [tot[0] * one[1], tot[1] * one[0]];
      const hit = P.opts.filter((o) => { const m = o.match(/^([\d,]+)枚$/); return m && eq(frac(m[1]), k); }); return hit.length === 1 ? hit[0] : "答えが1つでない"; }
    case "box": { const v = [BigInt(c.d[0] * c.d[1] * c.d[2]), 1000n]; const hit = P.opts.filter((o) => { const q = parseQ(o); return q && q.u === "L" && eq(q.v, v); }); return hit.length === 1 ? hit[0] : "答えが1つでない"; }
  }
  return "知らない種類";
}
{
  const N = 2000, bad = {}, seen = {};
  for (const k of G.KINDS) {
    seen[k.id] = new Set();
    for (let s = 0; s < N; s++) {
      const P = G.make(`${k.id}|qa${s}`), why = [];
      if (P.opts.length !== 4 || new Set(P.opts).size !== 4 || !P.opts.includes(P.ans)) why.push("選び肢が4つでない・答えが入っていない");
      if (!G.SRC[P.src]) why.push("出典が無い");
      if ([...P.scene].length > 45) why.push("場面が45字より長い");
      if (P.opts.some((o) => { const q = parseQ(o); return q && q.u in UQ && !fmtOK(o); })) why.push("数の書き方（3けたの「,」・むだな0）がおかしい");
      if (P.opts.some((o) => /(\d)\.(\d{7,})/.test(o))) why.push("小数が長すぎる");
      const e = expect(P);
      if (e !== P.ans) why.push(`別の計算で解き直すと「${e}」`);
      if (JSON.stringify(G.make(`${k.id}|qa${s}`)) !== JSON.stringify(P)) why.push("同じ種で同じ問題にならない");
      seen[k.id].add(G.keyOf(P));
      if (why.length && !bad[k.id]) bad[k.id] = [why.join("・") + "：" + P.scene + " " + (P.show || "") + " → " + P.ans + " / " + P.opts.join("|")];
    }
  }
  check(`問題：${G.KINDS.length}種類×${N}問で、選び肢4つ・出典つき・答えはゲームと別の計算（分数）で解き直しても同じで1つだけ`, Object.keys(bad).length === 0, JSON.stringify(bad));
  check("単位の大きさは別の表（計量単位令）と全部同じ", Object.entries(UQ).every(([u, x]) => G.UNITS[u] && G.UNITS[u][2] === x) && Object.keys(G.UNITS).length === Object.keys(UQ).length);
  check("接頭語は計量単位令の別表第四と同じ（キロ1000倍・ミリ1000分の1など）", G.PREFIX.every((p) => PRE_Q[p[0]] === p[3] && pow10(p[2])[0] * BigInt(p[3].includes("分の") ? 1 : 1) > 0n) && G.PREFIX.every((p) => { const f = pow10(p[2]); return p[3] === (p[2] > 0 ? `${(10n ** BigInt(p[2])).toString().replace(/^1000000$/, "100万")}倍` : `${10n ** BigInt(-p[2])}分の1`); }));
  check("硬貨の重さ・直径とお札の長さは日本銀行の値と同じ", G.COINS.length === 6 && G.COINS.every((c) => COIN_Q[c.id] && eq([BigInt(c.w), 100n], frac(COIN_Q[c.id][1])) && eq([BigInt(c.d), 10n], frac(COIN_Q[c.id][2])) && c.name === COIN_Q[c.id][0]) && G.NOTES.every((b) => NOTE_Q[b.id] === b.l && b.s === 76));
  check("知らない種類（constructor など）は null", G.make("constructor|x") === null && G.make("toString|x") === null);
  check("数の書き方：fmt は3けたごとに「,」・むだな0を付けない", G.fmt(25, -2) === "0.25" && G.fmt(1, 6) === "1,000,000" && G.fmt(1230, -1) === "123" && G.fmt(7, -5) === "0.00007" && G.fmt(375, -2) === "3.75");
  const few = G.KINDS.filter((k) => seen[k.id].size < 6).map((k) => `${k.id}:${seen[k.id].size}`);
  check("問題：どの種類も6通り以上出る", few.length === 0, few.join(","));
  const total = G.KINDS.reduce((a, k) => a + seen[k.id].size, 0);
  check("問題：ちがう問題が300種類以上（好きなだけ遊べるように。shared-workflows game-dev.md F6）", total >= 300, total);
  check("問題：種類は14（やさしい5・ふつう5・むずかしい4）", G.KINDS.length === 14 && [0, 1, 2].map((l) => G.kindsOf(l).length).join() === "5,5,4");
  const longWhy = [], longLook = [];
  for (const k of G.KINDS) for (let s = 0; s < 200; s++) { const P = G.make(`${k.id}|len${s}`); if ([...P.why].length > 160) longWhy.push(k.id); if ([...k.look].length > 60) longLook.push(k.id); }
  check("「なぜ」は160字以内・ヒントは60字以内（やさしい日本語。一文を短く）", !longWhy.length && !longLook.length, [...new Set(longWhy.concat(longLook))].join(","));
  check("出典はどれも公的機関のページ（e-Gov 法令検索・日本銀行）", Object.values(G.SRC).every(([, u]) => /^https:\/\/(laws\.e-gov\.go\.jp|www\.boj\.or\.jp)\//.test(u)));
}
{
  // 今日の5問・上級の組み方（3年分）
  const bad = [], cover = new Set(); let sameAsPrev = 0, prev = "", prevHk = [];
  const d0 = Date.parse("2026-11-07");
  for (let i = 0; i < 365 * 3; i++) {
    const d = new Date(d0 + i * 864e5).toISOString().slice(0, 10), dl = G.dailyTags(d), hl = G.hardTags(d);
    const dk = dl.map((t) => t.split("|")[0]), hk = hl.map((t) => t.split("|")[0]);
    if (dl.length !== 5 || new Set(dk).size !== 5 || dk.map((k) => G.BY[k].lv).join() !== "0,0,1,1,2") bad.push(d + " 今日");
    if (hl.length !== 3 || new Set(hk).size !== 3 || hk.some((k) => G.BY[k].lv !== 2 && (d < "2026-12-24" || G.BY[k].lv !== 1)) || hk.includes(dk[4]) || (d > "2026-12-24" && prevHk.some((k) => hk.includes(k)))) bad.push(d + " 上級");
    prevHk = hk;
    if (JSON.stringify(dl) !== JSON.stringify(G.dailyTags(d))) bad.push(d + " 同じにならない");
    if (dk.join() === prev) sameAsPrev++; prev = dk.join();
    if (i < 60) [...dk, ...hk].forEach((k) => cover.add(k));
  }
  check("今日の5問（やさしい2・ふつう2・むずかしい1、種類は重ねない）と上級（むずかしい3・今日のむずかしいと別）を3年分作れる", bad.length === 0, bad.slice(0, 5).join(","));
  check("2か月のうちに14種類が全部出る・前の日と同じ組の日が少ない", cover.size === 14 && sameAsPrev < 20, `${cover.size}種類・前の日と同じ ${sameAsPrev}日`);
}

// ---- 2. ファイルの中身 ----
const html = readFileSync(path.join(root, "index.html"), "utf8"), gen = readFileSync(path.join(root, "gen.js"), "utf8");
const ext = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]).filter((u) => !/^https:\/\/fonts\.googleapis\.com(\/|$)|^https:\/\/ko-fi\.com\/satouaaaaa$|^https:\/\/disaportal\.gsi\.go\.jp\/$/.test(u));
check("外から読むのは文字（Google Fonts）だけ。スクリプト・広告・解析を入れない（出典のリンクは押したときに開くだけ）", ext.length === 0 && ![...html.matchAll(/<script[^>]+src="([^"]+)"/g)].some((m) => /^https?:/.test(m[1])), ext.join(","));
check("CSP で通信先を自分だけにしている", /connect-src 'self'/.test(html) && !/connect-src[^;"]*https/.test(html));
check("Math.random は練習・とことんの種だけ（今日の5問・上級は日付の乱数。gen.js には無い）", (html.match(/Math\.random/g) || []).length === 2 && !/Math\.random/.test(gen));
check("乱数は sort の比較の中で引かない（ブラウザで引く回数が変わる）", !/\.sort\(\s*\([^)]*\)\s*=>[^\n;]*\b(R|rng|rand|Math\.random)\s*\(/.test(html + gen));
check("一行の式の途中にコメント // を足さない（行の残りが消える。rosen-hitofude 2026-11-04）", !/;\s*\/\/[^\n]*;\s*\w/.test(gen.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n")));
{ // 数の選び肢で、正解が大きさの真ん中ばかりにならない（「真ん中を選べば当たる」を作らない。shared-workflows scripts/game-fun.mjs と同じ測り方）
  const numOf = (o) => { const ms = String(o).replace(/(\d),(?=\d{3})/g, "$1").match(/-?\d+(?:\.\d+)?/g); return ms && ms.length === 1 ? parseFloat(ms[0]) : NaN; };
  let n = 0, mid = 0; const worst = [];
  for (const k of G.KINDS.map((x) => (typeof x === "object" ? x.id : x))) {
    let kn = 0, km = 0;
    for (let s = 0; s < 400; s++) {
      const P = G.make(`${k}|mid${s}`); if (!P || !P.opts || P.opts.length !== 4) continue;
      const v = P.opts.map(numOf), a = numOf(P.ans); if (v.some(isNaN) || isNaN(a) || new Set(v).size !== 4) continue;
      const r = [...v].sort((x, y) => x - y).indexOf(a); kn++; if (r === 1 || r === 2) km++;
    }
    n += kn; mid += km; if (kn >= 100 && km / kn > 0.75) worst.push(`${k} ${km}/${kn}`);
  }
  check("数の選び肢：正解が大きさの真ん中にある割合が、でたらめ（50%）＋25ポイント以内（種類ごと）・＋15ポイント以内（全体）", n >= 2000 && mid / n <= 0.65 && worst.length === 0, `全体 ${mid}/${n}／偏った種類 ${worst.join(",")}`);
}
check("硬貨とお札の絵は自前で描いたことを、遊び方と「このゲームについて」に書く", (html.match(/このゲームで描いた/g) || []).length >= 2);
{ const hk = JSON.parse(readFileSync(path.join(root, ".claude/settings.json"), "utf8")).hooks.SessionStart || []; check("クラウドの会話を始めたときも再開したときも準備を回す（SessionStart の matcher に startup と resume）", hk.some((h) => /(^|\|)startup(\||$)/.test(h.matcher) && /(^|\|)resume(\||$)/.test(h.matcher) && JSON.stringify(h.hooks).includes("scripts/setup.sh"))); }
check("README に出典（公的機関）を並べる", Object.values(G.SRC).every(([, u]) => readFileSync(path.join(root, "README.md"), "utf8").includes(u)));
check("画面にお笑いの言葉を入れない（本物っぽく）", !/お笑い|ギャグ|ツッコミ|なんでやねん|（うそ）/.test(html));
check("引き継ぎ：transfer.js をゲームの script より前に、このゲームの記録のキーだけで読む", /<script src="transfer\.js" data-game="tani-kankaku" data-keys="tani-v1,tani-fs"><\/script>\s*<\/head>/.test(html) && html.indexOf('src="transfer.js"') < html.indexOf('src="gen.js"') && /data-hk/.test(html) && existsSync(path.join(root, "transfer.js")));
{ const og = (k) => (html.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]+)"`)) || [])[1] || "";
  const png = readFileSync(path.join(root, "og.png"));
  check("SNS で貼ると絵と題が出る（OGP・1200×630・絶対URL）", og("og:title") && og("og:description") && og("og:image") === "https://satou-aaaaa.github.io/tani-kankaku/og.png" && og("twitter:card") === "summary_large_image" && png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630); }
{ const fy = readFileSync(path.join(root, ".github/ISSUE_TEMPLATE/feedback.yml"), "utf8");
  check("感想フォームの name が3字以上（2字だとフォームが出ない。shared-workflows incidents/2026-11-05-feedback-form-not-shown.md）", [...((fy.match(/^name:\s*(.+)$/m) || [])[1] || "").trim()].length >= 3);
  check("感想フォームは名前・メールを聞かない", /id: fun/.test(fy) && !/id: (name|email|mail)/.test(fy) && /labels: \["感想"\]/.test(fy)); }
check("README の URL のすぐ後ろに全角の字を続けない（Link check が URL の一部と読む）", !/https?:\/\/[\x21-\x7e]*[^\x00-\x7f]/.test(readFileSync(path.join(root, "README.md"), "utf8").replace(/\]\(https?:\/\/[^)\s]+\)/g, "").replace(/<https?:\/\/[^>\s]+>/g, "")));
{ const sw = readFileSync(path.join(root, "sw.js"), "utf8"), mf = JSON.parse(readFileSync(path.join(root, "manifest.webmanifest"), "utf8"));
  const shell = JSON.parse(sw.match(/SHELL = (\[[^\]]+\])/)[1]);
  check("PWA：sw.js は画面のファイルを全部保存し（引き継ぎの transfer.js も）、外へ何も送らない", ["./index.html", "./gen.js", "./transfer.js", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"].every((f) => shell.includes(f)) && !/https?:\/\//.test(sw.replace(/^\/\/.*$/gm, "")));
  check("PWA：maskable のアイコンは別の絵（icon-maskable-512.png。絵を中心の半径40％に収める）で、ふつうのアイコンを使い回さない（Android で端が切れる。CodeRabbit 2026-11-07）", mf.icons.filter((x) => /maskable/.test(x.purpose || "")).every((x) => x.src === "icon-maskable-512.png") && existsSync(path.join(root, "icon-maskable-512.png")) && shell.includes("./icon-maskable-512.png"));
  check("PWA：manifest にアイコン2つと名前がある", mf.name === "単位の感覚" && mf.icons.length >= 2 && mf.start_url === "./"); }
{ const st = await checkSwStall(readFileSync(path.join(root, "sw.js"), "utf8"));
  check("PWA：本文の途中で通信が止まっても、4秒で保存したものを返す（ふつうはネットの返事。shared-workflows incidents/2026-11-07-sw-body-stall.md）", st.ok, JSON.stringify(st)); }

// ---- 3. ブラウザで遊ぶ ----
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname), f = path.join(root, p === "/" ? "index.html" : p);
  if (path.relative(root, f).startsWith("..") || path.isAbsolute(path.relative(root, f)) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); res.end(readFileSync(f));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
// 0時をまたぐ実行でも、検査の「今日」とページの「今日」がずれないよう、どの context も始めに決めた今日の昼で時計を止める（shared-workflows incidents/2026-12-01-qa-midnight-crossing.md）
const unpinnedBrowser = Object.create(browser);
{ const nc = browser.newContext.bind(browser); unpinnedBrowser.newContext = nc; browser.newContext = async (o) => { const c = await nc(o); await c.clock.setFixedTime(new Date(TODAY + "T03:00:00Z")); return c; }; }
const dayBefore = (n) => new Date(Date.parse(TODAY) - n * 864e5).toISOString().slice(0, 10);
async function newPage(w = 390, ctx) {
  const c = ctx || await browser.newContext({ viewport: { width: w, height: 800 } });
  await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
  await p.goto(url); await p.waitForTimeout(200);
  return p;
}
const closeHow = async (p) => { await firstClose(p); };
const ansIdx = (p) => p.evaluate(() => { const c = __bs.cur(); return c.P.opts.indexOf(c.P.ans); });
const wrongIdx = (p) => p.evaluate(() => { const c = __bs.cur(); return c.P.opts.findIndex((o) => o !== c.P.ans && !c.wrong.includes(o)); });
const mem = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("tani-v1") || "{}"));
async function solve(p, { wrong = 0 } = {}) {
  for (let i = 0; i < wrong; i++) await p.click(`.ch[data-j="${await wrongIdx(p)}"]`);
  await p.click(`.ch[data-j="${await ansIdx(p)}"]`);
  await p.waitForSelector(".verdict");
}

try {
  // はじめて：遊び方が出る・文字の大きさ
  const p = await newPage();
  check("はじめて開くと遊び方が出る", await p.locator("#core-coach").waitFor({ timeout: 3000 }).then(() => true, () => false));
  await firstClose(p);
  check("文字の大きさ：はじめは「大きい」（18px）", await p.evaluate(() => getComputedStyle(document.documentElement).fontSize) === "18px");
  await p.evaluate(() => fsSet(3));
  await p.reload(); await p.waitForTimeout(150);
  check("文字の大きさ：「とても大きい」にすると開き直しても残る", await p.evaluate(() => getComputedStyle(document.documentElement).fontSize) === "22px");
  await p.evaluate(() => fsSet(2));
  check("ホームに今日のひとこと（単位帳の覚えること）が出る", (await p.textContent("#tip")).includes("今日のひとこと"));
  await firstClose(p);
  check("上級・とことん・練習は、はじめての日から押せる（鍵なし）", await p.locator("#go-h:not([disabled])").count() === 1 && await p.locator("#go-e:not([disabled])").count() === 1 && await p.locator("#go-p").count() === 1 && !/🔒|すると開く|🎫/.test(await p.textContent("#app")));

  {
    const q = await newPage();
    check("遊び方：Esc で閉じても出る", await q.locator("#core-coach").waitFor({ timeout: 3000 }).then(() => true, () => false));
    await q.keyboard.press("Escape"); await q.waitForTimeout(100);
    const shut = await q.locator("#howto[open]").count() === 0;
    await q.evaluate(() => __bs.home()); await q.waitForTimeout(100);
    const home = await q.locator("#howto[open]").count() === 0;
    await q.reload(); await q.waitForTimeout(150);
    check("遊び方：Esc で閉じたあと、ホームに戻っても開き直しても出ない（2026-11-07 shared-workflows #186）", shut && home && await q.locator("#howto[open]").count() === 0);
    await q.close();
  }

  {
    // 引き継ぎなどで入った、答えの数が足りない日の記録は捨てる（2026-11-07 CodeRabbit：{m:[]} で「全部まちがいなし」になった）
    const q = await newPage();
    await q.evaluate((d) => { localStorage.setItem("tani-v1", JSON.stringify({ v: 1, tut: true, days: { [d]: { m: [] } }, hdays: { [d]: { m: [0, 0, 0, 0, 0] } }, adays: {}, dex: {}, runs: {}, kofi: {}, ach: {}, ebest: 0 })); }, await q.evaluate(() => __bs.todayKey()));
    await q.reload(); await q.waitForTimeout(150);
    const s = await q.evaluate(() => __bs.load());
    check("記録の読み込み：今日の5問は5つ・上級は3つの答えがある日だけ残す", !Object.keys(s.days).length && !Object.keys(s.hdays).length);
    await q.close();
  }
  check("「動きを減らす」のときは、次へのボタンへすべらずに移る", /scrollIntoView\(\{ behavior: window\.A11y && A11y\.on\("calm"\) \? "instant"/.test(html));

  // 今日の5問：1問目はまちがえる、2問目はヒント2回、ほかはそのまま
  await p.click("#go-d");
  const tags = await p.evaluate(() => __bs.load().runs.d.list);
  check("今日の5問は日付から決まる（gen.js の dailyTags と同じ）", JSON.stringify(tags) === JSON.stringify(G.dailyTags(TODAY)));
  check("問題の画面：分野の印・場面・問い・大きな選び肢4つ（高さ72px以上）", await p.locator("#qpad .cat").count() === 1 && (await p.textContent("#qpad .scene")).length > 5 && await p.locator("#qpad .q2").count() === 1 && (await p.$$eval(".ch", (b) => b.map((x) => x.getBoundingClientRect().height))).every((h) => h >= 72) && await p.locator(".ch").count() === 4);
  {
    // 硬貨の問題：硬貨ごとに名前と枚数を読み上げる・絵は aria-hidden
    await p.evaluate(() => { __bs.save((s) => { s.runs.p = { mode: "p", date: __bs.todayKey(), list: ["csum|qa-coin"], res: [], cur: null, id: "qacoin", a0: [] }; }); __bs.play("p"); });
    await p.waitForTimeout(100);
    const P0 = G.make("csum|qa-coin"), labs = await p.$$eval(".coins .coin", (x) => x.map((e) => e.getAttribute("aria-label")));
    check("硬貨の問題は、硬貨ごとに名前と枚数を読み上げる・絵は読み上げない", labs.length === 2 && labs.every((l, i) => l === `${G.COIN[P0.coins[i][0]].name} ${P0.coins[i][1]}枚`) && await p.locator(".coins svg[aria-hidden=true]").count() === 2);
    const said = await p.evaluate(() => [...document.querySelectorAll("[data-a11y-say]")].map((el) => el.getAttribute("aria-label") || el.innerText).join("。"));
    const opt0 = await p.textContent(".ch");
    check("「🔊 読む」の対象に、場面・硬貨の名前と枚数・問い・選び肢が入る", said.includes(P0.scene) && said.includes(labs.join("。")) && said.includes(P0.ask) && said.includes(opt0.trim()));
    await p.evaluate(() => { __bs.save((s) => { s.runs.p = { mode: "p", date: __bs.todayKey(), list: ["len|qa-len"], res: [], cur: null, id: "qalen", a0: [] }; }); __bs.play("p"); });
    await p.waitForTimeout(100);
    check("読みかえの問題は、量を大きく出して読み上げる（「？」の所が答え）", (await p.textContent(".show")).includes("？") && await p.getAttribute(".show", "data-a11y-say") !== null);
    await p.evaluate(() => { __bs.save((s) => { s.runs.p = { mode: "p", date: __bs.todayKey(), list: ["note|qa-note"], res: [], cur: null, id: "qanote", a0: [] }; }); __bs.play("p"); });
    await p.waitForTimeout(100);
    check("お札の問題は、お札の絵に名前の読み上げを付ける", /札/.test(await p.getAttribute(".notebill", "aria-label")));
    await p.evaluate(() => { __bs.save((s) => { s.runs.p = null; }); __bs.home(); });
    check("ホーム（遊ぶ前）には Ko-fi のリンクを出さない", await p.locator('a[href*="ko-fi.com"]').count() === 0);
    await p.click("#go-d");
  }
  await p.click(`.ch[data-j="${await wrongIdx(p)}"]`);
  check("まちがえると ✕ の印と「ちがう」の文字（色だけで分けない）・知らせは role=status", await p.locator(".ch.ng").count() === 1 && (await p.evaluate(() => getComputedStyle(document.querySelector(".ch.ng"), "::after").content)).includes("ちがう") && (await p.textContent("#msg")).includes("ちがいます") && await p.getAttribute("#msg", "role") === "status");
  // 開き直しても、まちがえた選び肢は残る
  await p.reload(); await p.waitForTimeout(150); await p.click("#go-d");
  check("途中で閉じても続きから（同じ問題・まちがえた印のまま）", await p.locator(".ch.ng").count() === 1 && await p.evaluate(() => __bs.cur().i) === 0);
  await solve(p);
  check("正解すると ✓ の印・「なぜ」・出典のリンク・★2（まちがい1回）", await p.locator(".ch.ok").count() === 1 && (await p.textContent(".verdict .why")).includes("なぜ") && Object.values(G.SRC).map(([, u]) => u).includes(await p.getAttribute(".verdict .src a", "href")) && (await p.getAttribute(".verdict .stars", "aria-label")) === "星2つ");
  await p.click("#next");
  await p.click("#hint");
  check("ヒント1は見るところを言う（答えは言わない）", (await p.textContent("#hintbox")).includes("💡") && await p.locator(".ch.ng").count() === 0);
  await p.click("#hint");
  check("ヒント2はまちがいの選び肢を消し、2つにしぼる・ヒントは2回まで", await p.locator(".ch.ng").count() === 2 && await p.locator("#hint:disabled").count() === 1);
  await solve(p);
  check("ヒント2回は★1", (await p.getAttribute(".verdict .stars", "aria-label")) === "星1つ");
  await p.click("#next");
  for (let i = 2; i < 5; i++) { await solve(p); await p.click("#next"); }
  await p.waitForTimeout(150);
  const s1 = await mem(p);
  check("5問で結果：今日の記録に1問ごとのまちがい（1・2・0・0・0）", JSON.stringify(s1.days[TODAY]?.m) === "[1,2,0,0,0]");
  const share = await p.textContent(".share");
  check("シェアの文に答え・問題を出さない（印だけ）", /第\d+回/.test(share) && /🟢/.test(share) && !/\d+(\.\d+)?(km|kg|mL|dL|ha|cm|mm|g|L|a|m)|円玉|札/.test(share.replace(/第\d+回 \d+\/\d+/, "")), share);
  check("まちがいのある日は Ko-fi の一言を出さない", await p.locator(".kofi").count() === 0);
  check("結果に「あと少しの実績」と、続けて遊ぶ・上級のボタン", await p.locator("#achnext").count() === 1 && await p.locator("#go-e").count() === 1 && await p.locator("#go-h").count() === 1);
  check("単位帳に解いた種類が載る", Object.keys(s1.dex).length === 5);
  await p.click("#back");
  check("今日を終えたら、ホームは「今日の結果を見る」と上級", (await p.textContent("#go-d")).includes("結果") && await p.locator("#go-h").count() === 1);
  // 上級：ヒントなし・3問
  await p.click("#go-h");
  check("上級はヒントのボタンが無い・3問", await p.locator("#hint").count() === 0 && (await p.evaluate(() => __bs.load().runs.h.list.length)) === 3);
  for (let i = 0; i < 3; i++) { await solve(p); await p.click("#next"); }
  await p.waitForTimeout(150);
  check("上級の記録は hdays に入る", (await mem(p)).hdays[TODAY]?.m.length === 3);
  // 練習：記録を増やさない
  await p.click("#back"); await p.click("#go-p"); await p.click('.lv button[data-t="2"]');
  const before = await mem(p);
  for (let i = 0; i < 5; i++) { await solve(p); await p.click("#next"); }
  await p.waitForTimeout(150);
  const after = await mem(p);
  check("練習は今日の記録を増やさない（単位帳の数はふえる）", JSON.stringify(after.days) === JSON.stringify(before.days) && Object.values(after.dex).reduce((a, b) => a + b) === Object.values(before.dex).reduce((a, b) => a + b) + 5);
  // 単位帳からその種類だけで練習
  await p.click("#back"); await p.click("#go-dex");
  const firstKind = await p.getAttribute(".book button", "data-k"), nts = await p.locator(".book .nt").count(), tbl = await p.textContent("#table");
  await p.click(".book button");
  check("単位帳に覚えることと単位の早見が出て、種類を押すとその種類だけで練習", nts >= 1 && tbl.includes("1ha＝100a＝10,000m²") && (await p.evaluate(() => __bs.load().runs.p.list)).every((t) => t.startsWith(firstKind + "|")));
  // とことん：まちがえても終わらない・「ここで降りる」で終わる・自己ベストは一度で正解した数
  await p.click("#back"); await p.click("#go-e");
  const el = await p.evaluate(() => __bs.load().runs.e.list);
  check("とことんは100問から始まり、1回の中で同じ問題（量・答え）を出さない", el.length === 100 && await p.evaluate((l) => __bs.keysOf(l).size, el) === 100, el.length);
  await solve(p); await p.click("#next"); await solve(p); await p.click("#next");
  await solve(p, { wrong: 3 }); await p.click("#next");
  await p.click("#hint"); await p.click("#hint"); await solve(p); await p.click("#next");
  check("とことんは、まちがえてもヒントを使っても続く（🌸・チケットなし）", await p.locator(".ch").count() === 4 && await p.evaluate(() => __bs.cur().i) === 4 && !/🌸|🎫/.test(await p.textContent("#app")));
  await p.click("#quit"); await p.waitForTimeout(150);
  check("「ここで降りる」で結果：解いた数と、一度で正解した数", (await p.textContent("#eres")).includes("4問") && (await p.textContent("#eclean")).includes("一度で正解 2問"));
  await p.reload(); await p.waitForTimeout(250);
  check("降りたあとに開き直しても、続きからにならない", await p.locator(".ch").count() === 0);
  check("とことんの自己ベスト（一度で正解の数）が残る", (await mem(p)).ebest === 2);
  {
    // 正解した直後に「ここで降りる」を押しても降りられ、いま解いた問題も数える（shared-workflows incidents/2026-11-17-known-game-bugs-spread.md）
    const q0 = await newPage(); await closeHow(q0);
    await q0.click("#go-e"); await solve(q0);
    const qt = await q0.textContent("#quit");
    await q0.click("#quit"); await q0.waitForTimeout(150);
    check("とことん：正解した直後に降りると、ボタンは「1問で終える」で、結果に1問が入る", qt.includes("1問で終える") && (await q0.locator("#eres").count()) === 1 && (await q0.textContent("#eres")).includes("1問"), qt);
    await q0.context().close();
  }
  {
    // 残りが少なくなったら足して続ける（終わらない）
    const q = await newPage(); await closeHow(q);
    await q.evaluate(() => { __bs.save((s) => { const l = __bs.endlessList("qa"); s.runs.e = { mode: "e", date: __bs.todayKey(), list: l, res: l.slice(0, 95).map(() => ({ m: 0 })), cur: null, id: "qaend", a0: [] }; }); __bs.play("e"); });
    await q.waitForTimeout(200);
    const r = await q.evaluate(() => { const r = __bs.load().runs.e; return [r.list.length, __bs.keysOf(r.list).size]; });
    check("とことんは残りが少なくなると問題を足して続く（足した分も重ならない）", r[0] === 140 && r[1] === 140, r.join(","));
    let dup = 0;
    for (let i = 0; i < 300; i++) { const n = await q.evaluate(() => { const l = __bs.endlessList(); return l.length - __bs.keysOf(l).size; }); dup += n; }
    check("とことんの並びを300回作っても、1回の中で同じ問題は1つも無い", dup === 0, dup);
    await q.context().close();
  }
  {
    // 引き継ぎコードなどで数の所に文字が入っても、画面に HTML として出さない（2026-11-05 CodeRabbit）
    const q = await newPage(); await closeHow(q);
    await q.evaluate(() => { const s = JSON.parse(localStorage.getItem("tani-v1")) || { v: 1 }; s.ebest = '<img id="xss" src=x>'; s.dex = { len: '"><b id="xss2">' }; s.runs = { e: { mode: "e", id: "x", date: "2026-11-05", list: ["len|1"], res: [], life: '"><i id="xss3">' }, h: { list: "bad", res: [] }, p: { mode: "p", id: "y", date: "2026-11-05", list: ["constructor|1"], res: [] }, d: { mode: "d", id: "z", date: "x", list: ["len|1"], res: [] }, a1: { mode: "a", id: "a1", date: "2026-11-04", list: ["len|1"], res: [null] }, a2: { mode: "a", id: "a2", date: "2026-11-03", list: "bad", res: [] }, "a:2026-11-01": { mode: "e", id: "a4", date: "2026-11-01", list: ["len|1"], res: [] }, x: { mode: "x", id: "x5", date: "2026-11-01", list: ["len|1"], res: [] }, "a:2026-11-02": { mode: "a", id: "a3", date: "2026-11-02", list: ["len|1", "len|2"], res: [{ m: 0 }], cur: { i: 1, tag: "len|2", wrong: "x", hints: 0 } } }; s.days = { "2026-11-05": { m: "x" }, bad: { m: [0] }, "2026-02-30": { m: [0] } }; localStorage.setItem("tani-v1", JSON.stringify(s)); });
    await q.reload(); await q.waitForTimeout(250);
    const st = await q.evaluate(() => __bs.load());
    check("記録の形を直す：数の所の文字は0に・形のちがう途中経過（入れ物の名前とモードが合わないものも）と日ごとの記録は捨てる", st.ebest === 0 && st.dex.len === 0 && !("life" in st.runs.e) && !("h" in st.runs) && !("p" in st.runs) && !("d" in st.runs) && !("a1" in st.runs) && !("a2" in st.runs) && !("a:2026-11-01" in st.runs) && !("x" in st.runs) && st.runs["a:2026-11-02"] && st.runs["a:2026-11-02"].cur === null && Object.keys(st.days).length === 0);
    await q.click("#go-e").catch(() => {}); await q.waitForTimeout(150);
    check("記録の文字を HTML として出さない", await q.locator("#xss, #xss2, #xss3").count() === 0);
    await q.context().close();
  }
  // 実績・このゲームについて
  await p.evaluate(() => __bs.home()); await p.click("#go-ach");
  check("実績は13個で、腕前・集める・続けるの3つの組", await p.locator(".ach").count() === 13 && await p.locator(".agrp").count() === 3 && await p.locator(".ach.got").count() >= 3);
  check("達成した実績は ✓ の文字も付く（色だけで分けない）", (await p.textContent(".ach.got b")).startsWith("✓"));
  await p.click("#back"); await p.click("#f-about");
  check("このゲームについて：出典（公的機関）と、絵の注意", (await p.textContent("#about")).includes("絵について") && await p.locator("#about a").count() >= Object.keys(G.SRC).length);
  await p.context().close();

  // まちがいなしの日は Ko-fi を1回だけ
  {
    const q = await newPage(); await closeHow(q); await q.click("#go-d");
    for (let i = 0; i < 5; i++) { await solve(q); await q.click("#next"); }
    await q.waitForTimeout(150);
    check("全部まちがいなしで初めて終えたときだけ Ko-fi の一言", await q.locator(".kofi").count() === 1 && (await q.textContent(".big")).includes("まちがいなし"));
    await q.click("#back"); await q.click("#go-d");
    check("結果をもう一度見ても Ko-fi は出さない", await q.locator(".kofi").count() === 0);
    await q.context().close();
  }

  // カレンダー・あとから：過去の日の記録を置いて見る。公開から8日たつまでは、時計を10日先に進めて見る（第1回より前の日は遊べないため）
  {
    const shift = Date.parse(TODAY) - Date.parse("2026-11-07") < 8 * 864e5 ? 10 * 864e5 : 0;
    const T2 = new Date(Date.now() + shift + 9 * 3600e3).toISOString().slice(0, 10), dayBefore = (n) => new Date(Date.parse(T2) - n * 864e5).toISOString().slice(0, 10);
    const cx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    if (shift) await cx.clock.setFixedTime(new Date(Date.now() + shift));
    const q = await newPage(390, cx);
    await q.evaluate(([d2, d3]) => { localStorage.setItem("tani-v1", JSON.stringify({ v: 1, tut: true, days: { [d2]: { m: [0, 0, 0, 0, 0], k: [] }, [d3]: { m: [1, 0, 0, 2, 0], k: [] } }, hdays: {}, adays: {}, dex: {}, runs: {}, kofi: {}, ach: {}, ebest: 0 })); }, [dayBefore(2), dayBefore(3)]);
    await q.reload(); await q.waitForTimeout(150);
    check("ホームの「続けて」は、きのうを休んだら — （休んだ日を責めない）", (await q.textContent(".stats")).includes("—"));
    await q.click("#go-cal");
    const lateList = await q.evaluate(() => __bs.lateDays(__bs.load()));
    const exp = [1, 4, 5, 6, 7].map(dayBefore).filter((d) => d >= "2026-11-07");
    check("カレンダー：取りこぼした過去7日（第1回より後）を押せる", JSON.stringify(lateList) === JSON.stringify(exp), lateList.join(","));
    check("カレンダー：遊んだ日は★の数の文字も付く", (await q.locator(".cal .c.p3").count()) + (await q.locator(".cal .c.p2").count()) + (await q.locator(".cal .c.p1").count()) >= (dayBefore(3).slice(0, 7) === T2.slice(0, 7) ? 2 : 0));
    if (lateList.length) {
      const d = lateList[0];
      await q.evaluate((d) => { const b = document.querySelector(`.cal .miss[data-k="${d}"]`); if (b) b.click(); else { const m = document.querySelector(".calnav #prev"); m && m.click(); } }, d);
      if (!(await q.locator(".ch").count())) await q.click(`.cal .miss[data-k="${d}"]`);
      check("あとから：その日の今日の5問と同じ問題", JSON.stringify(await q.evaluate((d) => __bs.load().runs["a:" + d].list, d)) === JSON.stringify(G.dailyTags(d)));
      for (let i = 0; i < 5; i++) { await solve(q); await q.click("#next"); }
      await q.waitForTimeout(150);
      const s = await mem(q);
      check("あとからは adays に入り、今日の記録・続けた日には数えない", s.adays[d] && !s.days[d] && (await q.locator(".share").count()) === 0 && (await q.locator(".kofi").count()) === 0);
    } else check("あとから：遊べる日がある", false, "第1回の日から日がたっていない");
    await q.context().close();
  }

  // 古いタブ：同じ問題を2つのタブで開き、片方で答えたら、もう片方は二重に入れない
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const a = await newPage(390, ctx); await closeHow(a); await a.click("#go-d");
    const b = await ctx.newPage(); b.on("pageerror", (e) => errors.push(e.message)); await b.goto(url); await b.waitForTimeout(150); await b.click("#go-d");
    await solve(a);
    await b.click(`.ch[data-j="${await ansIdx(b)}"]`);
    await b.waitForTimeout(200);
    const s = await mem(a);
    check("古いタブで同じ問題に答えても二重に数えない", s.runs.d.res.length === 1 && Object.values(s.dex).reduce((x, y) => x + y) === 1);
    // ヒントの数は、別のタブで使った分も減らさない
    await a.click("#next"); await b.goto(url); await b.waitForTimeout(150); await b.click("#go-d");
    await a.click("#hint"); await a.click("#hint");
    await b.click("#hint");
    check("別のタブで使ったヒントの数を減らさない", (await mem(a)).runs.d.cur.hints === 2);
    await ctx.close();
  }

  // スマホ幅・とても大きい文字でもはみ出さない・押す所は44px以上
  {
    const bad = [], small = [];
    for (const [w, fs] of [[320, 3], [390, 2], [320, 1]]) {
      const q = await newPage(w); await closeHow(q);
      await q.evaluate((fs) => (localStorage.setItem("tani-fs", String(fs)), localStorage.setItem("a11y-v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("a11y-v1") || "{}"), fs: undefined }))), fs); await q.reload(); await q.waitForTimeout(150);
      for (const go of [null, "#go-d", "solve", "#go-cal", "#go-dex", "#go-ach", "#go-e"]) {
        if (go === "solve") { await solve(q); }
        else if (go) { await q.goto(url); await q.waitForTimeout(100); await q.click(go); }
        await q.waitForTimeout(100);
        const ov = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (ov > 0) bad.push(`${w}px 文字${fs} ${go || "ホーム"} ${ov}px`);
        small.push(...(await q.$$eval("button:not([disabled]), a[href]", (bs) => bs.filter((b) => b.checkVisibility() && !b.closest(".cal")).filter((b) => Math.round(b.getBoundingClientRect().height) < 44).map((b) => (b.id || b.className || b.textContent).slice(0, 20)))).map((x) => `${w}/${fs}/${go}:${x}`));
      }
      await q.context().close();
    }
    check("幅320px・とても大きい文字でも横にはみ出さない", bad.length === 0, bad.join(" / "));
    check("押せる所は高さ44px以上", small.length === 0, [...new Set(small)].slice(0, 8).join(","));
  }

  // 見やすさの設定を全部入れても、ページの一番下まで動ける（読み上げの class が html に当たって固まった。2026-11-05）
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 700 } });
    await ctx.addInitScript(() => localStorage.setItem("a11y-v1", JSON.stringify({ read: true, cvd: true, calm: true, say: true, ruby: true })));
    const q = await newPage(390, ctx); await closeHow(q);
    const r = await q.evaluate(() => { window.scrollTo(0, 1e5); const f = document.querySelector("footer").getBoundingClientRect(); return [scrollY, Math.round(f.bottom), innerHeight, getComputedStyle(document.documentElement).position]; });
    check("見やすさの設定を全部入れても、いちばん下まで動ける（html が固定されない）", r[0] > 0 && r[1] <= r[2] && r[3] === "static", r.join(","));
    await ctx.close();
  }
  // キーボードだけで遊べる（Tab と Enter）
  {
    const q = await newPage(); await closeHow(q);
    await q.focus("#go-d"); await q.keyboard.press("Enter"); await q.waitForTimeout(100);
    const j = await ansIdx(q);
    await q.focus(`.ch[data-j="${j}"]`); await q.keyboard.press("Enter"); await q.waitForTimeout(100);
    check("キーボードだけで選んで答えられる", await q.locator(".verdict").count() === 1);
    await q.context().close();
  }
  {
    // ヒント2で消した選び肢は、残ったまちがいを選んでも戻らない（cutOf がまちがいの数で消すものを変えていた。shared-workflows incidents/2026-11-07-hint-cut-comes-back.md）
    const q = await newPage(); await closeHow(q); await q.click("#go-e");
    const three = async () => { for (let k = 0; k < 40 && await q.locator(".ch").count() < 3; k++) { await solve(q); await q.click("#next"); } return await q.locator(".ch").count() >= 3; };
    await three();
    await q.click("#hint"); await q.click("#hint");
    const cutN = await q.locator(".ch.ng").count();
    const ai0 = await ansIdx(q), rest = await q.$$eval(".ch:not(.ng)", (b, a) => b.map((x) => +x.dataset.j).filter((j) => j !== a), ai0);
    await q.click(`.ch[data-j="${rest[0]}"]`); await q.waitForTimeout(100);
    const left = await q.$$eval(".ch:not(.ng)", (b) => b.map((x) => +x.dataset.j)), ai = await ansIdx(q), all = await q.locator(".ch").count();
    check("ヒント2のあとに残ったまちがいを選ぶと、正解だけが残り、消した選び肢は戻らない", cutN === all - 2 && left.length === 1 && left[0] === ai, `${all}択・消した${cutN}・残り${left.join(",")}・正解${ai}`);
    // のこりの数は、いま押せる選び肢の数（最後のまちがいを先に選んでからヒント2回なら1つ）
    await solve(q); await q.click("#next"); await three();
    const lastWrong = await q.evaluate(() => { const c = __bs.cur(); let j = -1; c.P.opts.forEach((o, k) => { if (o !== c.P.ans) j = k; }); return j; });
    await q.click(`.ch[data-j="${lastWrong}"]`); await q.click("#hint"); await q.click("#hint");
    const say = await q.textContent("#hintbox");
    check("最後のまちがいを先に選んでからヒントを2回使うと「のこりは1つ」", say.includes("のこりは1つ") && await q.locator(".ch:not(.ng)").count() === 1, say);
    await q.context().close();
  }
} catch (e) { check("ブラウザでの検査が最後まで動く", false, e.stack.split("\n").slice(0, 3).join(" ")); }

// 引き継ぎコード（shared-workflows template/qa/transfer-check.mjs）
try {
  const sample = { "tani-v1": JSON.stringify({ v: 1, tut: true, days: { "2026-11-07": { m: [0, 1, 0, 0, 2], k: ["len", "coin", "area", "cmp", "box"] } }, hdays: {}, adays: {}, dex: { len: 1, coin: 1, area: 1, cmp: 1, box: 1 }, runs: {}, kofi: {}, ach: {}, ebest: 7, t: 1 }), "tani-fs": "3" };
  await checkTransfer({ browser: unpinnedBrowser, url, game: "tani-kankaku", sample, check, open: async (pg) => { await firstClose(pg); } });
} catch (e) { check("引き継ぎの検査が最後まで動く", false, e.message.split("\n")[0]); }
  { const c = await browser.newContext(); const r = await c.newPage(); const big = []; // 題が h1{flex:1} で縦に伸び（伸びない形と比べて4pxより高ければ失敗）、iPad の縦で大きなすき間が出た（shared-workflows incidents/2026-11-07-title-stretched.md）
    for (const [w, h] of [[820, 1180], [390, 844], [1280, 800]]) { await r.setViewportSize({ width: w, height: h }); await r.goto(url); await r.waitForTimeout(200); await r.keyboard.press("Escape"); await r.waitForTimeout(100);
      const v = await r.evaluate(() => { const e = [...document.querySelectorAll(".title")].find((x) => x.offsetParent); if (!e) return null; const h = e.getBoundingClientRect().height; const f = e.style.flex; e.style.flex = "none"; const n = e.getBoundingClientRect().height; e.style.flex = f; return h - n; });
      if (v === null || v > 4) big.push(`${w}x${h}:${v === null ? "題なし" : "+" + Math.round(v) + "px"}`); }
    check("ホームの題は縦長の画面でも縦に伸びない（820×1180・390×844・1280×800）", big.length === 0, big.join(" ")); await c.close(); }
  try { // 保存できないとき：帯 #savewarn で知らせ、2秒たっても残し、保存できるようになったら消す（黙っていると開き直したとき記録が消える。shared-workflows incidents/2026-11-07-save-failure-silent.md）
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await c.addInitScript(() => { window.__origSetItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error("QuotaExceededError"); }; });
    const q = await c.newPage(); await q.goto(url); await q.waitForTimeout(300);
    if (!(await q.locator("#howto[open]").count())) await firstClose(q).then(() => q.evaluate(() => openHow()));
    await firstClose(q); await q.waitForTimeout(100);
    const n1 = await q.locator("#savewarn").count(); await q.waitForTimeout(2000); const n2 = await q.locator("#savewarn").count();
    await q.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
    await firstClose(q).then(() => q.evaluate(() => openHow())); await firstClose(q); await q.waitForTimeout(100);
    const n3 = await q.locator("#savewarn").count();
    check("保存できないときは帯（#savewarn）を1つ出し、2秒たっても残る。保存できるようになると消える", n1 === 1 && n2 === 1 && n3 === 0, [n1, n2, n3].join(","));
    await c.close();
  } catch (e) { check("保存できないときは帯（#savewarn）を1つ出し、2秒たっても残る。保存できるようになると消える", false, e.message.split("\n")[0]); }
  try { // 知らせ（.toast）が出ているあいだも、その下のボタンを押せる（pointer-events:none。2026-11-17 全ゲームの点検）
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const q = await c.newPage(); await q.goto(url); await q.waitForTimeout(300);
    await q.evaluate(() => { const d = document.getElementById("howto"); if (d && d.open) d.close(); toast("知らせの検査"); });
    const t = await q.evaluate(() => { const e = document.querySelector(".toast"); if (!e) return "知らせが出ない"; const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [getComputedStyle(e).pointerEvents, hit && (hit === e || e.contains(hit)) ? "知らせが受ける" : "下が受ける"].join(","); });
    check("知らせ（.toast）が出ているあいだも、その下を押せる（pointer-events が none）", t === "none,下が受ける", t);
    await c.close();
  } catch (e) { check("知らせ（.toast）が出ているあいだも、その下を押せる（pointer-events が none）", false, e.message.split("\n")[0]); }
await browser.close();
server.close();
check("画面のエラーが無い", errors.length === 0, errors.slice(0, 3).join(" | "));

{ // 見やすさ・読みやすさ・偏り（shared-workflows template/qa/a11y.mjs の写し）
  const { spawnSync } = await import("node:child_process");
  const a = spawnSync(process.execPath, [path.join(root, "qa", "a11y.mjs")], { encoding: "utf8", env: process.env });
  check("見やすさ・読みやすさの検査（qa/a11y.mjs。中身は qa-report/a11y.md）", a.status === 0, (a.stdout.match(/^- ❌.*$/gm) || []).join(" / ") || (a.status ? a.stderr.slice(-300) : ""));
}

const ng = results.filter((r) => !r.ok);
const md = `# 単位の感覚 QA\n\n${results.map((r) => `- ${r.ok ? "✅" : "❌"} ${r.name}${r.detail ? `（${r.detail}）` : ""}`).join("\n")}\n\n${ng.length ? `❌ ${ng.length}件` : `✅ ${results.length}項目すべて通過`}\n`;
mkdirSync(path.join(root, "qa-report"), { recursive: true });
writeFileSync(path.join(root, "qa-report/report.md"), md);
console.log(md);
process.exit(ng.length ? 1 : 0);
