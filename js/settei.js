// 事務所の「⚙ 設定」：材料屋／注番の会社／注文する人／届け先／品物一覧／登録した端末／覚えた当て方／バックアップ／AI
// - 中身はぜんぶデータベース（/zairyo/master・/common）。ここで変えると、すぐにほかの端末にも出る
// - 名前などの欄は、入れ終わったとき（ほかを押す・Enter）にしまう
// - ほかの端末で変わったときは、入れている途中の欄をこわさないように、欄から出てから画面をかきなおす
import { ref, onValue, set, update, remove, push, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth, call } from "./firebase.js";
import { $, esc, toast } from "./common.js";
import { errorText } from "./touroku.js";
import { watchJobs, watchWorkers, NOT_PERSON } from "./nippo.js";
import { BACKUP_PATHS, countText, readAll, saveBackup, lastBackup } from "./backup.js";
import { pushState, enablePush, disablePush, testPush } from "./tsuuchi.js";
import { printFax } from "./fax.js";
import { SHOPS } from "./shashin.js";
import { normCatalog, buildSpec, rowDef, dropHidden, chipHint, TEE_RT } from "./tanomu.js";
import { isLineOrder, shimeOf, shimeText } from "./chumon.js";
import { FB_CALC, FB_WARN, fbMats } from "./flange.js";
import { ZK_PLACE, ZK_FACTORIES, PLACE_NAME as ZK_PNAME } from "./zaiko.js";

const TABS = [["sup", "材料屋"], ["kaisha", "注番の会社"], ["staff", "注文する人"], ["place", "届け先"], ["catalog", "品物一覧"], ["dev", "登録した端末"], ["memo", "覚えた当て方"], ["notify", "通知"], ["company", "会社・注文書"], ["backup", "バックアップ"], ["ai", "AI"]];
const TAB_KEY = "yotsuba-zairyo-settab";
const PATH = {
  sup: "zairyo/master/suppliers",
  kaisha: "common/kaisha",
  kotei: "common/kotei",
  staff: "zairyo/master/staff",
  place: "zairyo/master/places",
  catalog: "zairyo/master/catalog",
  dev: "zairyo/devices",          // 登録した端末（事務所だけ読める。消す・合言葉を変えるのはサーバーのプログラム）
  blog: "zairyo/backupLog",       // 自動の保存の結果（サーバーのプログラム zairyoBackup が書く）
  memo: "zairyo/master/itemMemo",  // LINE の品名の、覚えた当て方（7-4）
  slipAlias: "zairyo/master/slipAlias",  // 納品書の書き方（材料屋ごと。取りこみで「どの注文の品物？」をえらんで覚えた。11/19）
  notify: "zairyo/notify/tokens",  // 通知がオンのパソコン（10/14。js/tsuuchi.js）
  reqs: "zairyo/requests",        // 依頼（品物一覧の「手で書いた品物」を数えるため。10/14）
  orders: "zairyo/orders",        // 注文（LINE・電話の注文で文のまま入った品物も「手で書いた品物」に数えるため。読むだけ。11/6）
  info: "zairyo/officeInfo",      // 会社の名前・住所など・決まり文句・注文する人の電話番号（事務所だけ読める。注文の文・FAX。10/14）
  supAccess: "zairyo/supAccess",  // 材料屋のアプリの専用リンクの鍵（2回目。事務所だけ読める。書くのはサーバーのプログラム）
  year: "common/chubanYear",      // 注番の年（2けた）。12/20〜25 ごろに事務所が切りかえる（日付からは決めない）
  zkw: `zairyo/zaiko/${ZK_PLACE}/watch`,   // 工場の在庫の係の端末（伊予工場。このパソコンが係か・登録した端末の工場。読むだけ。足すのはサーバーのプログラム zairyoZaikoKeeper。12/17）
  zkw1: "zairyo/zaiko/p1/watch",   // 松前工場の係の端末（12/25）
};
const S = {};                 // データベースの中身（読みこむまでは undefined）
let tab = "sup", body = null, waiting = false;
let kQ = "", ask = "";        // 注番の会社のさがす言葉／「本当に消しますか？」を出している行
let codeKind = "genba";       // 合言葉を変える：現場 / 事務所
const pickOwners = new Set();  // 日報の人から足す人（えらんでいるところ）

const LOADING = '<p class="muted">読んでいます…</p>';
const BAD_KEY = /[.#$\[\]\/]/;
const TEL_RE = /^[0-9()+\- ]{1,20}$/;   // 電話番号・FAX 番号（データベースのルールと同じ形）
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;   // 材料屋のメールアドレス（データベースのルールと同じ形）
const z2h = s => String(s ?? "").normalize("NFKC");
const ja = (a, b) => String(a).localeCompare(String(b), "ja");
const byOrder = ([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999) || ja(a.name, b.name);
const entries = v => (Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v || {})).filter(([, x]) => x);
const maxOrder = obj => Object.values(obj || {}).reduce((m, x) => Math.max(m, x.order ?? -1), -1);
const showErr = err => toast(errorText(err));
const yy = () => S.year || "??";   // 注番の年。まだ決めていないときは ??

export function renderSettings(el) {
  try { const t = localStorage.getItem(TAB_KEY); if (TABS.some(([k]) => k === t)) tab = t; } catch (err) { }
  el.innerHTML = `
    <div class="set-head"><h2>⚙ 設定</h2><span class="eyebrow">事務所だけが変えられます</span></div>
    <div class="seg" role="tablist" aria-label="設定の種類">
      ${TABS.map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${label}</button>`).join("")}
    </div>
    <div id="setBody" class="set-body"></div>`;
  body = $("#setBody", el);

  el.querySelector(".seg").addEventListener("click", e => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    tab = b.dataset.tab;
    ask = "";
    try { localStorage.setItem(TAB_KEY, tab); } catch (err) { }
    el.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-selected", x === b));
    draw(true);
    if (tab === "backup") readBk();
    if (tab === "ai") readAi();
  });
  body.addEventListener("click", e => onClick(e).catch(showErr));
  body.addEventListener("change", e => onChange(e).catch(showErr));
  body.addEventListener("submit", e => { e.preventDefault(); onSubmit(e.target).catch(showErr); });
  body.addEventListener("input", onInput);
  body.addEventListener("focusout", () => { if (waiting) setTimeout(() => draw(), 0); });

  for (const [key, path] of Object.entries(PATH)) {
    onValue(ref(db, path), snap => { S[key] = key === "year" ? (snap.val() || "") : (snap.val() || {}); draw(); }, showErr);
  }
  // 日報の注番（読むだけ）：注番の年の切りかえどき・日報の人から足す に使う
  watchJobs(d => { S.nippo = d; draw(); }, showErr);
  // 日報の作業者の名簿（読むだけ）：日報の人から足す に使う
  watchWorkers(w => { S.workers = w; draw(); }, showErr);
  draw(true);
  if (tab === "backup") readBk();
  if (tab === "ai") readAi();
}

/** 画面をかきなおす。入れている途中の欄（data-edit）があるときは、欄から出るまで待つ */
function draw(force = false) {
  if (!body) return;
  const a = document.activeElement;
  if (!force && a && body.contains(a) && a.dataset.edit) { waiting = true; return; }
  waiting = false;
  // 足す欄・さがす欄の書きかけの字、いま入れている所、開いている「くわしく」はのこす
  const keep = [...body.querySelectorAll("input[id]:not([data-edit])")].map(i => [i.id, i.value]);
  const open = [...body.querySelectorAll("details[id][open]")].map(d => d.id);
  const focusId = a && body.contains(a) ? a.id : "";
  body.innerHTML = VIEW[tab]();
  for (const [id, v] of keep) { const i = document.getElementById(id); if (i) i.value = v; }
  for (const id of open) { const d = document.getElementById(id); if (d) d.open = true; }
  if (focusId) { const f = document.getElementById(focusId); if (f) f.focus(); }
}

const VIEW = { sup: supHTML, kaisha: kaishaHTML, staff: staffHTML, place: placeHTML, catalog: catalogHTML, dev: devHTML, memo: memoHTML, notify: notifyHTML, company: companyHTML, backup: backupHTML, ai: aiHTML };

/* ==================== 材料屋 ==================== */
function supHTML() {
  if (!S.sup) return LOADING;
  const list = Object.entries(S.sup).sort(byOrder);
  const shown = list.filter(([, s]) => !s.hidden), hid = list.filter(([, s]) => s.hidden);
  return `
    <p class="hint">宛名は、材料屋への注文の文のいちばん上に書く名前です。読みかえは、LINE の注文にこう書かれていたらこの材料屋にする、という言葉です。</p>
    <div class="sups">${shown.map(supCard).join("")}</div>
    <form class="add" data-form="sup">
      <input id="newSup" class="inp" maxlength="40" autocomplete="off" placeholder="足す材料屋の名前" aria-label="足す材料屋の名前">
      <button class="btn primary">足す</button>
    </form>
    ${hid.length ? `<details class="block hidbox" id="hidSup"><summary>かくしている材料屋（${hid.length}）</summary><div class="sups">${hid.map(supCard).join("")}</div></details>` : ""}`;
}

/** 材料屋の送り方（「ネットで買う」は 10/15。モノタロウなどのお店のページを開いて買う） */
const SEND_BY = [["mail", "メール"], ["line", "LINE"], ["fax", "FAX"], ["net", "ネットで買う"], ["", "決めない"]];
/** 見積の送り方（qsend。12/14 野村さん 案A）：「注文と同じ」はデータを書かない（js/mitsumori.js の quoteSup） */
const QSEND_BY = [["", "注文と同じ"], ["mail", "メール"], ["line", "LINE"], ["fax", "FAX"]];
/** えらべる締め日（0＝月末。11/19 持ち主。はじめは全部 月末。30日は 11/20：菅機械産業の請求書に「締日 30日」。はじめは月末のまま） */
const SHIME_DAYS = [0, 5, 10, 15, 20, 25, 30];

function supCard([id, s]) {
  const alias = entries(s.alias).map(([, a]) => a);
  const qs = s.send !== "net" ? s.qsend || "" : "", uses = v => s.send === v || qs === v;   // 注文か見積のどちらかで使う送り方なら、アドレスなどを出す（12/14）
  return `
    <div class="block supcard${s.hidden ? " hid" : ""}">
      <div class="row-head"><b>${esc(s.name)}</b>
        <button type="button" class="linkbtn muted" data-suphide="${id}">${s.hidden ? "出す" : "かくす"}</button></div>
      <label class="mini">宛名
        <input class="inp" data-edit="to" data-id="${id}" value="${esc(s.to || "御中")}" maxlength="20"></label>
      <div class="mini">注文の送り方（注文のところに、送り方に合わせたボタンが出ます）
        <div class="seg sendby" role="radiogroup" aria-label="${esc(s.name)} の送り方">
          ${SEND_BY.map(([v, l]) => `<button type="button" role="radio" data-supsend="${id}" data-v="${v}" aria-checked="${(s.send || "") === v}">${l}</button>`).join("")}
        </div>
      </div>
      ${s.send !== "net" ? `<div class="mini">見積の送り方（見積依頼のところに出るボタン。「注文と同じ」なら、注文の送り方で送ります）
        <div class="seg sendby" role="radiogroup" aria-label="${esc(s.name)} の見積の送り方">
          ${QSEND_BY.map(([v, l]) => `<button type="button" role="radio" data-supqsend="${id}" data-v="${v}" aria-checked="${qs === v}">${l}</button>`).join("")}
        </div>
      </div>` : ""}
      ${s.send === "net" ? `<div class="mini">お店（現場のリンクがこのお店のページなら、最初からこの材料屋になります。リンクがない品物は、このお店で品名をさがします）
        <div class="seg sendby" role="radiogroup" aria-label="${esc(s.name)} のお店">
          ${SHOPS.map(sh => `<button type="button" role="radio" data-supshop="${id}" data-v="${sh.id}" aria-checked="${s.shop === sh.id}">${esc(sh.name)}</button>`).join("")}
        </div>
      </div>` : ""}
      ${uses("mail") ? `<label class="mini">メールアドレス（宛先。消すときは空にする）
        <input class="inp" type="email" data-edit="email" data-id="${id}" value="${esc(s.email || "")}" maxlength="100" autocomplete="off" placeholder="例 order@example.co.jp"></label>
      <div class="mini">CC（なくてもよい。いくつでも）
        <div class="chips">
          ${entries(s.cc).map(([, a], i) => `<span class="chip">${esc(a)}<button type="button" data-ccdel="${id}" data-i="${i}" aria-label="${esc(a)} を CC から外す">×</button></span>`).join("")}
          <form class="chip-add" data-form="cc" data-id="${id}">
            <input id="cc-${id}" class="inp" type="email" maxlength="100" autocomplete="off" placeholder="CC のアドレス" aria-label="${esc(s.name)} の CC を足す">
            <button class="btn">足す</button>
          </form>
        </div>
      </div>` : ""}
      ${uses("fax") ? `<label class="mini">FAX 番号（注文書・見積依頼書の上に出します）
        <input class="inp" data-edit="faxno" data-id="${id}" value="${esc(s.fax || "")}" maxlength="20" inputmode="tel" autocomplete="off" placeholder="例 089-000-0000"></label>` : ""}
      ${uses("line") ? `<label class="mini">LINE の送り先（友だちやグループの名前。LINE ボタンを押したときに「○○ をえらんでください」と出ます）
        <input class="inp" data-edit="lineto" data-id="${id}" value="${esc(s.lineTo || "")}" maxlength="40" autocomplete="off" placeholder="例 ○○商店（グループ）"></label>` : ""}
      <div class="mini">締め日（「まとめて請求」の「○月分」を、この日で区切ります。月末なら 1日〜末日、20日なら 前の月の21日〜20日。30日なら 31日の分は次の月・2月は月末まで）
        <div class="seg sendby" role="radiogroup" aria-label="${esc(s.name)} の締め日">
          ${SHIME_DAYS.map(v => `<button type="button" role="radio" data-supshime="${id}" data-v="${v}" aria-checked="${shimeOf(s) === v}">${shimeText(v)}</button>`).join("")}
        </div>
      </div>
      <div class="mini">読みかえ
        <div class="chips">
          ${alias.map((a, i) => `<span class="chip">${esc(a)}<button type="button" data-aliasdel="${id}" data-i="${i}" aria-label="${esc(a)} を外す">×</button></span>`).join("")}
          <form class="chip-add" data-form="alias" data-id="${id}">
            <input id="al-${id}" class="inp" maxlength="40" autocomplete="off" placeholder="足す言葉" aria-label="${esc(s.name)} の読みかえを足す">
            <button class="btn">足す</button>
          </form>
        </div>
      </div>
      <button type="button" class="sw" data-swaz="${id}" aria-pressed="${!!s.azukari}"><span class="knob" aria-hidden="true"></span>預かりを使う</button>
      ${s.send === "net" ? "" : `<button type="button" class="sw" data-swapp="${id}" aria-pressed="${!!s.app}"><span class="knob" aria-hidden="true"></span>材料屋のアプリで受ける</button>
      ${s.app ? supAppHTML(id, s) : ""}`}
    </div>`;
}

/** 材料屋のアプリ（2回目）：専用リンク・この材料屋の合言葉・登録した端末。「材料屋のアプリで受ける」が ON のときだけ出す */
function supAppHTML(id, s) {
  const acc = (S.supAccess || {})[id] || {};
  const url = acc.key ? new URL(`zairyoya.html?k=${acc.key}`, location.href).href : "";
  const devs = Object.values(S.dev || {}).filter(d => d && d.role === "sup" && d.sup === id);
  const k = "remake:" + id;
  return `
    <div class="supapp">
      <div class="mini">専用リンク
        ${url ? `<code class="supurl">${esc(url)}</code>
          ${ask === k ? `<span class="kask">作り直すと、前のリンクでは新しく登録できなくなります（前のリンクで登録ずみの端末は使えるままです。いらない端末は「登録した端末」で消してください）。
            <span class="row"><button type="button" class="btn danger" data-supremakeyes="${id}">作り直す</button><button type="button" class="btn" data-askno>やめる</button></span></span>`
          : `<span class="row"><button type="button" class="btn" data-supcopy="${id}">リンクをコピー</button><button type="button" class="linkbtn muted" data-supremake="${id}">作り直す</button></span>`}`
        : `<span class="row"><button type="button" class="btn primary" data-supmake="${id}">リンクを作る</button></span>`}
      </div>
      <form class="codeform" data-form="supcode" data-id="${id}" autocomplete="off">
        <span class="mini">${esc(s.name)} の合言葉（この材料屋だけ。最初の登録のときだけ使う）：${acc.codeSetAt ? `決めてあります（${when(acc.codeSetAt)}）` : "<b>まだ決めていません</b>"}</span>
        <label class="mini">新しい合言葉（6文字以上）
          <input id="sc1-${id}" class="inp" type="password" autocomplete="off" maxlength="64"></label>
        <label class="mini">もう一度、同じ合言葉
          <input id="sc2-${id}" class="inp" type="password" autocomplete="off" maxlength="64"></label>
        <button class="btn">${acc.codeSetAt ? "合言葉を変える" : "合言葉を決める"}</button>
      </form>
      <p class="hint">リンクを LINE・メールで送り、合言葉は口（電話）で伝えてください。開いた人が、合言葉とその端末の名前を入れて登録します。</p>
      <p class="mini">登録した端末：${devs.length ? devs.map(d => esc(d.name)).join("・") : "まだありません"}（消すのは「登録した端末」のタブで）</p>
    </div>`;
}

/* ==================== 注番の会社（固定の注番・会社の頭文字） ==================== */
function kaishaHTML() {
  return `
    <p class="hint">注番＝会社の頭文字2つ＋年2けた＋工事件数3けた（例 OH${yy()}031）。どの会社も件数「000」は応援作業です。</p>
    <input id="kQ" class="inp search" type="search" placeholder="頭文字・会社名でさがす" aria-label="頭文字・会社名でさがす" value="${esc(kQ)}">
    <div id="kList" class="set-body">${kListHTML()}</div>`;
}

function kListHTML() {
  if (!S.kaisha || !S.kotei || S.year === undefined) return LOADING;
  const y = yy();
  const q = z2h(kQ).trim().toLowerCase();
  const ko = Object.entries(S.kotei).map(([key, x]) => ({ ...x, kind: "f", key, label: key.slice(0, 2) + y + key.slice(2) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const ka = Object.entries(S.kaisha).map(([key, x]) => ({ ...x, kind: "k", key, label: key }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const hit = x => !q || [x.label, x.name, x.kana].some(v => String(v || "").toLowerCase().includes(q));
  const fk = ko.filter(hit), kk = ka.filter(hit);
  const hid = [...fk, ...kk].filter(x => x.hidden);
  return `
    <div class="block"><h3>注番の年</h3>
      <div class="row"><span class="kcode">${S.year ? esc(S.year) : "まだ決めていません"}</span>
        <span class="muted">${S.year ? `いまの注番は「OH${esc(S.year)}031」のように、${esc(S.year)} がつきます。` : "下で、いまの注番の年（2けた）を入れてください。"}</span></div>
      <form class="add yr" data-form="year">
        <input id="yNew" class="inp num" maxlength="2" inputmode="numeric" autocomplete="off" placeholder="例 ${S.year ? String((Number(S.year) + 1) % 100).padStart(2, "0") : "26"}" aria-label="注番の年（2けた）">
        <button class="btn">${S.year ? "切りかえる" : "決める"}</button>
      </form>
      ${yearNotice()}
      <p class="hint">注番の年は、12/20〜25 ごろに切りかわります（1月1日ではありません）。日報で新しい年の注番を出しはじめたら、ここを切りかえてください。固定の注番の年も、いっしょに変わります。</p>
    </div>
    <div class="block"><h3>固定の注番（${ko.filter(x => !x.hidden).length}）</h3>
      <ul class="klist">${fk.filter(x => !x.hidden).map(kRow).join("")}</ul>
      <form class="kadd" data-form="kotei">
        <input id="fNewNo" class="inp num" maxlength="8" autocomplete="off" placeholder="例 MM${y}000" aria-label="固定の注番">
        <input id="fNewName" class="inp" maxlength="40" autocomplete="off" placeholder="名前（例 ○○工場）" aria-label="名前">
        <button class="btn">足す</button>
      </form>
      <p class="hint">注番の年（いまは ${y}）は、上の「注番の年」からつきます。年が変わっても、固定の注番を直さなくてだいじょうぶです。</p>
    </div>
    <div class="block"><h3>会社（注番の頭の2文字）（${ka.filter(x => !x.hidden).length}）</h3>
      <ul class="klist">${kk.filter(x => !x.hidden).map(kRow).join("")}</ul>
      <form class="kadd k3" data-form="kaisha">
        <input id="kNewCode" class="inp num" maxlength="2" autocomplete="off" placeholder="例 AB" aria-label="頭の2文字">
        <input id="kNewName" class="inp" maxlength="40" autocomplete="off" placeholder="会社名（新しい取引先）" aria-label="会社名">
        <input id="kNewKana" class="inp" maxlength="40" autocomplete="off" placeholder="よみ（あれば）" aria-label="よみ">
        <button class="btn">足す</button>
      </form>
    </div>
    ${q ? "" : ogawaHTML()}
    ${q ? "" : koujiHTML()}
    ${q ? "" : zaikoCopyHTML()}
    ${hid.length ? `<details class="block hidbox" id="hidK"><summary>かくしているもの（${hid.length}）</summary>
      <ul class="klist">${hid.map(kRow).join("")}</ul>
      <p class="hint">かくすと、えらぶ一覧には出なくなります。今までの注番の名前は、そのまま出ます。</p></details>` : ""}
    ${q && !fk.length && !kk.length ? `<p class="empty">「${esc(kQ)}」にあてはまるものはありません。</p>` : ""}
    <p class="hint">この表は台帳ぜんたいで使います（あとで、ほかのアプリも同じ表を読みます）。頭文字を変えたいときは、消して足しなおします。</p>`;
}

/* 小川P請求の写し（12/8 野村さん 案B）：サーバーが注文から作る「小川ポンプの工事の材料費の合計」（/zairyo/export/ogawa。functions/ogawa.js）。
   注文が変わると自動で作りなおす。はじめの1回と、会社の表で小川ポンプの会社を足した・名前を変えたときは、ここで全部作りなおす（zairyoOgawaExportAll） */
let ogBusy = false, ogNote = null;
const OG_EXTRA = ["HD", "ND"];   // functions/ogawa.js の EXTRA と同じ（HD＝東動力・ND＝西動力 12/9。小川P請求で小川ポンプとして扱う）
const ogHeads = () => [...Object.entries(S.kaisha || {}).filter(([, v]) => v && String(v.name || "").startsWith("小川ポンプ")).map(([k]) => k).sort(), ...OG_EXTRA]
  .filter((k, i, a) => a.indexOf(k) === i);
function ogawaHTML() {
  return `
    <div class="block"><h3>小川P請求の写し（材料費の合計）</h3>
      <p class="muted">小川P請求（小川ポンプ請求アプリ）に、小川ポンプの工事の材料費の合計だけを見せています（材料屋・品物・単価は見せません）。入る注番の頭：<b>${ogHeads().map(esc).join("・")}</b>（会社の名前が「小川ポンプ」で始まる会社と、HD 東動力・ND 西動力）</p>
      <button type="button" class="btn" data-ogawa${ogBusy ? " disabled" : ""}>${ogBusy ? "作りなおしています…" : "小川P請求の写しを作りなおす"}</button>
      ${ogNote ? `<p class="${ogNote.ok ? "ok-note" : "err"}" role="status">${esc(ogNote.text)}</p>` : ""}
      <p class="hint">注文が変わると、写しは自動で作りなおします。小川ポンプの会社を足した・名前を変えたときは、このボタンを押してください。</p>
    </div>`;
}
async function ogawaRebuild() {
  if (ogBusy) return;
  ogBusy = true; ogNote = null; draw(true);
  try {
    const r = (await call("zairyoOgawaExportAll", { timeout: 300000 })()).data || {};
    const d = new Date();
    ogNote = { ok: true, text: `作りなおしました（${Number(r.count) || 0}件の注番・${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}）` };
  } catch (err) {
    ogNote = { ok: false, text: `作りなおせませんでした（${errorText(err)}）` };
  } finally {
    ogBusy = false; draw(true);
  }
}

/* 工事で見るの写し（12/9 野村さん 案A）：サーバーが依頼・注文から作る、注番ごとの「だれが・いつ・何を・いくつ・届いたか」（/zairyo/export/kouji。functions/kouji.js）。
   現場のスマホの「工事で見る」が読む（金額・単価・材料屋は入れない）。依頼・注文が変わると自動で作りなおす。はじめの1回と、おかしいときは、ここで全部作りなおす（zairyoKoujiExportAll） */
let kjBusy = false, kjNote = null;
function koujiHTML() {
  return `
    <div class="block"><h3>工事で見るの写し（現場のスマホ）</h3>
      <p class="muted">現場のスマホの「工事で見る」に、工事ごとの「だれが・いつ・何を・いくつ・届いたか」を見せています（金額・単価・材料屋の名前は見せません）。</p>
      <button type="button" class="btn" data-kjcopy${kjBusy ? " disabled" : ""}>${kjBusy ? "作りなおしています…" : "工事で見るの写しを作りなおす"}</button>
      ${kjNote ? `<p class="${kjNote.ok ? "ok-note" : "err"}" role="status">${esc(kjNote.text)}</p>` : ""}
      <p class="hint">依頼や注文が変わると、写しは自動で作りなおします。はじめの1回と、現場のスマホの「工事で見る」がおかしいときに押してください。</p>
    </div>`;
}
async function koujiRebuild() {
  if (kjBusy) return;
  kjBusy = true; kjNote = null; draw(true);
  try {
    const r = (await call("zairyoKoujiExportAll", { timeout: 300000 })()).data || {};
    const d = new Date();
    kjNote = { ok: true, text: `作りなおしました（${Number(r.count) || 0}件の注番・品物 ${Number(r.items) || 0}点・${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}）` };
  } catch (err) {
    kjNote = { ok: false, text: `作りなおせませんでした（${errorText(err)}）` };
  } finally {
    kjBusy = false; draw(true);
  }
}

/* 工場の在庫の写し（12/10 野村さん【2】案A）：在庫のアプリの ⚙ で「職人さんに見せる」をオンにした工場だけ、サーバーが品物・数・棚の写しを作る
   （/zairyo/export/zaiko。functions/zaikomiru.js）。現場のスマホの「工場の在庫」が読む（単価・金額・買った注番・記録は入れない）。
   在庫が変わると自動で作りなおす。おかしいときは、ここで全部作りなおす（zairyoZaikoExportAll） */
let zcBusy = false, zcNote = null;
function zaikoCopyHTML() {
  return `
    <div class="block"><h3>工場の在庫の写し（現場のスマホ）</h3>
      <p class="muted">在庫のアプリの ⚙ で「職人さんに見せる」をオンにした工場だけ、現場のスマホに品物・数・棚を見せています（単価・金額・買った注番・記録は見せません。数が 0 の品物は出しません）。</p>
      <button type="button" class="btn" data-zkcopy${zcBusy ? " disabled" : ""}>${zcBusy ? "作りなおしています…" : "工場の在庫の写しを作りなおす"}</button>
      ${zcNote ? `<p class="${zcNote.ok ? "ok-note" : "err"}" role="status">${esc(zcNote.text)}</p>` : ""}
      <p class="hint">在庫が変わると、写しは自動で作りなおします。現場のスマホの「工場の在庫」がおかしいときに押してください。</p>
    </div>`;
}
async function zaikoCopyRebuild() {
  if (zcBusy) return;
  zcBusy = true; zcNote = null; draw(true);
  try {
    const r = (await call("zairyoZaikoExportAll", { timeout: 180000 })()).data || {};
    const d = new Date(), hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
    zcNote = { ok: true, text: Number(r.places) ? `作りなおしました（見せている工場 ${Number(r.places)}・品物 ${Number(r.items) || 0}点・${hm}）` : `作りなおしました。職人さんに見せている工場はありません（在庫のアプリの ⚙ で「職人さんに見せる」がオフ・${hm}）` };
  } catch (err) {
    zcNote = { ok: false, text: `作りなおせませんでした（${errorText(err)}）` };
  } finally {
    zcBusy = false; draw(true);
  }
}

/** 日報に、次の年の注番が出ていたら知らせる */
function yearNotice() {
  if (!S.nippo || !S.year) return "";
  const next = String((Number(S.year) + 1) % 100).padStart(2, "0");
  const n = [...S.nippo.all.keys()].filter(c => c.slice(2, 4) === next).length;
  return n ? `<p class="warn">日報に「${next}」の注番が ${n}件 出ています。新しい年の注番を出しはじめたら、ここを ${next} に切りかえてください。</p>` : "";
}

function kRow(x) {
  const k = `${x.kind}:${x.key}`;
  return `
    <li class="krow${x.hidden ? " hid" : ""}">
      <span class="kcode">${esc(x.label)}</span>
      <span class="kname-wrap">
        <input class="inp kname" data-edit="kname" data-k="${k}" value="${esc(x.name)}" maxlength="40" aria-label="${esc(x.label)} の名前">
        ${x.kind === "k" ? `<input class="inp kkana" data-edit="kkana" data-k="${k}" value="${esc(x.kana || "")}" maxlength="40" placeholder="よみ（あれば）" aria-label="${esc(x.label)} のよみ">` : ""}
      </span>
      <span class="kact">
        <button type="button" class="linkbtn" data-khide="${k}">${x.hidden ? "出す" : "かくす"}</button>
        <button type="button" class="linkbtn muted" data-kdel="${k}">消す</button>
      </span>
      ${ask === k ? `<div class="kask">本当に消しますか？ 消すと、この注番に名前が出なくなります。使わなくなっただけなら「かくす」がおすすめです。
        <span class="row"><button type="button" class="btn danger" data-kdelyes="${k}">消す</button><button type="button" class="btn" data-askno>やめる</button></span></div>` : ""}
    </li>`;
}

/** "k:OH" → common/kaisha/OH、"f:MM000" → common/kotei/MM000 */
function kPath(k) {
  const [kind, key] = k.split(":");
  return { path: `${kind === "k" ? PATH.kaisha : PATH.kotei}/${key}`, x: (kind === "k" ? S.kaisha : S.kotei)[key], key, kind };
}

/* ==================== 注文する人 ==================== */
function staffHTML() {
  if (!S.staff) return LOADING;
  const all = Object.entries(S.staff).sort(([a], [b]) => ja(a, b));
  const row = ([n, x]) => `
      <li${x.hidden ? ' class="hid"' : ""}><span class="nm">${esc(n)}</span>
        <input class="inp tel" data-edit="tel" data-name="${esc(n)}" value="${esc(((S.info || {}).tels || {})[n] || "")}" maxlength="20" inputmode="tel" autocomplete="off" placeholder="電話番号（あれば）" aria-label="${esc(n)} の電話番号">${ask === "staff:" + n
        ? `<span class="row"><button type="button" class="btn danger" data-staffdelyes="${esc(n)}">消す</button><button type="button" class="btn" data-askno>やめる</button></span>`
        : `<span class="row"><button type="button" class="linkbtn" data-staffhide="${esc(n)}">${x.hidden ? "出す" : "かくす"}</button><button type="button" class="btn danger" data-staffdel="${esc(n)}">消す</button></span>`}</li>`;
  const shown = all.filter(([, x]) => !x.hidden), hid = all.filter(([, x]) => x.hidden);
  return `
    <p class="hint">現場のスマホで登録するときに、この中から自分の名前をえらびます。かくした人は、えらぶ一覧に出ません。電話番号を入れた人は、注文の文（LINE・メール・FAX）の注文者・担当者の名前のうしろに出ます（電話番号は事務所だけが見られます）。</p>
    <ul class="staff">${shown.length ? shown.map(row).join("") : '<li class="muted">まだだれもいません。下で名前を足してください。</li>'}</ul>
    <form class="add" data-form="staff">
      <input id="newStaff" class="inp" maxlength="20" autocomplete="off" placeholder="足す名前" aria-label="足す名前">
      <button class="btn primary">足す</button>
    </form>
    ${ownersBlock()}
    ${hid.length ? `<details class="block hidbox" id="hidStaff"><summary>かくしている人（${hid.length}）</summary><ul class="staff">${hid.map(row).join("")}</ul></details>` : ""}
    <p class="hint">かくしても消しても、その名前でもう登録したスマホは、そのまま使えます。</p>`;
}

/** 日報の工事の担当者と、日報の作業者の名簿の人で、まだ「注文する人」にいない人。押してえらんで、まとめて足す（全部いっぺんには入れない）
 *  協力会社の人は、たたんだ所に分けて出す（ごちゃつかないように）。日報に書いただけの手伝いの人（名簿にない名前）は出さない */
function ownersBlock() {
  const head = '<div class="block"><h3>日報の人から足す</h3>';
  if (!S.nippo || !S.workers) return head + '<p class="muted">日報を読んでいます…</p></div>';
  const ok = n => n && !S.staff[n] && !BAD_KEY.test(n) && !NOT_PERSON.test(n) && [...n].length <= 20;
  const owners = [...S.nippo.open, ...S.nippo.fixed].map(j => String(j.tantou || "").trim());
  const jisha = S.workers.filter(w => w.kubun === "自社").map(w => w.name);
  const main = [...new Set([...owners, ...jisha])].filter(ok).sort(ja);
  const kyo = new Map();   // 協力会社の人 → 会社の名前
  for (const w of S.workers) if (w.kubun !== "自社" && ok(w.name) && !main.includes(w.name) && !kyo.has(w.name)) kyo.set(w.name, w.shozoku);
  const partner = [...kyo.keys()].sort(ja);
  for (const n of [...pickOwners]) if (!main.includes(n) && !kyo.has(n)) pickOwners.delete(n);
  if (!main.length && !partner.length) return head + '<p class="muted">日報の人は、みんな入っています。</p></div>';
  const btn = (n, co) => `<button type="button" data-pickowner="${esc(n)}" aria-pressed="${pickOwners.has(n)}">${esc(n)}${co ? ` <small>${esc(co)}</small>` : ""}</button>`;
  return `${head}
      <p class="hint">日報の工事の担当者と、日報の名簿の人で、まだここにいない人です（${main.length}人）。材料をたのむ人を押してえらんでください。</p>
      ${main.length ? `<div class="owners">${main.map(n => btn(n)).join("")}</div>` : '<p class="muted">よつばの人は、みんな入っています。</p>'}
      ${partner.length ? `<details class="kyo" id="ownersKyo"><summary>協力会社の人（${partner.length}人）</summary><div class="owners">${partner.map(n => btn(n, kyo.get(n))).join("")}</div></details>` : ""}
      <button type="button" class="btn primary" data-addowners${pickOwners.size ? "" : " disabled"}>${pickOwners.size ? `えらんだ ${pickOwners.size}人を足す` : "足す人を押してください"}</button>
    </div>`;
}

/* ==================== 届け先 ==================== */
function placeHTML() {
  if (!S.place) return LOADING;
  const row = ([id, p]) => `
    <li class="prow${p.hidden ? " hid" : ""}">
      <input class="inp" data-edit="pname" data-id="${id}" value="${esc(p.name)}" maxlength="20" aria-label="届け先の名前">
      <input class="inp" data-edit="ptext" data-id="${id}" value="${esc(p.text || "")}" maxlength="200" placeholder="（書かない）" aria-label="${esc(p.name)} のとき、注文の文に書く言葉">
      <button type="button" class="linkbtn" data-placehide="${id}">${p.hidden ? "出す" : "かくす"}</button>
    </li>`;
  return `
    <p class="hint">現場が「どこに届けるか」でえらぶ場所です。右の欄は、材料屋への注文の文にそのまま入る言葉です（空なら書きません）。</p>
    <ul class="plist">${Object.entries(S.place).sort(byOrder).map(row).join("")}</ul>
    <form class="kadd p2" data-form="place">
      <input id="pNewName" class="inp" maxlength="20" autocomplete="off" placeholder="名前（例 ○○工場）" aria-label="足す届け先の名前">
      <input id="pNewText" class="inp" maxlength="200" autocomplete="off" placeholder="注文の文に書く言葉（あれば）" aria-label="注文の文に書く言葉">
      <button class="btn">足す</button>
    </form>`;
}

/* ==================== 品物一覧（いまは「いつもの材料屋」だけ変えられる） ==================== */
function catalogHTML() {
  if (!S.catalog || !S.sup) return LOADING;
  const cats = entries(S.catalog.cats);
  if (!cats.length) return '<p class="muted">品物一覧が、まだ入っていません。</p>';
  const sups = Object.entries(S.sup).sort(byOrder);
  const supName = id => (S.sup[id] && S.sup[id].name) || "決めない";
  const options = (cur, blank) => `<option value=""${cur ? "" : " selected"}>${blank}</option>` +
    sups.filter(([id, s]) => !s.hidden || id === cur).map(([id, s]) => `<option value="${id}"${id === cur ? " selected" : ""}>${esc(s.name)}</option>`).join("");
  const units = entries(S.catalog.units).map(([, u]) => u);
  return `
    ${freeBlock(cats, units)}
    <p class="hint">スマホの「たのむ」の種類（タブ）と品物です。種類を開くと、いつもの材料屋（事務所が注文するとき最初から入る材料屋）と、品物ごとの「ボタンを直す」（スマホに出るボタンを足す・外す、行を足す、かくす）があります。直しても、前の依頼・注文の品名は変わりません。</p>
    ${cats.map(([ci, c]) => `
      <details class="block cat" id="cat-${ci}">
        <summary><b>${esc(c.name)}</b><span class="muted">品物 ${entries(c.items).filter(([, it]) => !it.hidden).length}・いつも：${esc(supName(c.sup))}</span></summary>
        <label class="mini">この種類のいつもの材料屋
          <select class="inp" data-edit="catsup" data-ci="${ci}">${options(c.sup, "決めない")}</select></label>
        <ul class="ilist">${entries(c.items).map(([ii, it]) => `
          <li class="${it.hidden ? "hid" : ""}"><span class="iname"><b>${esc(it.name)}</b>${it.sub ? ` <span class="muted">${esc(it.sub)}</span>` : ""} <span class="muted">（${esc(it.calc === FB_CALC ? "組" : it.unit || "")}）</span>${it.hidden ? ' <span class="tag">かくしている</span>' : ""}</span>
            <select class="inp" data-edit="itemsup" data-ci="${ci}" data-ii="${ii}" aria-label="${esc(it.name)} のいつもの材料屋">${options(it.sup, "種類と同じ")}</select>
            ${it.free ? "" : it.calc === FB_CALC ? fbEditor(ci, ii, it) : btnEditor(ci, ii, it)}</li>`).join("")}
        </ul>
        <form class="kadd" data-form="itemadd" data-ci="${ci}">
          <input id="ia-${ci}" class="inp" maxlength="30" autocomplete="off" placeholder="足す品物の名前" aria-label="${esc(c.name)} に足す品物の名前">
          <select id="iu-${ci}" class="inp" aria-label="単位">${units.map(u => `<option>${esc(u)}</option>`).join("")}</select>
          <button class="btn">品物を足す</button>
        </form>
      </details>`).join("")}`;
}

/* ---------- 手で書いた品物（スマホの「自由に書く」。10/14。11/6 LINE・電話の注文の文のままの品物も） ----------
   ・スマホ：依頼の行のうち「自由に書く」の品物（取り消した依頼は数えない）
   ・LINE・電話の注文：品物一覧に当たらずに文のまま入った行（key のない行。取り消した注文は数えない。
     加工品・納品書から作った注文・見積は入れない＝isLineOrder）
   まとめるのは「数のしるし（x・×3・3個など）」と「空白・かっこの前後の空白のちがい」だけ（11/6 持ち主 案B）。
   似た名前（キャスター／キャスタ）や番手（#80／#240）、サイズ（M12×50）はまとめない。
   「タブに足す」で、えらんだ種類に、その名前のボタンなしの品物を足す。名前は、いちばん多い書き方（数のしるしをのぞいたもの）を入れておく */
let freePick = "";   // 「タブに足す」を開いている品物（まとめた形 key）
const normName = s => String(s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
// 数の単位（kg・L は「1kg」「18L」のように品物の大きさのこともあるので、数のしるしにしない）
const COUNT_UNIT = "本|枚|個|組|箱|缶|巻|式|セット|丁|ケ|コ|ヶ|袋|台|対|足|束|ロール";
// 終わりの数のしるし（LINE の読み方 splitLine と同じ決まり。11/6）：
//   「x3個」「×3本」（数＋単位のすぐ前の x・× は、前が英字でもとる＝25Ax3個・定尺4mx2本。英字が2つ以上つづいたうしろの x は残す＝BOX）・
//   「 3個」（数字・英字・# のすぐうしろはとらない）・「×3」「x3」（単位がないときは、数字・英字のすぐうしろはとらない＝M12×50・6x50 は残す）・
//   残った「×」「:」など・おわりに1つ残った英字の x（前の読み方で数の前の x が残った「定尺4mx」「25Ax」も。英字が2つ以上つづいたうしろは残す＝BOX）。
//   数字のすぐあとの mm・cm・kg のうしろの x はとる（「100mmx4個」「16kgx1缶」）
const SIGN_X = "(?:(?<![A-Za-z]{2})[xX]|(?<=[0-9](?:[mMcC][mM]|[kK][gG]))[xX])";
const QTY_TAIL = new RegExp(`(?:(?:×|\\*|${SIGN_X})\\s*[0-9]+(?:\\.[0-9]+)?\\s*(?:${COUNT_UNIT})|\\s*(?<![A-Za-z0-9.#])[0-9]+(?:\\.[0-9]+)?\\s*(?:${COUNT_UNIT})|(?<![A-Za-z0-9.])[×xX*]\\s*[0-9]+(?:\\.[0-9]+)?|\\s*[×*:、,・]|${SIGN_X})$`);
/** 書き方から数のしるしをのぞく（「スーパーカット(切断刃)x」→「スーパーカット(切断刃)」） */
export const dropQty = s => { let v = normName(s); for (let i = 0; i < 5; i++) { const t = v.replace(QTY_TAIL, "").trim(); if (t === v) break; v = t; } return v; };
/** まとめる形：数のしるしをのぞいて、かっこの前後の空白をとる（「ケンマロン (#240)」と「ケンマロン(#240)」は同じ） */
export const freeKey = s => dropQty(s).replace(/\s*([()[\]「」【】<>])\s*/g, "$1");

function freeList(cats) {
  const freeKeys = new Set(), have = new Set();
  for (const [, c] of cats) for (const [, it] of entries(c.items)) {
    if (it.free) freeKeys.add(`${c.id}:${it.id}`);
    else have.add(freeKey(it.name));
  }
  const m = new Map();
  const add = (spec, from, at, unit, cat) => {
    const key = freeKey(spec), form = dropQty(spec);
    if (!key) return;
    const x = m.get(key) || { key, phone: 0, line: 0, at: 0, unit: "", cat: "", forms: new Map() };
    x[from]++;
    const f = x.forms.get(form) || { n: 0, at: 0 };
    f.n++; f.at = Math.max(f.at, at);
    x.forms.set(form, f);
    if (at >= x.at) Object.assign(x, { at, unit: unit || x.unit, cat: cat || x.cat });
    m.set(key, x);
  };
  for (const r of Object.values(S.reqs || {})) {
    if (!r || r.status === "cancelled") continue;
    for (const l of Object.values(r.lines || {})) if (l && freeKeys.has(l.key)) add(l.spec, "phone", r.sentAt || 0, l.unit, String(l.key).split(":")[0]);
  }
  for (const o of Object.values(S.orders || {})) {
    if (!isLineOrder(o) || o.status === "cancelled") continue;
    // 品物一覧に当たってから品名を直した行（直すと key が消えて、品物の名前 name だけ残る）は数えない（11/6 持ち主）
    for (const l of Object.values(o.lines || {})) if (l && !l.key && !l.name) add(l.spec, "line", o.orderedAt || 0, l.unit, "");
  }
  return [...m.values()].map(x => {
    // 名前：いちばん多い書き方（同じ数なら、新しく書いたほう）
    const name = [...x.forms].sort(([, a], [, b]) => b.n - a.n || b.at - a.at)[0][0];
    return { ...x, name, n: x.phone + x.line, have: have.has(x.key) };
  }).sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 30);
}

function freeBlock(cats, units) {
  if (!S.reqs || !S.orders) return '<div class="block"><h3>手で書いた品物</h3><p class="muted">読んでいます…</p></div>';
  const list = freeList(cats);
  const md = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const row = x => {
    const open = freePick === x.key;
    const ciOf = (cats.find(([, c]) => c.id === x.cat) || cats[cats.length - 1])[0];
    const from = [x.phone ? `スマホ ${x.phone}回` : "", x.line ? `LINE・電話 ${x.line}回` : ""].filter(Boolean).join("・");
    return `
      <li><span class="iname"><b>${esc(x.name)}</b> <span class="muted">${from}・最後 ${md(x.at)}</span></span>
        ${x.have ? '<span class="tag">タブにあります</span>'
          : open ? `<form class="row" data-form="freeadd">
              <input id="fname" class="inp" data-fname value="${esc(x.name)}" maxlength="60" aria-label="タブに足す名前">
              <select id="fcat" class="inp" aria-label="足す種類（タブ）">${cats.map(([ci, c]) => `<option value="${ci}"${ci === ciOf ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
              <select id="funit" class="inp" aria-label="単位">${units.map(u => `<option${u === (x.unit || "個") ? " selected" : ""}>${esc(u)}</option>`).join("")}</select>
              <button class="btn primary">足す</button><button type="button" class="btn" data-freeno>やめる</button></form>`
          : `<button type="button" class="btn" data-freepick="${esc(x.key)}">タブに足す</button>`}</li>`;
  };
  return `
    <div class="block"><h3>手で書いた品物（スマホの「自由に書く」・LINE・電話の注文）</h3>${list.length ? `
      <p class="hint">スマホの「自由に書く」と、LINE・電話の注文で品物一覧に当たらなかった品物です（多い順。×3・3個などの数と、空白のちがいだけ1つにまとめます）。よく使うものは「タブに足す」で足せます（名前は直せます）。</p>
      <ul class="ilist">${list.map(row).join("")}</ul>`
      : '<p class="muted">まだありません。現場がスマホの「自由に書く」に書いて送るか、LINE・電話の注文で品物一覧に当たらない品物を入れると、ここに出ます。</p>'}
    </div>`;
}

/** 品物一覧の品物 → { it, base（データベースの場所） }（ci・ii はデータベースの番号） */
function itemOf(ci, ii) {
  return { it: S.catalog.cats[ci].items[ii], base: `${PATH.catalog}/cats/${ci}/items/${ii}` };
}
/** 品物の行 → [[行の名前, [ボタン…]], …]（データベースの形のちがいをならす） */
const optRows = it => entries(it.opts).map(([, o]) => [o[0], entries(o[1]).map(([, v]) => v), o[2] === true]);
/** 行をデータベースの形にする（「えらばなくてもよい」の行だけ3つめに true） */
const rowsForDb = rows => rows.map(([l, v, free]) => (free ? [l, v, true] : [l, v]));

/** 種類 ci に、ボタンなしの品物を足す（品名は名前そのまま）。番号は、いまのいちばん大きい番号の次 */
async function addItem(ci, name, unit) {
  const c = S.catalog.cats[ci];
  const next = entries(c.items).reduce((m, [k]) => Math.max(m, Number(k)), -1) + 1;
  await set(ref(db, `${PATH.catalog}/cats/${ci}/items/${next}`), { id: "u" + Date.now().toString(36), name, tpl: name, unit: unit || "個" });
}

/** 行のボタンの下の小さい字 → [[ボタン, 字], …]（10/21） */
const hintsOf = (it, label) => entries(it.hints && it.hints[label]).map(([, p]) => entries(p).map(([, x]) => x)).filter(p => p[0] && p[1]);

/** 品物の例の品名（行ごとに、はじめからえらぶボタンか1つめのボタン。出さない行は入れない）。「品名の形」の下に出す（10/21） */
function exampleSpec(it, rows) {
  const nit = { ...it, opts: rows.map(([l, v, f]) => [l, v, f]) }, vals = {};
  rows.forEach(([l, v]) => { const x = rowDef(nit, l) || v[0]; if (x) vals[l] = x; });
  dropHidden(nit, vals);
  return buildSpec(nit, vals);
}

/** 品物の「ボタンを直す」：行（材質・サイズなど）ごとにボタンを足す・外す、行を足す、品物の下の小さい字、かくす（10/14）
 *  10/21：品名の形（tpl）、行ごとの「この行を出すとき」（when）と「はじめからえらんでおくボタン」（def） */
function btnEditor(ci, ii, it) {
  const opts = entries(it.opts).map(([oi, o]) => [oi, o[0], entries(o[1]).map(([, v]) => v), o[2] === true]);
  const at = `data-ci="${ci}" data-ii="${ii}"`;
  // 「この行を出すとき」と「はじめからえらんでおくボタン」
  const condHTML = (oi, label, vals) => {
    const w = (it.when && it.when[label]) || {}, def = (it.def && it.def[label]) || "";
    const others = opts.filter(([, l]) => l !== label), src = others.find(([, l]) => l === w.row);
    const on = src ? entries(w.vals).map(([, v]) => v) : [];
    // 2つ以上の行のどれかで決める形（rows。11/24 ねじ込み継手の「厚さ（高圧）」）。ここで「…のボタンで決める」を変えると、1つの行の形になる
    const rowsTxt = entries(w.rows).map(([, r]) => `「${r}」`).join("か");
    const name = rowsTxt || (src ? `「${src[1]}」` : "");
    const now = !src || !on.length ? "いつも出ます"
      : `${name}が ${on.join("・")} のとき${w.not ? "は出しません（ほかのボタンや「ほか…」で書いたときは出します）" : "だけ出します"}。${name}をえらぶまでは出ません${rowsTxt ? "（上で「…のボタンで決める」を変えると、1つの行で決める形になります）" : ""}`;
    return `
      <div class="cond">
        <div class="row">
          <label class="mini">この行を出すとき
            <select class="inp" data-edit="whenrow" ${at} data-oi="${oi}">
              <option value="">いつも出す</option>
              ${others.map(([, l]) => `<option value="${esc(l)}"${l === w.row ? " selected" : ""}>「${esc(l)}」のボタンで決める</option>`).join("")}
            </select></label>
          ${vals.length ? `<label class="mini">はじめからえらんでおくボタン
            <select class="inp" data-edit="def" ${at} data-oi="${oi}">
              <option value="">えらばない</option>
              ${vals.map(v => `<option${v === def ? " selected" : ""}>${esc(v)}</option>`).join("")}
            </select></label>` : ""}
        </div>
        ${src ? `
          <div class="chips">${src[2].map(v => `<button type="button" class="ctgl" data-whenv="${ci}" data-ii="${ii}" data-oi="${oi}" data-v="${esc(v)}" aria-pressed="${on.includes(v)}">${esc(v)}</button>`).join("")}</div>
          <label class="mini">上でえらんだボタンのとき
            <select class="inp" data-edit="whennot" ${at} data-oi="${oi}">
              <option value=""${w.not ? "" : " selected"}>この行を出す（ほかのときは出さない）</option>
              <option value="1"${w.not ? " selected" : ""}>この行を出さない（ほかのときは出す）</option>
            </select></label>` : ""}
        ${src || def ? `<span class="hint">いま：${esc(now)}${def ? `。はじめから「${esc(def)}」がえらばれています` : ""}</span>` : ""}
      </div>`;
  };
  return `
    <details class="ibtns" id="ib-${ci}-${ii}"><summary>ボタンを直す</summary>
      <label class="mini">品物の下の小さい字
        <input class="inp" data-edit="isub" ${at} value="${esc(it.sub || "")}" maxlength="30" placeholder="（書かない）"></label>
      <label class="mini">品名の形（{ } の所に、その行でえらんだボタンが入ります）
        <input class="inp" data-edit="itpl" ${at} value="${esc(it.tpl || "")}" maxlength="80"></label>
      <span class="hint">例：${esc(exampleSpec(it, opts.map(([, l, v, f]) => [l, v, f])) || "（まだボタンがありません）")}</span>
      ${String(it.tpl || "").includes(`{${TEE_RT}}`) ? `<span class="hint">{${TEE_RT}} には、枝のサイズが呼び径とちがえば RT（異径）、同じか、えらんでいなければ TEE が入ります（同径は ×枝のサイズ をつけません）</span>` : ""}
      ${opts.map(([oi, label, vals, free]) => `
        <div class="mini">${esc(label)}
          <button type="button" class="sw sm" data-optfree="${ci}" data-ii="${ii}" data-oi="${oi}" aria-pressed="${free}"><span class="knob" aria-hidden="true"></span>えらばなくてもよい</button>
          <div class="chips">
            ${vals.map((v, k) => `<span class="chip">${esc(v)}<button type="button" data-optdel="${ci}" data-ii="${ii}" data-oi="${oi}" data-k="${k}" aria-label="${esc(label)} の ${esc(v)} を外す">×</button></span>`).join("")}
            <form class="chip-add" data-form="optadd" data-ci="${ci}" data-ii="${ii}" data-oi="${oi}">
              <input id="oa-${ci}-${ii}-${oi}" class="inp" maxlength="30" autocomplete="off" placeholder="足すボタン" aria-label="${esc(it.name)} の ${esc(label)} に足す">
              <button class="btn">足す</button>
            </form>
          </div>
          ${condHTML(oi, label, vals)}
          ${vals.length ? `
          <details class="chint" id="ch-${ci}-${ii}-${oi}"><summary>ボタンの下の小さい字${hintsOf(it, label).length ? `（${hintsOf(it, label).length}つ）` : ""}</summary>
            <span class="hint">スマホのボタンの下に小さく出ます（注文の文には入りません）。例　350℃まで</span>
            ${vals.map((v, k) => `<label class="mini">${esc(v)}
              <input class="inp" data-edit="chint" ${at} data-oi="${oi}" data-k="${k}" value="${esc(chipHint(it, label, v))}" maxlength="30" placeholder="（書かない）"></label>`).join("")}
          </details>` : ""}
          ${vals.length ? "" : `<button type="button" class="linkbtn" data-rowdel="${ci}" data-ii="${ii}" data-oi="${oi}">「${esc(label)}」の行を外す</button>`}
        </div>`).join("")}
      <form class="chip-add" data-form="rowadd" data-ci="${ci}" data-ii="${ii}">
        <input id="ra-${ci}-${ii}" class="inp" maxlength="12" autocomplete="off" placeholder="足す行の名前（例 種類）" aria-label="${esc(it.name)} に足す行の名前">
        <button class="btn">行を足す</button>
      </form>
      <button type="button" class="linkbtn" data-ihide="${ci}" data-ii="${ii}">${it.hidden ? "スマホに出す" : "この品物をかくす（スマホに出さない）"}</button>
    </details>`;
}

/** 配管用ボルト・ナット（フランジ用。12/5）の「表を直す」：圧力ごとの表（配管の太さ → ボルトの太さ・長さ・1か所の本数・メモ）、
 *  材質のボタン、はじめにえらんでおく圧力、スマホに出す注意。表は it.table（[{p, a, d, n, len, memo}]。js/flange.js） */
function fbEditor(ci, ii, it) {
  const at = `data-ci="${ci}" data-ii="${ii}"`, id = `${ci}-${ii}`;
  const rows = entries(it.table);
  const presses = [...new Set(rows.map(([, r]) => String(r.p || "")).filter(Boolean))];
  const pdef = presses.includes(it.pressDef) ? it.pressDef : presses.includes("10K") ? "10K" : presses[0] || "";
  const cell = (ri, r, f, label, extra = "") =>
    `<input class="inp${f === "memo" ? "" : " num"}" data-edit="fbcell" ${at} data-ri="${ri}" data-f="${f}" value="${esc(r[f] ?? "")}" aria-label="${esc(`${r.p} ${r.a} の${label}`)}" ${extra}>`;
  return `
    <details class="ibtns" id="fb-${id}"><summary>表を直す（圧力・配管の太さ → ボルト）</summary>
      <span class="hint">スマホで圧力と配管の太さをえらぶと、この表のボルトを「六角ボルト（B,N）」として入れます（数＝1か所の本数 × フランジの数）。長さは、フランジどうし（ガスケット3mm・座金なし）のときの長さです。ますを直すと、すぐスマホに出ます。</span>
      <label class="mini">品物の下の小さい字
        <input class="inp" data-edit="isub" ${at} value="${esc(it.sub || "")}" maxlength="30" placeholder="（書かない）"></label>
      <label class="mini">材質のボタン（「、」で区切る。はじめの1つを、はじめからえらんでおきます）
        <input class="inp" data-edit="fbmats" ${at} value="${esc(fbMats(it).join("、"))}" maxlength="80"></label>
      <label class="mini">はじめにえらんでおく圧力
        <select class="inp" data-edit="fbpdef" ${at}>${presses.map(p => `<option${p === pdef ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
      <label class="mini">スマホに出す注意
        <textarea class="inp ta" data-edit="fbwarn" ${at} rows="2" maxlength="200">${esc(it.warn || FB_WARN)}</textarea></label>
      ${presses.map(p => {
        const list = rows.filter(([, r]) => r.p === p);
        return `
        <details class="chint" id="fbp-${id}-${esc(p)}"><summary>${esc(p)} の表（${list.length}行）</summary>
          <div class="fbt-wrap"><table class="fbt">
            <thead><tr><th>配管の太さ</th><th>ボルトの太さ</th><th>長さ（mm）</th><th>1か所の本数</th><th>メモ（事務所だけ）</th><th></th></tr></thead>
            <tbody>${list.map(([ri, r]) => {
              const k = `fb:${id}-${ri}`;
              return `
              <tr><th>${esc(r.a)}</th>
                <td>${cell(ri, r, "d", "ボルトの太さ", 'maxlength="4"')}</td>
                <td>${cell(ri, r, "len", "長さ", 'maxlength="3" inputmode="numeric"')}</td>
                <td>${cell(ri, r, "n", "1か所の本数", 'maxlength="2" inputmode="numeric"')}</td>
                <td>${cell(ri, r, "memo", "メモ", 'maxlength="80"')}</td>
                <td>${ask === k
                  ? `<button type="button" class="linkbtn" data-fbdel="${ci}" data-ii="${ii}" data-ri="${ri}">本当に消す</button> <button type="button" class="linkbtn muted" data-fbno>やめる</button>`
                  : `<button type="button" class="linkbtn muted" data-fbdel="${ci}" data-ii="${ii}" data-ri="${ri}">消す</button>`}</td></tr>`;
            }).join("")}
            </tbody></table></div>
        </details>`;
      }).join("")}
      <form class="chip-add fb-add" data-form="fbadd" ${at}>
        <input id="fba-p-${id}" class="inp" maxlength="5" autocomplete="off" placeholder="圧力 例 10K" aria-label="足す行の圧力">
        <input id="fba-a-${id}" class="inp" maxlength="5" autocomplete="off" placeholder="太さ 例 25A" aria-label="足す行の配管の太さ">
        <input id="fba-d-${id}" class="inp" maxlength="4" autocomplete="off" placeholder="ボルト 例 M16" aria-label="足す行のボルトの太さ">
        <input id="fba-len-${id}" class="inp" maxlength="3" inputmode="numeric" autocomplete="off" placeholder="長さ 例 55" aria-label="足す行の長さ（mm）">
        <input id="fba-n-${id}" class="inp" maxlength="2" inputmode="numeric" autocomplete="off" placeholder="本数 例 4" aria-label="足す行の1か所の本数">
        <button class="btn">行を足す</button>
      </form>
      <button type="button" class="linkbtn" data-ihide="${ci}" data-ii="${ii}">${it.hidden ? "スマホに出す" : "この品物をかくす（スマホに出さない）"}</button>
    </details>`;
}
/** 表のますの字をそろえる（全角→半角・大文字。「16」だけなら「M16」） */
const fbBoltIn = s => { const v = z2h(s).toUpperCase().replace(/\s/g, ""); return /^\d+$/.test(v) ? "M" + v : v; };
const fbIntIn = (s, max) => { const n = Number(z2h(s).trim()); return Number.isInteger(n) && n >= 1 && n <= max ? n : null; };

/* ==================== 登録した端末・合言葉（11章 8） ==================== */
const when = ms => { const d = new Date(ms); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

/* ==================== 会社・注文書（10/14） ==================== */
/** 会社の名前・住所など（FAX の注文書とメールのいちばん下）と、決まり文句（LINE・メール・FAX のいちばん下） */
function companyHTML() {
  if (!S.info) return LOADING;
  const c = S.info.company || {};
  const f = (k, label, ph, extra = "") => `<label class="mini">${label}<input class="inp" data-edit="co" data-k="${k}" value="${esc(c[k] || "")}" placeholder="${esc(ph)}" autocomplete="off" ${extra}></label>`;
  return `
    <p class="hint">ここに入れたものは、プログラムには書かずに、データベースにしまいます（事務所だけが見られます）。会社の名前・住所などは、FAX の注文書とメールのいちばん下に出ます（LINE には出しません）。決まり文句は、LINE・メール・FAX のいちばん下に出ます。</p>
    <div class="block"><h3>会社の名前・住所など</h3><div class="ef-grid">
      ${f("name", "会社の名前", "例 株式会社○○", 'maxlength="60"')}
      ${f("zip", "郵便番号", "例 000-0000", 'maxlength="8" inputmode="numeric"')}
      ${f("addr", "住所", "例 ○○県○○市…", 'maxlength="120"')}
      ${f("tel", "TEL", "例 089-000-0000", 'maxlength="20" inputmode="tel"')}
      ${f("fax", "FAX", "例 089-000-0000", 'maxlength="20" inputmode="tel"')}
      ${f("email", "メール", "例 info@example.co.jp", 'maxlength="100" type="email"')}
      ${f("url", "ホームページ", "例 https://example.co.jp/", 'maxlength="200" type="url"')}
    </div></div>
    <div class="block"><h3>決まり文句（1行に1つ）</h3>
      <textarea class="inp ta" data-edit="phrases" rows="4" maxlength="1000">${esc(S.info.phrases || "")}</textarea></div>
    <div class="block"><h3>FAX の注文書の見本</h3>
      <p class="hint">見本の注文で、印刷の画面を開きます（送らずに、見るだけにできます）。</p>
      <button type="button" class="btn" data-faxtest>ためしに印刷の画面を開く</button></div>`;
}
function faxTest() {
  const place = Object.values(S.place || {}).find(p => p && !p.hidden && !/^取りに/.test(p.name || "")) || {};
  const staff = Object.keys(S.staff || {})[0] || "";
  printFax({
    reqId: "見本",   // 見本は、現場の依頼から作った注文の形（LINE・電話で入れた注文の一言は出さない。11/2）
    supplierName: "（見本）材料屋", to: "御中", chuban: "AB26123", kenmei: "（見本）ポンプ配管修理",
    lines: { a: { spec: "SUS304 六角ボルト M12×55(B,N,SW,2FW)", qty: 20, unit: "組" }, b: { spec: "SUS304 六角ボルト M12×35(B,N,SW,2FW)", qty: 30, unit: "組" } },
    kibou: "最短", basho: place.name || "", bashoText: place.text || "", chumonsha: staff, tantou: staff, memo: "",
  }, { fax: "000-000-0000" }, S.info || {});
}

/* ==================== 通知（10/14） ==================== */
let pushBusy = "", pushNote = null;   // いましていること（on・test・off）／前の結果 { ok, text }

/** このパソコンの通知（オン・オフ・ためし）と、通知がオンのパソコンの一覧 */
function notifyHTML() {
  const st = pushState();
  const note = pushNote ? `<p class="${pushNote.ok ? "ok-note" : "err"}" role="status">${esc(pushNote.text)}</p>` : "";
  let mine;
  if (st === "unsupported") mine = '<p class="warn">このブラウザでは、通知を使えません。Edge か Chrome で開いてください。</p>';
  else if (st === "blocked") mine = `<p class="warn">このパソコンでは、通知が止められています。</p>
      <p class="hint">アドレスバーの左のマーク（鍵など）を押して →「通知」を「許可」にしてから、このページを開きなおしてください。</p>`;
  else if (st === "on") mine = `<p><b>このパソコン：通知はオンです</b></p>
      <div class="row">
        <button type="button" class="btn" data-pushtest${pushBusy ? " disabled" : ""}>${pushBusy === "test" ? "送っています…" : "ためしに通知を送る"}</button>
        <button type="button" class="btn" data-pushoff${pushBusy ? " disabled" : ""}>${pushBusy === "off" ? "オフにしています…" : "オフにする"}</button>
      </div>`;
  else mine = `<button type="button" class="btn primary big full" data-pushon${pushBusy ? " disabled" : ""}>${pushBusy === "on" ? "オンにしています…" : "通知をオンにする"}</button>
      <p class="hint">押すと、ブラウザが「通知を許可しますか」とたずねます。「許可」を押してください。</p>`;
  const pcs = Object.values(S.notify || {}).filter(Boolean);
  const names = [...new Set(pcs.map(t => t.name || "?"))].sort(ja);
  return `
    <p class="hint">現場から新しい依頼が来たら、パソコンの右下に知らせます。このページを閉じていても届きます（パソコンの電源が入っていて、Edge や Chrome が裏で動いているとき）。オンにするのは、パソコン1台ずつです。</p>
    <div class="block"><h3>このパソコンの通知</h3>${mine}${note}</div>
    <div class="block"><h3>通知がオンのパソコン（${names.length}台）</h3>${names.length
      ? `<ul class="plain">${names.map(n => `<li>${esc(n)}</li>`).join("")}</ul>` : '<p class="muted">まだありません</p>'}</div>
    <p class="hint">右下に出ないとき：Windows の「応答不可（集中モード）」がオンになっていないか、Windows の設定 → システム → 通知 で、Edge（Chrome）の通知がオンかを見てください。</p>`;
}

async function pushDo(what) {
  if (pushBusy) return;
  pushBusy = what; pushNote = null; draw(true);
  try {
    if (what === "on") {
      await enablePush();
      pushNote = { ok: true, text: "通知をオンにしました。「ためしに通知を送る」で、右下に出るかたしかめてください。" };
    } else if (what === "off") {
      await disablePush();
      pushNote = { ok: true, text: "このパソコンの通知を、オフにしました。" };
    } else {
      const r = await testPush();
      pushNote = r.ok ? { ok: true, text: "送りました。右下に「ためしの通知」が出れば、だいじょうぶです。" }
        : { ok: false, text: `送れませんでした（${r.error}）` };
    }
  } catch (err) {
    console.error("[通知]", what, err);
    pushNote = { ok: false, text: `${what === "on" ? "オンにできませんでした" : what === "off" ? "オフにできませんでした" : "送れませんでした"}（${err.code === "denied" || err.code === "default" ? err.message : errorText(err)}）` };
  } finally {
    pushBusy = ""; draw(true);
  }
}

function devHTML() {
  if (!S.dev) return LOADING;
  const meUid = auth.currentUser ? auth.currentUser.uid : "";
  const list = Object.entries(S.dev).sort(([, a], [, b]) => ja(a.name || "", b.name || "") || (a.registeredAt || 0) - (b.registeredAt || 0));
  const group = (role, title) => {
    const xs = list.filter(([, d]) => d.role === role);
    const names = xs.map(([, d]) => d.name);
    const twice = names.some((n, i) => names.indexOf(n) !== i);
    return `
      <div class="block"><h3>${title}（${xs.length}台）</h3>
        ${xs.length ? `<ul class="devs">${xs.map(([uid, d]) => devRow(uid, d, uid === meUid)).join("")}</ul>` : '<p class="muted">まだありません。</p>'}
        ${twice ? `<p class="hint">同じ名前が2つ以上あるときは、登録した日時で見分けてください。使わなくなった${role === "genba" ? "スマホ" : "端末"}は消します。${role === "genba" ? "iPhone では、Safari とホーム画面の「よつば資材便」が、別々の端末として登録されます。" : ""}</p>` : ""}
        ${role === "zaiko" ? `<p class="hint">在庫のアプリ（資材便 在庫）を、在庫の合言葉で登録した端末です。登録しただけでは見るだけで、工場をえらぶと、その工場の在庫を入れる・出す・数を直すができます。消すと、在庫も見られなくなります。${zkMine().length ? "" : "工場をえらべるのは、在庫の係のパソコン（野村さん）だけです。"}</p>` : ""}
        ${role === "ogawa" ? '<p class="hint">小川P請求（小川ポンプ請求アプリ）で「資材便とつなぐ」をした端末です。読めるのは、小川ポンプの工事の材料費の合計だけです（注文・材料屋・単価は読めません）。消すと、その端末の小川P請求に材料費が出なくなります。</p>' : ""}
      </div>`;
  };
  return `
    <p class="hint">合言葉で登録した端末です。なくしたスマホや、やめた人のスマホは、ここで消してください。消すと、その端末ではよつば資材便がすぐに使えなくなります（写真だけは、最大1時間見られることがあります）。</p>
    <p class="hint">機種（例 iPhone・ホーム画面）と最後に開いた日は、その端末でアプリを開いたときに入ります（前から登録してある端末は、次に開いたときから）。</p>
    ${group("genba", "現場のスマホ")}
    ${group("office", "事務所のパソコン")}
    ${Object.values(S.dev).some(d => d && d.role === "zaiko") ? group("zaiko", "在庫のアプリの端末") : ""}
    ${Object.values(S.dev).some(d => d && d.role === "sup") ? group("sup", "材料屋の端末") : ""}
    ${Object.values(S.dev).some(d => d && d.role === "ogawa") ? group("ogawa", "小川P請求の端末（材料費の合計を読むだけ）") : ""}
    ${zkKeeperHTML()}
    ${codeHTML()}`;
}

/* 工場の在庫の係（このパソコン。12/17 野村さん）：事務所のアプリの「工場の在庫」のボタンは、在庫の係のパソコンだけに出す。
   係でないパソコンは台帳を開けない（係にする合言葉の欄は台帳のいちばん下にある）ので、係にする入り口をここにも置く。
   たしかめて係に足すのはサーバーのプログラム（zairyoZaikoKeeper。台帳と同じ）。係からはずすのは台帳のいちばん下 */
let zkkBusy = false, zkkErr = "";
const zkWatchOf = p => (p === ZK_PLACE ? S.zkw : S.zkw1) || {};
/** その端末がさわれる工場（在庫の係の工場。12/25） */
const zkPlacesOf = uid => ZK_FACTORIES.filter(p => uid && zkWatchOf(p)[uid]);
const zkMine = () => zkPlacesOf(auth.currentUser ? auth.currentUser.uid : "");
/* 端末ごとの工場（12/25 野村さん）：伊予工場／松前工場／両方。在庫のアプリの端末と、もう在庫の係の事務所の端末に出す。
   えらべるのは在庫の係のパソコン（野村さん）だけ。書くのはサーバーのプログラム（zairyoZaikoKeeper の place） */
let zkpBusy = "";
function zkPlaceHTML(uid, d, me) {
  const cur = zkPlacesOf(uid), app = d.role === "zaiko";
  if (!app && !(d.role === "office" && cur.length)) return "";
  const key = cur.join(","), all = ZK_FACTORIES.join(","), now = key === all ? "両方の工場" : cur.map(p => ZK_PNAME[p]).join("・") || "見るだけ";
  if (!zkMine().length) return `<span class="dev-zk"><b>在庫：</b>${esc(now)}</span>`;
  const opt = [...ZK_FACTORIES.map(p => [p, ZK_PNAME[p]]), [all, "両方"], ...(me ? [] : [["", "見るだけ"]])];
  return `<span class="dev-zk"><b>在庫で入れる・出すができる工場：</b><span class="pick" role="group" aria-label="${esc(d.name || "")}の工場">${opt.map(([v, label]) => `<button type="button" data-zkpl="${esc(uid)}" data-v="${esc(v)}" aria-pressed="${v === key}"${zkpBusy === uid ? " disabled" : ""}>${esc(label)}</button>`).join("")}</span></span>`;
}
async function zkSetPlace(uid, v) {
  const places = v ? v.split(",") : [], d = (S.dev || {})[uid] || {};
  if (zkpBusy || zkPlacesOf(uid).join(",") === v) return;
  zkpBusy = uid; draw(true);
  try {
    await call("zairyoZaikoKeeper")({ action: "place", uid, places });
    toast(`${d.name || "端末"}（${d.kiki || "在庫"}）：${places.length === ZK_FACTORIES.length ? "両方の工場" : places.length ? ZK_PNAME[places[0]] : "見るだけ"} にしました`);
  } finally { zkpBusy = ""; draw(true); }
}
function zkKeeperHTML() {
  if (!S.zkw) return "";
  const on = zkMine().length > 0;
  return `
    <div class="block"><h3>工場の在庫の係（このパソコン）</h3>
      ${on ? `<p class="ok-note">このパソコンは在庫の係です（${zkMine().map(p => esc(ZK_PNAME[p])).join("・")}）。上の「工場の在庫」のボタンが出ます。</p>
        <p class="hint">係からはずすのは、「工場の在庫」のいちばん下（在庫の係・この端末の設定）でできます。</p>`
      : `<p class="muted">このパソコンは在庫の係ではないので、「工場の在庫」のボタンは出ません（注文の画面の「工場に在庫あり」「在庫から出す」は使えます）。在庫の係にするには、在庫の合言葉を入れてください（野村さんが知っています）。</p>
        <div class="field"><span class="lab">在庫の合言葉</span><input id="zkkCode" class="inp" type="password" autocomplete="off"></div>
        ${zkkErr ? `<p class="err" role="alert">${esc(zkkErr)}</p>` : ""}
        <div class="row"><button type="button" class="btn" data-zkjoin${zkkBusy ? " disabled" : ""}>${zkkBusy ? "たしかめています…" : "このパソコンを在庫の係にする"}</button></div>`}
    </div>`;
}
async function zkJoin() {
  const code = (($("#zkkCode", body) || {}).value || "").trim();
  if (!code) { zkkErr = "在庫の合言葉を入れてください"; draw(true); return; }
  zkkBusy = true; zkkErr = ""; draw(true);
  try {
    await call("zairyoZaikoKeeper")({ action: "join", place: ZK_PLACE, code });
    toast("このパソコンを在庫の係にしました。「工場の在庫」のボタンが出ます");
  } catch (err) { zkkErr = errorText(err); }
  finally { zkkBusy = false; draw(true); }
}

/** 最後に開いた日：今日 9:05／きのう 18:30／3日前（10/9） */
function lastOpen(ms) {
  const d = new Date(ms), t = new Date();
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const n = Math.round((day(t) - day(d)) / 86400000);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return n <= 0 ? `今日 ${hm}` : n === 1 ? `きのう ${hm}` : `${n}日前（${d.getMonth() + 1}/${d.getDate()}）`;
}
const OLD_DAYS = 30;   // これより長く開いていない端末は、目立たせる

function devRow(uid, d, me) {
  const k = "dev:" + uid;
  const old = d.seenAt && Date.now() - d.seenAt > OLD_DAYS * 86400000;
  return `
    <li>
      <span class="dev-name"><span><b>${d.role === "sup" ? esc(d.supName || "材料屋") + "・" : ""}${esc(d.name || "（名前なし）")}</b>${d.kiki ? ` <span class="kiki">${esc(d.kiki)}</span>` : ""}</span>
        ${me ? '<span><span class="tag">いま使っているこのパソコン</span></span>' : ""}
        <span class="muted">登録 ${d.registeredAt ? when(d.registeredAt) : "—"}</span>
        <span class="${old ? "hint warn" : "muted"}">最後に開いた ${d.seenAt ? lastOpen(d.seenAt) : "（まだ記録なし）"}${old ? `・${OLD_DAYS}日以上使っていません` : ""}</span>
        ${zkPlaceHTML(uid, d, me)}</span>
      ${me ? '<span class="muted">ここからは消せません</span>'
        : ask === k ? `<span class="kask">本当に消しますか？ ${d.role === "ogawa" ? "この端末の小川P請求に、材料費が出なくなります。もう一度つなぐときは、小川P請求の合言葉で登録しなおします。" : "この端末では、よつば資材便が使えなくなります。もう一度使うときは、合言葉で登録しなおします。"}
          <span class="row"><button type="button" class="btn danger" data-devdelyes="${esc(uid)}">消す</button><button type="button" class="btn" data-askno>やめる</button></span></span>`
        : `<button type="button" class="btn danger" data-devdel="${esc(uid)}">消す</button>`}
    </li>`;
}

function codeHTML() {
  const which = codeKind === "genba" ? "現場" : "事務所";
  return `
    <div class="block"><h3>合言葉を変える</h3>
      <div class="seg" role="radiogroup" aria-label="どちらの合言葉を変えるか">
        ${[["genba", "現場の合言葉"], ["office", "事務所の合言葉"]].map(([k, l]) => `<button type="button" role="radio" data-codekind="${k}" aria-checked="${k === codeKind}">${l}</button>`).join("")}
      </div>
      <form class="codeform" data-form="code" autocomplete="off">
        <label class="mini">新しい${which}の合言葉（6文字以上）
          <input id="cNew1" class="inp" type="password" autocomplete="off" maxlength="64"></label>
        <label class="mini">もう一度、同じ合言葉
          <input id="cNew2" class="inp" type="password" autocomplete="off" maxlength="64"></label>
        <button class="btn primary">${which}の合言葉を変える</button>
      </form>
      <p class="hint">変えても、もう登録した端末はそのまま使えます。新しい合言葉は、これから登録する端末だけに使います。全角・半角、大文字・小文字のちがいは同じとみなします。合言葉は LINE やメールに書かず、口で伝えてください。</p>
    </div>`;
}

/* ==================== 覚えた当て方（11章 7-4） ==================== */
// LINE・電話の注文で、品物一覧に当てて入れた品名の書き方。キーは書き方をそろえて URL の形にしたもの（line-parse.js の memoDbKey）
let mQ = "";
/** キー → 画面に出す書き方（そろえた形。大文字・空白なし・「×」は x） */
function memoText(k) {
  try { return decodeURIComponent(String(k).replace(/%2E/g, ".")); } catch (err) { return String(k); }
}
/** 覚えた答え → 画面に出す言葉 */
function memoAnswer(m, cat) {
  if (m.note) return "品物ではない行（メモに入れる）";
  if (m.free) return "一覧にない品物（文のまま）";
  const it = cat && cat.item.get(m.key);
  const extra = (m.vals || {})["書いたまま"] || "";   // どの行にも入らない言葉（品名のおわりに残す。line-match.js。11/9）
  // LINE とちがっても聞かないしるし（line-match.js。12/21）：「種類」「メッキなし」
  const ok = String((m.vals || {})["LINEとちがう"] || "").split(/\s+/).filter(Boolean).map(w => (w === "種類" ? "品物の種類" : w === "メッキなし" ? "メッキを入れない" : w));
  return it ? `${buildSpec(it, m.vals || {}) || it.name}${extra ? " " + extra : ""}${ok.length ? `（LINE とちがうが、${ok.join("・")}はこのまま）` : ""}` : `品物一覧にない品物（${m.key}）`;
}

function memoHTML() {
  return `
    <p class="hint">LINE・電話の注文で、品物一覧に当てて入れた品名の書き方を覚えています。次から同じ書き方は、AI を使わずにこの品物に当てます。まちがって覚えたものは、ここで消してください（消すと、次は AI でもう一度当てます）。</p>
    <input id="mQ" class="inp search" type="search" placeholder="書き方・品物でさがす" aria-label="書き方・品物でさがす" value="${esc(mQ)}">
    <h3 class="set-h">LINE・電話の品名</h3>
    <div id="mList" class="set-body">${memoListHTML()}</div>
    <h3 class="set-h">納品書の書き方（材料屋ごと）</h3>
    <p class="hint">納品書の取りこみで「どの注文の品物？」をえらんで覚えた、材料屋ごとの書き方です。次から同じ書き方は、自動でこの品物に合わせます。まちがってえらんで覚えたものは、ここで消してください（消すと、次はまたえらぶ形にもどります）。</p>
    <div id="saList" class="set-body">${slipAliasListHTML()}</div>`;
}

function memoListHTML() {
  if (!S.memo || !S.catalog) return LOADING;
  const cat = S.catalog.cats ? normCatalog(S.catalog) : null;
  const q = z2h(mQ).trim().toLowerCase();
  const all = Object.entries(S.memo).map(([k, m]) => ({ k, m, text: memoText(k), ans: memoAnswer(m, cat) }))
    .sort((a, b) => (b.m.at || 0) - (a.m.at || 0));
  const list = all.filter(x => !q || [x.text, x.ans].some(v => z2h(v).toLowerCase().includes(q)));
  if (!all.length) return '<p class="muted">まだ覚えていません。LINE・電話の注文で品物一覧に当てて入れると、ここにたまります。</p>';
  return `
    <p class="muted">${all.length}件${q ? `（「${esc(mQ)}」にあてはまるもの ${list.length}件）` : ""}</p>
    <ul class="staff memos">${list.map(({ k, m, text, ans }) => `
      <li><span class="memo-txt"><b>${esc(text)}</b><span class="muted">→ ${esc(ans)}${m.at ? `・${when(m.at)}` : ""}</span></span>
        ${ask === "memo:" + k
          ? `<span class="row"><button type="button" class="btn danger" data-memodelyes="${esc(k)}">消す</button><button type="button" class="btn" data-askno>やめる</button></span>`
          : `<button type="button" class="btn danger" data-memodel="${esc(k)}">消す</button>`}
      </li>`).join("")}</ul>`;
}

/** 納品書の書き方（材料屋ごと。11/19）：/zairyo/master/slipAlias/{材料屋}/{書き方}＝{ spec: 注文の品名, at } */
function slipAliasListHTML() {
  if (!S.slipAlias || !S.sup) return LOADING;
  const q = z2h(mQ).trim().toLowerCase();
  const all = Object.entries(S.slipAlias).flatMap(([sup, m]) => Object.entries(m || {}).map(([k, a]) => ({ sup, k, a: a || {}, name: (S.sup[sup] || {}).name || sup, text: memoText(k) })))
    .sort((x, y) => (y.a.at || 0) - (x.a.at || 0));
  const list = all.filter(x => !q || [x.name, x.text, x.a.spec].some(v => z2h(v || "").toLowerCase().includes(q)));
  if (!all.length) return '<p class="muted">まだ覚えていません。納品書の取りこみで「どの注文の品物？」をえらんで入れると、ここにたまります。</p>';
  return `
    <p class="muted">${all.length}件${q ? `（「${esc(mQ)}」にあてはまるもの ${list.length}件）` : ""}</p>
    <ul class="staff memos">${list.map(({ sup, k, a, name, text }) => `
      <li><span class="memo-txt"><b>${esc(name)}：${esc(text)}</b><span class="muted">→ ${esc(a.spec || "")}${a.at ? `・${when(a.at)}` : ""}</span></span>
        ${ask === "sa:" + sup + "/" + k
          ? `<span class="row"><button type="button" class="btn danger" data-sadelyes="${esc(sup + "/" + k)}">消す</button><button type="button" class="btn" data-askno>やめる</button></span>`
          : `<button type="button" class="btn danger" data-sadel="${esc(sup + "/" + k)}">消す</button>`}
      </li>`).join("")}</ul>`;
}

/* ==================== バックアップ（11章 8-2） ==================== */
let bk = null, bkBusy = false;   // いまのデータ（中身の数を出すため）／保存しているところ

/** タブを開いたときに、いまのデータを読む（中身の数を出す） */
function readBk() {
  readAll().then(d => { bk = d; draw(); }, showErr);
}

function backupHTML() {
  const last = lastBackup();
  return `
    <p class="hint">いまのデータを、このパソコンに1つのファイルで保存します。パソコンがこわれたり、まちがえて消したりしたときに、このファイルから元にもどせます。</p>
    <div class="block"><h3>入るもの</h3>
      <ul class="bk-list">${BACKUP_PATHS.map(([p, label]) => `
        <li><span>${esc(label)}</span><span class="muted">${bk ? esc(countText(p, bk[p])) : "読んでいます…"}</span></li>`).join("")}
      </ul>
      <p class="hint">写真と合言葉は入りません。写真は、下の「自動の保存」で週に1回、別の置き場に保存しています。</p>
    </div>
    <div class="block"><h3>今すぐ保存</h3>
      <button type="button" class="btn primary big" data-backup${bkBusy ? " disabled" : ""}>${bkBusy ? "保存しています…" : "今すぐバックアップを保存"}</button>
      <p class="muted">${last ? `このパソコンで前に保存したのは ${when(last.at)}（${esc(last.name)}）` : "このパソコンでは、まだ保存していません"}</p>
      <p class="hint">ファイルは、パソコンの「ダウンロード」に入ります。人の名前や金額が入っているので、LINE やメールで外に送らないでください。</p>
    </div>
    ${autoHTML()}
    <div class="block"><h3>元にもどすとき</h3>
      <p class="hint">もどすのは、持ち主のパソコンで行います（まちがえて今のデータを上書きしないように、この画面からはもどせません）。こまったときは、保存したファイルを持って持ち主に知らせてください。</p>
    </div>`;
}

/** 自動の保存（夜中3時。データは毎日・写真は週1回）の、前の結果 */
const kb = b => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);
function autoHTML() {
  if (!S.blog) return "";
  const { data: d, photos: p, files: fl } = S.blog;
  const late = !d || !d.ok || Date.now() - d.at > 2 * 86400000;   // 2日より前のまま
  const row = (label, x, ok) => `
    <li><span>${label}</span><span class="${!x ? "muted" : x.ok ? "muted" : "hint warn"}">${!x ? "まだ動いていません"
      : x.ok ? `○ ${when(x.at)}　${ok(x)}` : `× ${when(x.at)}　うまくいきませんでした`}</span></li>`;
  return `
    <div class="block"><h3>自動の保存（毎日 夜中3時）</h3>
      <ul class="bk-list">
        ${row("データ（毎日）", d, x => `依頼 ${x.requests}件・注文 ${x.orders}件（${kb(x.bytes)}）`)}
        ${row("写真（週1回・日曜）", p, x => (x.count ? `写真 ${x.count}枚（${kb(x.bytes)}）` : "写真 0枚（写真がまだありません）"))}
        ${fl ? row("注文のファイル（毎日・新しいものだけ）", fl, x => `新しく ${x.count}つ（${kb(x.bytes || 0)}）・ぜんぶで ${x.total}つ`) : ""}
      </ul>
      ${fl && !fl.ok ? '<p class="hint warn">注文のファイルの保存がうまくいきませんでした。次の日の夜中に、もう一度ためします。</p>' : ""}
      ${d && late ? '<p class="hint warn">自動の保存が、2日以上うまくいっていません。持ち主に知らせてください。</p>' : ""}
      ${p && !p.ok ? '<p class="hint warn">写真の保存がうまくいきませんでした。次の日の夜中に、もう一度ためします。</p>' : ""}
      <p class="hint">保存先は、東京にある別の置き場です。12週（約3か月）たったものは、自動で消えます（注文のファイルは、消える前にもう一度保存します）。</p>
    </div>`;
}

async function doBackup() {
  if (bkBusy) return;
  bkBusy = true;
  draw(true);
  try {
    const me = S.dev && auth.currentUser && S.dev[auth.currentUser.uid];
    const r = await saveBackup((me && me.name) || "");
    bk = r.data;
    toast(`保存しました（${r.name}・${Math.max(1, Math.round(r.size / 1024))}KB）`);
  } finally {
    bkBusy = false;
    draw(true);
  }
}

/* ==================== AI（11章 7-3） ==================== */
// AI はサーバーのプログラム zairyoAi を通して使う（APIキーはサーバーにだけある）
const ai = { usage: null, err: "", test: null, busy: false };

function readAi() {
  call("zairyoAi")({ task: "usage" }).then(r => { ai.usage = r.data; ai.err = ""; draw(); }, ex => { ai.err = errorText(ex); draw(); });
}

function aiHTML() {
  const u = ai.usage, t = ai.test;
  return `
    <p class="hint">AI（Claude）は、LINE の品名を品物一覧に当てるときと、納品書を読むときに使います（これから作ります）。使えるのは事務所の端末だけです。</p>
    <div class="block"><h3>今日つかった回数</h3>
      ${u ? `<p><span class="money">${u.used}</span> / ${u.limit} 回</p>` : ai.err ? `<p class="warn">${esc(ai.err)}</p>` : '<p class="muted">読んでいます…</p>'}
      <p class="hint">1日 ${u ? u.limit : "100"} 回までにしています。Claude Console でも、月のお金の上限を決めてあります。</p></div>
    <div class="block"><h3>AI につながるかためす</h3>
      <button type="button" class="btn" data-aiping${ai.busy ? " disabled" : ""}>${ai.busy ? "ためしています…" : "ためす"}</button>
      ${t ? (t.ok ? `<p class="okmsg">○ つながりました（${(t.ms / 1000).toFixed(1)}秒・AI の答え「${esc(t.reply)}」）</p>` : `<p class="warn">× ${esc(t.msg)}</p>`) : ""}
      <p class="hint">押すと AI を1回呼びます（1回 1円もかかりません）。このためしは Claude Opus 5.5 を使います。LINE の品名の当ては Claude Sonnet 5.5 です（くらべて決めました）。</p></div>`;
}

async function pingAi() {
  if (ai.busy) return;
  ai.busy = true;
  draw(true);
  try {
    const r = (await call("zairyoAi")({ task: "ping" })).data;
    ai.usage = r;
    ai.test = r.ok ? { ok: true, ms: r.ms, reply: r.reply } : { ok: false, msg: "AI に断られました" };
  } catch (ex) {
    ai.test = { ok: false, msg: errorText(ex) };
  } finally {
    ai.busy = false;
    draw(true);
  }
}

/* ==================== 押したとき ==================== */
async function onClick(e) {
  const t = e.target.closest("button");
  if (!t) return;
  const d = t.dataset;

  if ("backup" in d) return doBackup();
  if ("ogawa" in d) return ogawaRebuild();
  if ("kjcopy" in d) return koujiRebuild();   // data-kouji は事務所の画面の工事のカードで使っているので、べつの名前
  if ("zkcopy" in d) return zaikoCopyRebuild();   // 工場の在庫の写し（12/10）
  if ("zkpl" in d) return zkSetPlace(d.zkpl, d.v);   // 端末ごとの工場（12/25）
  if ("zkjoin" in d) return zkJoin();   // このパソコンを在庫の係にする（12/17）
  if ("aiping" in d) return pingAi();
  if ("pushon" in d) return pushDo("on");
  if ("faxtest" in d) return faxTest();
  if ("pushtest" in d) return pushDo("test");
  if ("pushoff" in d) return pushDo("off");

  if (d.supsend) {
    const s = S.sup[d.supsend], v = d.v || null;
    await update(ref(db, `${PATH.sup}/${d.supsend}`), { send: v });
    toast(`${s.name} の送り方を「${(SEND_BY.find(([x]) => x === (v || "")) || [, "決めない"])[1]}」にしました`);
    return;
  }
  if (d.supqsend) {   // 見積の送り方（12/14）
    const s = S.sup[d.supqsend], v = d.v || null;
    await update(ref(db, `${PATH.sup}/${d.supqsend}`), { qsend: v });
    toast(`${s.name} の見積の送り方を「${(QSEND_BY.find(([x]) => x === (v || "")) || [, "注文と同じ"])[1]}」にしました`);
    return;
  }
  if (d.supshime) {   // 締め日（11/19）：月末はしまわない（ないときは月末）
    const s = S.sup[d.supshime], v = Number(d.v) || 0;
    await update(ref(db, `${PATH.sup}/${d.supshime}`), { shime: v || null });
    toast(`${s.name} の締め日を「${shimeText(v)}」にしました`);
    return;
  }
  if (d.supshop) {
    const s = S.sup[d.supshop], sh = SHOPS.find(x => x.id === d.v);
    if (!sh) return;
    await update(ref(db, `${PATH.sup}/${d.supshop}`), { shop: sh.id });
    toast(`${s.name} のお店を「${sh.name}」にしました`);
    return;
  }
  if (d.swaz) {
    const s = S.sup[d.swaz];
    await update(ref(db, `${PATH.sup}/${d.swaz}`), { azukari: !s.azukari });
    toast(`${s.name} の預かりを${s.azukari ? "使わないように" : "使うように"}しました`);
  } else if (d.swapp) {
    // 材料屋のアプリで受ける（2回目）。OFF にしても、もう登録した端末は消さない（「登録した端末」で消す）
    const s = S.sup[d.swapp];
    await update(ref(db, `${PATH.sup}/${d.swapp}`), { app: !s.app });
    toast(s.app ? `${s.name} を「材料屋のアプリで受ける」から外しました` : `${s.name} を「材料屋のアプリで受ける」にしました。専用リンクを作って、合言葉を決めてください`);
  } else if (d.supmake || d.supremakeyes) {
    const id = d.supmake || d.supremakeyes, s = S.sup[id];
    ask = "";
    t.disabled = true;
    try { await call("zairyoSupLink")({ supId: id, remake: !!d.supremakeyes }); } finally { t.disabled = false; }
    toast(d.supremakeyes ? `${s.name} の専用リンクを作り直しました。前のリンクでは、もう登録できません` : `${s.name} の専用リンクを作りました`);
  } else if (d.supremake) {
    ask = "remake:" + d.supremake;
    draw(true);
  } else if (d.supcopy) {
    const acc = (S.supAccess || {})[d.supcopy] || {};
    const url = new URL(`zairyoya.html?k=${acc.key}`, location.href).href;
    try { await navigator.clipboard.writeText(url); toast("専用リンクをコピーしました。LINE・メールで材料屋さんに送ってください"); }
    catch (err) { toast("コピーできませんでした。リンクの文字を選んでコピーしてください"); }
  } else if (d.suphide) {
    const s = S.sup[d.suphide];
    await update(ref(db, `${PATH.sup}/${d.suphide}`), { hidden: !s.hidden });
    toast(`${s.name} を${s.hidden ? "出しました" : "かくしました"}`);
  } else if (d.aliasdel) {
    const s = S.sup[d.aliasdel];
    const list = entries(s.alias).map(([, a]) => a);
    const gone = list.splice(Number(d.i), 1)[0];
    await set(ref(db, `${PATH.sup}/${d.aliasdel}/alias`), list.length ? list : null);
    toast(`${s.name} の読みかえから「${gone}」を外しました`);
  } else if (d.freepick) {
    freePick = d.freepick;
    $("#fname", body)?.remove();   // 前に開いた品物の名前を持ちこさない（新しく開いた品物の、いちばん多い書き方を入れる）
    draw(true);
  } else if ("freeno" in d) {
    freePick = "";
    $("#fname", body)?.remove();
    draw(true);
  } else if (d.optfree) {
    // 行ごとの「えらばなくてもよい」（10/14）。オフの行は、現場がえらばないとカートに入れられない
    const { it, base } = itemOf(d.optfree, d.ii), [label, , free] = optRows(it)[Number(d.oi)];
    await set(ref(db, `${base}/opts/${d.oi}/2`), free ? null : true);
    toast(free ? `${it.name} の「${label}」を、必ずえらぶ行にしました` : `${it.name} の「${label}」を、えらばなくてもよい行にしました`);
  } else if (d.whenv) {
    // 「この行を出すとき」のボタンを入れる・外す（10/21）
    const { it, base } = itemOf(d.whenv, d.ii), [label] = optRows(it)[Number(d.oi)];
    const list = entries(it.when && it.when[label] && it.when[label].vals).map(([, v]) => v);
    const next = list.includes(d.v) ? list.filter(v => v !== d.v) : [...list, d.v];
    await set(ref(db, `${base}/when/${label}/vals`), next.length ? next : null);
    toast(`${it.name} の「${label}」を出すときを直しました`);
  } else if (d.optdel) {
    const { it, base } = itemOf(d.optdel, d.ii), [label, vals] = optRows(it)[Number(d.oi)];
    const gone = vals.splice(Number(d.k), 1)[0];
    // 外したボタンを使っている「はじめからえらぶ」「この行を出すとき」からも外す（10/21）
    const up = { [`opts/${d.oi}/1`]: vals.length ? vals : null };
    if (it.def && it.def[label] === gone) up[`def/${label}`] = null;
    const hs = hintsOf(it, label);
    if (hs.some(([c]) => c === gone)) { const l = hs.filter(([c]) => c !== gone); up[`hints/${label}`] = l.length ? l : null; }
    for (const [k, w] of Object.entries(it.when || {})) {
      if (!w || w.row !== label) continue;
      const l = entries(w.vals).map(([, v]) => v).filter(v => v !== gone);
      up[`when/${k}/vals`] = l.length ? l : null;
    }
    await update(ref(db, base), up);
    toast(`${it.name} の「${label}」から「${gone}」を外しました`);
  } else if (d.rowdel) {
    const { it, base } = itemOf(d.rowdel, d.ii), rows = optRows(it);
    const [label] = rows.splice(Number(d.oi), 1)[0];
    const tpl = String(it.tpl || "").replace(`{${label}}`, "").replace(/\s{2,}/g, " ").trim();
    // その行の「出すとき」「はじめから」と、その行で決めていたほかの行の「出すとき」も消す（10/21）
    const when = { ...(it.when || {}) }, def = { ...(it.def || {}) }, hints = { ...(it.hints || {}) };
    delete when[label]; delete def[label]; delete hints[label];
    for (const [k, w] of Object.entries(when)) if (!w || w.row === label) delete when[k];
    await update(ref(db, base), { opts: rows.length ? rowsForDb(rows) : null, tpl,
      when: Object.keys(when).length ? when : null, def: Object.keys(def).length ? def : null, hints: Object.keys(hints).length ? hints : null });
    toast(`${it.name} の「${label}」の行を外しました`);
  } else if (d.fbdel) {
    // 配管用ボルト・ナット（フランジ用）の表の行を消す（2回押す。12/5）
    const k = `fb:${d.fbdel}-${d.ii}-${d.ri}`;
    if (ask !== k) { ask = k; draw(true); return; }
    ask = "";
    const { it, base } = itemOf(d.fbdel, d.ii), rows = entries(it.table), gone = (rows.find(([ri]) => ri === d.ri) || [])[1];
    if (!gone) { draw(true); return; }
    if (rows.length <= 1) { draw(true); toast("表の行を全部は消せません（スマホで使えなくなるので、品物をかくしてください）"); return; }
    await set(ref(db, `${base}/table`), rows.filter(([ri]) => ri !== d.ri).map(([, r]) => r));
    toast(`${gone.p} ${gone.a} の行を消しました`);
  } else if ("fbno" in d) {
    ask = "";
    draw(true);
  } else if (d.ihide) {
    const { it, base } = itemOf(d.ihide, d.ii);
    await update(ref(db, base), { hidden: it.hidden ? null : true });
    toast(it.hidden ? `${it.name} をスマホに出しました` : `${it.name} をかくしました（スマホに出ません）`);
  } else if (d.ccdel) {
    const s = S.sup[d.ccdel];
    const list = entries(s.cc).map(([, a]) => a);
    const gone = list.splice(Number(d.i), 1)[0];
    await set(ref(db, `${PATH.sup}/${d.ccdel}/cc`), list.length ? list : null);
    toast(`${s.name} の CC から ${gone} を外しました`);
  } else if (d.khide) {
    const k = kPath(d.khide);
    await update(ref(db, k.path), { hidden: !k.x.hidden });
    toast(`${k.key}（${k.x.name}）を${k.x.hidden ? "出しました" : "かくしました"}`);
  } else if (d.kdel || d.staffdel || d.devdel || d.memodel || d.sadel) {
    ask = d.kdel || (d.staffdel ? "staff:" + d.staffdel : d.devdel ? "dev:" + d.devdel : d.sadel ? "sa:" + d.sadel : "memo:" + d.memodel);
    draw(true);
  } else if (d.sadelyes) {   // 納品書の書き方を消す（11/19）
    const [sup, k] = [d.sadelyes.slice(0, d.sadelyes.indexOf("/")), d.sadelyes.slice(d.sadelyes.indexOf("/") + 1)];
    ask = "";
    await remove(ref(db, `${PATH.slipAlias}/${sup}/${k}`));
    toast(`「${memoText(k)}」（${(S.sup[sup] || {}).name || sup}）の書き方を消しました。次は、またえらぶ形にもどります`);
  } else if (d.memodelyes) {
    const k = d.memodelyes;
    ask = "";
    await remove(ref(db, `${PATH.memo}/${k}`));
    toast(`「${memoText(k)}」の覚えた当て方を消しました。次は AI でもう一度当てます`);
  } else if (d.devdelyes) {
    const x = S.dev[d.devdelyes] || {};
    t.disabled = true;
    try {
      await call("zairyoRemoveDevice")({ uid: d.devdelyes });
    } catch (err) {
      t.disabled = false;
      throw err;
    }
    ask = "";
    draw(true);
    toast(`${x.name || ""}（${x.kiki || (x.role === "office" ? "事務所" : "現場")}）の端末を消しました`);
  } else if (d.codekind) {
    codeKind = d.codekind;
    draw(true);
  } else if ("askno" in d) {
    ask = "";
    draw(true);
  } else if (d.kdelyes) {
    const k = kPath(d.kdelyes);
    ask = "";
    await remove(ref(db, k.path));
    toast(`${k.key}（${k.x.name}）を消しました`);
  } else if (d.staffhide) {
    const n = d.staffhide, x = S.staff[n];
    await update(ref(db, `${PATH.staff}/${n}`), { hidden: !x.hidden });
    toast(`${n} を${x.hidden ? "出しました" : "かくしました"}`);
  } else if (d.pickowner) {
    if (pickOwners.has(d.pickowner)) pickOwners.delete(d.pickowner);
    else pickOwners.add(d.pickowner);
    draw(true);
  } else if ("addowners" in d) {
    const names = [...pickOwners];
    if (!names.length) return;
    pickOwners.clear();
    await update(ref(db, PATH.staff), Object.fromEntries(names.map(n => [n, { addedAt: serverTimestamp() }])));
    toast(`${names.join("・")} を足しました`);
  } else if (d.staffdelyes) {
    ask = "";
    await remove(ref(db, `${PATH.staff}/${d.staffdelyes}`));
    toast(`${d.staffdelyes} を消しました`);
  } else if (d.placehide) {
    const p = S.place[d.placehide];
    await update(ref(db, `${PATH.place}/${d.placehide}`), { hidden: !p.hidden });
    toast(`${p.name} を${p.hidden ? "出しました" : "かくしました"}`);
  }
}

/* ==================== 欄を入れ終わったとき ==================== */
async function onChange(e) {
  const t = e.target, d = t.dataset;
  if (!d.edit) return;
  const v = t.value.trim();

  if (d.edit === "to") {
    const s = S.sup[d.id];
    await update(ref(db, `${PATH.sup}/${d.id}`), { to: v || "御中" });
    toast(`${s.name} の宛名を「${v || "御中"}」にしました`);
  } else if (d.edit === "email") {
    const s = S.sup[d.id];
    if (v && !EMAIL_RE.test(v)) { toast("メールアドレスの形がちがいます（例 order@example.co.jp）"); return; }
    await update(ref(db, `${PATH.sup}/${d.id}`), { email: v || null });
    toast(v ? `${s.name} のメールアドレスを入れました` : `${s.name} のメールアドレスを消しました`);
  } else if (d.edit === "tel" || d.edit === "faxno") {
    // 電話番号・FAX 番号（全角は半角に。数字・ハイフン・かっこ・空白だけ）
    const tel = z2h(v).replace(/[ー－―]/g, "-").trim();
    if (tel && !TEL_RE.test(tel)) { toast("番号の形がちがいます（例 090-0000-0000）"); return; }
    if (d.edit === "tel") {
      await set(ref(db, `${PATH.info}/tels/${d.name}`), tel || null);
      toast(tel ? `${d.name} の電話番号を入れました` : `${d.name} の電話番号を消しました`);
    } else {
      const s = S.sup[d.id];
      await update(ref(db, `${PATH.sup}/${d.id}`), { fax: tel || null });
      toast(tel ? `${s.name} の FAX 番号を入れました` : `${s.name} の FAX 番号を消しました`);
    }
  } else if (d.edit === "co" || d.edit === "phrases") {
    // 会社の名前・住所など／決まり文句（1行に1つ）
    const k = d.edit === "phrases" ? "phrases" : d.k;
    let val = d.edit === "phrases" ? t.value.split("\n").map(x => x.trim()).filter(Boolean).join("\n") : v;
    if (["tel", "fax", "zip"].includes(k)) val = z2h(val).replace(/[ー－―]/g, "-").trim();
    const bad = { email: x => !EMAIL_RE.test(x), url: x => !/^https?:\/\/\S+$/.test(x), tel: x => !TEL_RE.test(x), fax: x => !TEL_RE.test(x), zip: x => !/^\d{3}-?\d{4}$/.test(x) }[k];
    if (val && bad && bad(val)) { toast("形がちがいます。たしかめてください"); return; }
    await set(ref(db, k === "phrases" ? `${PATH.info}/phrases` : `${PATH.info}/company/${k}`), val || null);
    toast("会社・注文書の設定を直しました");
  } else if (d.edit === "fbcell") {
    // 配管用ボルト・ナット（フランジ用）の表のます（12/5）。形がちがえば、もとにもどす
    const { it, base } = itemOf(d.ci, d.ii), r = (entries(it.table).find(([ri]) => ri === d.ri) || [])[1];
    if (!r) return;
    const label = { d: "ボルトの太さ", len: "長さ", n: "1か所の本数", memo: "メモ" }[d.f];
    if (!label) return;
    const back = msg => { t.value = r[d.f] ?? ""; toast(msg); };
    let val = v || null;
    if (d.f === "d") { val = fbBoltIn(v); if (!/^M\d{1,2}$/.test(val)) return back("ボルトの太さは M16 のように書いてください"); }
    if (d.f === "len") { val = fbIntIn(v, 999); if (val == null) return back("長さは 55 のような数（mm）で書いてください"); }
    if (d.f === "n") { val = fbIntIn(v, 99); if (val == null) return back("1か所の本数は 4 のような数で書いてください"); }
    if ((r[d.f] ?? null) === val) { t.value = val ?? ""; return; }
    await set(ref(db, `${base}/table/${d.ri}/${d.f}`), val);
    toast(`${r.p} ${r.a} の${label}を直しました`);
  } else if (d.edit === "fbmats") {
    const { it, base } = itemOf(d.ci, d.ii);
    const list = [...new Set(z2h(v).split(/[、,\s]+/).map(x => x.trim()).filter(Boolean))];
    if (!list.length) { t.value = fbMats(it).join("、"); toast("材質のボタンを1つ以上書いてください"); return; }
    await set(ref(db, `${base}/mats`), list);
    toast(`${it.name} の材質のボタンを「${list.join("・")}」にしました`);
  } else if (d.edit === "fbpdef") {
    const { it, base } = itemOf(d.ci, d.ii);
    await set(ref(db, `${base}/pressDef`), v || null);
    toast(`${it.name} で、はじめから ${v} をえらんでおきます`);
  } else if (d.edit === "fbwarn") {
    const { it, base } = itemOf(d.ci, d.ii);
    if (!v) t.value = FB_WARN;   // 空にしたら、はじめの字を出す
    await set(ref(db, `${base}/warn`), v && v !== FB_WARN ? v : null);
    toast(v ? `${it.name} の注意を直しました` : `${it.name} の注意を、はじめの字にもどしました`);
  } else if (d.edit === "isub") {
    const { it, base } = itemOf(d.ci, d.ii);
    await set(ref(db, `${base}/sub`), v || null);
    toast(`${it.name} の下の小さい字を直しました`);
  } else if (d.edit === "itpl") {
    // 品名の形：{ } の中は、いまある行の名前だけ。行は全部 { } に入っていること（えらんだボタンが品名に入らないと困るので）（10/21）
    const { it, base } = itemOf(d.ci, d.ii), rows = optRows(it).map(([l]) => l);
    const used = [...v.matchAll(/\{(.+?)\}/g)].map(m => m[1]).filter(l => l !== TEE_RT);   // {TEE/RT}（チーズの TEE か RT。11/10）は行でなくてよい
    const unknown = used.filter(l => !rows.includes(l)), missing = rows.filter(l => !used.includes(l));
    const back = msg => { t.value = it.tpl || ""; toast(msg); };
    if (!v) return back("品名の形は空にできません");
    if (unknown.length) return back(`「${unknown.join("・")}」という行はありません（{ } の中は行の名前）`);
    if (missing.length) return back(`「${missing.join("・")}」の行が入っていません（{${missing[0]}} を入れてください）`);
    await set(ref(db, `${base}/tpl`), v);
    toast(`${it.name} の品名の形を直しました`);
  } else if (d.edit === "chint") {
    // ボタンの下の小さい字（10/21）。行ごとに [[ボタン, 字], …] で入れなおす（ボタンの順）
    const { it, base } = itemOf(d.ci, d.ii), [label, vals] = optRows(it)[Number(d.oi)], chip = vals[Number(d.k)];
    if (!chip) return;
    const cur = new Map(hintsOf(it, label));
    if (v) cur.set(chip, v); else cur.delete(chip);
    const pairs = vals.filter(x => cur.has(x)).map(x => [x, cur.get(x)]);
    await set(ref(db, `${base}/hints/${label}`), pairs.length ? pairs : null);
    toast(v ? `${it.name} の「${chip}」の下に「${v}」と出します` : `${it.name} の「${chip}」の下の字を消しました`);
  } else if (d.edit === "whenrow" || d.edit === "whennot" || d.edit === "def") {
    // 行ごとの「この行を出すとき」「はじめからえらんでおくボタン」（10/21）
    const { it, base } = itemOf(d.ci, d.ii), [label] = optRows(it)[Number(d.oi)];
    if (d.edit === "whenrow") await set(ref(db, `${base}/when/${label}`), v ? { row: v } : null);
    else if (d.edit === "whennot") await set(ref(db, `${base}/when/${label}/not`), v ? true : null);
    else await set(ref(db, `${base}/def/${label}`), v || null);
    toast(d.edit === "def" ? (v ? `${it.name} の「${label}」は、はじめから「${v}」をえらびます` : `${it.name} の「${label}」は、はじめから えらばないようにしました`)
      : `${it.name} の「${label}」を出すときを直しました${d.edit === "whenrow" && v ? `（「${v}」のボタンをえらんでください）` : ""}`);
  } else if (d.edit === "lineto") {
    const s = S.sup[d.id];
    await update(ref(db, `${PATH.sup}/${d.id}`), { lineTo: v || null });
    toast(v ? `${s.name} の LINE の送り先を「${v}」にしました` : `${s.name} の LINE の送り先を消しました`);
  } else if (d.edit === "kname" || d.edit === "kkana") {
    const k = kPath(d.k);
    if (d.edit === "kname" && !v) { t.value = k.x.name; toast("名前は空にできません"); return; }
    await update(ref(db, k.path), d.edit === "kname" ? { name: v } : { kana: v });
    toast(d.edit === "kname" ? `${k.key} の名前を「${v}」にしました` : `${k.key} のよみを直しました`);
  } else if (d.edit === "pname" || d.edit === "ptext") {
    const p = S.place[d.id];
    if (d.edit === "pname" && !v) { t.value = p.name; toast("名前は空にできません"); return; }
    await update(ref(db, `${PATH.place}/${d.id}`), d.edit === "pname" ? { name: v } : { text: v });
    toast(d.edit === "pname" ? `届け先の名前を「${v}」にしました` : `${p.name} の注文の文を直しました`);
  } else if (d.edit === "catsup" || d.edit === "itemsup") {
    const path = d.edit === "catsup"
      ? `${PATH.catalog}/cats/${d.ci}/sup`
      : `${PATH.catalog}/cats/${d.ci}/items/${d.ii}/sup`;
    await set(ref(db, path), v || null);
    toast(`いつもの材料屋を「${v ? S.sup[v].name : (d.edit === "catsup" ? "決めない" : "種類と同じ")}」にしました`);
  }
  if (t === document.activeElement) t.blur();   // Enter で決めたときも、画面をかきなおせるように
}

/* ==================== 足すとき ==================== */
async function onSubmit(form) {
  const kind = form.dataset.form;
  const val = id => $(`#${id}`, form).value.trim();
  const clear = (...ids) => ids.forEach(id => { $(`#${id}`, form).value = ""; });

  if (kind === "sup") {
    const name = val("newSup").replace(/\s*(御中|様)\s*$/, "");
    if (!name) return toast("材料屋の名前を入れてください");
    if (Object.values(S.sup).some(s => s.name === name)) return toast(`${name} はもうあります`);
    clear("newSup");
    await push(ref(db, PATH.sup), { name, to: "御中", app: false, azukari: false, alias: [name], order: maxOrder(S.sup) + 1 });
    toast(`${name} を足しました`);
  } else if (kind === "alias") {
    const id = form.dataset.id, s = S.sup[id];
    const word = val(`al-${id}`);
    if (!word) return toast("足す言葉を入れてください");
    const list = entries(s.alias).map(([, a]) => a);
    if (list.includes(word)) return toast(`「${word}」はもう入っています`);
    const other = Object.values(S.sup).find(x => x !== s && entries(x.alias).some(([, a]) => a === word));
    if (other) return toast(`「${word}」は ${other.name} の読みかえに入っています`);
    clear(`al-${id}`);
    await set(ref(db, `${PATH.sup}/${id}/alias`), [...list, word]);
    toast(`${s.name} の読みかえに「${word}」を足しました`);
  } else if (kind === "freeadd") {
    const name = normName($("[data-fname]", form).value).replace(/[{}]/g, ""), ci = $("#fcat", form).value, unit = $("#funit", form).value, c = S.catalog.cats[ci];
    if (!c) return;
    if (!name) return toast("足す名前を入れてください");
    if (entries(c.items).some(([, it]) => freeKey(it.name) === freeKey(name))) return toast(`${name} は「${c.name}」にもうあります`);
    freePick = "";
    await addItem(ci, name.replace(/[{}]/g, "").slice(0, 60), unit);
    toast(`「${name}」を ${c.name} のタブに足しました（ボタンなし。「ボタンを直す」で足せます）`);
  } else if (kind === "optadd") {
    const { ci, ii, oi } = form.dataset, { it, base } = itemOf(ci, ii), [label, vals] = optRows(it)[Number(oi)];
    const v = val(`oa-${ci}-${ii}-${oi}`);
    if (!v) return toast("足すボタンの字を入れてください");
    if (/[{}]/.test(v)) return toast("{ } は使えません");
    if (vals.includes(v)) return toast(`「${v}」はもうあります`);
    clear(`oa-${ci}-${ii}-${oi}`);
    await set(ref(db, `${base}/opts/${oi}/1`), [...vals, v]);
    toast(`${it.name} の「${label}」に「${v}」を足しました`);
  } else if (kind === "rowadd") {
    const { ci, ii } = form.dataset, { it, base } = itemOf(ci, ii), rows = optRows(it);
    const label = val(`ra-${ci}-${ii}`);
    if (!label) return toast("足す行の名前を入れてください（例 種類）");
    if (/[{}.#$\[\]\/]/.test(label)) return toast("{ } . # $ [ ] / は使えません");
    if (rows.some(([l]) => l === label)) return toast(`「${label}」の行はもうあります`);
    clear(`ra-${ci}-${ii}`);
    // 品名のひな形（tpl）の、いちばん後ろに {行の名前} を足す（えらんだボタンが品名に入るように）
    const tpl = String(it.tpl || it.name).includes(`{${label}}`) ? it.tpl : `${it.tpl || it.name} {${label}}`.trim();
    await update(ref(db, base), { opts: rowsForDb([...rows, [label, [], false]]), tpl });
    toast(`${it.name} に「${label}」の行を足しました。ボタンを足してください`);
  } else if (kind === "fbadd") {
    // 配管用ボルト・ナット（フランジ用）の表に行を足す（12/5）。圧力の順（はじめて出た順）→ 配管の太さの小さい順に並べなおす
    const { ci, ii } = form.dataset, { it, base } = itemOf(ci, ii), id = `${ci}-${ii}`;
    const up = x => z2h(val(x)).toUpperCase().replace(/\s/g, "");
    const p = up(`fba-p-${id}`), a = up(`fba-a-${id}`), dd = fbBoltIn(val(`fba-d-${id}`));
    const len = fbIntIn(val(`fba-len-${id}`), 999), n = fbIntIn(val(`fba-n-${id}`), 99);
    if (!/^\d+K$/.test(p)) return toast("圧力は 10K のように書いてください");
    if (!/^\d+A$/.test(a)) return toast("配管の太さは 25A のように書いてください");
    if (!/^M\d{1,2}$/.test(dd)) return toast("ボルトの太さは M16 のように書いてください");
    if (len == null) return toast("長さは 55 のような数（mm）で書いてください");
    if (n == null) return toast("1か所の本数は 4 のような数で書いてください");
    const rows = entries(it.table).map(([, r]) => r);
    if (rows.some(r => r.p === p && r.a === a)) return toast(`${p} ${a} は、もう表にあります（表のますを直してください）`);
    const order = [...new Set([...rows.map(r => r.p), p])];
    const next = [...rows, { p, a, d: dd, n, len }].sort((x, y) => order.indexOf(x.p) - order.indexOf(y.p) || parseFloat(x.a) - parseFloat(y.a));
    clear(`fba-p-${id}`, `fba-a-${id}`, `fba-d-${id}`, `fba-len-${id}`, `fba-n-${id}`);
    await set(ref(db, `${base}/table`), next);
    toast(`${p} ${a}（${dd}×${len}・1か所 ${n}本）を表に足しました`);
  } else if (kind === "itemadd") {
    const ci = form.dataset.ci, c = S.catalog.cats[ci];
    const name = val(`ia-${ci}`), unit = $(`#iu-${ci}`, form).value;
    if (!name) return toast("足す品物の名前を入れてください");
    if (/[{}]/.test(name)) return toast("{ } は使えません");
    if (entries(c.items).some(([, it]) => it.name === name)) return toast(`${name} は「${c.name}」にもうあります`);
    clear(`ia-${ci}`);
    await addItem(ci, name, unit);
    toast(`${c.name} に「${name}」を足しました（ボタンなし。「ボタンを直す」で足せます）`);
  } else if (kind === "cc") {
    const id = form.dataset.id, s = S.sup[id];
    const addr = val(`cc-${id}`);
    if (!addr) return toast("CC のアドレスを入れてください");
    if (!EMAIL_RE.test(addr)) return toast("メールアドレスの形がちがいます（例 order@example.co.jp）");
    const list = entries(s.cc).map(([, a]) => a);
    if (list.includes(addr)) return toast(`${addr} はもう入っています`);
    if (list.length >= 10) return toast("CC は10までです");
    clear(`cc-${id}`);
    await set(ref(db, `${PATH.sup}/${id}/cc`), [...list, addr]);
    toast(`${s.name} の CC に ${addr} を足しました`);
  } else if (kind === "kaisha") {
    const code = z2h(val("kNewCode")).toUpperCase().replace(/[^A-Z]/g, "");
    const name = val("kNewName"), kana = val("kNewKana");
    if (code.length !== 2) return toast("頭文字は、アルファベット2文字にしてください");
    if (!name) return toast("会社名を入れてください");
    const dup = S.kaisha[code];
    if (dup) return toast(`${code} はもうあります（${dup.name}${dup.hidden ? "・かくしている" : ""}）`);
    clear("kNewCode", "kNewName", "kNewKana");
    await set(ref(db, `${PATH.kaisha}/${code}`), { name, kana, hidden: false });
    const same = Object.entries(S.kotei).find(([key]) => key.slice(0, 2) === code);
    toast(`${code}（${name}）を足しました` + (same ? `。固定の注番 ${same[0].slice(0, 2)}${yy()}${same[0].slice(2)}（${same[1].name}）と同じ頭文字です` : ""));
  } else if (kind === "kotei") {
    const no = z2h(val("fNewNo")).toUpperCase().replace(/\s/g, "");
    const name = val("fNewName");
    if (!/^[A-Z]{2}(\d{2})?\d{3}$/.test(no)) return toast(`注番は、英字2文字＋数字にしてください（例 MM${yy()}000）`);
    if (!name) return toast("名前を入れてください");
    const key = no.slice(0, 2) + no.slice(-3);
    const dup = S.kotei[key];
    if (dup) return toast(`${no} はもうあります（${dup.name}）`);
    clear("fNewNo", "fNewName");
    await set(ref(db, `${PATH.kotei}/${key}`), { name, hidden: false });
    toast(`${key.slice(0, 2)}${yy()}${key.slice(2)}（${name}）を足しました`);
  } else if (kind === "year") {
    const y = z2h(val("yNew")).replace(/\D/g, "");
    if (!/^\d{2}$/.test(y)) return toast("注番の年は、数字2けたで入れてください（例 27）");
    if (y === S.year) return toast(`注番の年は、もう ${y} です`);
    clear("yNew");
    await set(ref(db, PATH.year), y);
    toast(`注番の年を ${y} にしました`);
  } else if (kind === "staff") {
    const name = val("newStaff");
    if (!name) return toast("名前を入れてください");
    if ([...name].length > 20) return toast("名前は20文字までにしてください");
    if (BAD_KEY.test(name)) return toast("名前に . # $ [ ] / は使えません");
    if (S.staff[name]) return toast("もう入っています");
    clear("newStaff");
    await set(ref(db, `${PATH.staff}/${name}`), { addedAt: serverTimestamp() });
    toast(`${name} を足しました`);
  } else if (kind === "place") {
    const name = val("pNewName"), text = val("pNewText");
    if (!name) return toast("届け先の名前を入れてください");
    if (Object.values(S.place).some(p => p.name === name)) return toast(`${name} はもうあります`);
    clear("pNewName", "pNewText");
    await push(ref(db, PATH.place), { name, text, order: maxOrder(S.place) + 1 });
    toast(`${name} を足しました`);
  } else if (kind === "supcode") {
    // 材料屋ごとの合言葉（2回目）。サーバーと同じ見方でくらべる
    const id = form.dataset.id, s = S.sup[id];
    const norm = x => z2h($(`#${x}-${id}`, form).value).trim().toLowerCase();
    const a = norm("sc1"), b = norm("sc2");
    if ([...a].length < 6) return toast("合言葉は6文字以上にしてください");
    if (a !== b) return toast("2つの欄の合言葉がちがいます。もう一度入れてください");
    const btn = form.querySelector("button");
    btn.disabled = true;
    try { await call("zairyoSupCode")({ supId: id, code: $(`#sc1-${id}`, form).value }); } finally { btn.disabled = false; }
    clear(`sc1-${id}`, `sc2-${id}`);
    toast(`${s.name} の合言葉を決めました。材料屋さんに口（電話）で伝えてください`);
  } else if (kind === "code") {
    // サーバーと同じ見方（全角・半角、前後の空白、大文字・小文字）でくらべる
    const norm = id => z2h($(`#${id}`, form).value).trim().toLowerCase();
    const a = norm("cNew1"), b = norm("cNew2");
    if ([...a].length < 6) return toast("合言葉は6文字以上にしてください");
    if (a !== b) return toast("2つの欄の合言葉がちがいます。もう一度入れてください");
    const which = codeKind === "genba" ? "現場" : "事務所";
    const btn = form.querySelector("button");
    btn.disabled = true;
    try {
      await call("zairyoChangeCode")({ kind: codeKind, code: $("#cNew1", form).value });
    } finally {
      btn.disabled = false;
    }
    clear("cNew1", "cNew2");
    toast(`${which}の合言葉を変えました。これから登録する端末は、新しい合言葉を使います`);
  }
}

/* さがす欄は、打つたびに一覧だけかきなおす（欄から出ないように） */
function onInput(e) {
  if (e.target.id === "mQ") {
    mQ = e.target.value;
    ask = "";
    const ml = $("#mList", body);
    if (ml) ml.innerHTML = memoListHTML();
    const sl = $("#saList", body);
    if (sl) sl.innerHTML = slipAliasListHTML();
    return;
  }
  if (e.target.id !== "kQ") return;
  kQ = e.target.value;
  ask = "";
  const list = $("#kList", body);
  if (list) list.innerHTML = kListHTML();
}
