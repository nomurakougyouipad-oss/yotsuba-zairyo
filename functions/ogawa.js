// 小川ポンプ請求アプリ（小川P請求・別の Firebase yotsuba-jutyu）に、小川ポンプの工事の材料費の合計だけを見せるための写し（12/8 野村さん 案B）
// - 小川P請求の端末（役割 ogawa・読むだけ）は、注文（/zairyo/orders）を読めない（材料屋・単価が入っているため。ルール）。
//   それで、注文が変わったら、サーバーがその注番の「材料費の合計」だけを /zairyo/export/ogawa/{注番} に書く
//   （工場の在庫の「注文中の数」を在庫のアプリに見せる zaiko.js と同じやり方）
// - 材料費の決まりは、事務所の画面の「工事ごと」・台帳と同じ：請求書の金額（seikyu）、まだなら納品書の金額（nouhin）。
//   取り消した注文（cancelled）は数えない。工場の在庫の「工事の余り」から出した分は 0円（もともと金額 0）
// - 入れる工事：会社の表（/common/kaisha）で名前が「小川ポンプ」で始まる会社の注番（頭2文字）と、HD（東動力）・ND（西動力。12/9）（小川P請求で小川ポンプとして扱う）
// - 写しの中身：{ total（材料費の合計・税抜）, n（注文の数）, noAmt（金額がまだの注文の数）, mekki（うち めっき代）,
//   zaiko（うち 工場の在庫から）, kenmei（いちばん新しい注文の件名）, at（作った時刻） }。材料屋の名前・品物・単価は入れない
// - 写しは、サーバーだけが書く（ルールで、端末からは書けない）。読むのは役割 ogawa の端末と事務所の端末
// - 全部の作りなおし（zairyoOgawaExportAll）は、事務所の ⚙ 設定の「注番の会社」の「小川P請求の写しを作りなおす」から呼ぶ（12/8 野村さん）
import { onValueWritten } from "firebase-functions/v2/database";
import { onCall } from "firebase-functions/v2/https";
import { db, requireOffice } from "./lib.js";

const OPTS = { region: "asia-southeast1", instance: "yotsuba-daicho-default-rtdb", maxInstances: 3, memory: "256MiB", timeoutSeconds: 60 };
const CHUBAN_RE = /^[A-Z]{2}\d{5}$/;   // 注番の形（英字2文字＋年2けた＋件数3けた）。ちがう形（手で書いた変な注番）は写さない
const EXTRA = ["HD", "ND"];              // 会社の表で小川ポンプでなくても入れる頭（HD＝東動力 12/8・ND＝西動力 12/9。野村さん）

/** 材料費（事務所の画面 js/chumon.js の cost と同じ）。金額がまだなら null */
export const cost = o => (o.seikyu != null ? Number(o.seikyu) || 0 : o.nouhin != null ? Number(o.nouhin) || 0 : null);

/** 小川ポンプの頭2文字の集まり。kaisha＝/common/kaisha の中身 */
export function ogawaHeads(kaisha) {
  const s = new Set(EXTRA);
  for (const [k, v] of Object.entries(kaisha || {})) if (v && String(v.name || "").startsWith("小川ポンプ")) s.add(k);
  return s;
}

/** 小川ポンプの注番か */
export const isOgawa = (chuban, heads) => CHUBAN_RE.test(String(chuban || "")) && heads.has(String(chuban).slice(0, 2));

/** その注番の注文から写しを作る。数える注文がなければ null（写しを消す） */
export function summary(orders) {
  const os = Object.values(orders || {}).filter(o => o && o.status !== "cancelled");
  if (!os.length) return null;
  let total = 0, noAmt = 0, mekki = 0, zaiko = 0, latest = null;
  for (const o of os) {
    const c = cost(o);
    if (c == null) noAmt++;
    else {
      total += c;
      if (o.kind === "mekki") mekki += c;
      if (o.kind === "zaiko") zaiko += c;
    }
    // 件名は材料屋への注文から（在庫から出しただけの注文の件名は「在庫から出した分（…）」になるため。事務所の画面と同じ）
    if (o.kind !== "zaiko" && (!latest || (o.orderedAt || 0) > (latest.orderedAt || 0))) latest = o;
  }
  const r = n => Math.round(n);
  return { total: r(total), n: os.length, noAmt, mekki: r(mekki), zaiko: r(zaiko), kenmei: String((latest && latest.kenmei) || "").slice(0, 80) };
}

/** 1つの注番の写しを作りなおす */
async function rebuild(chuban) {
  const snap = await db().ref("zairyo/orders").orderByChild("chuban").equalTo(chuban).get();
  const s = summary(snap.val());
  const ref = db().ref(`zairyo/export/ogawa/${chuban}`);
  if (!s) { await ref.remove(); return; }
  const old = (await ref.get()).val();
  if (old && ["total", "n", "noAmt", "mekki", "zaiko", "kenmei"].every(k => old[k] === s[k])) return;   // 変わっていなければ書かない
  await ref.set({ ...s, at: Date.now() });
}

/** 注文が変わったら、前と後の注番（小川ポンプの分だけ）の写しを作りなおす */
export const zairyoOgawaExport = onValueWritten({ ...OPTS, ref: "/zairyo/orders/{id}" }, async event => {
  const before = event.data.before.val(), after = event.data.after.val();
  const cbs = [...new Set([before && before.chuban, after && after.chuban].filter(Boolean).map(String))];
  if (!cbs.length) return;
  // 金額・取り消し・注番・件名・種類が変わっていなければ何もしない（届いた印・写真などで呼ばれても、数えなおさない）
  const key = o => o ? JSON.stringify([o.chuban, o.status === "cancelled", o.seikyu, o.nouhin, o.kind, o.kenmei, o.orderedAt]) : "";
  if (key(before) === key(after)) return;
  const heads = ogawaHeads((await db().ref("common/kaisha").get()).val());
  for (const cb of cbs) if (isOgawa(cb, heads)) await rebuild(cb);
});

/** 写しを全部作りなおす（最初の1回・会社の表を変えたあと）。事務所の端末だけ。返り値 { count } */
export const zairyoOgawaExportAll = onCall({ region: "asia-southeast1", maxInstances: 1, memory: "256MiB", timeoutSeconds: 300, invoker: "public" }, async request => {
  await requireOffice(request);
  const heads = ogawaHeads((await db().ref("common/kaisha").get()).val());
  const orders = (await db().ref("zairyo/orders").get()).val() || {};
  const by = new Map();
  for (const o of Object.values(orders)) {
    if (!o || !isOgawa(o.chuban, heads)) continue;
    if (!by.has(o.chuban)) by.set(o.chuban, []);
    by.get(o.chuban).push(o);
  }
  const out = {};
  for (const [cb, os] of by) { const s = summary(os); if (s) out[cb] = { ...s, at: Date.now() }; }
  await db().ref("zairyo/export/ogawa").set(out);   // 小川ポンプでなくなった注番の写しも消える
  return { count: Object.keys(out).length };
});
