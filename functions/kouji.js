// 現場のスマホの「工事で見る」（12/9 野村さん 案A）のための写し
// - 現場のスマホは、注文（/zairyo/orders）を自分の名前の分しか読めない（材料屋・単価・金額が入っているため。ルール）。
//   それで、依頼か注文が変わったら、サーバーがその注番の「だれが・いつ・何を・いくつ・届いたか」だけを
//   /zairyo/export/kouji/{注番} に書く（小川P請求の写し ogawa.js・在庫の onOrder zaiko.js と同じやり方）
// - 入れるもの：依頼（現場のスマホから）の品物と、依頼から来ていない注文（電話・LINE・加工品・納品書から・見積から）の品物。
//   まだ注文していない依頼も「事務所で確認中」で入れる。「注文しない」にした品物も入れる（スマホでは灰色。12/9 野村さん）
// - 入れないもの：金額・単価・材料屋の名前・事務所のメモ・取り消した依頼と注文・工場の在庫の記録の注文（kind zaiko）・
//   納品書の送料・運賃・値引きの行。品物の字（品名・メモ）に材料屋の名前があれば「（材料屋）」、金額（55000円・@1200・¥1,200）は「（金額）」にする
// - 品物がどの注番に入るか：注文した品物は注文の注番（事務所が注文の注番を直したら、直したほう）。まだ注文していない品物は依頼の注番
// - 写しの形：{ kenmei, n（品物の数）, wait（まだ届いていない品物の数）, people（たのんだ人の数）, last（さいごにたのんだ時刻）, at（作った時刻）,
//   g: { r{依頼の番号} | o{注文の番号}: { who（たのんだ人。なければ ""＝事務所）, how（app・tel・kakou・nouhin・mitsumori）, at,
//        l: { 品物の番号: { t（品物の字）, q（数）, u（単位）, s（ようす）, d（届いた時刻）, plan（届く予定の日）, p（届け先）,
//                         zq・zp（工場の在庫から出した数と工場）, gq（一部届いた数）, wl（まだのわけ「納期おくれ 12/18ごろ」）, cxr（一部届いて、のこりは取り消し） } } } } }
//   ようす s：c＝事務所で確認中（まだ注文していない）・w＝注文した・まだ届いていない・p＝一部届いた・a＝届いた・
//   z＝工場の在庫から出す（全部）・n＝事務所：注文しない・x＝事務所が品物を取り消した（12/11）
// - 12/11 野村さん：品物ごとの「届いた／まだ／取り消し」。一部届いた（p）・品物ごとの届いた日は、加工品だけでなく全部の注文。
//   まだのわけ（wl）は、事務所がボタンでえらんだことば（納期おくれ・入荷待ち・メーカー取り寄せ）といつごろだけ。事務所だけのメモ（wmemo）は入れない
// - 写しは、サーバーだけが書く（ルールで、端末からは書けない）。読むのは現場のスマホと事務所の端末
// - 全部の作りなおし（zairyoKoujiExportAll）は、事務所の ⚙ 設定の「注番の会社」の「工事で見るの写しを作りなおす」から呼ぶ
import { onValueWritten } from "firebase-functions/v2/database";
import { onCall } from "firebase-functions/v2/https";
import { db, requireOffice } from "./lib.js";

const OPTS = { region: "asia-southeast1", instance: "yotsuba-daicho-default-rtdb", maxInstances: 3, memory: "256MiB", timeoutSeconds: 60 };
const CHUBAN_RE = /^[A-Z]{2}\d{5}$/;   // 注番の形。ちがう形は写さない（データベースの名前に使えない字が入ることもあるため）
const NOT_ITEM = /送料|運賃|配送|梱包|値引/;   // 納品書の品物でない行（js/chumon.js と同じ）
const ZK_PLACES = { p1: "松前工場", p2: "伊予工場", p3: "東方工場" };   // 届け先の一覧が読めないとき（js/genba-app.js と同じ）

const num = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const qtyOf = v => { const x = Number(v); return Number.isFinite(x) ? x : String(v ?? "").slice(0, 20); };
const strip = o => { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === "") delete o[k]; return o; };

/** 品物の字：材料屋の名前と金額をかくす。supNames＝材料屋の名前（2文字以上） */
export function cleanText(s, supNames = []) {
  let t = String(s ?? "").replace(/\s*\n\s*/g, " ").trim();
  for (const n of supNames) if (n && t.includes(n)) t = t.split(n).join("（材料屋）");
  t = t.replace(/(税抜|税込|税別)?\s*[¥￥]\s*[\d,，.]+\s*円?/g, "（金額）")
    .replace(/(税抜|税込|税別)?\s*[\d,，.]+\s*円/g, "（金額）")
    .replace(/[@＠]\s*[\d,，.]+/g, "（金額）");
  return t.slice(0, 200);
}

const WAIT_WHY = { late: "納期おくれ", nyuka: "入荷待ち", yose: "メーカー取り寄せ" };   // js/chumon.js と同じ
/** まだのわけ（「納期おくれ 12/18ごろ」） */
const waitText = (l, sup) => cleanText([WAIT_WHY[l && l.wt] || "", String((l && l.wday) || "").trim()].filter(Boolean).join(" "), sup).slice(0, 40);

/** 品物ごとの届いた数 { q: {品物: 数}, at: {品物: さいごに届いた時刻} }（js/chumon.js の gotList・partOf と同じ数え方：
 *  加工品は納品書の明細の行でも数える・ほかの注文は「届いた」の記録 got だけ。12/11） */
function gotByLine(o) {
  const ls = o.lines || {}, ids = Object.keys(ls), m = {}, at = {};
  const lineOf = (key, r) => {
    if (!r) return "";
    if (r.line && ls[r.line]) return r.line;
    if (key && ls[key]) return key;
    if (ids.length === 1 && r.qty != null && !NOT_ITEM.test(String(r.spec || "")) && !(Number(r.amount) < 0 && Number(r.qty) > 0)) return ids[0];
    return "";
  };
  if (o.kind === "kakou") for (const list of [o.slips, o.npSlips]) for (const s of Object.values(list || {})) for (const [k, r] of Object.entries((s && s.rows) || {})) {
    const lid = lineOf(k, r);
    if (lid && r.qty != null) {
      m[lid] = (m[lid] || 0) + num(r.qty);
      if (num(s.at) > (at[lid] || 0)) at[lid] = num(s.at);   // 納品書の明細だけでそろった加工品にも、届いた日を出す（紙を入れた時刻。12/12 野村さん ③）
    }
  }
  for (const g of Object.values(o.got || {})) if (g && ls[g.line]) { m[g.line] = (m[g.line] || 0) + num(g.qty); if (num(g.at) > (at[g.line] || 0)) at[g.line] = num(g.at); }
  return { q: m, at };
}

/** 注文の品物 lid のようす（got＝gotByLine。sup＝材料屋の名前） */
function orderLineState(o, lid, want, got, sup = []) {
  const l = (o.lines || {})[lid] || {}, g = (got && got.q[lid]) || 0, gat = (got && got.at[lid]) || null, gq = Math.round(g * 1000) / 1000;
  if (l.cx) return g > 0 ? { s: "a", d: gat || o.arrivedAt || null, p: o.basho || "", gq, cxr: 1 } : { s: "x" };   // 取り消し（12/11）
  if (o.status === "arrived" || o.status === "billed") return { s: "a", d: gat || o.arrivedAt || o.billedAt || null, p: o.basho || "" };
  if (g > 0 && g >= num(want)) return { s: "a", d: gat, p: o.basho || "" };   // この品物は届いた（ほかの品物はまだ。12/11）
  const wl = waitText(l, sup);
  if (g > 0) return { s: "p", gq, wl };
  return { s: "w", plan: o.deliverDate && o.supState === "accepted" ? String(o.deliverDate).slice(0, 10) : "", wl };
}

/** その注番の写しを作る。入れる品物がなければ null（写しを消す）
 *  reqs・orders＝その注番の依頼・注文 {番号: 中身}。look＝{ order(番号), req(番号) }（ほかの注番の分もさがせる）
 *  ctx＝{ supNames, places（届け先の一覧 {p1: {name}…}） } */
export function buildCopy(cb, reqs, orders, look, ctx = {}) {
  const sup = ctx.supNames || [], placeName = id => ((ctx.places || {})[id] || {}).name || ZK_PLACES[id] || "工場";
  const g = {};
  let kenmei = "", kAt = -1;
  const seeKenmei = (k, at) => { if (k && (at || 0) > kAt) { kenmei = String(k).slice(0, 80); kAt = at || 0; } };
  const liveReq = new Set();
  // 1. 依頼の品物
  for (const [rid, r] of Object.entries(reqs || {})) {
    if (!r || r.status === "cancelled" || r.chuban !== cb) continue;
    liveReq.add(rid);
    const l2 = {};
    for (const [lid, l] of Object.entries(r.lines || {})) {
      if (!l) continue;
      const base = { t: cleanText(l.spec + (l.note ? " " + l.note : ""), sup), q: qtyOf(l.qty), u: String(l.unit || "").slice(0, 10) };
      if (l.skip) { l2[lid] = strip({ ...base, s: "n" }); continue; }
      const zq = l.stock && num(l.stock.qty) > 0 ? num(l.stock.qty) : 0, zp = zq ? placeName(l.stock.place || "p2") : "";
      if (zq && zq >= num(l.qty)) { l2[lid] = strip({ ...base, s: "z", zp }); continue; }
      const o = l.orderId && look.order(l.orderId);
      const live = o && o.status !== "cancelled";
      if (live && o.chuban !== cb) continue;   // 事務所が注文の注番を直した品物は、直したほうの注番に出す
      const st = live ? orderLineState(o, lid, num(l.qty) - zq, gotByLine(o), sup) : { s: "c" };
      l2[lid] = strip({ ...base, ...st, ...(zq ? { zq, zp } : {}) });
    }
    if (Object.keys(l2).length) g["r" + rid] = { who: String(r.chumonsha || "").slice(0, 40), how: "app", at: r.sentAt || 0, l: l2 };
    seeKenmei(r.kenmei, r.sentAt);
  }
  // 2. 依頼から来ていない注文の品物（と、依頼がこの注番にない注文）
  for (const [oid, o] of Object.entries(orders || {})) {
    if (!o || o.status === "cancelled" || o.chuban !== cb || o.kind === "zaiko") continue;
    if (o.reqId && liveReq.has(o.reqId)) { seeKenmei(o.kenmei, o.orderedAt); continue; }   // 依頼の品物に入っている
    const r = o.reqId ? look.req(o.reqId) : null;
    const key = o.reqId ? "r" + o.reqId : "o" + oid;
    const grp = g[key] || (g[key] = { who: String(o.chumonsha || (r && r.chumonsha) || "").slice(0, 40), how: o.reqId ? "app" : String(o.kind || "tel"), at: (r && r.sentAt) || o.orderedAt || 0, l: {} });
    const got = gotByLine(o);
    for (const [lid, l] of Object.entries(o.lines || {})) {
      if (!l || NOT_ITEM.test(String(l.spec || ""))) continue;
      const t = cleanText(String(l.spec || "") + (l.note ? " " + l.note : ""), sup);
      if (!t) continue;
      grp.l[lid] = strip({ t, q: qtyOf(l.qty), u: String(l.unit || "").slice(0, 10), ...orderLineState(o, lid, l.qty, got, sup) });
    }
    if (!Object.keys(grp.l).length) delete g[key];
    seeKenmei(o.kenmei, o.orderedAt);
  }
  const gs = Object.values(g);
  if (!gs.length) return null;
  const ls = gs.flatMap(x => Object.values(x.l));
  return {
    kenmei, n: ls.length, wait: ls.filter(l => l.s === "c" || l.s === "w" || l.s === "p").length,
    people: new Set(gs.map(x => x.who || "事務所")).size, last: Math.max(...gs.map(x => x.at || 0)), g,
  };
}

/** くらべるための字（中の並びをそろえる） */
const stable = v => (v && typeof v === "object" ? `{${Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",")}}` : JSON.stringify(v));
export const sameCopy = (a, b) => { const x = a ? { ...a } : null, y = b ? { ...b } : null; if (x) delete x.at; if (y) delete y.at; return stable(x) === stable(y); };

async function context() {
  const [sups, places] = await Promise.all([db().ref("zairyo/master/suppliers").get(), db().ref("zairyo/master/places").get()]);
  const supNames = Object.values(sups.val() || {}).map(s => String((s && s.name) || "").trim()).filter(n => n.length >= 2).sort((a, b) => b.length - a.length);
  return { supNames, places: places.val() || {} };
}

/** 1つの注番の写しを作りなおす */
export async function rebuildOne(cb, ctx) {
  if (!CHUBAN_RE.test(cb)) return;
  const [rs, os] = await Promise.all([
    db().ref("zairyo/requests").orderByChild("chuban").equalTo(cb).get(),
    db().ref("zairyo/orders").orderByChild("chuban").equalTo(cb).get(),
  ]);
  const reqs = rs.val() || {}, orders = os.val() || {};
  // ほかの注番にある注文・依頼（事務所が注番を直したとき）は、1つずつ読む
  const exO = {}, exR = {};
  const needO = new Set(), needR = new Set();
  for (const r of Object.values(reqs)) for (const l of Object.values((r && r.lines) || {})) if (l && l.orderId && !orders[l.orderId]) needO.add(l.orderId);
  for (const o of Object.values(orders)) if (o && o.reqId && !reqs[o.reqId]) needR.add(o.reqId);
  await Promise.all([
    ...[...needO].map(async id => { exO[id] = (await db().ref(`zairyo/orders/${id}`).get()).val(); }),
    ...[...needR].map(async id => { exR[id] = (await db().ref(`zairyo/requests/${id}`).get()).val(); }),
  ]);
  const look = { order: id => orders[id] || exO[id] || null, req: id => reqs[id] || exR[id] || null };
  const c = buildCopy(cb, reqs, orders, look, ctx || await context());
  const ref = db().ref(`zairyo/export/kouji/${cb}`);
  const old = (await ref.get()).val();
  if (!c) { if (old) await ref.remove(); return; }
  if (sameCopy(old, c)) return;   // 変わっていなければ書かない
  await ref.set({ ...c, at: Date.now() });
}

/** 写しに関係のある所だけ（届いた印の人・金額・写真などが変わっても、作りなおさない） */
const lineKey = l => l ? [l.spec, l.note, l.qty, l.unit, l.orderId || "", !!l.skip, l.stock ? [l.stock.qty, l.stock.place] : 0, l.cx || "", l.wt || "", l.wday || ""] : 0;
const linesKey = ls => Object.entries(ls || {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, l]) => [k, lineKey(l)]);
const rowsKey = list => Object.entries(list || {}).sort(([a], [b]) => a.localeCompare(b)).map(([k, s]) => [k, Object.entries((s && s.rows) || {}).map(([rk, r]) => [rk, r && r.line, r && r.qty, r && r.spec, r && Number(r.amount) < 0])]);
export const orderKey = o => o ? JSON.stringify([o.chuban, o.status, o.kind, o.reqId, o.chumonsha, o.orderedAt, o.arrivedAt, o.billedAt, o.basho, o.deliverDate, o.supState, o.kenmei, linesKey(o.lines),
  o.kind === "kakou" ? [rowsKey(o.slips), rowsKey(o.npSlips)] : 0, o.got || 0]) : "";   // 届いたの記録 got は、全部の注文で（12/11）
export const reqKey = r => r ? JSON.stringify([r.chuban, r.status, r.chumonsha, r.sentAt, r.kenmei, linesKey(r.lines)]) : "";

/** 前と後の注番（形の合うものだけ） */
const chubansOf = (a, b) => [...new Set([a && a.chuban, b && b.chuban].filter(Boolean).map(String))].filter(cb => CHUBAN_RE.test(cb));

/** 注文が変わったら、前と後の注番の写しを作りなおす */
export const zairyoKoujiExport = onValueWritten({ ...OPTS, ref: "/zairyo/orders/{id}" }, async event => {
  const before = event.data.before.val(), after = event.data.after.val();
  if (orderKey(before) === orderKey(after)) return;
  const cbs = chubansOf(before, after);
  if (!cbs.length) return;
  const ctx = await context();
  for (const cb of cbs) await rebuildOne(cb, ctx);
});

/** 依頼が変わったら、前と後の注番の写しを作りなおす */
export const zairyoKoujiExportReq = onValueWritten({ ...OPTS, ref: "/zairyo/requests/{id}" }, async event => {
  const before = event.data.before.val(), after = event.data.after.val();
  if (reqKey(before) === reqKey(after)) return;
  const cbs = chubansOf(before, after);
  if (!cbs.length) return;
  const ctx = await context();
  for (const cb of cbs) await rebuildOne(cb, ctx);
});

/** 写しを全部作りなおす（最初の1回・おかしいとき）。事務所の端末だけ。返り値 { count（注番の数）, items（品物の数） } */
export const zairyoKoujiExportAll = onCall({ region: "asia-southeast1", maxInstances: 1, memory: "256MiB", timeoutSeconds: 300, invoker: "public" }, async request => {
  await requireOffice(request);
  const [rs, os, ctx] = await Promise.all([db().ref("zairyo/requests").get(), db().ref("zairyo/orders").get(), context()]);
  const reqs = rs.val() || {}, orders = os.val() || {};
  const byR = {}, byO = {};
  for (const [id, r] of Object.entries(reqs)) if (r && CHUBAN_RE.test(String(r.chuban || ""))) (byR[r.chuban] ||= {})[id] = r;
  for (const [id, o] of Object.entries(orders)) if (o && CHUBAN_RE.test(String(o.chuban || ""))) (byO[o.chuban] ||= {})[id] = o;
  const look = { order: id => orders[id] || null, req: id => reqs[id] || null };
  const out = {}, at = Date.now();
  let items = 0;
  for (const cb of new Set([...Object.keys(byR), ...Object.keys(byO)])) {
    const c = buildCopy(cb, byR[cb] || {}, byO[cb] || {}, look, ctx);
    if (c) { out[cb] = { ...c, at }; items += c.n; }
  }
  await db().ref("zairyo/export/kouji").set(out);   // 品物がなくなった注番の写しも消える
  return { count: Object.keys(out).length, items };
});
