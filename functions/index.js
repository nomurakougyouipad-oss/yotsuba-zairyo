// よつば材料注文 サーバーのプログラム（Cloud Functions）
// - 場所はデータベースと同じシンガポール（asia-southeast1）
// - 名前は zairyo で始める（あとで見積・請求のアプリも同じ Firebase に入るので、ぶつからないように）
// - 役割は「アプリごと」（10/12）。材料注文の役割は zr_role、名前は zr_name。ほかのアプリのクレームは消さずに残す
import { setGlobalOptions } from "firebase-functions/v2";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { ServerValue } from "firebase-admin/database";
import { verifyCode, hashCode, normalizeCode, MIN_LEN } from "./code.js";
import { db, requireOffice, requireRole } from "./lib.js";
import { supIdByKey } from "./sup.js";
// 材料屋のアプリ（2回目）：専用リンクの鍵・材料屋ごとの合言葉・図面と写真のダウンロード（2-5）は sup.js
export { zairyoSupLink, zairyoSupCode, zairyoSupFiles } from "./sup.js";
// 自動の保存（毎日の夜中3時・データは毎日・写真は週1回）は backup.js
export { zairyoBackup } from "./backup.js";
// AI（Claude）の入口は ai.js（11章 7-3）
export { zairyoAi } from "./ai.js";
// プッシュ通知（現場から新しい依頼・ためしの通知）は notify.js（10/14）。材料屋のアプリの知らせ（zairyoNotifyOrder）も（2-6）
export { zairyoNotifyRequest, zairyoNotifyTest, zairyoNotifyOrder, zairyoRemindRequests, zairyoNotifyZaikoOut, zairyoNotifyZaikoLow } from "./notify.js";   // 在庫の通知（12/4）は zairyoNotifyZaiko…
// 預かり（11/2 シンプル版）：注文が「届いた」になったら、預かりの残りをへらす（zairyoAzukariUse）は azukari.js
export { zairyoAzukariUse } from "./azukari.js";
// 在庫のアプリ（12/5 案A）：在庫用の注文が変わったら「注文中 ○組」を在庫の中に書く（zairyoZaikoOnOrder）は zaiko.js
export { zairyoZaikoOnOrder } from "./zaiko.js";
// 小川P請求（別の Firebase）に、小川ポンプの工事の材料費の合計だけを見せる写し（12/8 野村さん 案B）
export { zairyoOgawaExport, zairyoOgawaExportAll } from "./ogawa.js";
// 現場のスマホの「工事で見る」：依頼・注文が変わったら、注番ごとに金額なしの写しを作る（12/9 野村さん 案A）
export { zairyoKoujiExport, zairyoKoujiExportReq, zairyoKoujiExportAll } from "./kouji.js";

// 現場のスマホで「工場の在庫」を見る：在庫のアプリの ⚙ で「職人さんに見せる」をオンにした工場だけ、品物・数・棚の写しを作る（12/10 野村さん【2】案A）
export { zairyoZaikoExport, zairyoZaikoExportOn, zairyoZaikoExportAll } from "./zaikomiru.js";

setGlobalOptions({ region: "asia-southeast1", maxInstances: 3, memory: "256MiB", timeoutSeconds: 30 });
initializeApp();

const KINDS = { genba: "genba", office: "office", zaiko: "zaiko", ogawa: "ogawa" };   // zaiko＝在庫のアプリの端末（12/5 野村さん 案A。合言葉は在庫の合言葉）・ogawa＝小川P請求の端末（12/8。材料費の合計を読むだけ。合言葉は tools/set-code.mjs の 4）
const CODE_KINDS = { genba: "genba", office: "office" };            // ⚙ 設定から変えられる合言葉（在庫の合言葉は、在庫の係が zairyoZaikoKeeper の change で変える。小川P請求の合言葉はターミナルで）
const ROLE_NAME = { genba: "現場のスマホ", office: "事務所のパソコン", zaiko: "在庫のアプリ（資材便 在庫）", sup: "材料屋のアプリ", ogawa: "小川P請求" };
const ZAIKO_FACTORIES = ["p1", "p2"];   // 在庫のアプリの工場（p1＝松前工場・p2＝伊予工場。12/25）。端末がさわれる工場は、野村さんが ⚙「登録した端末」でえらぶ（zairyoZaikoKeeper の place）
const ZAIKO_PLACES = ["p1", "p2", "p3"];   // 端末を消すときに、係の一覧からもはずす場所
const NAME_MAX = 20;
const KIKI_MAX = 40;   // 機種（例 iPhone・ホーム画面）。ページが調べて送ってくる。見分けるためだけに使う

/* ---------- 合言葉の当てずっぽうを防ぐ ----------
   同じ端末で5回まちがえたら15分止める。
   だれが打っても1時間に30回まちがえたら、登録を全部15分止める（新しい端末を作りなおして当てに来るのを防ぐ）。
   登録ずみの端末は止まらない */
const TRY = { uidFails: 5, allFails: 30, windowMs: 60 * 60 * 1000, lockMs: 15 * 60 * 1000 };
const LOCKED_MSG = "まちがいが多いので、しばらく止めています。15分ほどたってから、もう一度ためしてください";

async function checkLock(uid) {
  const now = Date.now();
  const [one, all] = await Promise.all([
    db().ref(`config/tries/uid/${uid}/lockUntil`).get(),
    db().ref("config/tries/all/lockUntil").get(),
  ]);
  if ((one.val() || 0) > now || (all.val() || 0) > now) throw new HttpsError("resource-exhausted", LOCKED_MSG);
}

function bump(max, now) {
  return cur => {
    const c = cur && now - (cur.since || 0) < TRY.windowMs ? { ...cur } : { since: now, fails: 0 };
    c.fails = (c.fails || 0) + 1;
    if (c.fails >= max) {
      c.lockUntil = now + TRY.lockMs;
      c.since = now;
      c.fails = 0;
    }
    return c;
  };
}

async function countFail(uid) {
  const now = Date.now();
  await Promise.all([
    db().ref(`config/tries/uid/${uid}`).transaction(bump(TRY.uidFails, now)),
    db().ref("config/tries/all").transaction(bump(TRY.allFails, now)),
  ]);
}

/** 注文する人の一覧（かくした人は出さない） */
async function staffNames() {
  const v = (await db().ref("zairyo/master/staff").get()).val() || {};
  return Object.keys(v).filter(k => !(v[k] && v[k].hidden)).sort((a, b) => a.localeCompare(b, "ja"));
}

/** 小川P請求の端末（ogawa）と、資材便の端末（現場・事務所・在庫・材料屋）は、登録で入れかえない（12/8 野村さん）
 *  - 同じ端末で小川P請求の「資材便とつなぐ」をしても、事務所のパソコンなどの印が ogawa に上書きされないように
 *  - 反対に、小川P請求の端末を資材便の画面で登録しなおして、小川P請求の印が消えないように
 *  入れかえたいときは、事務所の ⚙ 設定の「登録した端末」で消してから登録する。
 *  資材便の中の入れかえ（現場 → 事務所 など）は今までどおり（その画面に注意の字が出て、行き先の合言葉がいる）。
 *  見るのはデータベースの登録（/zairyo/devices/{uid}/role）。ルールもこちらを見るので、登録が消された端末の古い印は気にしない */
async function checkSwitch(uid, kind) {
  const cur = (await db().ref(`zairyo/devices/${uid}/role`).get()).val();
  if (!cur || cur === kind || (kind !== "ogawa" && cur !== "ogawa")) return;
  if (kind === "ogawa") {
    throw new HttpsError("failed-precondition", `この端末は、もう資材便の${ROLE_NAME[cur] || "端末"}として登録されています。小川P請求の端末にすると、資材便のほうが使えなくなるので止めました。小川P請求は、べつのブラウザか、べつの端末でつないでください`);
  }
  throw new HttpsError("failed-precondition", "この端末は、小川P請求の端末（材料費の合計を読むだけ）として登録されています。資材便の端末にするときは、事務所のパソコンの ⚙ 設定の「登録した端末」で、この端末を消してから登録してください");
}

/** 端末を登録する。data = { kind: "genba" | "office" | "zaiko" | "ogawa", code, name? }
 *  小川P請求（ogawa・12/8）：合言葉は /config/codes/ogawa。読めるのは /zairyo/export/ogawa だけ（ルール）。資材便のほかの役割の端末とは入れかえない（checkSwitch）
 *  在庫のアプリ（zaiko・12/5）：合言葉は在庫の合言葉（/config/codes/zaiko）。
 *  12/25 野村さん：登録しただけでは見るだけ（どの工場の在庫の係 watch にも入れない）。野村さんが ⚙「登録した端末」で 伊予工場／松前工場／両方 をえらぶと、その工場の分を入れる・出すができる
 *  現場：name がないときは、合言葉が合っているかだけ見て、注文する人の一覧を返す（まだ登録しない）
 *  材料屋（2回目）：data = { kind: "sup", key（専用リンクの鍵）, code（その材料屋の合言葉）, name（だれの端末か）}
 *  返り値：{ needName: true, staff: [名前…] } または { role, name }（材料屋は supName も） */
// invoker: "public" … 入口はだれでも通す（ページから呼ぶため）。だれが呼んだかは、中で request.auth と合言葉でたしかめる
export const zairyoRegisterDevice = onCall({ invoker: "public" }, async request => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError("unauthenticated", "ログインできていません。ページを開きなおしてください");
  const data = request.data || {};
  if (data.kind === "sup") return registerSup(uid, data);
  const kind = KINDS[data.kind];
  if (!kind) throw new HttpsError("invalid-argument", "登録の種類がちがいます");

  await checkLock(uid);
  await checkSwitch(uid, kind);
  const saved = (await db().ref(`config/codes/${kind}`).get()).val();
  if (!saved) throw new HttpsError("failed-precondition", "合言葉がまだ決まっていません。事務所に知らせてください");
  if (!verifyCode(data.code, saved)) {
    await countFail(uid);
    throw new HttpsError("permission-denied", "合言葉がちがいます");
  }

  const name = String(data.name ?? "").trim();
  if (kind === "genba") {
    const staff = await staffNames();
    if (!name) return { needName: true, staff };
    if (!staff.includes(name)) throw new HttpsError("invalid-argument", "その名前は、注文する人の一覧にありません");
  } else if (!name) {
    throw new HttpsError("invalid-argument", kind === "office" ? "このパソコンの名前を入れてください" : "この端末の名前を入れてください");
  }
  if ([...name].length > NAME_MAX) throw new HttpsError("invalid-argument", `名前は${NAME_MAX}文字までにしてください`);

  const auth = getAuth();
  const user = await auth.getUser(uid);
  const { zr_sup, ...others } = user.customClaims || {};   // 材料屋の印（2回目）は外す
  await auth.setCustomUserClaims(uid, { ...others, zr_role: kind, zr_name: name });
  const kiki = String(data.kiki ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, KIKI_MAX);
  await db().ref(`zairyo/devices/${uid}`).set({
    role: kind, name, registeredAt: ServerValue.TIMESTAMP, seenAt: ServerValue.TIMESTAMP, ...(kiki ? { kiki } : {}),
  });
  if (kind === "zaiko") {   // 新しい端末は見るだけ（12/25）。前に工場をえらんである端末が登録しなおしたときは、工場はそのままで、係の一覧の名前と機種だけ合わせる
    for (const p of ZAIKO_FACTORIES) {
      const w = db().ref(`zairyo/zaiko/${p}/watch/${uid}`);
      if ((await w.get()).exists()) await w.update({ name: name.slice(0, 60), ...(kiki ? { kiki } : {}) });
    }
  }
  await db().ref(`config/tries/uid/${uid}`).remove();
  return { role: kind, name };
});

/** 材料屋のアプリの登録は、よつばの社内の端末（事務所・現場・在庫）ではできない（12/19 野村さん）。
 *  同じブラウザは登録が1つだけなので、事務所のパソコンで材料屋の専用リンクを開いて登録すると、事務所の登録が材料屋に入れかわり、
 *  事務所のアプリが合言葉の画面になっていた（12/19 小野建のためし）。材料屋のアプリは、別のブラウザ（シークレットの窓など）で開いてもらう。
 *  小川P請求の端末は、今までどおり checkSwitch の文で止める。材料屋の端末どうし（別の材料屋に入れかえる）は今までどおり */
const INSIDE_ROLES = ["genba", "office", "zaiko"];
const INSIDE_MSG = "この端末はよつばの社内の端末です。材料屋のアプリは別のブラウザで開いてください";

/** 材料屋の端末を登録する（専用リンクの鍵＋その材料屋の合言葉）。鍵がちがう・合言葉がちがうは、まちがいの回数に数える */
async function registerSup(uid, data) {
  await checkLock(uid);
  await checkSwitch(uid, "sup");
  const cur = (await db().ref(`zairyo/devices/${uid}/role`).get()).val();   // 社内の端末は断る（12/19。まちがいの回数には数えない）
  if (INSIDE_ROLES.includes(cur)) throw new HttpsError("failed-precondition", INSIDE_MSG);
  const supId = await supIdByKey(data.key);
  if (!supId) {
    await countFail(uid);
    throw new HttpsError("permission-denied", "このリンクは使えません。よつば建設工業の事務所から届いた、新しいリンクで開いてください");
  }
  const sup = (await db().ref(`zairyo/master/suppliers/${supId}`).get()).val();
  if (!sup || !sup.app) throw new HttpsError("failed-precondition", "まだアプリで受ける準備ができていません。よつば建設工業の事務所に知らせてください");
  const saved = (await db().ref(`config/supCodes/${supId}`).get()).val();
  if (!saved) throw new HttpsError("failed-precondition", "合言葉がまだ決まっていません。よつば建設工業の事務所に知らせてください");
  if (!verifyCode(data.code, saved)) {
    await countFail(uid);
    throw new HttpsError("permission-denied", "合言葉がちがいます");
  }
  const name = String(data.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!name) throw new HttpsError("invalid-argument", "この端末の名前（だれの端末か）を入れてください");
  if ([...name].length > NAME_MAX) throw new HttpsError("invalid-argument", `名前は${NAME_MAX}文字までにしてください`);

  const auth = getAuth();
  const user = await auth.getUser(uid);
  await auth.setCustomUserClaims(uid, { ...(user.customClaims || {}), zr_role: "sup", zr_name: name, zr_sup: supId });
  const kiki = String(data.kiki ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, KIKI_MAX);
  await db().ref(`zairyo/devices/${uid}`).set({
    role: "sup", name, sup: supId, supName: String(sup.name || ""),
    registeredAt: ServerValue.TIMESTAMP, seenAt: ServerValue.TIMESTAMP, ...(kiki ? { kiki } : {}),
  });
  await db().ref(`config/tries/uid/${uid}`).remove();
  return { role: "sup", name, supName: String(sup.name || "") };
}

/* ---------- 事務所だけ：登録した端末を消す・合言葉を変える（11章 8。事務所かのたしかめは lib.js の requireOffice） ---------- */

/** 登録した端末を消す。data = { uid }
 *  - データベースの登録（/zairyo/devices/{uid}）を消すので、ルールですぐ読めなくなる
 *  - 材料注文の印（zr_role・zr_name）だけ外して、ログインのしるしを使えなくする（ほかのアプリの印は残す）。
 *    ほかのアプリの印もなければ、ログインごと消す
 *  - 写真の置き場（Storage）は、いま持っているしるしが切れるまで最大1時間ずれる
 *  - いま使っている自分のパソコンは消せない */
export const zairyoRemoveDevice = onCall({ invoker: "public" }, async request => {
  const me = await requireOffice(request);
  const uid = String((request.data || {}).uid || "");
  if (!uid || uid.length > 128 || /[.#$\[\]\/]/.test(uid)) throw new HttpsError("invalid-argument", "消す端末がわかりません");
  if (uid === me.uid) throw new HttpsError("failed-precondition", "いま使っているこのパソコンは、ここからは消せません");
  const d = (await db().ref(`zairyo/devices/${uid}`).get()).val();
  if (!d) throw new HttpsError("not-found", "その端末は、もう消されています");

  const auth = getAuth();
  try {
    const user = await auth.getUser(uid);
    const claims = { ...(user.customClaims || {}) };
    delete claims.zr_role;
    delete claims.zr_name;
    delete claims.zr_sup;   // 材料屋の端末（2回目）
    if (Object.keys(claims).length) {
      await auth.setCustomUserClaims(uid, claims);
      await auth.revokeRefreshTokens(uid);
    } else {
      await auth.deleteUser(uid);
    }
  } catch (err) {
    if (err.code !== "auth/user-not-found") throw err;
  }
  await db().ref(`zairyo/devices/${uid}`).remove();
  // 在庫の係の一覧からもはずす（在庫のアプリの端末・係の事務所の端末。12/5）
  await db().ref().update(Object.fromEntries(ZAIKO_PLACES.map(p => [`zairyo/zaiko/${p}/watch/${uid}`, null])));
  return { removed: d.name || "", role: d.role, by: me.name };
});

/** 合言葉を変える。data = { kind: "genba" | "office", code }
 *  変えても、もう登録ずみの端末はそのまま使える（登録のときだけ合言葉を見るため） */
export const zairyoChangeCode = onCall({ invoker: "public" }, async request => {
  const me = await requireOffice(request);
  const data = request.data || {};
  const kind = CODE_KINDS[data.kind];
  if (!kind) throw new HttpsError("invalid-argument", "どちらの合言葉かがわかりません");
  if ([...normalizeCode(data.code)].length < MIN_LEN) throw new HttpsError("invalid-argument", `合言葉は${MIN_LEN}文字以上にしてください`);
  await db().ref(`config/codes/${kind}`).set({ ...hashCode(data.code), setAt: Date.now(), setBy: me.name });
  return { kind };
});

/* ---------- 工場の在庫の係（12/5 野村さん：在庫をさわれるのは野村さんの端末だけ） ----------
   在庫の合言葉（野村さんだけが知っている）を入れた事務所の端末だけが「在庫の係」になる。
   係の一覧 /zairyo/zaiko/{場所}/watch はサーバーだけが足す（ルールで、端末からは足せない。自分をはずすのと noIrai だけは端末から）。
   在庫の合言葉は /config/codes/zaiko（はじめは持ち主がターミナルで決める：node tools/set-code.mjs の 3。アプリの ⚙ 設定からは決められない）
   data = { action: "join" | "remove" | "change" | "place", place, code?, newCode?, uid?, places? }
   12/5 案A：在庫のアプリの端末（zr_role zaiko）も呼べる（なくしたスマホを remove・change）
   - join：合言葉が合えば、この端末を係にする（まちがいは登録の合言葉と同じく数えて止める）。12/25：事務所の端末だけ（在庫のアプリの端末は、合言葉では係にならない。野村さんがえらぶ）
   - remove：係の端末が、係の端末をはずす（なくしたスマホなど。自分でもよい）
   - change：係の端末が、今の合言葉を入れて、新しい合言葉にする（もう係の端末は、そのまま）
     remove・change は、在庫のアプリの端末では「両方」の端末（野村さん）だけ（12/25：片方の工場の人が、ほかの人をはずしたり、合言葉を変えたりしないように）
   - place（12/25 野村さん）：その端末がさわれる工場を決める。data = { action: "place", uid, places: ["p1"・"p2" のうち、入れる工場。[] なら見るだけ] }
     できるのは、在庫の係の事務所の端末（野村さんのパソコン）だけ。相手は、在庫のアプリの端末と、もう係の事務所の端末（事務員さんのパソコンを係にはできない。係にするのは join）。
     前からの係の印（noIrai＝依頼の通知を送らない）は、そのまま引きつぐ */
const PLACE_RE = /^p[0-9]{1,3}$/;
export const zairyoZaikoKeeper = onCall({ invoker: "public" }, async request => {
  const me = await requireRole(request, ["office", "zaiko"], "事務所のパソコンか、在庫のアプリだけができます");
  const data = request.data || {};
  const isWatch = async (p, uid) => (await db().ref(`zairyo/zaiko/${p}/watch/${uid}`).get()).exists();
  const goodUid = uid => !!uid && uid.length <= 128 && !/[.#$\[\]\/]/.test(uid);

  if (data.action === "place") {
    const uid = String(data.uid || ""), places = [...new Set(Array.isArray(data.places) ? data.places.map(String) : [])];
    if (me.role !== "office" || !(await Promise.all(ZAIKO_FACTORIES.map(p => isWatch(p, me.uid)))).some(Boolean)) {
      throw new HttpsError("permission-denied", "在庫の係の事務所のパソコン（野村さん）だけができます");
    }
    if (!goodUid(uid)) throw new HttpsError("invalid-argument", "端末がわかりません");
    if (!Array.isArray(data.places) || places.some(p => !ZAIKO_FACTORIES.includes(p))) throw new HttpsError("invalid-argument", "工場がわかりません");
    const d = (await db().ref(`zairyo/devices/${uid}`).get()).val();
    if (!d) throw new HttpsError("not-found", "その端末は、もう消されています");
    const cur = {};
    for (const p of ZAIKO_FACTORIES) cur[p] = (await db().ref(`zairyo/zaiko/${p}/watch/${uid}`).get()).val();
    const had = Object.values(cur).find(Boolean) || null;
    if (d.role !== "zaiko" && !(d.role === "office" && had)) throw new HttpsError("failed-precondition", "工場をえらべるのは、在庫のアプリの端末と、在庫の係の事務所の端末だけです");
    if (uid === me.uid && !places.length) throw new HttpsError("failed-precondition", "いま使っているこのパソコンは、見るだけにできません");
    const kiki = String(d.kiki || "").slice(0, KIKI_MAX);
    const fresh = { name: (String(d.name || "").trim() || "在庫").slice(0, 60), at: ServerValue.TIMESTAMP, noIrai: had ? had.noIrai === true : true, ...(kiki ? { kiki } : {}) };
    const upd = {};
    for (const p of ZAIKO_FACTORIES) {
      if (places.includes(p)) { if (!cur[p]) upd[`zairyo/zaiko/${p}/watch/${uid}`] = fresh; }
      else if (cur[p]) upd[`zairyo/zaiko/${p}/watch/${uid}`] = null;
    }
    if (Object.keys(upd).length) await db().ref().update(upd);
    return { uid, places: ZAIKO_FACTORIES.filter(p => places.includes(p)) };
  }

  const place = String(data.place || "");
  if (!PLACE_RE.test(place)) throw new HttpsError("invalid-argument", "場所がわかりません");
  const watchRef = db().ref(`zairyo/zaiko/${place}/watch`);
  /** 係の一覧・合言葉を変えてよい端末か：事務所の端末はその工場の係・在庫のアプリの端末は両方の工場の係（12/25） */
  const isKeeper = async () => (me.role === "office" ? isWatch(place, me.uid) : (await Promise.all(ZAIKO_FACTORIES.map(p => isWatch(p, me.uid)))).every(Boolean));
  const KEEPER_MSG = me.role === "office" ? "在庫の係の端末だけができます" : "両方の工場の係の端末（野村さん）だけができます";
  const saved = async () => {
    const s = (await db().ref("config/codes/zaiko").get()).val();
    if (!s) throw new HttpsError("failed-precondition", "在庫の合言葉が、まだ決まっていません（野村さんが決めます）");
    return s;
  };

  if (data.action === "join") {
    if (me.role !== "office") throw new HttpsError("failed-precondition", "在庫のアプリの端末は、野村さんが工場をえらぶと、入れる・出すができるようになります。野村さんに知らせてください");
    await checkLock(me.uid);
    if (!verifyCode(data.code, await saved())) {
      await countFail(me.uid);
      throw new HttpsError("permission-denied", "合言葉がちがいます");
    }
    const d = (await db().ref(`zairyo/devices/${me.uid}`).get()).val() || {};
    const kiki = String(d.kiki || "").slice(0, KIKI_MAX);
    await watchRef.child(me.uid).set({ name: (me.name || "事務所").slice(0, 60), at: ServerValue.TIMESTAMP, noIrai: true, ...(kiki ? { kiki } : {}) });
    await db().ref(`config/tries/uid/${me.uid}`).remove();
    return { keeper: true };
  }
  if (data.action === "remove") {
    if (!(await isKeeper())) throw new HttpsError("permission-denied", KEEPER_MSG);
    const uid = String(data.uid || "");
    if (!goodUid(uid)) throw new HttpsError("invalid-argument", "はずす端末がわかりません");
    await watchRef.child(uid).remove();
    return { removed: uid };
  }
  if (data.action === "change") {
    if (!(await isKeeper())) throw new HttpsError("permission-denied", KEEPER_MSG);
    await checkLock(me.uid);
    if (!verifyCode(data.code, await saved())) {
      await countFail(me.uid);
      throw new HttpsError("permission-denied", "今の合言葉がちがいます");
    }
    if ([...normalizeCode(data.newCode)].length < MIN_LEN) throw new HttpsError("invalid-argument", `合言葉は${MIN_LEN}文字以上にしてください`);
    await db().ref("config/codes/zaiko").set({ ...hashCode(data.newCode), setAt: Date.now(), setBy: me.name });
    return { changed: true };
  }
  throw new HttpsError("invalid-argument", "たのむことが、わかりません");
});
