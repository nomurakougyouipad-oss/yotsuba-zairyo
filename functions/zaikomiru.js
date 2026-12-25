// 現場のスマホで「工場の在庫」を見る（12/10 野村さん【2】案A）ための写し
// - 現場のスマホは、工場の在庫（/zairyo/zaiko）を読めない（単価・金額・買った注番・記録が入っているため。ルール）。
//   それで、在庫の係が在庫のアプリの ⚙ で「職人さんに見せる」をオンにした工場だけ、サーバーが
//   品物・数・単位・棚だけを /zairyo/export/zaiko/{工場} に書く（工事で見るの写し kouji.js・在庫の onOrder zaiko.js と同じやり方）
// - 入れるもの：spec（品物の名前）・qty（数）・unit（単位）・loc（棚）・key と vals（在庫のアプリと同じタブ・まとめ方にするため）・pipe（配管用の印）・place（置き場の工場。p1＝松前工場・p2＝伊予工場。ない品物は伊予工場。12/25）
// - 入れないもの：ロット（単価・買った注番・工事の余り）・記録・知らせる数・注文中の数・事務員さんに見せないの印・数が 0 の品物
//   （工事の余りの札は出さない。数だけ見せる。12/10 野村さん）
// - 「職人さんに見せる」（/zairyo/zaiko/{工場}/shokunin/on）がオフの工場は、写しを全部消す（現場のスマホに「工場の在庫」のボタンも出ない）
// - 写しの形：/zairyo/export/zaiko/{工場} = { name（工場の名前）, n（品物の数）, at（作った時刻）, items: { 品物: { spec, qty, unit, loc, key, vals, pipe, place } } }
// - 写しは、サーバーだけが書く（ルールで、端末からは書けない）。読むのは現場のスマホと事務所の端末
// - 全部の作りなおし（zairyoZaikoExportAll）は、事務所の ⚙ 設定の「注番の会社」の「工場の在庫の写しを作りなおす」から呼ぶ。
//   在庫のアプリの ⚙ で「職人さんに見せる」をオンにしなおしても、その工場を作りなおす
import { onValueWritten } from "firebase-functions/v2/database";
import { onCall } from "firebase-functions/v2/https";
import { db, requireOffice } from "./lib.js";

const OPTS = { region: "asia-southeast1", instance: "yotsuba-daicho-default-rtdb", maxInstances: 3, memory: "256MiB", timeoutSeconds: 60 };
const PLACE_RE = /^p[0-9]{1,3}$/;
const IID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ZK_PLACES = { p1: "松前工場", p2: "伊予工場", p3: "東方工場" };   // 届け先の一覧が読めないとき（js/genba-app.js と同じ）

/** 在庫の品物 → 写しの品物（数が 0・名前がない品物は null） */
export function copyItem(x) {
  if (!x || typeof x !== "object") return null;
  const qty = Number(x.qty), spec = String(x.spec ?? "").trim();
  if (!Number.isFinite(qty) || qty <= 0 || !spec) return null;
  const o = { spec: spec.slice(0, 300), qty: Math.round(qty * 1000) / 1000, unit: String(x.unit ?? "").slice(0, 10) };
  if (typeof x.loc === "string" && x.loc.trim()) o.loc = x.loc.trim().slice(0, 30);
  if (typeof x.key === "string" && x.key) o.key = x.key.slice(0, 40);
  if (x.vals && typeof x.vals === "object") {
    const v = {};
    for (const [k, s] of Object.entries(x.vals)) if (k.length <= 20 && typeof s === "string") v[k] = s.slice(0, 200);
    if (Object.keys(v).length) o.vals = v;
  }
  if (typeof x.pipe === "boolean") o.pipe = x.pipe;
  if (typeof x.place === "string" && PLACE_RE.test(x.place)) o.place = x.place;   // 前からの品物（place なし）の写しは、今のまま（12/25）
  return o;
}

/** その工場の写しの品物 {品物: 写し}（職人さんに見せるがオフなら null） */
export function buildItems(shokunin, items) {
  if (!(shokunin && shokunin.on === true)) return null;
  const out = {};
  for (const [iid, x] of Object.entries(items || {})) {
    if (!IID_RE.test(iid)) continue;
    const c = copyItem(x);
    if (c) out[iid] = c;
  }
  return out;
}

const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

const placeName = async p => {
  const n = (await db().ref(`zairyo/master/places/${p}/name`).get()).val();
  return typeof n === "string" && n.trim() ? n.trim().slice(0, 40) : ZK_PLACES[p] || p;
};

/** その工場の写しを作りなおす。見せていない工場は写しを消す。品物の数（見せていなければ null）を返す */
async function rebuildPlace(place) {
  const [sh, items] = await Promise.all([db().ref(`zairyo/zaiko/${place}/shokunin`).get(), db().ref(`zairyo/zaiko/${place}/items`).get()]);
  const out = buildItems(sh.val(), items.val());
  const ref = db().ref(`zairyo/export/zaiko/${place}`);
  const cur = (await ref.get()).val();
  if (!out) { if (cur !== null) await ref.set(null); return null; }
  const n = Object.keys(out).length, c = { name: await placeName(place), n, items: n ? out : null };
  if (cur && stable({ name: cur.name, n: cur.n, items: cur.items ?? null }) === stable(c)) return n;   // もう同じ（サーバーの係は2回動くことがある）
  await ref.set({ ...c, at: Date.now() });
  return n;
}

// 在庫の品物が変わったら：写しに入る所（名前・数・単位・棚・タブ・配管用）が変わったときだけ、その品物の写しを書きなおす
export const zairyoZaikoExport = onValueWritten({ ...OPTS, ref: "/zairyo/zaiko/{place}/items/{iid}" }, async event => {
  const { place, iid } = event.params;
  if (!PLACE_RE.test(place) || !IID_RE.test(iid)) return;
  if (stable(copyItem(event.data.before.val())) === stable(copyItem(event.data.after.val()))) return;   // 単価・記録・at などだけが変わった
  if ((await db().ref(`zairyo/zaiko/${place}/shokunin/on`).get()).val() !== true) return;   // 職人さんに見せていない工場
  const ex = db().ref(`zairyo/export/zaiko/${place}`);
  if (!(await ex.child("name").get()).exists()) { await rebuildPlace(place); return; }   // 写しがまだない（作りなおす）
  // いまの品物を読みなおして書く（係がつづけて変えて、順番が入れかわっても、さいごはいまの形になる）。
  // 写しがもう同じなら書かない（サーバーの係は、同じ変わりめで2回動くことがある）
  const now = copyItem((await db().ref(`zairyo/zaiko/${place}/items/${iid}`).get()).val());
  const cur = (await ex.child("items").get()).val() || {};
  if (stable(cur[iid] ?? null) === stable(now)) return;
  const n = Object.keys(cur).length + (now && !cur[iid] ? 1 : 0) - (!now && cur[iid] ? 1 : 0);
  await ex.update({ [`items/${iid}`]: now, n, at: Date.now() });
});

// 在庫のアプリの ⚙ で「職人さんに見せる」を変えたら：オンなら、その工場の写しを全部作りなおす。オフなら写しを消す
export const zairyoZaikoExportOn = onValueWritten({ ...OPTS, ref: "/zairyo/zaiko/{place}/shokunin" }, async event => {
  const { place } = event.params;
  if (!PLACE_RE.test(place)) return;
  await rebuildPlace(place);
});

// 全部の工場の写しを作りなおす（事務所の端末だけ）
export const zairyoZaikoExportAll = onCall({ region: "asia-southeast1", maxInstances: 1, memory: "256MiB", timeoutSeconds: 120, invoker: "public" }, async request => {
  await requireOffice(request);
  const [pl, ex] = await Promise.all([db().ref("zairyo/master/places").get(), db().ref("zairyo/export/zaiko").get()]);
  const places = [...new Set([...Object.keys(pl.val() || {}), ...Object.keys(ex.val() || {})])].filter(p => PLACE_RE.test(p)).sort();
  let shown = 0, items = 0;
  for (const p of places) {
    const n = await rebuildPlace(p);
    if (n != null) { shown++; items += n; }
  }
  return { places: shown, items };
});
