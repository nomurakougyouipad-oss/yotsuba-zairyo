// 現場のスマホ：登録ずみの画面（たのむ → カート → 送る／送ったもの）
// - たのむ：種類のタブ（2段で全部見せる）→ 品物のタイル → 下から出る画面で寸法・数 → カートに入れる
// - カート：この端末にしまう。なおす・けす。どの工事・いつ・どこ・材料屋に連絡したか・メモ も、いっしょにしまう
// - 送る：/zairyo/requests に入れる（ルールで、自分の名前・自分の端末・新しく作るだけ、をたしかめる）
// - 送ったもの：自分の名前の依頼だけ読む（ルールで、chumonsha が自分の名前の問い合わせだけ通す）。
//   事務所がまだ注文していない（ordered がない）あいだは「取り消す」ができる。消さずに status を "cancelled" にする
// - ★いつもの：自分が送った品物を、多い順に（取り消したものは数えない）
// - 進み具合（注文した・届いた）と金額は、11章 5 で事務所の注文ができてから出す
// - 工事で見る（12/9 野村さん 案A）：工事（日報の注番）をえらぶと、その工事でみんながたのんだ物と、届いたかどうかが見られる。
//   読むのはサーバーが作る金額なしの写し /zairyo/export/kouji だけ（functions/kouji.js。注文 /zairyo/orders は今までどおり自分の名前の分だけ）。
//   金額・単価・材料屋の名前は、だれの分でも出さない（アプリで送った自分の分の金額は、今までどおり「送ったもの」）。写しはタブを開いたときに読みはじめる
// - 工場の在庫（12/10 野村さん【2】案A）：いちばん上の「ネットでさがす」の横に「🏭 工場の在庫」。押すと、工場の在庫を見るだけの画面（「← 戻る」でもどる）。
//   読むのはサーバーが作る写し /zairyo/export/zaiko/{工場} だけ（functions/zaikomiru.js。品物・数・単位・棚だけ。単価・金額・買った注番・記録・工事の余りは入っていない）。
//   12/25 野村さん：伊予工場と松前工場。見せている工場が2つなら、上のボタンで切りかえる。さがすと両方の工場から（工場の名前つき）。
//   在庫の係が在庫のアプリの ⚙ で「職人さんに見せる」をオンにしているときだけ、ボタンが出る（オフのときは写しがない）。ふだんは写しの品物の数 n だけを見ていて、画面を開いたときに中身を読みはじめる
import { ref, onValue, push, update, query, orderByChild, equalTo, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth } from "./firebase.js";
import { $, esc, zenkana, toast, runChecks, checkRow, openSheet, closeSheet, loadDraft, clearDraft, keepPlace } from "./common.js";
import { errorText } from "./touroku.js";
import { watchJobs } from "./nippo.js";
import { jobPicker } from "./kouji.js";
import { normCatalog, openItem, buildSpec, dropHidden, lineText, loadCart, saveCart, newForm, fmtQty, ymd, kibouText } from "./tanomu.js";
import { yen, linePrice, priceText, reqMoney, deliverPlan, lineStates, waitText } from "./chumon.js";
import { attachHTML, fillPhotos, deletePhoto, openWebSearch } from "./shashin.js";
import { initNav, go as navGo, back as navBack, peek as navPeek } from "./modoru.js";
import { wirePlaceHint } from "./basho.js";
import { ZK_FACTORIES, zvHTML, zvListHTML, zvTabsHTML, zvAtText, zvClick } from "./zaiko.js";

const CAT_KEY = "yotsuba-zairyo-cat";   // さいごに見た種類（この端末だけ）
const byOrder = ([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999);
const pad = n => String(n).padStart(2, "0");
const md = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const linesOf = r => Object.values(r.lines || {});
const isCancelled = r => r.status === "cancelled";

/** 依頼の進み具合。os = この依頼から事務所が作った注文（取り消した注文は数えない） */
function progress(r, os = []) {
  if (isCancelled(r)) return { step: 0, label: r.cancelledBy ? "事務所が取り消した" : "取り消した" };   // 事務所が取り消したときは cancelledBy がある（10/14）
  const act = os.filter(o => o.status !== "cancelled");
  // 品物を全部「注文しない」にした依頼（11/10。事務所が、ほかで手配したときなど）
  const all = Object.values(r.lines || {}), skipped = all.filter(l => l && l.skip).length;
  // 工場の在庫から全部出した品物（12/4）：注文はしない。現場が伊予工場に取りに来る
  const stocked = all.filter(l => l && l.stock && Number(l.stock.qty) >= Number(l.qty)).length;
  if (!act.length && stocked && stocked + skipped === all.length) return { step: 3, label: zkPickup(all.find(l => l && l.stock)) };
  if (!act.length) return skipped && skipped === all.length ? { step: 2, label: "事務所：注文しないにした" } : { step: 1, label: "事務所で確認中" };
  const names = [...new Set(act.map(o => o.supplierName))].join("・");
  const orderedAt = Math.min(...act.map(o => o.orderedAt || Infinity));
  const arrived = act.filter(o => o.status === "arrived" || o.status === "billed");
  // 全部注文して、その注文が全部届いたら「届いた」
  if (r.status === "ordered" && arrived.length === act.length) {
    // 届け先：事務所が注文のときに変えた（手で書いた所も。11/27）ら、その届け先。注文ごとにちがえば依頼の届け先
    const pls = [...new Set(arrived.map(o => o.basho || r.basho || ""))];
    return { step: 3, label: `届いた（${(pls.length === 1 ? pls[0] : r.basho) || "届け先"}）${all.some(l => l && l.stock && Number(l.stock.qty) > 0) ? `・在庫の分は${zkPlace(all.find(l => l && l.stock && Number(l.stock.qty) > 0))}に取りに来てください` : ""}`, orderedAt, arrivedAt: Math.max(...arrived.map(o => o.arrivedAt || 0)) };
  }
  const some = act.some(o => o.status === "wait" && lineStates(o).some(x => x.st === "a" || x.st === "p"));   // 品物ごとに一部届いた（12/11）
  const label = r.status !== "ordered" ? "一部を注文した" : arrived.length || some ? "一部が届いた" : "事務所が注文した";
  // 材料屋がアプリで受けた注文は「○日に届く予定」（2回目・2-3）。いくつもあるときは、いちばんおそい日
  const plans = act.filter(o => deliverPlan(o)).map(o => o.deliverDate).sort();
  return { step: 2, label: `${label}（${names}）${plans.length ? `・${kibouText(plans[plans.length - 1])} 届く予定` : ""}`, orderedAt };
}
/** 工場の在庫から出した品物（12/4 持ち主：現場が伊予工場に取りに来る）。どこの工場かは、品物の「在庫から」の印の place（届け先の一覧の番号） */
const ZK_PLACES = { p1: "松前工場", p2: "伊予工場", p3: "東方工場" };
const zkPlace = l => ZK_PLACES[(l && l.stock && l.stock.place) || "p2"] || "工場";
const zkPickup = l => `工場の在庫から出します（${zkPlace(l)}に取りに来てください）`;
/* ---------- 工事で見る（12/9）：写しの品物のようす ----------
   s：c＝事務所で確認中・w＝注文した・p＝一部届いた・a＝届いた・z＝工場の在庫から（全部）・n＝事務所：注文しない・x＝事務所が取り消した（12/11）
   wl＝まだのわけ（納期おくれ 12/18ごろ。オレンジの札）・cxr＝一部届いて、のこりは取り消し
   zq・zp＝工場の在庫から出した数と工場（のこりは s のようす）。functions/kouji.js と同じ */
const KJ_HOW = { app: "アプリで", tel: "電話・LINE で", kakou: "加工品（事務所）", nouhin: "納品書から（事務所）", mitsumori: "見積から（事務所）", mekki: "めっき（事務所）" };
const kjWait = l => l.s === "c" || l.s === "w" || l.s === "p";
const kjGot = l => l.s === "a" || l.s === "z";
function kjState(l) {
  const u = l.u || "", want = Number(l.q) - (Number(l.zq) || 0);
  const b = l.s === "c" ? { cls: "s1", text: "事務所で確認中（まだ注文していない）" }
    : l.s === "w" ? { cls: "s2", text: `注文した・まだ届いていない${kjDay(l.plan) ? `（${kjDay(l.plan)} 届く予定）` : ""}`, tag: l.wl || "" }
    : l.s === "p" ? { cls: "s2", text: `一部届いた（${fmtQty(l.gq)}${u}／${fmtQty(want)}${u}）`, tag: l.wl || "" }
    : l.s === "a" ? { cls: "s3", text: `届いた${l.d ? " " + md(l.d) : ""}${l.p ? `（${l.p}）` : ""}${l.cxr ? `・${fmtQty(l.gq)}${u}だけ（のこりは事務所が取り消し）` : ""}` }
    : l.s === "z" ? { cls: "s3", text: `工場の在庫から出します（${l.zp || "工場"}に取りに来てください）` }
    : l.s === "n" ? { cls: "s0", text: "事務所：注文しない" }
    : l.s === "x" ? { cls: "s0", text: "事務所：取り消し" }
    : { cls: "s1", text: "" };
  // 一部だけ工場の在庫から：2行に分ける（上＝在庫の分、下＝のこりのようす）
  if (l.zq && l.s !== "z") return { cls: b.cls, text: `のこり ${fmtQty(want)}${u}：${b.text}`, tag: b.tag, pre: `在庫から ${fmtQty(l.zq)}${u}：${l.zp || "工場"}に取りに来てください` };
  return b;
}
/** 届く予定の日 YYYY-MM-DD → m/d */
const kjDay = s => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(s || "")); return m ? `${Number(m[1])}/${Number(m[2])}` : ""; };
/** さがす字をそろえる（全角・半角、大文字・小文字、空白を見ない） */
const kjNorm = s => String(s ?? "").normalize("NFKC").toUpperCase().replace(/\s+/g, "");
/** 品物の字（半角カナは全角に。かっこなどの全角はそのまま）。さがした字があれば色をつける
 *  色をつける所は、全角の英数字を半角に・大文字にしてくらべる（字の数が変わらないように） */
const kjFold = s => s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).toUpperCase();
function kjMark(text, q) {
  const t = zenkana(String(text ?? "")), w = kjFold(zenkana(String(q ?? "")).trim());
  const i = w ? kjFold(t).indexOf(w) : -1;
  return i < 0 ? esc(t) : esc(t.slice(0, i)) + "<mark>" + esc(t.slice(i, i + w.length)) + "</mark>" + esc(t.slice(i + w.length));
}

/** 品物ごとのようす（lid＝品物の番号。注文の品物も同じ番号） */
function lineStatus(l, os, r, lid) {
  if (l.skip) return { cls: "s0", text: `事務所：注文しない${l.skip.why ? `（${l.skip.why}）` : ""}` };   // 11/10
  const zs = l.stock && Number(l.stock.qty) > 0 ? l.stock : null;
  if (zs && Number(zs.qty) >= Number(l.qty)) return { cls: "s3", text: zkPickup(l) };
  if (zs) {   // 一部だけ在庫から：在庫の分と、のこりの注文のようす
    const b = lineStatus({ ...l, stock: null, qty: Number(l.qty) - Number(zs.qty) }, os, r, lid);
    return { cls: b.cls, text: `在庫から ${fmtQty(zs.qty)}${l.unit}（${zkPlace(l)}に取りに来てください）・のこり ${fmtQty(Number(l.qty) - Number(zs.qty))}${l.unit}：${b.text}` };
  }
  const o = l.orderId && os.find(x => x.id === l.orderId && x.status !== "cancelled");
  if (!o) return { cls: "s1", text: "事務所で確認中" };
  // 品物ごとの「届いた／まだ／取り消し」（12/11）
  const x = lid ? lineStates(o).find(y => y.lid === lid) : null, ol = x ? x.l : null;
  if (x && x.st === "x") return { cls: "s0", text: "事務所：取り消し" };
  if (o.status === "arrived" || o.status === "billed" || (x && x.st === "a")) return { cls: "s3", text: `届いた（${o.basho || r.basho || "届け先"}）${x && x.cxRest ? `・${fmtQty(x.got)}${ol.unit}だけ（のこりは事務所が取り消し）` : ""}` };   // 注文の届け先（事務所が変えたら、その届け先。11/27）
  const wl = waitText(ol);
  if (x && x.st === "p") return { cls: "s2", text: `注文ずみ（${o.supplierName}）・一部届いた（${fmtQty(x.got)}${ol.unit}／${fmtQty(x.want)}${ol.unit}）${wl ? "・" + wl : ""}` };
  return { cls: "s2", text: `注文ずみ（${o.supplierName}）・${deliverPlan(o) ? `${deliverPlan(o)} に届く予定` : "まだ届いていない"}${wl ? "・" + wl : ""}` };
}

export function startGenbaApp(main, me) {
  const st = {
    tab: "tanomu", cat: "", catalog: null, jobs: null, kaisha: {}, places: null, sups: null,
    cart: loadCart(), sending: false, last: null,
    reqs: null,   // 自分が送った依頼 [{id, …}]（新しい順）
    orders: [],   // 自分の依頼から事務所が作った注文
    kj: null,     // 工事で見るの写し {注番: 写し}（タブを開いたときに読みはじめる。読めないときは {} と kjErr）
    kjErr: "",
    zv: {},   // 工場の在庫の写し { 工場: 写し }（画面を開いたときに読みはじめる。undefined＝まだ・null＝見せていない）
    zvErr: "",
  };
  // 工場の在庫（12/10）：zvOn＝写しがある工場（職人さんに見せる がオン）・zvUi＝見るだけの画面の、工場・種類のタブ・まとめた行・さがす字・品物順／棚ごと
  const zvOn = new Set();
  let zvWatching = false;
  const zvUi = { place: "", tab: "", grp: "", q: "", view: "name" };
  // 工事で見る：kjCb＝開いている工事（"" なら工事をえらぶ画面）・kjQ＝工事をさがす字・kjOwner＝担当でしぼる・kjF＝全部／まだ／届いた・kjJq＝工事の中でさがす字
  let kjCb = "", kjQ = "", kjOwner = "", kjF = "all", kjJq = "", kjMore = false, kjWatching = false;
  const ordersFor = reqId => st.orders.filter(o => o.reqId === reqId);
  let picker = null, nippoRow = null, askDel = "";
  let chkOpen = false;   // 「送ったもの」の「つながりのたしかめ」を開いているか（かきなおしても開いたまま。11/2）
  // 開きなおしたとき（iPhone のホーム画面のアプリは、写真・ほかのアプリからもどると開きなおすことがある）は、
  // 見ていたタブと位置にもどす（30分以内。11/2 持ち主「画面が勝手に上に飛ぶ」）。データが来て画面がのびてから、その位置へ
  const PLACE_KEY = "yotsuba-zairyo-genba-place";
  let pendingY = null;
  try {
    const p = JSON.parse(localStorage.getItem(PLACE_KEY) || "null");
    if (p && Date.now() - p.at < 30 * 60 * 1000 && ["tanomu", "sent", "cart", "kouji", "zaiko"].includes(p.tab)) { st.tab = p.tab; pendingY = p.y > 0 ? p.y : null; kjCb = p.tab === "kouji" ? String(p.kj || "") : ""; }
  } catch (err) { }
  const savePlace = () => { try { localStorage.setItem(PLACE_KEY, JSON.stringify({ tab: st.tab, y: Math.round(window.scrollY), at: Date.now(), ...(st.tab === "kouji" && kjCb ? { kj: kjCb } : {}) })); } catch (err) { } };
  document.addEventListener("visibilitychange", () => { if (document.hidden) savePlace(); });
  window.addEventListener("pagehide", savePlace);
  const stopPending = () => { pendingY = null; };   // さわったら、もうもどさない（8秒たっても）
  for (const ev of ["touchstart", "wheel", "keydown"]) window.addEventListener(ev, stopPending, { once: true, passive: true });
  setTimeout(stopPending, 8000);
  let catChosen = false;   // 種類のタブを自分でえらんだか（えらんでいなければ、★いつもの があればそれを出す）
  try { st.cat = localStorage.getItem(CAT_KEY) || ""; catChosen = !!st.cat; } catch (err) { }

  main.innerHTML = `
    <div class="g-tools" id="gTools"><button type="button" class="btn websearch" id="webBtn">🔍 ネットでさがす</button><button type="button" class="btn websearch" id="zvBtn" hidden>🏭 工場の在庫</button></div>
    <div class="ph-tabs three" role="tablist" aria-label="画面">
      <button type="button" role="tab" data-gtab="tanomu">たのむ</button>
      <button type="button" role="tab" data-gtab="sent">送ったもの</button>
      <button type="button" role="tab" data-gtab="kouji">工事で見る</button>
    </div>
    <div id="gBody" class="stack"></div>
    <div id="cartBar" class="cartbar" hidden></div>`;
  const body = $("#gBody", main), bar = $("#cartBar", main);
  // 届け先の知らせ（12/16 野村さん 案A）：メモ・品物のメモに「東方工場」など、ほかの届け先の名前があって、届け先がいちばん上のままなら知らせる（勝手には切りかえない）
  const ph = wirePlaceHint(main, { attr: "basho", list: () => placeList(), cur: () => bashoId(), inputs: "#cMemo",
    texts: () => [["メモ", ($("#cMemo", body) || {}).value ?? st.cart.form.memo], ...st.cart.lines.map(l => ["品物のメモ", l.note])] });

  function draw() {
    const shown = st.tab === "cart" || st.tab === "done" ? "tanomu" : st.tab;
    main.querySelectorAll(".ph-tabs [data-gtab]").forEach(b => b.setAttribute("aria-selected", b.dataset.gtab === shown));
    picker = null;
    nippoRow = null;
    if (st.tab === "tanomu") body.innerHTML = tanomuHTML();
    else if (st.tab === "cart") { body.innerHTML = cartHTML(); mountPicker(); }
    else if (st.tab === "done") body.innerHTML = doneHTML();
    else if (st.tab === "kouji") { watchKouji(); body.innerHTML = kjCb ? kjJobHTML() : kjListHTML(); }
    else if (st.tab === "zaiko") { watchZv(); body.innerHTML = zvBodyHTML(); }
    else { body.innerHTML = sentHTML(); mountChecks(); }
    bar.hidden = st.tab !== "tanomu";
    bar.innerHTML = barHTML();
    if (pendingY != null && document.documentElement.scrollHeight - window.innerHeight >= pendingY - 2) { window.scrollTo(0, pendingY); pendingY = null; }
  }
  // データが変わったときのかきなおし：見ていたカード・品物を同じ高さにのこす（js/common.js の keepPlace。タブを押したときは、ふつうの draw）
  const redraw = () => keepPlace(body, "[data-sent],[data-item],[data-kouji],[data-kgrp]", draw);

  /* ---------- たのむ ---------- */
  /** ★いつもの：自分が送った品物（品物・品名・メモが同じものをまとめる）を、多い順に12こまで */
  function favList() {
    if (!st.catalog || !st.reqs) return [];
    const m = new Map();
    // 古い順に見て、数・単位は「いちばん新しいとき」のものにする
    for (const r of st.reqs.slice().reverse()) {
      if (isCancelled(r)) continue;
      for (const l of linesOf(r)) {
        const it = st.catalog.item.get(l.key);
        if (!it) continue;   // 品物一覧から消えた品物は出さない
        const vals = { ...(l.vals || {}) };
        dropHidden(it, vals);   // 出さない行の値は品名に入れない（FSGP の厚さ など。11/5）
        const spec = buildSpec(it, vals);
        const k = `${l.key}|${spec}|${l.note || ""}`;
        const cur = m.get(k);
        if (cur) Object.assign(cur, { n: cur.n + 1, qty: l.qty, unit: l.unit, at: r.sentAt });
        else m.set(k, { key: l.key, vals: { ...(l.vals || {}) }, note: l.note || "", qty: l.qty, unit: l.unit, n: 1, spec, catName: it.catName, at: r.sentAt });
      }
    }
    return [...m.values()].sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 12);
  }

  function tanomuHTML() {
    if (!st.catalog) return '<p class="muted">品物の一覧を読んでいます…</p>';
    const cats = st.catalog.cats;
    if (!cats.length) return '<p class="warn">品物の一覧が、まだありません。事務所に知らせてください。</p>';
    const favs = favList();
    if (!catChosen && favs.length) st.cat = "fav";
    if (!(st.cat === "fav" && favs.length) && !cats.some(c => c.id === st.cat)) st.cat = favs.length ? "fav" : cats[0].id;
    const tabs = `
      <div class="cats" role="tablist" aria-label="物の種類">
        ${favs.length ? `<button type="button" role="tab" data-cat="fav" aria-selected="${st.cat === "fav"}">★<wbr>いつもの</button>` : ""}
        ${cats.map(c => `<button type="button" role="tab" data-cat="${esc(c.id)}" aria-selected="${c.id === st.cat}">${esc(c.name).replace(/・/g, "・<wbr>")}</button>`).join("")}
      </div>`;
    if (st.cat === "fav") {
      return tabs + `
        <p class="hint">${esc(me.name)}さんが前に送った物です。押すと同じ内容が出てくるので、数を直してカートに入れられます。</p>
        <div class="favs">${favs.map((f, i) => `
          <button type="button" class="fav" data-fav="${i}">
            <span class="f-spec">${esc(f.spec + (f.note ? " " + f.note : ""))}</span>
            <span class="f-meta">${esc(f.catName)}・前回 ${esc(fmtQty(f.qty))}${esc(f.unit)}・${f.n}回</span>
            <span class="f-add" aria-hidden="true">＋</span>
          </button>`).join("")}</div>`;
    }
    const cat = cats.find(c => c.id === st.cat);
    return tabs + `
      <div class="tiles">${cat.items.map(it => {
        // 配管用ボルト・ナット（フランジ用。12/5）から入れた行は、六角ボルトでなく、そちらに数える
        const key = `${cat.id}:${it.id}`, n = st.cart.lines.filter(l => (l.fb ? l.fb.item === key : l.key === key)).length;
        return `
          <button type="button" class="tile" data-item="${esc(key)}">
            <span class="t-name">${esc(it.name).replace(/・/g, "・<wbr>")}</span>
            <span class="t-sub">${esc(it.sub || "")}</span>
            ${n ? `<span class="t-in" aria-label="カートに${n}点">${n}</span>` : ""}
          </button>`;
      }).join("")}</div>`;
  }

  function barHTML() {
    const n = st.cart.lines.length;
    return n
      ? `<span class="cb-count"><span>カート</span><span class="num">${n}</span><span>点</span></span>
         <button type="button" class="btn primary big" data-gtab="cart">注文に進む</button>`
      : `<span class="cb-empty">品物をえらんで、カートに入れてください</span>
         <button type="button" class="btn primary" disabled>注文に進む</button>`;
  }

  /* ---------- カートと送る ---------- */
  const placeList = () => Object.entries(st.places || {}).filter(([, p]) => !p.hidden).sort(byOrder);
  const supList = () => Object.entries(st.sups || {}).filter(([, s]) => !s.hidden).sort(byOrder);
  /** 届け先：えらんでいなければ、いちばん上（並び順のはじめ） */
  function bashoId() {
    const list = placeList(), f = st.cart.form;
    if (!list.some(([id]) => id === f.bashoId)) f.bashoId = list.length ? list[0][0] : "";
    return f.bashoId;
  }

  function cartHTML() {
    const lines = st.cart.lines, f = st.cart.form;
    if (!lines.length) {
      return `<button type="button" class="back" data-gtab="tanomu">‹ 品物をえらぶ</button>
        <p class="empty">カートは空です。<br>「たのむ」から品物をえらんでください。</p>`;
    }
    const today = ymd(0), tom = ymd(1);
    const custom = f.kibou !== "最短" && f.kibou !== today && f.kibou !== tom;
    const bid = bashoId();
    return `
      <button type="button" class="back" data-gtab="tanomu">‹ 品物をえらぶ にもどる</button>
      <h2 class="h-cart">カートの中身（${lines.length}点）</h2>
      <ul class="cartlist">${lines.map(l => `
        <li>
          <span class="cl-spec">${esc(l.spec)}${l.note ? `<span class="cl-note">${esc(l.note)}</span>` : ""}${(l.photos && l.photos.length) || l.link
            ? `<span class="cl-note">${[l.photos && l.photos.length ? `写真${l.photos.length}枚` : "", l.link ? "リンクあり" : ""].filter(Boolean).join("・")}</span>` : ""}</span>
          <span class="cl-qty">${esc(fmtQty(l.qty))}<small>${esc(l.unit)}</small></span>
          <span class="cl-act">
            <button type="button" class="linkbtn" data-cedit="${esc(l.uid)}">なおす</button>
            <button type="button" class="linkbtn muted" data-cdel="${esc(l.uid)}">${askDel === l.uid ? "もう一度押すとけします" : "けす"}</button>
          </span>
        </li>`).join("")}</ul>

      <section class="card"><div id="kouji"></div><p class="err" id="eJob"></p></section>

      <section class="card ph-sec"><h3>いつほしい？</h3>
        <div class="pick" id="kibouPick">
          <button type="button" data-kibou="最短" aria-pressed="${f.kibou === "最短"}">最短</button>
          <button type="button" data-kibou="${today}" aria-pressed="${f.kibou === today}">今日</button>
          <button type="button" data-kibou="${tom}" aria-pressed="${f.kibou === tom}">あした</button>
          <button type="button" data-kibou="__date" aria-pressed="${custom}">${custom ? esc(kibouText(f.kibou)) : "日付をえらぶ"}</button>
        </div>
        <input id="cDate" class="inp" type="date" min="${today}" aria-label="ほしい日" hidden>
      </section>

      <section class="card ph-sec"><h3>どこに届ける？</h3>
        <div class="pick grid2" id="bashoPick">${st.places === null ? '<p class="muted">読んでいます…</p>'
          : placeList().map(([id, p]) => `<button type="button" data-basho="${esc(id)}" aria-pressed="${id === bid}">${esc(p.name)}</button>`).join("")}</div>
        <div data-phbox="basho">${ph.html()}</div>
      </section>

      <section class="card ph-sec"><h3>材料屋にもう連絡した？</h3>
        <div class="pick grid2">
          <button type="button" data-contact="no" aria-pressed="${!f.contactOn}">まだ（事務所におまかせ）</button>
          <button type="button" data-contact="yes" aria-pressed="${f.contactOn}">電話などで連絡した</button>
        </div>
        <div id="contactSup" class="ph-sec"${f.contactOn ? "" : " hidden"}>
          <span class="jobs-label">どこに連絡しましたか？</span>
          <div class="pick">${supList().map(([id, s]) => `<button type="button" data-csup="${esc(id)}" aria-pressed="${f.contacted === id}">${esc(s.name)}</button>`).join("")}</div>
        </div>
        <p class="err" id="eContact"></p>
      </section>

      <section class="card ph-sec"><h3>メモ（あれば）</h3>
        <textarea id="cMemo" class="inp ta" rows="2" maxlength="500" placeholder="例　ミルシートお願いします">${esc(f.memo)}</textarea>
      </section>

      <p class="err" id="eSend" role="alert"></p>
      <button type="button" class="btn primary big full" id="sendBtn"${st.sending ? " disabled" : ""}>${st.sending ? "送っています…" : "事務所に送る"}</button>
      <p class="hint center">送ると、事務所が材料屋をえらんで注文します。</p>`;
  }

  function mountPicker() {
    const el = $("#kouji", body);
    if (!el) return;
    picker = jobPicker(el, {
      me: me.name,
      kaishaName: ch => (st.kaisha[String(ch).slice(0, 2)] || {}).name || "",
      recent: recentMap,
      value: st.cart.job || undefined,
      onChange: v => {
        st.cart.job = v;
        // 固定の注番（日報の常設）で、件名に届け先の名前が入っているとき（例：工場）は、届け先もそこにする
        const j = !v.typed && st.jobs && st.jobs.all.get(v.chuban);
        const p = j && j.fixed && placeList().find(([, x]) => j.kenmei.includes(x.name));
        if (p && st.cart.form.bashoId !== p[0]) { st.cart.form.bashoId = p[0]; paintPicks(); }
        const e = $("#eJob", body);
        if (e) e.textContent = "";
        saveCart(st.cart);
      },
    });
    if (st.jobs) picker.setJobs(st.jobs);
  }

  /** 自分が最近たのんだ工事 {注番: {mine: 日時}}（「どの工事？」の並びに使う。取り消したものは入れない） */
  function recentMap() {
    const m = {};
    for (const r of st.reqs || []) {
      if (isCancelled(r) || !r.sentAt) continue;
      const at = new Date(r.sentAt).toISOString();
      if (!m[r.chuban] || at > m[r.chuban].mine) m[r.chuban] = { mine: at };
    }
    return m;
  }

  /** いつ・どこ・連絡のボタンだけ、えらんだ印をつけなおす（「どの工事？」をかきなおさないように） */
  function paintPicks() {
    const f = st.cart.form, today = ymd(0), tom = ymd(1);
    const custom = f.kibou !== "最短" && f.kibou !== today && f.kibou !== tom;
    body.querySelectorAll("[data-kibou]").forEach(b => {
      if (b.dataset.kibou === "__date") { b.setAttribute("aria-pressed", custom); b.textContent = custom ? kibouText(f.kibou) : "日付をえらぶ"; }
      else b.setAttribute("aria-pressed", b.dataset.kibou === f.kibou);
    });
    body.querySelectorAll("[data-basho]").forEach(b => b.setAttribute("aria-pressed", b.dataset.basho === f.bashoId));
    body.querySelectorAll("[data-contact]").forEach(b => b.setAttribute("aria-pressed", (b.dataset.contact === "yes") === f.contactOn));
    body.querySelectorAll("[data-csup]").forEach(b => b.setAttribute("aria-pressed", b.dataset.csup === f.contacted));
    const cs = $("#contactSup", body);
    if (cs) cs.hidden = !f.contactOn;
  }

  async function send() {
    const f = st.cart.form, e = id => $(id, body);
    ["#eJob", "#eContact", "#eSend"].forEach(id => { if (e(id)) e(id).textContent = ""; });
    const jobErr = picker ? picker.check() : "どの工事の材料か、えらんでください";
    if (jobErr) { e("#eJob").textContent = jobErr; e("#kouji").scrollIntoView({ block: "center" }); return; }
    if (f.contactOn && !(st.sups || {})[f.contacted]) { e("#eContact").textContent = "連絡した材料屋をえらんでください"; e("#eContact").scrollIntoView({ block: "center" }); return; }
    if (!st.cart.lines.length) return;

    const job = picker.value();
    const j = !job.typed && st.jobs ? st.jobs.all.get(job.chuban) : null;
    const place = (st.places || {})[bashoId()];
    const lines = {};
    for (const l of st.cart.lines) {
      lines[l.uid] = { key: l.key, cat: l.cat, name: l.name, vals: l.vals || {}, spec: l.spec, note: l.note || "", qty: Number(l.qty), unit: l.unit };
      if (l.photos && l.photos.length) lines[l.uid].photos = l.photos;
      if (l.link) lines[l.uid].link = l.link;
    }
    const req = {
      chumonsha: me.name,
      uid: auth.currentUser.uid,
      chuban: job.chuban,
      kenmei: j ? j.kenmei : job.kenmei,
      tantou: j ? j.tantou : "",
      typed: !!job.typed,
      kibou: f.kibou || "最短",
      basho: place ? place.name : "",
      bashoId: place ? bashoId() : "",
      contacted: f.contactOn ? f.contacted : "",
      contactedName: f.contactOn ? st.sups[f.contacted].name : "",
      memo: (f.memo || "").trim(),
      sentAt: serverTimestamp(),
      status: "sent",
      lines,
    };

    st.sending = true;
    const btn = e("#sendBtn");
    btn.disabled = true;
    btn.textContent = "送っています…";
    // 電波が弱いと、送り終わるまで時間がかかる（データベースが届いたと返すまで待つ）
    const slow = setTimeout(() => { if (st.sending && e("#sendBtn")) e("#sendBtn").textContent = "送っています…（電波が弱いようです。このまま待ってください）"; }, 6000);
    try {
      const r = await push(ref(db, "zairyo/requests"), req);
      st.last = { id: r.key, chuban: req.chuban, kenmei: req.kenmei, n: st.cart.lines.length };
      st.cart = { lines: [], job: null, form: newForm() };
      saveCart(st.cart);
      st.tab = "done";
      draw();
      window.scrollTo(0, 0);
    } catch (ex) {
      if (e("#eSend")) e("#eSend").textContent = "送れませんでした。" + errorText(ex);
      if (e("#sendBtn")) { e("#sendBtn").disabled = false; e("#sendBtn").textContent = "事務所に送る"; }
    } finally {
      clearTimeout(slow);
      st.sending = false;
    }
  }

  function doneHTML() {
    const r = st.last;
    return `
      <section class="card done-screen">
        <div class="ok" aria-hidden="true">✓</div>
        <h2>事務所に送りました</h2>
        ${r ? `<p><span class="chuban">${esc(r.chuban)}</span>　${esc(zenkana(r.kenmei))}<br>${r.n}点</p>` : ""}
        <p class="muted">事務所が材料屋に注文します。届いたら「送ったもの」で分かります。</p>
        <div class="btns">
          <button type="button" class="btn primary big" data-gtab="sent">送ったものを見る</button>
          <button type="button" class="btn big" data-gtab="tanomu">続けてたのむ</button>
        </div>
      </section>`;
  }

  /* ---------- 工事で見る（12/9 野村さん 案A。見本 docs/mihon/kouji-miru-mihon.html） ----------
     工事をえらぶ（日報の工事。担当でしぼる・注番・件名・会社名・品物の名前でさがす）→ その工事の中身（たのんだまとまりごと・新しい順。全部／まだ／届いた・品物でさがす） */
  /** 写しを読みはじめる（タブを開いたときに1回だけ。ルールで、現場のスマホと事務所だけが読める） */
  /* ---------- 工場の在庫（見るだけ。12/10 野村さん【2】②） ---------- */
  /** 上の「🏭 工場の在庫」：写しがあるとき（職人さんに見せる がオン）だけ出す */
  function paintZvBtn() {
    const b = $("#zvBtn", main), g = $("#gTools", main);
    if (b) b.hidden = !zvOn.size;
    if (g) g.classList.toggle("two", zvOn.size > 0);
  }
  // ふだんは写しの品物の数（n）だけを見る（オフのときは写しがなく、ない）
  for (const p of ZK_FACTORIES) onValue(ref(db, `zairyo/export/zaiko/${p}/n`), s => { if (s.exists()) zvOn.add(p); else zvOn.delete(p); paintZvBtn(); }, () => { zvOn.delete(p); paintZvBtn(); });
  function watchZv() {
    if (zvWatching) return;
    zvWatching = true;
    for (const p of ZK_FACTORIES) onValue(ref(db, `zairyo/export/zaiko/${p}`), s => { const was = !!st.zv[p]; st.zv[p] = s.val(); st.zvErr = ""; if (st.tab === "zaiko") zvRedraw(was !== !!st.zv[p]); },
      ex => { st.zv[p] = null; st.zvErr = errorText(ex); if (st.tab === "zaiko") zvRedraw(true); });
  }
  const zvAny = () => ZK_FACTORIES.some(p => st.zv[p]);
  function zvBodyHTML() {
    if (ZK_FACTORIES.some(p => st.zv[p] === undefined)) return `<p class="muted">読んでいます…</p>`;
    if (!zvAny() && st.zvErr) return `<p class="err">工場の在庫を読めませんでした（${esc(st.zvErr)}）</p>`;
    if (!zvAny()) return `<div class="block"><h3>工場の在庫</h3><p>今は、工場の在庫を見られません（在庫の係が「職人さんに見せる」をオフにしています）。</p>
      <div class="row"><button type="button" class="btn" data-gtab="tanomu">たのむ にもどる</button></div></div>`;
    return zvHTML(st.zv, st.catalog, zvUi);
  }
  /** さがす字を打ったとき・データが変わったとき：一覧とタブと「さいごに変わった」だけかきなおす（さがす欄から出ないように） */
  function paintZv() {
    const L = $("#zvList", body);
    if (!L || !zvAny()) return draw();
    L.innerHTML = zvListHTML(st.zv, st.catalog, zvUi);
    const T = $("#zvTabs", body); if (T) T.innerHTML = zvTabsHTML(st.zv, st.catalog, zvUi);
    const A = $("#zvAt", body); if (A) A.textContent = zvAtText(st.zv, zvUi);
    main.querySelectorAll('.zk-place [data-zk="place"]').forEach(b => { const n = b.querySelector("small"); if (n) n.textContent = `${Object.keys((st.zv[b.dataset.v] || {}).items || {}).length}種類`; });
  }
  /** データが変わったとき：見ていた品物・まとめた行を同じ高さにのこす */
  const zvRedraw = (all = false) => (all ? draw() : keepPlace(body, "[data-zvi],[data-g]", paintZv));   // all＝見せている工場がふえた・へった（12/25）
  // 見るだけの画面の中で押したとき（種類のタブ・まとめた行・品物順／棚ごと）
  body.addEventListener("click", e => {
    if (st.tab !== "zaiko") return;
    const t = e.target.closest("[data-zk]");
    if (t && zvClick(t, zvUi)) draw();
  });

  function watchKouji() {
    if (kjWatching) return;
    kjWatching = true;
    onValue(ref(db, "zairyo/export/kouji"), s => { st.kj = s.val() || {}; st.kjErr = ""; if (st.tab === "kouji") kjRedraw(); },
      ex => { st.kj = {}; st.kjErr = errorText(ex); if (st.tab === "kouji") kjRedraw(); });
  }
  /** データが変わったとき：さがす欄に入れている途中なら、一覧だけかきなおす（欄から出ないように） */
  function kjRedraw() {
    const a = document.activeElement;
    if (a && ((a.id === "kjQ" && !kjCb) || (a.id === "kjJq" && kjCb))) return paintKj();
    redraw();
  }
  function paintKj() {
    const box = kjCb ? $("#kjGroups", body) : $("#kjList", body);
    if (!box) return draw();
    keepPlace(body, "[data-kouji],[data-kgrp]", () => { box.innerHTML = kjCb ? kjGroupsHTML() : kjRowsHTML(); });
  }
  /** 工事をえらぶ画面にもどる：1つ前がその画面なら「← 戻る」と同じ（見ていた所にもどる）。ちがえば、いちばん上から */
  function kjBack() {
    const top = navPeek();
    if (top && top.tab === "kouji" && !top.kj && !top.sheet && navBack()) return;
    kjCb = ""; kjJq = "";
    draw();
    window.scrollTo(0, 0);
  }
  const kjKaisha = cb => { const k = st.kaisha[String(cb).slice(0, 2)]; return (k && k.name) || ""; };
  /** えらべる工事：日報の工事（常設も）＋写しがあって日報の一覧にない注番（終わった工事・手で書いた注番） */
  function kjJobs() {
    const jobs = st.jobs ? [...st.jobs.open, ...st.jobs.fixed] : [];
    const seen = new Set(jobs.map(j => j.chuban));
    for (const cb of Object.keys(st.kj || {})) {
      if (seen.has(cb)) continue;
      const j = st.jobs && st.jobs.all.get(cb);
      jobs.push({ chuban: cb, kenmei: (j && j.kenmei) || st.kj[cb].kenmei || "", tantou: (j && j.tantou) || "", note: j ? "日報で終わった工事" : "日報にない注番" });
    }
    return jobs;
  }
  const kjNameHit = (j, q) => kjNorm(`${j.chuban} ${zenkana(j.kenmei)} ${kjKaisha(j.chuban)}`).includes(q);
  // 品物を、たのんだのが新しい順に（さがして見つけた品物は、新しいものを先に出す）
  const kjLines = c => Object.values((c && c.g) || {}).filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0)).flatMap(g => Object.values(g.l || {}).filter(Boolean));
  function kjListHTML() {
    const jobs = kjJobs(), oc = {};
    jobs.forEach(j => { if (j.tantou) oc[j.tantou] = (oc[j.tantou] || 0) + 1; });
    const owners = Object.keys(oc).sort((a, b) => (oc[b] - oc[a]) || a.localeCompare(b, "ja"));
    if (kjOwner && !oc[kjOwner]) kjOwner = "";
    return `
      <section class="ph-sec">
        <h3>どの工事を見る？</h3>
        <p class="hint">えらんだ工事で、みんながたのんだ物と、届いたかどうかが見られます。金額は出ません。</p>
        ${st.kjErr ? `<p class="warn">工事で見るを読めませんでした（${esc(st.kjErr)}）。事務所に知らせてください。</p>` : ""}
        <div class="owners" aria-label="担当でしぼる">
          <button type="button" data-kowner="" aria-pressed="${kjOwner === ""}">すべて<span class="n">${jobs.length}</span></button>
          ${owners.map(o => `<button type="button" data-kowner="${esc(o)}" aria-pressed="${kjOwner === o}">${esc(o)}${o === me.name ? "<small>（自分）</small>" : ""}<span class="n">${oc[o]}</span></button>`).join("")}
        </div>
        <input id="kjQ" class="inp" type="search" placeholder="注番・件名・会社名・品物の名前でさがす" autocomplete="off" aria-label="注番・件名・会社名・品物の名前でさがす" value="${esc(kjQ)}">
        <div class="jobs" id="kjList">${kjRowsHTML()}</div>
      </section>`;
  }
  const KJ_FIRST = 15;   // ふだんは上の15件だけ（画面が長くならないように）。さがすときは全部
  function kjRowsHTML() {
    if (!st.kj) return '<p class="muted">読んでいます…</p>';   // 日報がまだ読めていなくても、写しのある工事は出す
    const q = kjNorm(kjQ);
    const list = kjJobs().filter(j => !kjOwner || j.tantou === kjOwner).map(j => {
      const c = st.kj[j.chuban] || null;
      const hits = q && c ? kjLines(c).filter(l => kjNorm(l.t).includes(q)) : [];
      return { j, c, ok: !q || kjNameHit(j, q), hits };
    }).filter(x => x.ok || x.hits.length);
    // たのんだ工事を、さいごにたのんだ順に上へ。ほかは注番の新しい順
    list.sort((a, b) => ((b.c && b.c.last) || 0) - ((a.c && a.c.last) || 0) || b.j.chuban.slice(2).localeCompare(a.j.chuban.slice(2)));
    if (!list.length) return '<p class="hint">あてはまる工事がありません。</p>';
    const rest = q || kjMore ? 0 : Math.max(0, list.length - KJ_FIRST);
    return list.slice(0, list.length - rest).map(({ j, c, hits }) => `
      <button type="button" class="kj${c ? "" : " none"}" data-kouji="${esc(j.chuban)}">
        <span class="chuban">${esc(j.chuban)}</span><span class="kenmei">${esc(zenkana(j.kenmei))}</span>
        <span class="jmeta">${[zenkana(kjKaisha(j.chuban)), j.tantou ? "担当 " + j.tantou : "", j.note || ""].filter(Boolean).map(esc).join("・")}</span>
        ${c ? `<span class="jcount">${Number(c.n) || 0}点・${Number(c.people) || 0}人${c.wait ? `・<span class="w">まだ ${Number(c.wait)}点</span>` : "・全部届いた"}${c.last ? `<span class="z">　さいごは ${md(c.last)}</span>` : ""}</span>`
          : '<span class="jcount"><span class="z">まだ、だれもたのんでいません</span></span>'}
        ${hits.length ? `<span class="jhit">${kjMark(hits[0].t, kjQ)}${hits.length > 1 ? `<span class="hint"> ほか${hits.length - 1}点</span>` : ""}</span>` : ""}
      </button>`).join("") + (rest ? `<button type="button" class="more" data-kmore>ほかの工事も見る（あと ${rest}件）</button>` : "");
  }
  function kjJobHTML() {
    const c = st.kj && st.kj[kjCb];
    const j = kjJobs().find(x => x.chuban === kjCb) || { chuban: kjCb, kenmei: (c && c.kenmei) || "" };
    const ls = kjLines(c), n = { all: ls.length, wait: ls.filter(kjWait).length, got: ls.filter(kjGot).length };
    return `
      <div class="kj-head">
        <button type="button" class="backlink" data-kback>← 工事をえらびなおす</button>
        <span class="chuban big">${esc(kjCb)}</span><span class="kenmei">${esc(zenkana(j.kenmei))}</span>
      </div>
      ${st.kj === null ? '<p class="muted">読んでいます…</p>'
        : !c ? `${st.kjErr ? `<p class="warn">工事で見るを読めませんでした（${esc(st.kjErr)}）。事務所に知らせてください。</p>` : ""}<p class="empty">この工事では、まだだれもたのんでいません。</p>`
        : `
      <div class="owners" aria-label="しぼる">
        <button type="button" data-kf="all" aria-pressed="${kjF === "all"}">全部<span class="n">${n.all}</span></button>
        <button type="button" data-kf="wait" aria-pressed="${kjF === "wait"}">まだ<span class="n">${n.wait}</span></button>
        <button type="button" data-kf="got" aria-pressed="${kjF === "got"}">届いた<span class="n">${n.got}</span></button>
      </div>
      <input id="kjJq" class="inp" type="search" placeholder="この工事の品物でさがす（例 M12）" autocomplete="off" aria-label="この工事の品物でさがす" value="${esc(kjJq)}">
      <div class="stack" id="kjGroups">${kjGroupsHTML()}</div>
      <p class="hint">金額・材料屋は出しません（アプリで送った自分の分の金額は、今までどおり「送ったもの」で見られます）。取り消した注文は出しません。</p>`}`;
  }
  function kjGroupsHTML() {
    const c = st.kj && st.kj[kjCb];
    if (!c) return "";
    const q = kjNorm(kjJq), today = md(Date.now());
    const keep = l => (kjF === "all" || (kjF === "wait" ? kjWait(l) : kjGot(l))) && (!q || kjNorm(l.t).includes(q));
    let lastDay = "";
    const html = Object.entries(c.g || {}).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).map(([gid, g]) => {
      const ls = Object.values(g.l || {}).filter(l => l && keep(l));
      if (!ls.length) return "";
      const day = g.at ? md(g.at) : "", dayRow = day && day !== lastDay ? `<div class="kj-day">${day === today ? "今日" : day}</div>` : "";
      lastDay = day;
      const allGot = Object.values(g.l || {}).every(l => l && (kjGot(l) || l.s === "n" || l.s === "x"));
      return dayRow + `
        <div class="kgrp${allGot ? " got" : ""}" data-kgrp="${esc(kjCb + "/" + gid)}">
          <div class="kgrp-top"><span class="kgrp-who">${g.who ? esc(g.who) + "さん" : "事務所"}${g.who && g.who === me.name ? '<span class="me">自分</span>' : ""}</span>
            <span class="kgrp-when">${g.at ? `${md(g.at)} ${hm(g.at)} ${g.how === "nouhin" ? "に入れた" : "にたのんだ"}` : ""}</span></div>
          <span class="kgrp-how">${esc(KJ_HOW[g.how] || "事務所")}</span>
          <ul class="kjl">${ls.map(l => { const s = kjState(l); return `
            <li class="${l.s === "n" ? "dim" : l.s === "x" ? "dim cx" : ""}"><span class="kt">${kjMark(l.t, kjJq)}</span><span class="q">${esc(fmtQty(l.q))}<small>${esc(l.u || "")}</small></span>${s.pre ? `<span class="st s3">${esc(s.pre)}</span>` : ""}<span class="st ${s.cls}">${esc(s.text)}${s.tag ? ` <span class="late-tag">${esc(s.tag)}</span>` : ""}</span></li>`; }).join("")}</ul>
        </div>`;
    }).join("");
    return html || '<p class="empty">あてはまる品物がありません。</p>';
  }

  /* ---------- 送ったもの ---------- */
  function sentHTML() {
    const list = st.reqs === null ? '<p class="muted">読んでいます…</p>'
      : !st.reqs.length ? `<p class="empty">${esc(me.name)}さんが送った注文は、まだありません。</p>`
      : st.reqs.map(r => {
        const pg = progress(r, ordersFor(r.id)), ls = linesOf(r);
        return `
          <button type="button" class="sent${isCancelled(r) ? " cx" : ""}${pg.step >= 3 ? " got" : ""}" data-sent="${esc(r.id)}">
            <span class="sent-top"><span>${md(r.sentAt)} ${hm(r.sentAt)} に送った</span><span>${ls.length}点</span></span>
            <span class="kouji"><span class="chuban">${esc(r.chuban)}</span><span class="kenmei">${esc(zenkana(r.kenmei))}</span></span>
            <span class="items">${esc(ls.map(lineText).join("\n"))}</span>
            <span class="sent-st s${pg.step}">${esc(pg.label)}</span>
            ${(() => { const mo = reqMoney(r, ordersFor(r.id)), w = mo.per.find(x => x.with); return !isCancelled(r) && mo.anyKnown
              ? `<span class="sent-money">金額 <b class="num">${yen(mo.total)}</b>円（税抜）${mo.allKnown ? "" : '<span class="hint">　ほかはまだ</span>'}${w ? `<span class="hint">　（${w.with.at ? `${md(w.with.at)} の注文` : "ほかの注文"}の納品書に、まとめて入っている分があります）</span>` : ""}</span>` : ""; })()}
          </button>`;
      }).join("");
    // つながりのたしかめ：かきなおしても開いたまま（前は、データが変わると閉じて、そのぶん画面が上にずれた。11/2 持ち主）
    return `
      <div class="sents">${list}</div>
      <details class="block hidbox" id="chkBox"${chkOpen ? " open" : ""}><summary>つながりのたしかめ</summary><ul class="checks" id="checks"></ul></details>`;
  }

  /** 金額（税抜）：材料屋ごとの材料費と合計。事務所が納品書・請求書から入れたもの */
  function moneyHTML(r, os) {
    if (isCancelled(r)) return "";
    const mo = reqMoney(r, os);
    if (!mo.per.length) return "";
    return `
      <div class="block"><h3>金額（税抜）</h3><dl class="dl yenlist">
        ${mo.per.map(x => `<dt>${esc(x.sup)}</dt><dd>${x.with ? `<b class="num">0</b>円<span class="hint">（${x.with.at ? `${md(x.with.at)} の注文` : "ほかの注文"}の納品書に、まとめて入っています）</span>`
          : x.amount != null ? `<b class="num">${yen(x.amount)}</b>円` : `<span class="hint">まだ（${x.status === "wait" ? "届いていない" : "納品書の金額待ち"}）</span>`}</dd>`).join("")}
        ${mo.per.length > 1 && mo.anyKnown ? `<dt>合計</dt><dd><b class="num big">${yen(mo.total)}</b>円${mo.allKnown ? "" : '<span class="hint">　ほかはまだ</span>'}</dd>` : ""}
      </dl><p class="hint">金額は、事務所が納品書や請求書から入れたものです。</p></div>`;
  }

  /** 送ったものの中身（下から出る）。事務所がまだ注文していなければ「取り消す」 */
  function openSent(id) {
    const r = (st.reqs || []).find(x => x.id === id);
    if (!r) return;
    st.sheet = { kind: "sent", id };   // 「← 戻る」でもどすため（11/28）
    const os = ordersFor(r.id), pg = progress(r, os), ls = linesOf(r);
    const canCancel = !isCancelled(r) && !r.ordered;
    const steps = [["送った", r.sentAt, pg.step >= 1], ["注文した", pg.orderedAt, pg.step >= 2], ["届いた", pg.arrivedAt, pg.step >= 3]];
    const html = `
      <div class="pw" id="sentWrap">
        <div class="panel-head"><div><span class="eyebrow">送ったもの　${md(r.sentAt)} ${hm(r.sentAt)}</span>
          <h2 id="panelTitle"><span class="chuban big">${esc(r.chuban)}</span></h2><span class="kenmei">${esc(zenkana(r.kenmei))}</span></div>
          <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
        ${isCancelled(r)
          ? `<div class="block"><p class="warn">${r.cancelledAt ? `${md(r.cancelledAt)} ${hm(r.cancelledAt)} に` : ""}${r.cancelledBy ? "事務所が" : ""}取り消しました${r.cancelReason ? `（理由：${esc(r.cancelReason)}）` : ""}</p></div>`
          : `<div class="block">
              <ol class="steps" style="--c:${pg.step >= 3 ? "var(--blue)" : "var(--amber)"}">${steps.map(([l, d, done]) => `<li class="${done ? "done" : ""}">${l}<span class="d">${done && d ? md(d) : ""}</span></li>`).join("")}</ol>
              <p class="center"><b>${esc(pg.label)}</b></p>
            </div>`}
        ${Object.keys(r.log || {}).length ? `<div class="block"><h3>事務所の記録</h3><ul class="loglist">${Object.values(r.log).filter(Boolean).sort((a, b) => (a.at || 0) - (b.at || 0)).map(x => `<li><span class="num">${x.at ? `${md(x.at)} ${hm(x.at)}` : ""}</span> ${esc(x.what || "")}</li>`).join("")}</ul></div>` : ""}
        <div class="block"><h3>品物</h3>
          <ul class="slines">${Object.entries(r.lines || {}).map(([lid, l]) => {
            const s = lineStatus(l, os, r, lid), lp = linePrice(l, lid, os);
            return `<li><span>${esc(lineText(l))}</span>${isCancelled(r) ? "" : `<span class="st ${s.cls}">${esc(s.text)}</span>`}${lp ? `<span class="lp">${esc(priceText(lp))}</span>` : ""}</li>`;
          }).join("")}</ul>
        </div>
        ${attachHTML(r.lines)}
        ${moneyHTML(r, os)}
        <div class="block"><dl class="dl">
          <dt>いつほしい</dt><dd>${esc(kibouText(r.kibou))}</dd>
          <dt>届け先</dt><dd>${esc(r.basho || "—")}${os.filter(o => o.status !== "cancelled" && o.basho && o.basho !== r.basho).map(o => `<br><span class="hint">${esc(o.supplierName)}：${esc(o.basho)}（事務所が変えました）</span>`).join("")}</dd>
          ${r.contactedName ? `<dt>連絡ずみ</dt><dd>${esc(r.contactedName)}</dd>` : ""}
          ${r.memo ? `<dt>メモ</dt><dd>${esc(r.memo)}</dd>` : ""}
        </dl></div>
        ${canCancel ? `
          <div class="cx-start" id="cxRow">
            <button type="button" class="btn danger full" id="cxBtn">この注文を取り消す</button>
            <span class="hint center">事務所が注文する前なら、取り消せます</span>
          </div>` : ""}
        <p class="err" id="cxErr" role="alert"></p>
      </div>`;
    openSheet(html, p => {
      const w = p.querySelector("#sentWrap");
      fillPhotos(w);
      w.addEventListener("click", async e => {
        const row = w.querySelector("#cxRow");
        if (e.target.id === "cxBtn") {
          // 1行目に文字、2行目に大きいボタン2つ
          row.className = "confirm";
          row.innerHTML = `<p class="confirm-q">本当に取り消しますか？</p>
            <div class="confirm-btns"><button type="button" class="btn danger" id="cxYes">取り消す</button><button type="button" class="btn" id="cxNo">やめる</button></div>`;
          row.scrollIntoView({ block: "nearest" });
          row.querySelector("#cxNo").focus({ preventScroll: true });
        } else if (e.target.id === "cxNo") {
          openSent(id);
        } else if (e.target.id === "cxYes") {
          e.target.disabled = true;
          e.target.textContent = "取り消しています…";
          try {
            await update(ref(db, `zairyo/requests/${id}`), { status: "cancelled", cancelledAt: serverTimestamp() });
            closeSheet();
            toast("注文を取り消しました");
          } catch (ex) {
            // 事務所がちょうど注文したときなどは、ルールで止まる
            w.querySelector("#cxErr").textContent = "取り消せませんでした。事務所がもう注文したかもしれません。事務所に知らせてください（" + errorText(ex) + "）";
            e.target.disabled = false;
            e.target.textContent = "取り消す";
          }
        }
      });
    });
  }
  /** つながりのたしかめ：開いているときだけ、たしかめる（前は、かきなおすたびに毎回たしかめていた。11/2） */
  function mountChecks() {
    const box = $("#chkBox", body);
    if (!box) return;
    const run = () => {
      const list = $("#checks", box);
      list.innerHTML = "";
      runChecks(list, { sw: true });
      nippoRow = checkRow(list, "日報の注番を読める");
      showNippo();
    };
    // 開いた形でかきなおしたときにも toggle が来るので、人が開け閉めしたときだけ（chkOpen とちがうとき）
    box.addEventListener("toggle", () => { if (box.open === chkOpen) return; chkOpen = box.open; if (box.open) run(); else nippoRow = null; });
    if (box.open) run();
  }
  function showNippo(err) {
    if (!nippoRow) return;
    if (err) nippoRow("bad", "読めません（" + errorText(err) + "）");
    else if (st.jobs) nippoRow("ok", `えらべる工事 ${st.jobs.open.length}件・固定の注番 ${st.jobs.fixed.length}件`);
    else nippoRow("wait", "読んでいます…");
  }

  /** カートに入れる（品物・★いつもの・ネットでさがす から） */
  function addLine(line) {
    st.cart.lines.push(line);
    saveCart(st.cart);
    draw();
    toast(`カートに入れました（${st.cart.lines.length}点）`);
  }
  /** カートの行をなおしたとき */
  const editLine = l => nl => { Object.assign(l, nl); saveCart(st.cart); draw(); toast("なおしました"); };

  /** ネットでさがす。見つけた物は「自由に書く」に品名を入れて開く（スクショをつけて、カートへ） */
  function openWeb(q0) {
    openWebSearch(q => {
      const free = st.catalog && ([...st.catalog.item.values()].find(x => x.key === "tool:free") || [...st.catalog.item.values()].find(x => x.free));
      if (!free) { toast("「自由に書く」が品物一覧にありません。事務所に知らせてください"); return; }
      openItem(st.catalog, free.key, { vals: { __free: q }, qty: 1, unit: free.unit || "個", note: "" }, addLine);
    }, q0);
  }

  /** 開きなおしたとき、書きかけ（品物の画面・ネットでさがす）があれば、その画面にそのままもどす */
  function restoreDraft() {
    const dr = loadDraft();
    if (!dr) return;
    if (dr.kind === "web") return openWeb(dr.q || "");
    if (dr.kind !== "item") return clearDraft();
    if (dr.editUid) {
      const l = st.cart.lines.find(x => x.uid === dr.editUid);
      if (!l) return clearDraft();   // なおしていたカートの行が、もうない
      return openItem(st.catalog, l.key, l, editLine(l), dr);
    }
    openItem(st.catalog, dr.key, null, addLine, dr);
  }

  /* ---------- 「← 戻る」とブラウザの戻る（js/modoru.js。11/28） ----------
     画面のようす：下のタブ・一覧の位置・開いていた「送ったもの」の中身。品物の画面・ネットでさがすは書きかけの画面（もどすときは閉じる） */
  const FORM = { kind: "form" };
  const sheetOn = () => { const sh = document.getElementById("sheet"); return !!(sh && !sh.hidden); };
  initNav({
    // 「事務所に送りました」の画面には、もどさない（もう一度送ったように見えないように）
    snapshot: () => { if (st.tab === "done") return null; return { tab: st.tab, y: window.scrollY, kj: st.tab === "kouji" ? kjCb : "", sheet: sheetOn() && st.sheet && st.sheet.kind === "sent" ? { ...st.sheet, py: (document.getElementById("panel") || {}).scrollTop || 0 } : null }; },
    isForm: () => sheetOn() && !!st.sheet && st.sheet.kind === "form",
    restore: x => {
      const kj = x.tab === "kouji" ? x.kj || "" : kjCb;   // 工事で見る：工事の中身 ⇔ 工事をえらぶ画面（12/9）
      if (st.tab !== x.tab || kj !== kjCb) { st.tab = x.tab; kjCb = kj; askDel = ""; draw(); }
      if (x.sheet && (st.reqs || []).some(r => r.id === x.sheet.id)) openSent(x.sheet.id); else closeSheet();
      const put = () => { window.scrollTo(0, x.y); const p = document.getElementById("panel"); if (x.sheet && p) p.scrollTop = x.sheet.py || 0; };
      put(); requestAnimationFrame(put);
    },
  });

  /* ---------- 押したとき ---------- */
  main.addEventListener("click", e => {
    const t = e.target.closest("[data-gtab],[data-cat],[data-item],[data-fav],[data-sent],[data-cedit],[data-cdel],[data-kibou],[data-basho],[data-contact],[data-csup],[data-kouji],[data-kback],[data-kf],[data-kowner],[data-kmore],#sendBtn,#webBtn,#zvBtn");
    if (!t || t.disabled) return;
    const d = t.dataset, f = st.cart.form;
    if (d.gtab) {
      // 下のタブ・「‹ 品物をえらぶ にもどる」（11/28）：画面をうつしたら「← 戻る」でもどれる。1つ前がその画面なら、もどる
      const top = navPeek();
      if (t.classList.contains("back") && top && top.tab === d.gtab && !top.sheet && navBack()) return;
      if (d.gtab === "kouji" && st.tab === "kouji" && kjCb) return kjBack();   // 工事の中身で「工事で見る」を押したら、工事をえらぶ画面へ
      if (d.gtab === st.tab) return;
      navGo(() => {
        st.tab = d.gtab;
        askDel = "";
        draw();
        window.scrollTo(0, 0);
      });
    } else if (d.cat) {
      st.cat = d.cat;
      catChosen = true;
      try { localStorage.setItem(CAT_KEY, st.cat); } catch (err) { }
      draw();
    } else if (d.item) {
      navGo(() => { st.sheet = FORM; openItem(st.catalog, d.item, null, addLine); });   // 品物の画面（書きかけの画面）
    } else if (t.id === "webBtn") {
      navGo(() => { st.sheet = FORM; openWeb(); });
    } else if (t.id === "zvBtn") {   // 工場の在庫（見るだけ。「← 戻る」で前の画面にもどる。12/10）
      if (st.tab === "zaiko") return;
      navGo(() => { st.tab = "zaiko"; askDel = ""; draw(); window.scrollTo(0, 0); });
    } else if (d.fav) {
      const f = favList()[Number(d.fav)];
      if (f) navGo(() => { st.sheet = FORM; openItem(st.catalog, f.key, { vals: f.vals, qty: f.qty, unit: f.unit, note: f.note }, addLine); });
    } else if (d.sent) {
      navGo(() => openSent(d.sent));
    } else if (d.kouji) {
      // 工事の中身へ（「← 戻る」で工事をえらぶ画面にもどれる）。品物の名前でさがして見つけた工事は、中でも同じ字でしぼる
      const cb = d.kouji, j = kjJobs().find(x => x.chuban === cb), q = kjNorm(kjQ);
      navGo(() => { kjCb = cb; kjF = "all"; kjJq = q && !(j && kjNameHit(j, q)) ? kjQ : ""; draw(); window.scrollTo(0, 0); });
    } else if ("kback" in d) {
      kjBack();
    } else if (d.kf) {
      kjF = d.kf;
      draw();
    } else if ("kowner" in d) {
      kjOwner = d.kowner;
      kjMore = false;
      draw();
    } else if ("kmore" in d) {
      kjMore = true;
      paintKj();
    } else if (d.cedit) {
      const l = st.cart.lines.find(x => x.uid === d.cedit);
      if (l) navGo(() => { st.sheet = FORM; openItem(st.catalog, l.key, l, editLine(l)); });
    } else if (d.cdel) {
      if (askDel !== d.cdel) { askDel = d.cdel; draw(); return; }   // けすときは2回押す
      askDel = "";
      const gone = st.cart.lines.find(x => x.uid === d.cdel);
      (gone && gone.photos || []).forEach(deletePhoto);
      st.cart.lines = st.cart.lines.filter(x => x.uid !== d.cdel);
      saveCart(st.cart);
      draw();
      toast("けしました");
    } else if (d.kibou) {
      if (d.kibou === "__date") {
        const inp = $("#cDate", body);
        inp.hidden = false;
        inp.focus();
        if (inp.showPicker) { try { inp.showPicker(); } catch (err) { } }
        return;
      }
      f.kibou = d.kibou;
      $("#cDate", body).hidden = true;
      paintPicks();
      saveCart(st.cart);
    } else if (d.basho) {
      f.bashoId = d.basho;
      paintPicks();
      saveCart(st.cart);
    } else if (d.contact) {
      f.contactOn = d.contact === "yes";
      if (!f.contactOn) f.contacted = "";
      paintPicks();
      saveCart(st.cart);
    } else if (d.csup) {
      f.contacted = d.csup;
      $("#eContact", body).textContent = "";
      paintPicks();
      saveCart(st.cart);
    } else if (t.id === "sendBtn") {
      send();
    }
  });
  main.addEventListener("input", e => {
    if (e.target.id === "cMemo") { st.cart.form.memo = e.target.value; saveCart(st.cart); }
    if (e.target.id === "zvQ") { zvUi.q = e.target.value; zvUi.grp = ""; paintZv(); return; }   // 工場の在庫：さがす（一覧だけかきなおす。12/10）
    if (e.target.id === "kjQ") { kjQ = e.target.value; kjMore = false; paintKj(); }   // 工事で見る：さがす（一覧だけかきなおす）
    if (e.target.id === "kjJq") { kjJq = e.target.value; paintKj(); }
  });
  main.addEventListener("change", e => {
    if (e.target.id === "cDate" && e.target.value) {
      st.cart.form.kibou = e.target.value < ymd(0) ? ymd(0) : e.target.value;
      e.target.hidden = true;
      paintPicks();
      saveCart(st.cart);
    }
  });

  /* ---------- データ ---------- */
  onValue(ref(db, "zairyo/master/catalog"), s => {
    const first = !st.catalog;
    st.catalog = normCatalog(s.val());
    if (st.tab === "tanomu") redraw();
    if (first) restoreDraft();   // 品物一覧を読んでから、書きかけの画面にもどす
  }, ex => toast(errorText(ex)));
  onValue(ref(db, "zairyo/master/places"), s => { st.places = s.val() || {}; if (st.tab === "cart" && !st.sending) redraw(); });
  onValue(ref(db, "zairyo/master/suppliers"), s => { st.sups = s.val() || {}; if (st.tab === "cart" && !st.sending) redraw(); });
  // 注番の頭の2文字の会社名（台帳ぜんたいの表 /common/kaisha）
  onValue(ref(db, "common/kaisha"), s => { st.kaisha = s.val() || {}; if (picker && st.jobs) picker.setJobs(st.jobs); if (st.tab === "kouji") kjRedraw(); });
  watchJobs(d => { st.jobs = d; if (picker) picker.setJobs(d); showNippo(); if (st.tab === "kouji") kjRedraw(); }, ex => showNippo(ex));
  // 自分が送った依頼（ルールで、この問い合わせだけ通す）
  onValue(query(ref(db, "zairyo/requests"), orderByChild("chumonsha"), equalTo(me.name)), s => {
    st.reqs = Object.entries(s.val() || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
    if (st.tab === "sent" || st.tab === "tanomu") redraw();
  }, ex => { st.reqs = []; toast("送ったものを読めませんでした（" + errorText(ex) + "）"); });
  // 自分の依頼から事務所が作った注文（ルールで、この問い合わせだけ通す）。読めないときは「事務所で確認中」のまま
  onValue(query(ref(db, "zairyo/orders"), orderByChild("chumonsha"), equalTo(me.name)), s => {
    st.orders = Object.entries(s.val() || {}).map(([id, o]) => ({ id, ...o }));
    if (st.tab === "sent") redraw();
  }, () => { st.orders = []; });

  draw();
}
