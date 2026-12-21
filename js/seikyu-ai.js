// 月の請求書を AI で読んで、アプリの納品書と合わせる（11/20 持ち主。「まとめて請求」の画面から使う）
// - 請求書（PDF・写真）を前から順に、2ページずつ AI（サーバーの zairyoAi task "invoice"）にわたす。前の回の最後の伝票もわたす
//   （つづきのページの頭に番号がない材料屋がある：えひめファスナー）
// - AI は明細の行を1行ずつ、種類（品物・小計・税・入金・繰越・合計・メモ）をつけて返す。足し算はアプリでする
// - 品物の行を足した金額が「御買上額（税抜）」と合わないときは、読みまちがいかもしれないので、はじめのチェックを入れない
//   （手書きの請求書・請求書と納品書が1枚に写っていて2回数えたときも、ここで止まる。11/20 持ち主）
// - 合わせ方：納品書の番号（書き方のちがい「-1」「/001」・頭の0・ハイフンはそろえる）→ 番号がないときは 注番・日付・金額
// - 「合う」「金額がちがう」「請求書にない」「アプリにない」に分ける。くらべるのは税抜だけ（税のかけ方は材料屋ごとにちがう）
// - 12/21 野村さん（事務員さん「請求書の処理がよくわからない」・菅機械11月）：
//   ・同じ番号の納品書がアプリに2つ以上（注文を分けて入れた：036942 返品 -610 と 15,570）なら、足して1枚としてくらべる
//   ・番号で合った納品書に、同じ注番の「金額まだ」の注文の品物が入っていたら「まとめて入っている（0円）」（二重に入れない）
//   ・番号で合わない伝票は、「金額まだ」の注文と 注番＋品名＋日付 で合わせる。1つなら「この注文に請求書の金額を入れる」、2つ以上なら「どの注文ですか？」
//   ・のこりは「入れなくてよい分」（ガス・修理・注番なし など、わけの言葉をつける）
import { call } from "./firebase.js";
import { openScan, scanParts } from "./nouhin.js";
import { sameThing } from "./chumon.js";

const MAX_IMAGES = 4;   // 1回にわたす絵（サーバーの INV_MAX_IMAGES と同じ）

/** 請求書のファイル（何個でも。前から順に1つの請求書のページとする）を読む。onStep(何回め, 全部で何回) */
export async function readInvoiceFiles(files, { model, onStep } = {}) {
  // 1. ページを絵にする（縦長のページは上下2枚に分ける。納品書の取りこみと同じ）
  const pages = [];
  for (const f of files) {
    const sc = await openScan(f);
    for (let k = 0; k < sc.count; k++) pages.push(scanParts(await sc.page(k)));
  }
  if (!pages.length) throw new Error("請求書のページがありません");
  // 2. 絵が4枚までになるように、ページをかたまりに分ける（1ページはわけない）
  const chunks = [];
  let cur = null;
  pages.forEach((imgs, i) => {
    if (!cur || cur.images.length + imgs.length > MAX_IMAGES) { cur = { from: i + 1, to: i + 1, images: [] }; chunks.push(cur); }
    cur.images.push(...imgs); cur.to = i + 1;
  });
  // 3. 前から順にたのむ（前の回の最後の伝票をわたす）
  const parts = [], runs = [];
  let prev = null;
  for (let i = 0; i < chunks.length; i++) {
    if (onStep) onStep(i + 1, chunks.length);
    const c = chunks[i];
    const res = (await call("zairyoAi", { timeout: 300000 })({ task: "invoice", images: c.images, pages: { from: c.from, to: c.to, count: pages.length }, prev, ...(model ? { model } : {}) })).data;
    const inv = res.inv || {};
    parts.push({ ...inv, from: c.from, to: c.to });
    runs.push(res.run || {});
    const last = [...(inv.rows || [])].reverse().find(r => r.no);
    if (last) prev = { no: last.no, date: last.date || "", chuban: last.chuban || "" };
  }
  return { inv: mergeInvoice(parts), runs, pages: pages.length, calls: chunks.length };
}

/** 何回かに分けて読んだ答えを1つにする（合計などは、はじめに書いてあったページの数を使う） */
export function mergeInvoice(parts) {
  const first = k => { for (const p of parts) if (p[k] != null && p[k] !== "") return p[k]; return null; };
  const rows = [];
  parts.forEach(p => (p.rows || []).forEach(r => rows.push({ ...r, page: p.from })));
  return {
    isInvoice: parts.some(p => p.isInvoice), kind: first("kind") || "",
    supplier: first("supplier"), invoiceNo: first("invoiceNo"), closeDate: first("closeDate"),
    kaiage: first("kaiage"), tax: first("tax"), total: first("total"), slipCount: first("slipCount"),
    rows, doubt: parts.flatMap(p => p.doubt || []).slice(0, 6),
  };
}

/* ---------- 番号・注番をそろえる ---------- */
/** 納品書の番号をくらべる形に：全角→半角・大文字・うしろの枝番（-1・/001・-01）をとる・英数字だけ・頭の0をとる */
export function normNo(s) {
  let t = String(s || "").normalize("NFKC").toUpperCase().replace(/\s+/g, "");
  t = t.replace(/[-/](\d{1,3})$/, "");
  t = t.replace(/[^0-9A-Z]/g, "").replace(/^0+(?=\d)/, "");
  return t;
}
/** 同じ納品書の番号か：そろえた形が同じ、か、どちらも6けた以上の数字で、片方がもう片方で始まる（信栄機鋼：2-60-1149875 /001 と 26011498750010） */
export function sameNo(a, b) {
  const x = normNo(a), y = normNo(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return /^\d{6,}$/.test(x) && /^\d{6,}$/.test(y) && (x.startsWith(y) || y.startsWith(x));
}
/** 注番をそろえる（空白・ハイフンをとる。頭の 0 は英字の O）。注番の形でなければ "" */
export function normChuban(s) {
  const t = String(s || "").normalize("NFKC").toUpperCase().replace(/[\s\-ー－]/g, "").replace(/^0/, "O").replace(/^(.)0/, "$1O");
  return /^[A-Z]{2}\d{5}$/.test(t) ? t : "";
}

/* ---------- 請求書の納品書ごとのまとまり ---------- */
/** 品物の行を、納品書ごとにまとめて足す。番号がない請求書は、日付と注番でまとめる。
 *  → [{ key, no, date, chubans, amount（品物の行の合計）, sub（印刷してある小計。なければ null）, n（品物の行の数） }] */
export function invoiceSlips(rows) {
  const m = new Map();
  // 番号がない請求書（あべ工房）は、「日付・注文番号・件名」の行（金額なし）のあとに金額の行がつづく。上の行の日付・注番を引きつぐ
  let ctx = { date: "", ch: "" };
  for (const r0 of rows || []) {
    if (r0.kind !== "item" && r0.kind !== "subtotal" && r0.kind !== "memo") continue;
    let r = r0;
    if (!r.no) {
      const c0 = normChuban(r.chuban);
      if (r.date && r.date !== ctx.date) ctx = { date: r.date, ch: c0 };
      else if (c0) ctx.ch = c0;
      r = { ...r, date: r.date || ctx.date, chuban: c0 || ctx.ch };
      if (r.kind === "memo") continue;
    }
    const k = r.no ? "N:" + normNo(r.no) : `D:${r.date || ""}|${normChuban(r.chuban)}`;
    const g = m.get(k) || { key: k, no: r.no || "", date: r.date || "", chubans: new Set(), amount: 0, sub: null, n: 0, items: [], texts: [] };
    if (!g.date && r.date) g.date = r.date;
    const c = normChuban(r.chuban); if (c) g.chubans.add(c);
    if (r.text) g.texts.push(String(r.text));   // 品名・工事名（金額まだの注文と品名で合わせる。12/21）
    if (r.kind === "item" && r.amount != null) {
      g.amount += Number(r.amount) || 0; g.n++;
      g.items.push({ text: String(r.text || ""), amount: Number(r.amount) || 0, qty: r.qty ?? null, unit: r.unit || "", price: r.price ?? null });   // 納品書の品物の行にする（12/21）
    }
    if (r.kind === "subtotal" && r.amount != null) g.sub = (g.sub || 0) + (Number(r.amount) || 0);
    m.set(k, g);
  }
  return [...m.values()].filter(g => g.n > 0).map(g => ({ ...g, amount: Math.round(g.amount), chubans: [...g.chubans] }));
}
/** 品物の行を全部足した金額と、御買上額（税抜）が合うか */
export function checkInvoice(inv) {
  const sum = Math.round((inv.rows || []).filter(r => r.kind === "item" && r.amount != null).reduce((t, r) => t + (Number(r.amount) || 0), 0));
  const kaiage = inv.kaiage == null ? null : Math.round(Number(inv.kaiage));
  return { sum, kaiage, ok: kaiage != null && sum === kaiage };
}

/* ---------- アプリの納品書と合わせる ---------- */
/** invSlips … invoiceSlips の答え、app … [{ key, o, sid, s: {no, date, amount}, month }]（請求まだの納品書）、
 *  bare … [{ key, o }]（納品書がない注文＝金額まだ）、month … いまえらんでいる「○月分」
 *  → { ok: [{x, v}], diff: [{x, v}], notInApp: [v], notOnInv: [x],
 *      cover: [{x, by, rows}]（x＝金額まだの注文・by＝その品物が入っているアプリの納品書。0円でまとめる）,
 *      add: [{x, v}]（金額まだの注文に、請求書の納品書 v の金額を入れる）, ask: [{v, cands: [x]}]（どの注文か、えらんでもらう） }
 *  （x＝アプリの納品書・v＝請求書の納品書。番号を2つの注文に分けて入れた納品書は、v.split（いくつに分けたか）・v.whole（請求書の金額）） */
export function matchInvoice(invSlips, app, bare, month, { billed = [] } = {}) {   // billed＝もう請求ずみの納品書（番号が合う伝票は、金額まだの注文と合わせない。12/21）
  const used = new Set(), pairs = [], left = [];
  const amt = x => Math.round(Number(x.s ? x.s.amount : x.o.nouhin) || 0);
  // 1. 番号で合わせる（どちらにも番号があるとき）。同じ番号の納品書がアプリに2つ以上（注文を分けて入れた）なら、足してくらべる（12/21）
  for (const v of invSlips) {
    const xs = v.no ? app.filter(a => !used.has(a.key) && a.s.no && sameNo(a.s.no, v.no)) : [];
    if (!xs.length) { left.push(v); continue; }
    xs.forEach(x => used.add(x.key));
    if (xs.length === 1) { pairs.push({ x: xs[0], v }); continue; }
    const tot = xs.reduce((t, x) => t + amt(x), 0);
    // 足して合えば、どれも自分の金額で「合う」。合わなければ、ちがいを最後の1枚にのせる（「金額がちがう」）
    xs.forEach((x, i) => pairs.push({ x, v: { ...v, amount: tot === v.amount || i < xs.length - 1 ? amt(x) : v.amount - (tot - amt(x)), split: xs.length, whole: v.amount } }));
  }
  // 2. 番号で合わなかったもの：注番＋日付 → 注番＋金額 → 日付＋金額（請求書かアプリのどちらかに番号がないときだけ）
  const notInApp = [];
  const free = a => !used.has(a.key);
  const canPair = (a, v) => !(v.no && a.s && a.s.no);   // どちらにも番号があって合わないものは、べつの納品書
  for (const v of left) {
    const ch = v.chubans;
    const tries = [
      a => a.s && ch.includes(normChuban(a.o.chuban)) && a.s.date === v.date,
      a => ch.includes(normChuban(a.o.chuban)) && amt(a) === v.amount,
      a => a.s && v.date && a.s.date === v.date && amt(a) === v.amount,
    ];
    let x = null;
    for (const t of tries) { x = [...app, ...bare].find(a => free(a) && canPair(a, v) && t(a)); if (x) break; }
    if (x) { used.add(x.key); pairs.push({ x, v }); } else notInApp.push(v);
  }
  const ok = pairs.filter(p => amt(p.x) === p.v.amount), diff = pairs.filter(p => amt(p.x) !== p.v.amount);
  const notOnInv = app.filter(a => !used.has(a.key) && a.month === month);
  // 3. まとめて入っている（12/21 菅機械11月：YY26086 のライト・ゴム、SB26002 のキリ）：番号で合ったアプリの納品書に、
  //    同じ注番の「金額まだ」の注文の品物が入っている（その納品書の注文の品物ではない行）→ その注文は 0円でまとめる。金額は二重に入れない
  const cover = [];
  for (const b of bare) {
    if (used.has(b.key)) continue;
    const ch = normChuban(b.o.chuban), lines = Object.values(b.o.lines || {}).map(l => l.spec).filter(Boolean);
    if (!ch || !lines.length) continue;
    const hits = pairs.filter(p => p.x.s && p.x.o.id !== b.o.id && normChuban(p.x.o.chuban) === ch && dayOf(b.o.orderedAt) <= (p.x.s.date || "")).map(p => {
      const own = Object.values(p.x.o.lines || {}).map(l => l.spec);
      // その納品書の注文の品物ではない行（アプリの納品書の行と、請求書の品名）
      const hay = [...Object.values(p.x.s.rows || {}).map(r => r.spec), ...(p.v.texts || [])].filter(t => t && !own.some(s => ownHit(s, t)));
      const rows = lines.map(l => hay.find(t => nameHit(l, t))).filter(Boolean);
      return rows.length === lines.length ? { p, rows } : null;
    }).filter(Boolean);
    const one = [...new Map(hits.map(h => [h.p.x.key, h])).values()];
    if (one.length === 1) { used.add(b.key); cover.push({ x: b, by: one[0].p.x, rows: one[0].rows }); }
  }
  // 4. 番号で合わない伝票を、「金額まだ」の注文と 注番＋品名＋日付（注文した日が伝票の日より前で、45日まで）で合わせる（12/21）
  const add = [], ask = [], out = [];
  for (const v of notInApp) {
    if (v.no && billed.some(a => a.s && a.s.no && sameNo(a.s.no, v.no))) { out.push(v); continue; }
    const cands = v.chubans.length ? bare.filter(b => !used.has(b.key) && v.chubans.includes(normChuban(b.o.chuban)) && dayOk(b.o.orderedAt, v.date)
      && Object.values(b.o.lines || {}).some(l => (v.texts || []).some(t => nameHit(l.spec, t)))) : [];
    if (cands.length === 1) { used.add(cands[0].key); add.push({ x: cands[0], v }); }
    else if (cands.length > 1) ask.push({ v, cands });
    else out.push(v);
  }
  return { ok, diff, notInApp: out, notOnInv, cover, add, ask };
}
/** 同じ品物らしさの点（注番が同じ注文どうしでくらべる。12/21 菅機械）：
 *  品番（英字と数字がまざった4字以上：SOL10PIR60K・TD002G）が同じ 3点・大きさの数（4.9・3×10）が同じ 2点・
 *  品名の同じ言葉（カタカナ・英字・漢字2字。sameThing と同じ見方）1つ1点（2点まで）・よく使う言いかえ（キリ＝ドリル）1点。
 *  2点から「同じ品物」。1点（「インパクト」だけ同じ など）では決めない（注文「インパクトレンチ修理」と納品書「インパクト用ソケット」） */
const SYN = [["キリ", "ドリル"], ["キリ", "ビット"], ["パッキン", "ガスケット"], ["パッキン", "ゴム"]];
const nmNorm = s => String(s || "").normalize("NFKC").toUpperCase().replace(/\s+/g, "").replace(/[×*＊]/g, "X");
// 大きさの数：「3X10X2000」は「3X10」「10X2000」もふくめる（ゴムパッキン t3×10×2000mm と NBRゴム t3×10×1000L）
const sizes = s => (nmNorm(s).match(/\d+(?:\.\d+)?(?:X\d+(?:\.\d+)?)+|\d+\.\d+/g) || []).flatMap(w => { const p = w.split("X"); return [w, ...p.slice(1).map((x, i) => p[i] + "X" + x)]; });
const hinban = s => (String(s || "").normalize("NFKC").toUpperCase().replace(/[-‐－―]/g, "").match(/[A-Z0-9]{4,}/g) || []).filter(w => /[A-Z]/.test(w) && /\d/.test(w));
const UNIT_W = new Set(["MM", "CM", "KG", "SQ", "ML", "PC", "PCS", "SET", "M3"]);
const words = s => { const t = String(s || "").normalize("NFKC").toUpperCase().replace(/[-‐－―]/g, ""); return [...(t.match(/[ァ-ヴー]{2,}|[A-Z]{2,}/g) || []).filter(w => !UNIT_W.has(w)), ...(t.match(/[一-龯]{2,}/g) || []).flatMap(w => [...w].slice(1).map((c, i) => w[i] + c))]; };
export function nameScore(a, b) {
  let n = 0;
  const ha = hinban(a), hb = hinban(b);
  if (ha.some(x => hb.some(y => x === y || (x.length >= 6 && y.includes(x)) || (y.length >= 6 && x.includes(y))))) n += 3;
  if (sizes(a).some(x => sizes(b).includes(x))) n += 2;
  const wa = [...new Set(words(a))], wb = words(b);
  n += Math.min(2, wa.filter(x => wb.some(y => x === y || (x.length >= 3 && y.includes(x)) || (y.length >= 3 && x.includes(y)))).length);
  const A = nmNorm(a), B = nmNorm(b);
  if (SYN.some(([x, y]) => (A.includes(x) && B.includes(y)) || (A.includes(y) && B.includes(x)))) n += 1;
  return n;
}
/** 同じ品物らしいか（2点から） */
export const nameHit = (a, b) => nameScore(a, b) >= 2;
/** その納品書の注文の品物らしいか（1点からそうみなす。ほかの注文の品物の行だけをくらべるため） */
const ownHit = (a, b) => sameThing(a, b) || nameScore(a, b) >= 1;
/** 注文した日（時刻）→ "YYYY-MM-DD"（日本の日付） */
const dayOf = t => (Number(t) > 0 ? new Date(Number(t) + 9 * 3600e3).toISOString().slice(0, 10) : "");
/** 注文した日が、伝票の日より前（同じ日もよい）で、45日までか */
function dayOk(t, date) {
  const d = dayOf(t);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return !!d;
  const gap = (Date.parse(date) - Date.parse(d)) / 864e5;
  return gap >= 0 && gap <= 45;
}
/** 入れなくてよい分（アプリで注文していない伝票）の、わけの言葉（12/21） */
export function outWhy(v) {
  const t = (v.texts || []).join(" ");
  if (/アルゴン|炭酸ガス|酸素|アセチレン|プロパン|窒素|ヘリウム|ガス\s*\d|ボンベ/.test(t) && !/容器|使用料/.test(t)) return "ガス";
  if (/容器|使用料|レンタル/.test(t)) return "容器代・使用料";
  if (/修理|工賃|点検/.test(t)) return "修理";
  if (!v.chubans.length) return "注番なし";
  return "アプリで注文していない物";
}
