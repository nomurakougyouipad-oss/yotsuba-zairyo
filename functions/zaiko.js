// 工場の在庫：在庫のアプリ（zaiko.html・12/5 野村さん 案A）のためにサーバーがすること
// - 在庫のアプリの端末は、注文（/zairyo/orders）を読めない（お金が入っているため。ルール）。
//   それで、在庫用の注文が変わったら、サーバーが「注文中の数」だけを /zairyo/zaiko/{場所}/onOrder/{品物} = 数 に書く（案ア）。
//   在庫のアプリは、これを読んで「注文中 ○組」の札を出す（事務所のアプリは、今までどおり注文から数える）
// - 数え方は事務所の画面（js/zaiko.js の onOrder）と同じ：status が "wait"（注文した・まだ届いていない）の注文の、
//   zk が「場所/品物」で、まだ在庫にふやしていない（zkDone でない）行の数をたす。取り消した品物はのぞく・一部届いた品物は、のこりの数（12/11）
// - 在庫用の行（zk）がある注文が変わったときだけ数えなおす（ほかの注文が変わっても何もしない）
// - onOrder は、サーバーだけが書く（ルールで、端末からは書けない）
import { onValueWritten } from "firebase-functions/v2/database";
import { db } from "./lib.js";

const OPTS = { region: "asia-southeast1", instance: "yotsuba-daicho-default-rtdb", maxInstances: 3, memory: "256MiB", timeoutSeconds: 60 };
const PLACE_RE = /^p[0-9]{1,3}$/;
const IID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** 注文の中の、在庫用の行がある場所 */
const zkPlaces = o => Object.values((o && o.lines) || {}).filter(l => l && typeof l.zk === "string").map(l => l.zk.split("/")[0]).filter(p => PLACE_RE.test(p));
/** 前と後の注文で、数えなおす場所（在庫用の行がなければ []） */
export const placesToCount = (before, after) => [...new Set([...zkPlaces(before), ...zkPlaces(after)])].sort();

/** その場所の「注文中の数」{品物: 数}（0 の品物は入れない） */
export function onOrderMap(orders, place) {
  const m = {};
  for (const o of Object.values(orders || {})) {
    if (!o || o.status !== "wait") continue;
    for (const [lid, l] of Object.entries(o.lines || {})) {
      if (!l || l.zkDone || l.cx || typeof l.zk !== "string") continue;
      const [p, iid, ...rest] = l.zk.split("/");
      if (p !== place || !IID_RE.test(iid || "") || rest.length) continue;
      const q = Number(l.qty) - gotOf(o, lid);
      if (Number.isFinite(q) && q > 0) m[iid] = Math.round(((m[iid] || 0) + q) * 1000) / 1000;
    }
  }
  return m;
}

/** 品物ごとの「届いた」の数（got。js/chumon.js。12/11） */
const gotOf = (o, lid) => Object.values((o && o.got) || {}).filter(g => g && g.line === lid).reduce((t, g) => t + (Number(g.qty) || 0), 0);

const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());

export const zairyoZaikoOnOrder = onValueWritten({ ...OPTS, ref: "/zairyo/orders/{id}" }, async event => {
  const places = placesToCount(event.data.before.val(), event.data.after.val());
  if (!places.length) return;
  // まだ届いていない注文だけを読む（.indexOn に status）
  const orders = (await db().ref("zairyo/orders").orderByChild("status").equalTo("wait").get()).val() || {};
  for (const place of places) {
    const m = onOrderMap(orders, place), r = db().ref(`zairyo/zaiko/${place}/onOrder`);
    const cur = (await r.get()).val();
    if (same(cur, m)) continue;
    await r.set(Object.keys(m).length ? m : null);
  }
});
