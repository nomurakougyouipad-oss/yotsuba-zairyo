// 工場の在庫（12/4 持ち主）── 伊予工場にまとめて買って置くボルトなど（12/4 持ち主：松前工場ではなく伊予工場）。預かり（js/azukari.js）と同じ台帳の形に、単価（買ったときの納品書の単価）を足した
// データ：/zairyo/zaiko/{届け先の番号 p2＝伊予工場}
//   kotei（在庫用の固定の注番。"ZI000"「伊予工場在庫」→ ZI26000）・tanaAt（さいごに棚卸しをした時）
//   items/{番号} = { spec, key?, vals?, unit, qty（残り）, min（知らせる数）, at, by, lots/{番号} = 買った分ごと（ロット）}
//     lots/{番号} = { qty（残り）, qty0（買った数）, price?（納品書の単価。まだなら無い）, chuban（買った注番。手で足した分は ""）, date, orderId?, line?, slipNo?, how, at, by }
//   log/{番号}  = 出し入れの記録（入った・出した・もどした・数を直した・棚卸し・手で足した）。消さない
// 決めたこと（12/4 持ち主）：
// - 在庫から出すと、材料屋には注文しない。在庫の数をへらす（事務所が決める）
// - 出した分の材料費は「単価×数」。単価が2つあるときは、先に買った分から（ロットの古い順）
// - 材料費は「注文の形」（kind "zaiko"・請求ずみ）で残す：使った工事の注番に ＋、買ったときの在庫用の注番に −（台帳アプリは注文を注番ごとに足すだけなので、直さなくてよい）
//   在庫用の注番には「まだ使っていない在庫の金額」が残る。手で足した分（買った注番がない）は − をつけない
// - 在庫用の注文（在庫用の注番）が届いたら、自動で数をふやす（事務所のパソコンが見張る。2台で見ても1回だけ）。単価は、その注文の納品書の単価
// - 単価がまだのうちに出した分は「金額まだ」。納品書が入って単価が分かったら、金額を入れる
// - 少ないときの知らせは、事務所の最初の画面の箱だけ。知らせる数は台帳で変えられる。月1回の棚卸し（理由を残す）
import { ref, push, update, onValue, serverTimestamp, runTransaction } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth } from "./firebase.js";
import { esc, toast, openSheet } from "./common.js";
import { openItem, fmtQty } from "./tanomu.js";

export const ZK_PLACE = "p2";   // 伊予工場（届け先の一覧の番号）
export const PLACE_NAME = { p1: "松前工場", p2: "伊予工場", p3: "東方工場" };
export const zkPath = (place = ZK_PLACE) => `zairyo/zaiko/${place}`;
export const zkSup = (place = ZK_PLACE) => `zaiko-${place}`;
export const zkSupName = (place = ZK_PLACE) => `工場の在庫（${PLACE_NAME[place] || place}）`;
const DEFAULT_KOTEI = "ZI000";   // 在庫用の固定の注番（案。⚙ 設定の「固定の注番」に足してから使う）

const pad = n => String(n).padStart(2, "0");
const md = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ymdOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const num = v => { const n = parseFloat(String(v ?? "").normalize("NFKC").replace(/[,，\s円]/g, "")); return Number.isFinite(n) ? n : null; };
const yen = n => (n == null ? "" : Math.round(Number(n)).toLocaleString("ja-JP"));

// 注番の年（⚙ 設定の「注番の年」）と固定の注番の名前
let YEAR = String(new Date().getFullYear()).slice(2), KOTEI = {};
onValue(ref(db, "common/chubanYear"), s => { if (s.val()) YEAR = String(s.val()); }, () => { });
onValue(ref(db, "common/kotei"), s => { KOTEI = s.val() || {}; }, () => { });
/** 在庫用の注番（例 ZM26000）と名前 */
export const stockChuban = z => { const k = (z && z.kotei) || DEFAULT_KOTEI; return k.slice(0, 2) + YEAR + k.slice(2); };
const stockName = z => ((KOTEI[(z && z.kotei) || DEFAULT_KOTEI] || {}).name) || "工場の在庫";

/* サーバーとつながっているか（預かりと同じ。つながっていない間に押すと、この端末の画面にだけ出るので） */
let online = true;
onValue(ref(db, ".info/connected"), s => { online = s.val() === true; });
const OFFLINE = "サーバーとつながっていません。電波やネットをたしかめて、もう一度押してください";

/* ---------- 品物・数・単価 ---------- */
export const zkItems = z => Object.entries((z && z.items) || {}).filter(([, x]) => x && x.spec).sort(([, a], [, b]) => a.spec.localeCompare(b.spec, "ja"));
export const lineSpec = l => (l.spec + (l.note ? " " + l.note : "")).trim();
const valsKey = v => Object.entries(v || {}).filter(([k, x]) => x && k !== "書いたまま").map(([k, x]) => `${k}=${String(x).normalize("NFKC").trim()}`).sort().join("|");
const specKey = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").replace(/[xX*]/g, "×").toUpperCase();
/** 依頼・注文の品物と同じ在庫の品物 → [番号, 品物] か null。品物一覧の品物とえらんだボタンが同じ（(B,N) と (B,N,SW,FW) はべつ）。一覧にない品物は品名と単位 */
export function zkMatch(z, l) {
  if (!l) return null;
  return zkItems(z).find(([, x]) => x.unit === l.unit && (x.key && l.key ? x.key === l.key && valsKey(x.vals) === valsKey(l.vals) : specKey(x.spec) === specKey(lineSpec(l)))) || null;
}
/** 残っているロット（古い順＝先に買った分から） */
export const lotsOf = x => Object.entries((x && x.lots) || {}).filter(([, l]) => l && Number(l.qty) > 0).sort(([, a], [, b]) => (a.at || 0) - (b.at || 0));
/** つぎに出す分の単価（いちばん古いロット）。まだなら null */
export const nextPrice = x => { const l = lotsOf(x)[0]; return l && l[1].price != null ? Number(l[1].price) : null; };
/** 残りが知らせる数より少ない */
export const isLow = x => x && x.min != null && Number(x.qty) < Number(x.min);
/** 1回でも在庫が入った品物か（ロットがある。12/4 持ち主：ボルトが届くまでは、最初の画面に知らせを出さない） */
const everIn = x => Object.keys((x && x.lots) || {}).length > 0;
export const zkStarted = z => zkItems(z).some(([, x]) => everIn(x));
/** 最初の画面に出す「少ない」品物：1回でも在庫が入っていて、在庫用に注文して届くのを待っていない（注文中でない）もの */
export const lowItems = (z, orders, place = ZK_PLACE) => zkItems(z).filter(([iid, x]) => isLow(x) && everIn(x) && !(orders && onOrder(orders, place, iid) > 0));
/** 今月の棚卸しがまだ（1回でも在庫が入っていて、今月1日より前にしかしていない） */
export function tanaDue(z) {
  if (!zkStarted(z)) return false;
  const d = new Date(), first = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  // はじめて在庫が入った月は、まだ聞かない（入った日を、さいごに数えた日とする）
  const firstIn = Math.min(...zkItems(z).flatMap(([, x]) => Object.values(x.lots || {}).map(l => Number(l && l.at) || Infinity)));
  return !(Math.max(Number(z.tanaAt) || 0, Number.isFinite(firstIn) ? firstIn : 0) >= first);
}
/* ---------- 在庫の係（12/4 野村さん） ----------
   台帳の「このパソコンを在庫の係にする」でオン。係のパソコンだけ：最初の画面の「少ない」「棚卸し」の箱・在庫の通知（少なくなった・在庫から出した）。
   係のパソコンは何台でもよい。noIrai＝このパソコンには依頼の通知を送らない（サーバーの係 functions/notify.js が見る）
   /zairyo/zaiko/{場所}/watch/{パソコンの番号 uid} = { name（パソコンの名前）, at, noIrai } */
export const watchersOf = z => Object.entries((z && z.watch) || {}).filter(([, w]) => w && w.name);
export const isWatcher = (z, uid) => !!(uid && z && z.watch && z.watch[uid]);
/** その品物の、いちばん新しい在庫用の注文 → { sid, supName, qty } か null（「前と同じに注文」） */
export function lastStockOrder(orders, place, iid) {
  let best = null;
  for (const o of orders || []) {
    if (o.status === "cancelled") continue;
    const l = Object.values(o.lines || {}).find(x => x && x.zk === `${place}/${iid}`);
    if (l && (!best || (o.orderedAt || 0) > (best.at || 0))) best = { sid: o.supplier, supName: o.supplierName, qty: Number(l.qty), at: o.orderedAt || 0 };
  }
  return best;
}
/** 同じ品物はないけれど、同じサイズのボルトがある（品物一覧の品物・材質・サイズ・長さが同じで、つける物（セット）か単位だけがちがう）→ [番号, 品物] か null。
 *  12/4 野村さん：在庫は (B,N)、依頼が (B,N,SW,FW) や「本」のときに「同じサイズのボルトが在庫にあります（座金はべつ）」と札だけ出す（在庫から出すボタンは出さない） */
export function zkNear(z, l) {
  if (!l || !l.key || zkMatch(z, l)) return null;
  const strip = v => Object.fromEntries(Object.entries(v || {}).filter(([k, x]) => x && k !== "セット" && k !== "書いたまま"));
  const lk = valsKey(strip(l.vals));
  if (!lk) return null;
  return zkItems(z).find(([, x]) => x.key === l.key && valsKey(strip(x.vals)) === lk && Number(x.qty) > 0) || null;
}
/** 同じサイズの札の字 */
export function zkNearText(x, l, pname) {
  const set = (x.vals && x.vals["セット"]) || "", wset = (l.vals && l.vals["セット"]) || "";
  const why = l.unit !== x.unit ? `在庫は${x.unit}（ナットつき）` : /W/.test(wset) && !/W/.test(set) ? "座金はべつ" : "つける物がちがいます";
  return `同じサイズのボルト（${set || x.spec}）が${pname || "工場"}の在庫にあります（残り ${fmtQty(x.qty)}${x.unit}・${why}）`;
}
/** まだ届いていない在庫用の注文の数（その品物ぶん） */
export const onOrder = (orders, place, iid) => (orders || []).filter(o => o.status === "wait")
  .reduce((t, o) => t + Object.values(o.lines || {}).filter(l => l && l.zk === `${place}/${iid}` && !l.zkDone).reduce((u, l) => u + Number(l.qty || 0), 0), 0);

/** 先に買った分から q だけ出す（ロットの残りをへらす）→ { lots（あたらしい形）, alloc: [{lot, q, price, chuban}] }。ロットが足りない分（数を直してふえた分など）は lot "" */
function takeFifo(x, q) {
  const lots = JSON.parse(JSON.stringify(x.lots || {})), alloc = [];
  let left = q;
  for (const [lid] of lotsOf(x)) {
    if (left <= 0) break;
    const l = lots[lid], t = Math.min(left, Number(l.qty));
    alloc.push({ lot: lid, q: t, price: l.price != null ? Number(l.price) : null, chuban: l.chuban || "" });
    l.qty = Number(l.qty) - t;
    left -= t;
  }
  if (left > 0) alloc.push({ lot: "", q: left, price: nextPriceOf(x), chuban: "" });
  return { lots, alloc };
}
const nextPriceOf = x => { const all = Object.values(x.lots || {}).filter(l => l && l.price != null).sort((a, b) => (b.at || 0) - (a.at || 0)); return all.length ? Number(all[0].price) : null; };
const allocAmount = alloc => (alloc.every(a => a.price != null) ? Math.round(alloc.reduce((t, a) => t + a.q * a.price, 0)) : null);

/* ---------- 在庫から出す・もどす ---------- */
/** 在庫から出す。to = { chuban, kenmei, reqId?, lid? }、extra＝いっしょに書くもの（依頼の「済み」など）→ { logId, amount（単価まだなら null） } */
export async function stockOut({ place = ZK_PLACE, iid, q, to, me, extra = {}, z, who = "" }) {   // who＝だれの依頼か（現場の注文者・LINE の注文者。通知に出す）
  if (!online) throw new Error(OFFLINE);
  if (!(q > 0)) throw new Error("出す数を入れてください");
  const base = zkPath(place), by = String((me && me.name) || "事務所").slice(0, 60);
  let res = null, short = false;
  const tr = await runTransaction(ref(db, `${base}/items/${iid}`), x => {
    if (!x) return x;
    if (!(Number(x.qty) >= q)) { short = true; return; }
    short = false;
    const { lots, alloc } = takeFifo(x, q);
    res = { alloc, from: Number(x.qty), to: Number(x.qty) - q, item: { spec: x.spec, unit: x.unit, key: x.key || "", vals: x.vals || null } };
    return { ...x, qty: Number(x.qty) - q, lots, at: Date.now(), by };
  });
  if (short) throw new Error("在庫が足りません（ほかのパソコンで出したかもしれません）。画面を見なおしてください");
  if (!tr.committed || !res) throw new Error("在庫を出せませんでした");
  const { alloc, item } = res, amount = allocAmount(alloc);
  const logId = push(ref(db, `${base}/log`)).key, useId = push(ref(db, "zairyo/orders")).key;
  const line = q2 => ({ spec: item.spec.slice(0, 300), qty: q2, unit: item.unit, ...(item.key ? { key: item.key } : {}), ...(item.vals && Object.keys(item.vals).length ? { vals: item.vals } : {}) });
  const ord = (chuban, kenmei, q2, nouhin, side) => ({
    kind: "zaiko", supplier: zkSup(place), supplierName: zkSupName(place), to: "", chuban, kenmei: String(kenmei || "").slice(0, 100) || "（工場の在庫）",
    status: "billed", lines: { l01: line(q2) }, orderedAt: serverTimestamp(), orderedBy: by, billedAt: serverTimestamp(), billedBy: by,
    zaiko: { place, iid, log: logId, side }, ...(nouhin != null ? { nouhin } : {}),
  });
  const upd = { ...(typeof extra === "function" ? extra(logId) : extra) };   // extra(出した記録の番号) でもよい（依頼の品物に記録の番号を入れる）
  upd[`zairyo/orders/${useId}`] = ord(to.chuban, to.kenmei, q, amount, "use");
  // 買ったときの在庫用の注番から、同じ金額をひく（注番ごと）
  const stockIds = {}, byCh = {};
  alloc.filter(a => a.chuban).forEach(a => { const g = byCh[a.chuban] || (byCh[a.chuban] = { q: 0, part: [] }); g.q += a.q; g.part.push(a); });
  for (const [ch, g] of Object.entries(byCh)) {
    const id = push(ref(db, "zairyo/orders")).key, amt = allocAmount(g.part);
    stockIds[ch] = id;
    upd[`zairyo/orders/${id}`] = ord(ch, `在庫から出した分（${to.chuban}）`, g.q, amt == null ? null : -amt, "stock");
  }
  upd[`${base}/log/${logId}`] = {
    at: serverTimestamp(), by, role: "office", kind: "out", iid, spec: item.spec.slice(0, 300), unit: item.unit, from: res.from, to: res.to,
    chuban: to.chuban, kenmei: String(to.kenmei || "").slice(0, 100), ...(to.reqId ? { reqId: to.reqId, lid: to.lid } : {}),
    ...(who ? { who: String(who).slice(0, 40) } : {}), ...(auth.currentUser ? { byUid: auth.currentUser.uid } : {}), ...(amount != null ? { amount } : {}),
    alloc: Object.fromEntries(alloc.map((a, i) => [a.lot || `_${i}`, { q: a.q, ...(a.price != null ? { price: a.price } : {}), ...(a.chuban ? { chuban: a.chuban } : {}) }])),
    orders: { use: useId, ...(Object.keys(stockIds).length ? { stock: stockIds } : {}) },
  };
  try {
    await update(ref(db), upd);
  } catch (ex) {   // 書けなかったら、へらした数をもどす
    await runTransaction(ref(db, `${base}/items/${iid}`), x => {
      if (!x) return x;
      const lots = JSON.parse(JSON.stringify(x.lots || {}));
      alloc.forEach(a => { if (a.lot && lots[a.lot]) lots[a.lot].qty = Number(lots[a.lot].qty) + a.q; });
      return { ...x, qty: Number(x.qty) + q, lots };
    }).catch(() => { });
    throw ex;
  }
  return { logId, amount };
}

/** 在庫から出したのをもどす（数を、出したロットにもどす。材料費の注文は「取り消した」にする）。extra＝いっしょに書くもの（依頼の在庫の印を消すなど） */
export async function stockBack({ place = ZK_PLACE, logId, z, me, extra = {} }) {
  if (!online) throw new Error(OFFLINE);
  const base = zkPath(place), x0 = ((z && z.log) || {})[logId], by = String((me && me.name) || "事務所").slice(0, 60);
  if (!x0 || x0.kind !== "out") throw new Error("出した記録が見つかりません");
  if (x0.back) throw new Error("もう、もどしてあります");
  const q = Object.values(x0.alloc || {}).reduce((t, a) => t + Number(a.q || 0), 0);
  let from = 0, toQ = 0;
  const tr = await runTransaction(ref(db, `${base}/items/${x0.iid}`), x => {
    if (!x) return x;
    const lots = JSON.parse(JSON.stringify(x.lots || {}));
    for (const [lid, a] of Object.entries(x0.alloc || {})) if (lots[lid]) lots[lid].qty = Number(lots[lid].qty) + Number(a.q);
    from = Number(x.qty); toQ = from + q;
    return { ...x, qty: toQ, lots, at: Date.now(), by };
  });
  if (!tr.committed) throw new Error("在庫にもどせませんでした（在庫の品物が見つかりません）");
  const bid = push(ref(db, `${base}/log`)).key, upd = { ...extra };
  const ids = [x0.orders && x0.orders.use, ...Object.values((x0.orders && x0.orders.stock) || {})].filter(Boolean);
  ids.forEach(id => Object.assign(upd, { [`zairyo/orders/${id}/status`]: "cancelled", [`zairyo/orders/${id}/cancelledAt`]: serverTimestamp(), [`zairyo/orders/${id}/cancelledBy`]: by }));
  upd[`${base}/log/${logId}/back`] = bid;
  upd[`${base}/log/${bid}`] = { at: serverTimestamp(), by, role: "office", kind: "back", iid: x0.iid, spec: x0.spec, unit: x0.unit, from, to: toQ, chuban: x0.chuban || "", kenmei: x0.kenmei || "", back: logId };
  await update(ref(db), upd);
}

/* ---------- 在庫用の注文が届いたら、ふやす（事務所のパソコンが見張る） ---------- */
const sizeNums = t => (String(t || "").normalize("NFKC").replace(/SUS[-\s]?3\d\dL?|SS\s?400|SNB\s?7|S\s?45\s?C/gi, " ").match(/\d+(?:\.\d+)?/g) || []).map(Number);
/** 注文の品物の行の、納品書の単価（納品書の行と寸法の数・数で合わせる）→ { price, slipNo, date } か null */
export function slipPriceOf(o, lid) {
  const l = (o.lines || {})[lid];
  if (!l) return null;
  const many = Object.keys(o.lines || {}).length > 1;
  let best = null, bs = -1;
  for (const s of Object.values(o.slips || {})) {
    for (const r of Object.values(s.rows || {})) {
      if (!r || r.price == null) continue;
      const pool = sizeNums(l.spec); let hit = 0;
      sizeNums(r.spec).forEach(n => { const k = pool.indexOf(n); if (k >= 0) { hit++; pool.splice(k, 1); } });
      const sc = hit * 2 + (Number(r.qty) === Number(l.qty) ? 1 : 0);
      if (sc > bs) { bs = sc; best = { price: Number(r.price), slipNo: s.no || "", date: s.date || "" }; }
    }
  }
  return best && (!many || bs > 0) ? best : null;
}
let watching = false;
/** 届いた在庫用の注文を在庫にふやす・単価がまだのロットに単価を入れる・金額まだの「出した分」に金額を入れる */
export async function zkWatch(orders, all, me) {
  if (watching || !online || !orders || !all) return;
  watching = true;
  try {
    const by = "自動（届いた）";
    for (const o of orders) {
      if (o.status !== "arrived" && o.status !== "billed") continue;
      for (const [lid, l] of Object.entries(o.lines || {})) {
        if (!l || !l.zk || l.zkDone) continue;
        const [place, iid] = String(l.zk).split("/");
        if (!all[place] || !((all[place].items || {})[iid])) continue;
        // 先に「ふやした」の印を立てる（もう立っていたら、ほかのパソコンがふやした）
        const claim = await runTransaction(ref(db, `zairyo/orders/${o.id}/lines/${lid}/zkDone`), v => (v ? undefined : true));
        if (!claim.committed) continue;
        const sp = slipPriceOf(o, lid), lotId = push(ref(db, `${zkPath(place)}/items/${iid}/lots`)).key, q = Number(l.qty);
        let from = 0, toQ = 0, spec = l.spec, unit = l.unit;
        await runTransaction(ref(db, `${zkPath(place)}/items/${iid}`), x => {
          if (!x) return x;
          from = Number(x.qty) || 0; toQ = from + q; spec = x.spec; unit = x.unit;
          const lots = { ...(x.lots || {}) };
          lots[lotId] = { qty: q, qty0: q, ...(sp ? { price: sp.price, slipNo: sp.slipNo } : {}), chuban: o.chuban || "", date: (sp && sp.date) || ymdOf(new Date(o.arrivedAt || Date.now())), orderId: o.id, line: lid, how: "order", at: Date.now(), by };
          return { ...x, qty: toQ, lots, at: Date.now(), by };
        });
        const gid = push(ref(db, `${zkPath(place)}/log`)).key;
        await update(ref(db, `${zkPath(place)}/log/${gid}`), { at: serverTimestamp(), by, role: "auto", kind: "in", iid, spec, unit, from, to: toQ, chuban: o.chuban || "", orderId: o.id, ...(sp ? { amount: Math.round(sp.price * q) } : {}) });
      }
    }
    // 単価がまだのロット：その注文に納品書が入っていたら、単価を入れる。その分を出した記録の金額も入れる
    for (const [place, z] of Object.entries(all)) {
      for (const [iid, x] of zkItems(z)) {
        for (const [lotId, lot] of Object.entries(x.lots || {})) {
          if (!lot || lot.price != null || !lot.orderId) continue;
          const o = orders.find(y => y.id === lot.orderId), sp = o && slipPriceOf(o, lot.line);
          if (!sp) continue;
          const upd = { [`${zkPath(place)}/items/${iid}/lots/${lotId}/price`]: sp.price, [`${zkPath(place)}/items/${iid}/lots/${lotId}/slipNo`]: sp.slipNo };
          const prices = { [lotId]: sp.price };
          for (const [gid, g] of Object.entries(z.log || {})) {
            if (!g || g.kind !== "out" || g.back || g.amount != null || !(g.alloc || {})[lotId]) continue;
            const parts = Object.entries(g.alloc).map(([k, a]) => ({ q: Number(a.q), price: a.price != null ? Number(a.price) : prices[k] ?? ((x.lots || {})[k] || {}).price ?? null, chuban: a.chuban || "" }));
            upd[`${zkPath(place)}/log/${gid}/alloc/${lotId}/price`] = sp.price;
            const amt = allocAmount(parts);
            if (amt == null) continue;
            upd[`${zkPath(place)}/log/${gid}/amount`] = amt;
            if (g.orders && g.orders.use) upd[`zairyo/orders/${g.orders.use}/nouhin`] = amt;
            for (const [ch, id] of Object.entries((g.orders && g.orders.stock) || {})) {
              const a2 = allocAmount(parts.filter(p => p.chuban === ch));
              if (a2 != null) upd[`zairyo/orders/${id}/nouhin`] = -a2;
            }
          }
          await update(ref(db), upd);
        }
      }
    }
  } finally { watching = false; }
}

/* ---------- 台帳の画面 ---------- */
const KIND = { in: "入った", out: "出した", back: "出したのをもどした", fix: "数を直した", tana: "棚卸し", add: "手で足した", min: "知らせる数" };
/** 台帳を開く。opts = { place, me, catalog, sups（在庫用に注文する材料屋）, places, getOrders(), getZ(), onOrder(注文の番号)（注文の画面を開く） } */
export function openZaiko(opts, ui = {}) {
  const place = opts.place || ZK_PLACE;
  const st = { ui: { mode: "", iid: "", cat: "", line: null, manual: false, ...ui } };
  let off = () => { };
  openSheet('<div class="pw" id="zkWrap"><p class="muted">読んでいます…</p></div>', p => {
    const w = p.querySelector("#zkWrap");
    const draw = (force = false) => {
      if (!force && w.dataset.dirty) return;   // 数を書いている途中は、データが変わってもかきなおさない
      delete w.dataset.dirty;
      w.innerHTML = ledgerHTML(opts, place, st);
    };
    off = onValue(ref(db, zkPath(place)), s => { st.z = s.val() || {}; draw(); }, ex => { w.innerHTML = `<p class="err">在庫を読めませんでした（${esc(ex.message || ex)}）</p>`; });
    w.addEventListener("input", e => { if (e.target.closest("input, textarea, select")) w.dataset.dirty = "1"; });
    w.addEventListener("click", e => onClick(e, w, opts, place, st, draw).catch(ex => {
      const er = w.querySelector(".zk-err");
      if (er) er.textContent = `うまくいきませんでした（${ex.message || ex}）`; else toast(`うまくいきませんでした（${ex.message || ex}）`);
    }));
  }, { side: true, onClose: () => off() });
}

function logLi(x, gid, ask) {
  const d = Number(x.to) - Number(x.from), u = esc(x.unit || "");
  const amt = x.kind === "fix" || x.kind === "tana" || x.kind === "min" ? `${fmtQty(x.from)}→${fmtQty(x.to)}${u}` : `${d >= 0 ? "＋" : "−"}${fmtQty(Math.abs(d))}${u}`;
  const money = x.kind === "out" ? (x.amount != null ? `・${yen(x.amount)}円` : "・金額まだ（単価が入ったら入ります）") : x.kind === "in" && x.amount != null ? `・${yen(x.amount)}円` : "";
  return `<li><span class="d">${md(x.at)}</span>
    <span>${KIND[x.kind] || x.kind}：${esc(x.spec)}${x.chuban ? `（${esc(x.chuban)}${x.kenmei ? " " + esc(x.kenmei) : ""}）` : ""}${x.back ? " <small>もどしました</small>" : ""}${money}
      ${x.reason ? `<br><span class="why">理由：${esc(x.reason)}</span>` : ""}<br><span class="who">${esc(x.role === "auto" ? "自動（届いた）" : `事務所（${x.by || ""}）`)}・${hm(x.at)}</span></span>
    <span class="n">${amt}${x.kind === "out" && !x.back && gid && !ask ? `<br><button type="button" class="linkbtn muted" data-zk="backask" data-log="${esc(gid)}">もどす</button>` : ""}</span>
    ${ask ? `<div class="zk-backask"><span>在庫にもどして、材料費の記録も取り消しますか？</span><button type="button" class="btn" data-zk="back" data-log="${esc(gid)}">もどす</button><button type="button" class="linkbtn muted" data-zk="cancel">やめる</button><p class="err zk-err" role="alert"></p></div>` : ""}</li>`;
}
function itemHTML(opts, place, st, iid, x) {
  const ui = st.ui, sel = ui.iid === iid, orders = opts.getOrders ? opts.getOrders() : [];
  const price = nextPrice(x), ord = onOrder(orders, place, iid), low = isLow(x);
  const lots = lotsOf(x);
  const priceTxt = lots.length > 1 && lots.some(([, l]) => Number(l.price) !== Number(lots[0][1].price))
    ? lots.map(([, l]) => `${l.price != null ? yen(l.price) + "円" : "単価まだ"}×${fmtQty(l.qty)}`).join("・") + "（先に買った分から）"
    : price != null ? `${yen(price)}円` : lots.length ? "単価まだ（納品書が入ったら入ります）" : "—";
  let edit = "";
  if (sel && ui.mode === "fix") edit = `<div class="zk-edit"><label>数えた数 <input id="zkVal" class="inp zk-q" inputmode="decimal" value="${esc(fmtQty(x.qty))}" data-from="${esc(String(x.qty))}"> ${esc(x.unit)}</label>
      <label class="field"><span class="lab">理由（残ります）</span><input id="zkWhy" class="inp" maxlength="100" placeholder="例 数を合わせた・こわれていた"></label>
      <p class="err zk-err" role="alert"></p><div class="row"><button type="button" class="btn primary" data-zk="fixyes">この数にする</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
  else if (sel && ui.mode === "min") edit = `<div class="zk-edit"><label>残りがこの数より少なくなったら知らせる <input id="zkMin" class="inp zk-q" inputmode="decimal" value="${esc(x.min != null ? fmtQty(x.min) : "")}"> ${esc(x.unit)}</label>
      <p class="hint">空にすると、知らせません。</p><p class="err zk-err" role="alert"></p><div class="row"><button type="button" class="btn primary" data-zk="minyes">この数にする</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
  else if (sel && ui.mode === "add") edit = `<div class="zk-edit"><p class="hint">アプリを通さずに買った分・ほかから持ってきた分を足します（在庫用の注文で買った分は、届いたら自動で足されます）。</p>
      <div class="two"><label>足す数 <input id="zkQty" class="inp zk-q" inputmode="decimal"> ${esc(x.unit)}</label><label>単価（1${esc(x.unit)}。分からなければ空） <input id="zkPrice" class="inp zk-q" inputmode="decimal"> 円</label></div>
      <label class="field"><span class="lab">理由（残ります）</span><input id="zkWhy" class="inp" maxlength="100" placeholder="例 前の工事の残り"></label>
      <p class="err zk-err" role="alert"></p><div class="row"><button type="button" class="btn primary" data-zk="addyes">在庫に足す</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
  else if (sel && ui.mode === "out") edit = `<div class="zk-edit"><p class="hint">工場で直接わたしたときや、LINE・電話で来た分を在庫から出すときに使います（現場の依頼は「依頼から注文する」の画面で出します）。</p>
      <div class="two"><label>出す数 <input id="zkQty" class="inp zk-q" inputmode="decimal"> ${esc(x.unit)}</label><label>注番 <input id="zkCh" class="inp" maxlength="10" placeholder="例 OS26320" autocomplete="off"></label></div>
      <label class="field"><span class="lab">件名（なくてもよい）</span><input id="zkKen" class="inp" maxlength="100" autocomplete="off"></label>
      <p class="hint">材料費は「単価×数」で、この注番に入ります（在庫用の注番からは同じ金額をひきます）。</p>
      <p class="err zk-err" role="alert"></p><div class="row"><button type="button" class="btn primary" data-zk="outyes">在庫から出す</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
  return `<li class="${low ? "zk-low" : ""}">
    <div class="az-top"><span class="az-name">${esc(x.spec)}</span><span class="az-num">${esc(fmtQty(x.qty))}<small>${esc(x.unit)}</small></span></div>
    <div class="zk-meta"><span>単価 ${priceTxt}</span><span>知らせる数 ${x.min != null ? esc(fmtQty(x.min)) + esc(x.unit) : "なし"}</span>${ord ? `<span>注文中 ${esc(fmtQty(ord))}${esc(x.unit)}</span>` : ""}</div>
    ${low ? `<p class="zk-lowmsg">残りが知らせる数（${esc(fmtQty(x.min))}${esc(x.unit)}）より少なくなりました${ord ? "（注文中の分があります）" : "。在庫用に注文してください"}</p>` : ""}
    ${low && !ord ? (p => p ? `<div class="row"><button type="button" class="btn primary" data-zk="again" data-iid="${esc(iid)}">前と同じに注文（${esc(p.supName)}・${esc(fmtQty(p.qty))}${esc(x.unit)}）</button></div>` : "")(lastStockOrder(orders, place, iid)) : ""}
    ${edit || `<div class="row"><button type="button" class="btn" data-zk="fix" data-iid="${esc(iid)}">数を直す</button><button type="button" class="btn" data-zk="out" data-iid="${esc(iid)}">手で出す</button>
      <button type="button" class="linkbtn" data-zk="add" data-iid="${esc(iid)}">手で足す</button><button type="button" class="linkbtn" data-zk="min" data-iid="${esc(iid)}">知らせる数を変える</button></div>`}</li>`;
}
function ledgerHTML(opts, place, st) {
  const z = st.z || {}, ui = st.ui, ch = stockChuban(z);
  const items = zkItems(z).sort(([, a], [, b]) => (isLow(b) ? 1 : 0) - (isLow(a) ? 1 : 0));   // 少ない品物を上に（12/4）
  const uid = auth.currentUser ? auth.currentUser.uid : "", ws = watchersOf(z), mine = isWatcher(z, uid);
  const logs = Object.entries(z.log || {}).filter(([, x]) => x).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, 80);
  const lows = items.filter(([, x]) => isLow(x)), due = tanaDue(z);
  const value = items.reduce((t, [, x]) => t + lotsOf(x).reduce((u, [, l]) => u + (l.price != null ? Number(l.price) * Number(l.qty) : 0), 0), 0);
  let body;
  if (ui.mode === "tana") body = tanaHTML(z, items);
  else if (ui.mode === "order") body = orderHTML(opts, place, z, items, ui.pre || null);
  else if (ui.mode === "item") body = addItemHTML(opts, st);
  else body = `${items.length ? `<ul class="azl zkl">${items.map(([iid, x]) => itemHTML(opts, place, st, iid, x)).join("")}</ul>` : '<p class="empty">まだ在庫の品物はありません。「＋ 品物を足す」で入れてください。</p>'}
    <div class="row"><button type="button" class="btn primary" data-zk="order">＋ 在庫用に注文する</button><button type="button" class="btn" data-zk="tana">棚卸し（数を数えて直す）</button><button type="button" class="btn" data-zk="item">＋ 品物を足す</button></div>
    <p class="hint">在庫用の注文は、在庫用の注番 <b>${esc(ch)}</b>（${esc(stockName(z))}）で入れます。届いたら、自動で在庫がふえます。在庫から出した分は、使った工事の注番に「単価×数」で入り、${esc(ch)} からは同じ金額をひきます（${esc(ch)} には、まだ使っていない在庫の金額が残ります）。</p>`;
  return `
    <div class="panel-head"><div><span class="eyebrow">在庫用の注番 ${esc(ch)}</span><h2 id="panelTitle" class="mt6">工場の在庫（${esc(PLACE_NAME[place] || place)}）</h2></div>
      <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
    ${lows.length || due ? `<div class="zk-alert">${lows.length ? `<p>残りが少ない品物が ${lows.length}つ あります。</p>` : ""}${due ? `<p>今月の棚卸しがまだです${z.tanaAt ? `（さいごは ${md(z.tanaAt)}）` : ""}。</p>` : ""}</div>` : ""}
    <div class="zk-watch">
      <p><b>在庫の係：</b>${ws.length ? ws.map(([u, w]) => `${esc(w.name)}のパソコン${u === uid ? "（このパソコン）" : ""}`).join("、") : "まだいません"}</p>
      <p class="hint">在庫の係のパソコンだけに、最初の画面の「工場の在庫が少ない」「今月の棚卸しがまだ」の箱と、在庫の通知（少なくなった・在庫から出した）が出ます。</p>
      ${mine ? `<label class="zk-noirai"><input type="checkbox" data-zk="noirai"${z.watch[uid].noIrai ? " checked" : ""}> このパソコンには依頼の通知を送らない（在庫の通知だけ届く）</label>
        <p class="hint">通知を受けるには、このパソコンの ⚙ 設定 →「通知」もオンにしてください。</p>
        <div class="row"><button type="button" class="linkbtn muted" data-zk="unwatch">このパソコンを在庫の係からはずす</button></div>`
        : `<div class="row"><button type="button" class="btn" data-zk="watch">このパソコンを在庫の係にする</button></div>`}
    </div>
    <div class="az-cols">
      <div class="stack">${body}<p class="zk-value hint">いまの在庫の金額（単価が分かっている分）：${yen(value)}円</p></div>
      <div class="block"><h3>出し入れの記録</h3>${logs.length ? `<ul class="alog">${logs.map(([gid, x]) => logLi(x, gid, ui.mode === "backask" && ui.iid === gid)).join("")}</ul>` : '<p class="hint">まだありません。</p>'}</div>
    </div>`;
}
function tanaHTML(z, items) {
  const d = new Date();
  return `<div class="block zk-tana"><h3>棚卸し（${d.getMonth() + 1}月）</h3>
    <p class="hint">工場で数えた数を入れてください。空のままの品物は、アプリの数のままにします。へった分（なくした・こわれた）は、どの工事の材料費にも入れません。</p>
    <ul class="zk-tl">${items.map(([iid, x]) => `<li><span class="az-name">${esc(x.spec)}</span><span>アプリ ${esc(fmtQty(x.qty))}${esc(x.unit)}</span>
      <label>数えた数 <input class="inp zk-q" inputmode="decimal" data-tana="${esc(iid)}" aria-label="${esc(x.spec)} の数えた数"> ${esc(x.unit)}</label></li>`).join("")}</ul>
    <label class="field"><span class="lab">理由（残ります）</span><input id="zkWhy" class="inp" maxlength="100" value="${d.getMonth() + 1}月の棚卸し"></label>
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="tanayes">棚卸しをおえる（ちがう所を直す）</button><button type="button" class="btn" data-zk="print">数える一覧を印刷</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
}
function orderHTML(opts, place, z, items, pre = null) {   // pre＝{ sid, qty: {品物: 数} }（前と同じに注文。12/4）
  const sups = Object.entries(opts.sups || {}).filter(([, s]) => s && !s.hidden && s.name).sort(([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999));
  return `<div class="block zk-order"><h3>在庫用に注文する</h3>
    <p class="hint">注番は在庫用の ${esc(stockChuban(z))}、届け先は ${esc(PLACE_NAME[place] || place)} です。入れたら注文の画面が開くので、ふつうの注文と同じように材料屋に送ってください。</p>
    ${pre ? `<p class="zk-pre">前と同じ注文先・数を入れました。たしかめてから「注文を入れる」を押してください。</p>` : ""}
    <ul class="zk-tl">${items.map(([iid, x]) => { const want = pre ? Number((pre.qty || {})[iid]) || 0 : isLow(x) ? Math.max(0, Math.ceil((Number(x.min) * 3 - Number(x.qty)) / 10) * 10) : 0;
      return `<li class="${isLow(x) ? "zk-low" : ""}"><span class="az-name">${esc(x.spec)}</span><span>残り ${esc(fmtQty(x.qty))}${esc(x.unit)}</span>
        <label>注文する数 <input class="inp zk-q" inputmode="decimal" data-zkord="${esc(iid)}" value="${want ? esc(String(want)) : ""}"> ${esc(x.unit)}</label></li>`; }).join("")}</ul>
    <label class="field"><span class="lab">材料屋</span><select id="zkSup" class="inp"><option value="">えらんでください</option>${sups.map(([id, s]) => `<option value="${esc(id)}"${pre && pre.sid === id ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="orderyes">注文を入れる</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
}
function addItemHTML(opts, st) {
  const ui = st.ui, c = opts.catalog;
  if (!ui.line && !ui.manual) {
    const cats = c ? c.cats.filter(x => x.items.length) : [];
    const cat = cats.find(x => x.id === ui.cat) || cats.find(x => x.id === "bolt") || cats[0];
    return `<div class="block az-add"><h3>在庫の品物を足す：品物をえらぶ</h3>
      ${!c ? '<p class="muted">品物の一覧を読んでいます…</p>'
        : `<div class="pick az-cats">${cats.map(x => `<button type="button" data-zk="cat" data-cat="${esc(x.id)}" aria-pressed="${cat && x.id === cat.id}">${esc(x.name)}</button>`).join("")}</div>
          <div class="az-items">${cat ? cat.items.filter(it => !it.hidden && !it.free && !it.calc).map(it => `<button type="button" class="btn" data-zk="pickitem" data-key="${esc(`${cat.id}:${it.id}`)}">${esc(it.name)}</button>`).join("") : ""}</div>`}
      <p class="hint">現場と同じ画面でえらぶと、現場の依頼の品物と合いやすくなります（「工場に在庫あり」が出ます）。</p>
      <div class="row"><button type="button" class="linkbtn" data-zk="manual">一覧にない品物（手で書く）</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
  }
  const units = c && c.units.length ? c.units : ["組", "本", "個", "枚"], u0 = (ui.line && ui.line.unit) || "組";
  return `<div class="block az-add"><h3>在庫の品物を足す</h3>
    ${ui.line ? `<p><b>${esc(lineSpec(ui.line))}</b>　<button type="button" class="linkbtn" data-zk="rechoose">えらびなおす</button></p>`
      : `<label class="field"><span class="lab">品名・寸法</span><textarea id="zkSpec" class="inp ta" rows="2" maxlength="300"></textarea></label>`}
    <div class="two"><label>単位 <select id="zkUnit" class="unit-sel">${[...new Set([u0, ...units])].map(u => `<option${u === u0 ? " selected" : ""}>${esc(u)}</option>`).join("")}</select></label>
      <label>知らせる数（あれば） <input id="zkMin" class="inp zk-q" inputmode="decimal"></label></div>
    <p class="hint">はじめは 0 です。「在庫用に注文する」で買うか、「手で足す」で入れてください。</p>
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="itemyes">在庫の品物にする</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
}

/** 数を直す・棚卸し：へらすときは先に買った分から（材料費には入れない）。ふやすときは、さいごの単価のロットを足す */
async function setCount(place, iid, to, kind, reason, by) {
  let from = 0, spec = "", unit = "";
  const tr = await runTransaction(ref(db, `${zkPath(place)}/items/${iid}`), x => {
    if (!x) return x;
    from = Number(x.qty); spec = x.spec; unit = x.unit;
    if (to === from) return;
    let lots;
    if (to < from) lots = takeFifo(x, from - to).lots;
    else {
      lots = { ...(x.lots || {}) };
      const p = nextPriceOf(x);
      lots[push(ref(db, `${zkPath(place)}/items/${iid}/lots`)).key] = { qty: to - from, qty0: to - from, ...(p != null ? { price: p } : {}), chuban: "", date: ymdOf(new Date()), how: kind, at: Date.now(), by };
    }
    return { ...x, qty: to, lots, at: Date.now(), by };
  });
  if (!tr.committed || to === from) return false;
  const gid = push(ref(db, `${zkPath(place)}/log`)).key;
  await update(ref(db, `${zkPath(place)}/log/${gid}`), { at: serverTimestamp(), by, role: "office", kind, iid, spec, unit, from, to, ...(reason ? { reason: reason.slice(0, 100) } : {}) });
  return true;
}

async function onClick(e, w, opts, place, st, draw) {
  const t = e.target.closest("[data-zk]");
  if (!t || t.disabled) return;
  const a = t.dataset.zk, ui = st.ui, z = st.z || {}, base = zkPath(place), by = String((opts.me && opts.me.name) || "事務所").slice(0, 60);
  const err = msg => { const er = w.querySelector(".zk-err"); if (er) er.textContent = msg; };
  const val = sel => num((w.querySelector(sel) || {}).value);
  const busy = async (label, fn) => {
    if (!online) throw new Error(OFFLINE);
    const old = t.textContent; t.disabled = true; t.textContent = label;
    try { await fn(); } catch (ex) { t.disabled = false; t.textContent = old; throw ex; }
  };
  if (["fix", "min", "add", "out"].includes(a)) { Object.assign(ui, { mode: a, iid: t.dataset.iid }); draw(true); const f = w.querySelector(".zk-edit input"); if (f) f.focus(); return; }
  if (a === "cancel") { Object.assign(ui, { mode: "", iid: "", line: null, manual: false, pre: null }); draw(true); return; }
  if (a === "tana" || a === "order" || a === "item") { Object.assign(ui, { mode: a, iid: "", line: null, manual: false, pre: null }); draw(true); return; }
  if (a === "again") {   // 前と同じに注文（12/4）：前の注文先と数を入れた「在庫用に注文する」を開く（たしかめてから入れる）
    const p = lastStockOrder(opts.getOrders ? opts.getOrders() : [], place, t.dataset.iid);
    Object.assign(ui, { mode: "order", iid: "", pre: p ? { sid: p.sid, qty: { [t.dataset.iid]: p.qty } } : null });
    draw(true); return;
  }
  if (a === "watch" || a === "unwatch" || a === "noirai") {   // 在庫の係（12/4）
    const uid = auth.currentUser ? auth.currentUser.uid : "";
    if (!uid) return toast("このパソコンの登録が読めません");
    if (!online) throw new Error(OFFLINE);
    if (a === "watch") await update(ref(db, `${base}/watch/${uid}`), { name: by, at: serverTimestamp(), noIrai: true });
    else if (a === "unwatch") await update(ref(db, base), { [`watch/${uid}`]: null });
    else await update(ref(db, `${base}/watch/${uid}`), { noIrai: !!t.checked });
    toast(a === "watch" ? "このパソコンを在庫の係にしました（依頼の通知は送りません）" : a === "unwatch" ? "このパソコンを在庫の係からはずしました" : t.checked ? "このパソコンには依頼の通知を送りません" : "このパソコンにも依頼の通知を送ります");
    draw(true); return;
  }
  const x = (z.items || {})[ui.iid];
  if (a === "fixyes") {
    const to = val("#zkVal");
    if (to == null || to < 0 || to >= 100000) return err("数を入れてください（0 より小さい数はだめです）");
    if (to === Number(x.qty)) return err("数が同じです（直すときは数を変えてください）");
    const why = (w.querySelector("#zkWhy").value || "").trim();
    return busy("しまっています…", async () => { await setCount(place, ui.iid, to, "fix", why, by); toast(`${x.spec}：${fmtQty(x.qty)}${x.unit} → ${fmtQty(to)}${x.unit} にしました`); Object.assign(ui, { mode: "", iid: "" }); draw(true); });
  }
  if (a === "minyes") {
    const raw = (w.querySelector("#zkMin").value || "").trim(), m = raw ? num(raw) : null;
    if (raw && (m == null || m < 0 || m >= 100000)) return err("数を入れてください");
    const gid = push(ref(db, `${base}/log`)).key;
    return busy("しまっています…", async () => {
      await update(ref(db, base), { [`items/${ui.iid}/min`]: m, [`log/${gid}`]: { at: serverTimestamp(), by, role: "office", kind: "min", iid: ui.iid, spec: x.spec, unit: x.unit, from: x.min != null ? Number(x.min) : 0, to: m != null ? m : 0 } });
      toast(m != null ? `${x.spec}：残り ${fmtQty(m)}${x.unit} より少なくなったら知らせます` : `${x.spec}：知らせないようにしました`); Object.assign(ui, { mode: "", iid: "" }); draw(true);
    });
  }
  if (a === "addyes") {
    const q = val("#zkQty"), pr = (w.querySelector("#zkPrice").value || "").trim(), price = pr ? num(pr) : null, why = (w.querySelector("#zkWhy").value || "").trim();
    if (!(q > 0 && q < 100000)) return err("足す数を入れてください");
    if (pr && !(price >= 0)) return err("単価は数字で入れてください（分からなければ空）");
    return busy("しまっています…", async () => {
      const lotId = push(ref(db, `${base}/items/${ui.iid}/lots`)).key, gid = push(ref(db, `${base}/log`)).key, from = Number(x.qty);
      await update(ref(db, base), {
        [`items/${ui.iid}/qty`]: from + q, [`items/${ui.iid}/at`]: serverTimestamp(), [`items/${ui.iid}/by`]: by,
        [`items/${ui.iid}/lots/${lotId}`]: { qty: q, qty0: q, ...(price != null ? { price } : {}), chuban: "", date: ymdOf(new Date()), how: "hand", at: Date.now(), by },
        [`log/${gid}`]: { at: serverTimestamp(), by, role: "office", kind: "add", iid: ui.iid, spec: x.spec, unit: x.unit, from, to: from + q, ...(why ? { reason: why.slice(0, 100) } : {}), ...(price != null ? { amount: Math.round(price * q) } : {}) },
      });
      toast(`在庫に足しました（${x.spec} ＋${fmtQty(q)}${x.unit}）`); Object.assign(ui, { mode: "", iid: "" }); draw(true);
    });
  }
  if (a === "outyes") {
    const q = val("#zkQty"), ch = String(w.querySelector("#zkCh").value || "").normalize("NFKC").toUpperCase().replace(/[\s-]/g, ""), ken = (w.querySelector("#zkKen").value || "").trim();
    if (!(q > 0)) return err("出す数を入れてください");
    if (q > Number(x.qty)) return err(`在庫の残り（${fmtQty(x.qty)}${x.unit}）より多いです`);
    if (!/^[A-Z]{2}\d{5}$/.test(ch)) return err("注番を入れてください（例 OS26320）");
    return busy("出しています…", async () => {
      const r = await stockOut({ place, iid: ui.iid, q, to: { chuban: ch, kenmei: ken }, me: opts.me, z });
      toast(`在庫から出しました（${x.spec} ${fmtQty(q)}${x.unit}・${ch}${r.amount != null ? `・${yen(r.amount)}円` : "・金額まだ"}）`); Object.assign(ui, { mode: "", iid: "" }); draw(true);
    });
  }
  if (a === "tanayes") {
    const why = (w.querySelector("#zkWhy").value || "").trim() || "棚卸し";
    const changes = [];
    for (const inp of w.querySelectorAll("[data-tana]")) {
      const raw = inp.value.trim(); if (!raw) continue;
      const n = num(raw), it = (z.items || {})[inp.dataset.tana];
      if (n == null || n < 0 || n >= 100000) return err(`${it ? it.spec : ""}：数を入れてください`);
      if (it && n !== Number(it.qty)) changes.push([inp.dataset.tana, n]);
    }
    return busy("しまっています…", async () => {
      for (const [iid, n] of changes) await setCount(place, iid, n, "tana", why, by);
      await update(ref(db, base), { tanaAt: serverTimestamp() });
      toast(changes.length ? `棚卸しをおえました（${changes.length}つ直しました）` : "棚卸しをおえました（数はアプリのとおりでした）"); Object.assign(ui, { mode: "", iid: "" }); draw(true);
    });
  }
  if (a === "print") {
    const items = zkItems(z), d = new Date();
    const html = `<!doctype html><meta charset="utf-8"><title>棚卸し ${d.getMonth() + 1}月</title><style>body{font-family:sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:10px;font-size:15px}th{background:#eee}</style>
      <h2>工場の在庫（${esc(PLACE_NAME[place] || place)}）棚卸し　${d.getMonth() + 1}月　数えた人：＿＿＿＿</h2>
      <table><tr><th>品物</th><th>アプリの数</th><th>数えた数</th></tr>${items.map(([, x]) => `<tr><td>${esc(x.spec)}</td><td>${esc(fmtQty(x.qty))}${esc(x.unit)}</td><td></td></tr>`).join("")}</table><script>print()<\/script>`;
    const win = window.open("", "_blank"); if (win) { win.document.write(html); win.document.close(); }
    return;
  }
  if (a === "orderyes") {
    const sid = w.querySelector("#zkSup").value, sup = (opts.sups || {})[sid];
    const picks = [...w.querySelectorAll("[data-zkord]")].map(i => [i.dataset.zkord, num(i.value)]).filter(([, n]) => n > 0);
    if (!picks.length) return err("注文する数を入れてください");
    if (picks.some(([, n]) => !(n < 100000))) return err("数が大きすぎます");
    if (!sup) return err("材料屋をえらんでください");
    const pl = (opts.places || {})[place] || {};
    const lines = {};
    picks.forEach(([iid, n], i) => { const it = z.items[iid]; lines["l" + pad(i + 1)] = { spec: it.spec, qty: n, unit: it.unit, ...(it.key ? { key: it.key } : {}), ...(it.vals ? { vals: it.vals } : {}), zk: `${place}/${iid}` }; });
    const order = {
      supplier: sid, supplierName: sup.name, to: sup.to || "御中", chuban: stockChuban(z), kenmei: stockName(z), tantou: "", chumonsha: by,
      kibou: "最短", basho: pl.name || PLACE_NAME[place] || "", bashoText: pl.text || "", contacted: false, memo: "", status: "wait", lines,
      orderedAt: serverTimestamp(), orderedBy: by, ...(auth.currentUser ? { orderedByUid: auth.currentUser.uid } : {}),
    };
    return busy("入れています…", async () => {
      const r = push(ref(db, "zairyo/orders"));
      await update(ref(db), { [`zairyo/orders/${r.key}`]: order });
      toast(`${sup.name} への在庫用の注文を入れました。材料屋に送ってください`);
      Object.assign(ui, { mode: "", iid: "" });
      if (opts.onOrder) opts.onOrder(r.key); else draw(true);
    });
  }
  if (a === "backask") { Object.assign(ui, { mode: "backask", iid: t.dataset.log }); draw(true); return; }
  if (a === "back") {   // 出したのをもどす（12/4）。現場の依頼から出した分は、依頼の品物の「在庫から」の印も消す（依頼は「済み」でなくなる）
    const g = (z.log || {})[t.dataset.log];
    if (!g) return;
    const extra = {};
    if (g.reqId && g.lid) {
      const r = (opts.getReqs ? opts.getReqs() : []).find(x => x.id === g.reqId);
      const ln = r && (r.lines || {})[g.lid];
      if (ln && ln.stock && ln.stock.log === t.dataset.log) {
        extra[`zairyo/requests/${g.reqId}/lines/${g.lid}/stock`] = null;
        if (r.status === "ordered") extra[`zairyo/requests/${g.reqId}/status`] = "sent";
        extra[`zairyo/requests/${g.reqId}/log/${push(ref(db, `zairyo/requests/${g.reqId}/log`)).key}`] = { at: serverTimestamp(), by, what: `「${g.spec}」の工場の在庫から出したのを、もどした` };
      }
    }
    return busy("もどしています…", async () => { await stockBack({ place, logId: t.dataset.log, z, me: opts.me, extra }); toast("在庫にもどしました"); Object.assign(ui, { mode: "", iid: "" }); draw(true); });
  }
  if (a === "cat") { ui.cat = t.dataset.cat; draw(true); return; }
  if (a === "manual") { ui.manual = true; draw(true); return; }
  if (a === "rechoose") { ui.line = null; ui.manual = false; draw(true); return; }
  if (a === "pickitem") {   // 現場と同じ「品物をえらぶ」画面。えらんだら台帳にもどる
    const back = line => openZaiko(opts, { ...ui, mode: "item", line: line || null });
    openItem(opts.catalog, t.dataset.key, null, line => back(line), null, { label: "これにする", noDraft: true, noWeb: true, onCancel: () => back(ui.line) });
    return;
  }
  if (a === "itemyes") {
    const spec = ui.line ? lineSpec(ui.line) : (w.querySelector("#zkSpec").value || "").replace(/\s*\n\s*/g, " ").trim(), unit = w.querySelector("#zkUnit").value;
    const mraw = (w.querySelector("#zkMin").value || "").trim(), m = mraw ? num(mraw) : null;
    if (!spec) return err("品名・寸法を書いてください");
    if (mraw && (m == null || m < 0)) return err("知らせる数は数字で入れてください");
    const same = ui.line ? zkMatch(z, ui.line) : zkItems(z).find(([, x2]) => specKey(x2.spec) === specKey(spec) && x2.unit === unit);
    if (same) return err("この品物は、もう在庫にあります");
    const iid = push(ref(db, `${base}/items`)).key;
    return busy("しまっています…", async () => {
      await update(ref(db, base), { [`items/${iid}`]: { spec: spec.slice(0, 300), unit, qty: 0, ...(m != null ? { min: m } : {}), at: serverTimestamp(), by, ...(ui.line && ui.line.key ? { key: ui.line.key } : {}), ...(ui.line && ui.line.vals && Object.keys(ui.line.vals).length ? { vals: ui.line.vals } : {}) }, ...(z.kotei ? {} : { kotei: DEFAULT_KOTEI }) });
      toast(`在庫の品物にしました（${spec}）`); Object.assign(ui, { mode: "", iid: "", line: null, manual: false }); draw(true);
    });
  }
}
