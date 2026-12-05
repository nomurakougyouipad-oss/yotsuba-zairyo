// たのむ（現場）：品物の種類 → 品物 → 寸法をえらぶ → 数 → カート。試作の「たのむ」と同じ
// - 品物一覧はデータベース（/zairyo/master/catalog）。書き方のひな形（tpl）に、えらんだ値を入れて品名にする（buildSpec）
// - カートは、この端末にしまう（iPhone はほかのアプリから戻ると、開きなおすことがあるため）
// - 「自由に書く」と「金物」には、お店で探すボタン・写真（4枚まで）・お店のページのリンク（11章 6。js/shashin.js）
import { esc, toast, openSheet, closeSheet, saveDraft, clearDraft } from "./common.js";
import { SHOPS, MAX_PHOTOS, safeLink, linkLabel, pageLink, isImageLink, photoPicker, deletePhoto } from "./shashin.js";
import { fbTarget, openFlange } from "./flange.js";

/* ---------- 品物一覧 ---------- */
const arr = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(x => x != null);

/** データベースの品物一覧を使いやすい形にする → { units, cats, item: Map(キー → 品物) }（キーは "種類:品物" 例 "bolt:hex"） */
//   ⚙ 設定で「かくす」にした品物（hidden）は、種類のタブには出さない。前のカート・★いつもの で使えるように、item には入れておく（10/14）
//   行は [行の名前, [ボタン…], えらばなくてもよいか]。3つめが true の行は、えらばなくてもカートに入れられる（10/14。ほかの行は必ずえらぶ）
//   品物の when（この行を出すとき）・def（はじめからえらんでおくボタン）・hints（ボタンの下の小さい字）は、行の名前ごと（10/21。rowShown・rowDef・chipHint）
export function normCatalog(raw) {
  const units = arr(raw && raw.units);
  const cats = arr(raw && raw.cats).map(c => {
    const all = arr(c.items).map(it => ({ ...it, opts: arr(it.opts).map(o => [o[0], arr(o[1]), o[2] === true]) }));
    return { ...c, items: all.filter(it => !it.hidden), all };
  });
  const item = new Map();
  cats.forEach(c => c.all.forEach(it => item.set(`${c.id}:${it.id}`, { ...it, cat: c.id, catName: c.name, key: `${c.id}:${it.id}` })));
  return { units, cats, item };
}

/** 行を出すか（⚙ 設定の「この行を出すとき」。10/21）。it.when[行の名前] = { row: 決める行, vals: [ボタン…], not: true なら「そのボタンのときは出さない」 }
 *  決める行をえらぶまでは出さない（えらんでから出す。画面をすっきりさせるため）。ボタンが1つもない決まりは、いつも出す
 *  「のときは出さない」は、「ほか…」で書いた値（SUS316 など）のときも出す（10/21：SUS のときは全部出すため） */
export function rowShown(it, k, vals) {
  const w = it && it.when && it.when[k];
  const list = arr(w && w.vals);
  // rows＝どれか1つの行で決める（11/24：ねじ込み継手の「厚さ（高圧）」は「材質」か「材質（ソケット）」が S25C（高圧）のとき。出ている行は1つだけ）
  const rows = w ? (arr(w.rows).length ? arr(w.rows) : [w.row]).filter(Boolean) : [];
  if (!w || !rows.length || !list.length) return true;
  const v = rows.map(r => vals[r]).find(Boolean);
  if (!v) return false;
  return w.not ? !list.includes(v) : list.includes(v);
}
/** はじめからえらんでおくボタン（⚙ 設定。10/21）。it.def[行の名前] = ボタン */
export const rowDef = (it, k) => (it && it.def && typeof it.def[k] === "string" ? it.def[k] : "");
/** ボタンの下の小さい字（⚙ 設定。注文の文には入れない。10/21）。it.hints[行の名前] = [[ボタン, 字], …]
 *  （ボタンの字には # や / があるので、データベースの名前にはしない） */
export function chipHint(it, k, c) {
  const p = arr(it && it.hints && it.hints[k]).find(x => x && x[0] === c);
  return p && typeof p[1] === "string" ? p[1] : "";
}
/** 出さない行のえらんだ値を消す（品名に入れない）。消すと、ほかの行が出なくなることもあるので、変わらなくなるまでくりかえす */
export function dropHidden(it, vals) {
  for (let n = 0; n <= it.opts.length; n++) {
    const gone = it.opts.filter(([k]) => vals[k] && !rowShown(it, k, vals)).map(([k]) => k);
    if (!gone.length) return;
    gone.forEach(k => delete vals[k]);
  }
}

/** チーズの「{TEE/RT}」（11/10 事務員さん）：枝のサイズが本体（呼び径）とちがえば RT（異径チーズ）、同じか、えらんでいなければ TEE。
 *  枝のサイズの行が出ていないとき（ねじ込み継手でチーズでないとき）は何も入れない。⚙ 設定の「品名の形」に {TEE/RT} と書いた品物だけ */
export const TEE_RT = "TEE/RT", BRANCH = "枝のサイズ（異径）", BASE = "呼び径";
function teeWord(it, vals) {
  if (!String(it.tpl || "").includes(`{${TEE_RT}}`)) return "";
  if (it.opts && it.opts.some(o => o[0] === BRANCH) && !rowShown(it, BRANCH, vals)) return "";
  return vals[BRANCH] && vals[BRANCH] !== vals[BASE] ? "RT" : "TEE";
}
/** えらんだ値から品名を作る（例 "SUS304 六角ボルト M12×50(B,N)"）。えらんでいない所は詰める */
export function buildSpec(it, vals) {
  if (it.free) return String(vals.__free || "").trim();
  const tee = teeWord(it, vals);
  const v = tee === "TEE" && vals[BRANCH] === vals[BASE] ? { ...vals, [BRANCH]: "" } : vals;   // 同径は「TEE50A」（×50A をつけない）
  let s = String(it.tpl || "").replace(/\{(.+?)\}/g, (_, k) => (k === TEE_RT ? tee : v[k] || ""));
  s = s.replace(/（\s*）|\(\s*\)/g, "");
  return s.split(/\s+/)
    .map(t => t.replace(/×{2,}/g, "×").replace(/^×+/, "").replace(/×+(?=[（(]|$)/, "").replace(/^-+|-+$/g, ""))
    .filter(Boolean).join(" ");
}

export const fmtQty = n => { const x = Number(n); return Number.isFinite(x) ? String(x) : String(n || ""); };
/** 1行の書き方（例 "SUS304 六角ボルト M12×50(B,N)　×10組"） */
export const lineText = l => l.spec + (l.note ? " " + l.note : "") + "　×" + fmtQty(l.qty) + l.unit;

/* ---------- 日付 ---------- */
const pad = n => String(n).padStart(2, "0");
/** この端末の日付で YYYY-MM-DD（days 日あと） */
export function ymd(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** ほしい日の書き方：最短 ／ 本日（10/12）／ 10/13（火） */
export function kibouText(k) {
  if (!k || k === "最短") return "最短";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
  if (!m) return String(k);
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  const md = `${+m[2]}/${+m[3]}`;
  return k === ymd(0) ? `本日（${md}）` : `${md}（${"日月火水木金土"[d.getDay()]}）`;
}

/* ---------- カート（この端末にしまう） ---------- */
const CART_KEY = "yotsuba-zairyo-cart";
/** { lines: [{uid, key, cat, name, vals, spec, note, qty, unit}], job: {chuban, kenmei, typed} | null,
 *    form: {kibou, bashoId, contactOn, contacted, memo} } */
export const newForm = () => ({ kibou: "最短", bashoId: "", contactOn: false, contacted: "", memo: "" });
export function loadCart() {
  try {
    const v = JSON.parse(localStorage.getItem(CART_KEY) || "null");
    if (v && Array.isArray(v.lines)) return { lines: v.lines, job: v.job || null, form: { ...newForm(), ...(v.form || {}) } };
  } catch (err) { }
  return { lines: [], job: null, form: newForm() };
}
export function saveCart(cart) {
  try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (err) { }
}
const newUid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- 品物の画面（下から出る） ---------- */
/** 品物をえらんだときの画面。src = なおすカートの行（uid あり）か、前と同じ内容（uid なし）。onSave(行) で返す
 *  draft … 書きかけからもどすときの中身（loadDraft() の kind: "item"）。あると「すてる」を出す
 *  書いている間は、中身をいつも端末にしまう（お店からもどってアプリが開きなおしても、この画面にもどすため） */
export function openItem(catalog, key, src, onSave, draft = null, o = {}) {
  // o（事務所の預かりの台帳から使うとき。11/2）：label＝下のボタンの名前、noDraft＝書きかけをしまわない、noWeb＝ネットでさがす・写真・リンクを出さない、onCancel＝えらばずに閉じたとき
  // 配管用ボルト・ナット（フランジ用。12/5）は、表からえらぶ画面（js/flange.js）。そこから入れた六角ボルトの行をなおすときも、その画面
  const fk = fbTarget(catalog, key, src, draft);
  if (fk) return openFlange(catalog, fk, src, onSave, draft, o, buildSpec);
  const it = catalog.item.get(key);
  if (!it) { toast("この品物は、もう一覧にありません"); if (!o.noDraft) clearDraft(); return; }
  const from = draft || src;
  const vals = from ? { ...from.vals } : {};
  // 新しくえらぶときは「はじめからえらんでおくボタン」を入れておく。出さない行の値は消す（10/21）
  if (!from && !it.free) it.opts.forEach(([k]) => { if (rowDef(it, k)) vals[k] = rowDef(it, k); });
  if (!it.free) dropHidden(it, vals);
  let shown = new Set(it.free ? [] : it.opts.filter(([k]) => rowShown(it, k, vals)).map(([k]) => k));
  const qty0 = from ? from.qty : 1, unit0 = (from && from.unit) || it.unit, note0 = from ? from.note || "" : "";
  const units = catalog.units.includes(unit0) ? catalog.units : [...catalog.units, unit0];
  const web = !o.noWeb && !!(it.free || it.id === "kanamono");   // ネットで探す・写真・リンクをつけられる品物
  const photos0 = draft ? [...(draft.photos0 || [])] : src && src.photos ? [...src.photos] : [];   // はじめについていた写真
  const photos = draft ? [...(draft.photos || [])] : [...photos0];
  const link0 = (from && from.link) || "";
  const editUid = (src && src.uid) || "";
  let saved = false;

  const optHTML = it.opts.map(([k, choices, optional]) => {
    const v = vals[k] || "", other = !!v && !choices.includes(v);
    return `
      <div class="opt" data-opt="${esc(k)}"${shown.has(k) ? "" : " hidden"}><span class="lab">${esc(k)}${optional ? '<small class="opt-free">（えらばなくてもよい）</small>' : ""}</span>
        <p class="opt-need" hidden>${esc(k)}をえらんでください</p>
        <div class="opt-chips">
          ${choices.map(c => { const h = chipHint(it, k, c); return `<button type="button" data-v="${esc(c)}" aria-pressed="${v === c}">${esc(c)}${h ? `<small class="chip-hint">${esc(h)}</small>` : ""}</button>`; }).join("")}
          <button type="button" class="oth" data-oth aria-pressed="${other}">ほか…</button>
        </div>
        <input class="inp" data-othin placeholder="${esc(k)}を書く" aria-label="${esc(k)}を書く" value="${other ? esc(v) : ""}"${other ? "" : " hidden"}>
      </div>`;
  }).join("");

  const html = `
    <div class="pw" id="itemWrap">
      <div class="panel-head"><div><span class="eyebrow">${esc(it.catName)}</span><h2 id="panelTitle">${esc(it.name)}</h2></div>
        <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
      ${it.free ? `
        <div class="field"><label for="iFree">品名・寸法<span class="req">必ず</span></label>
          <textarea id="iFree" class="inp ta" rows="3" placeholder="例　キャスター 100mm 自在 ストッパー付き" data-autofocus>${esc(vals.__free || "")}</textarea></div>` : optHTML}
      <div class="field"><label for="iNote">${it.free ? "メモ（あれば）" : "寸法・メモ（あれば）"}</label>
        <input id="iNote" class="inp" value="${esc(note0)}" placeholder="${esc(it.notePh || (it.free ? "" : "例　切り寸 L=1700／ミルシート"))}"></div>
      <div class="qtyrow"><span class="lab">数</span>
        <div class="stepper"><button type="button" id="qMinus" aria-label="へらす">−</button><input id="iQty" inputmode="decimal" value="${esc(qty0 === "" ? "" : fmtQty(qty0))}" aria-label="数"><button type="button" id="qPlus" aria-label="ふやす">＋</button></div>
        <select id="iUnit" class="unit-sel" aria-label="単位">${units.map(u => `<option${u === unit0 ? " selected" : ""}>${esc(u)}</option>`).join("")}</select>
      </div>
      ${web ? `
        <div class="webbox">
          <div class="field"><span class="lab">ネットでさがす</span>
            <div class="shops">${SHOPS.map(sh => `<a class="btn shop" data-shop="${sh.id}" href="#" target="_blank" rel="noopener noreferrer">${sh.name}</a>`).join("")}</div>
            <span class="hint" id="iShopHint">上に書いた品名でさがします。見つけたらスクショを撮って、下でつけてください。</span></div>
          <div class="field"><span class="lab">写真・スクショ（${MAX_PHOTOS}枚まで）</span><div class="photos" id="iPhotos"></div></div>
          <div class="field"><label for="iLink">お店のページのリンク（あれば）</label>
            <input id="iLink" class="inp" inputmode="url" autocomplete="off" placeholder="https:// ではじまるリンクをはりつける" value="${esc(link0)}">
            <span class="hint">お店の品物のページで、Safari の「共有」→「コピー」でコピーして、ここにはります。</span>
            <span class="hint" id="iLinkHint"></span></div>
        </div>` : ""}
      <div class="sheet-foot">
        <div class="preview"><span class="lab">こう書いて送ります</span><p id="iPrev"></p></div>
        <p class="err" id="iErr" role="alert"></p>
        ${draft ? '<div class="row draft-row"><span class="muted">書きかけの品物です</span><button type="button" class="btn" id="iDrop">すてる</button></div>' : ""}
        <button type="button" class="btn primary big full" id="addCart">${o.label || (src && src.uid ? "なおす" : "カートに入れる")}</button>
      </div>
    </div>`;

  openSheet(html, p => {
    const w = p.querySelector("#itemWrap");
    const g = s => w.querySelector(s);
    // えらんでいない行をオレンジにする／えらんだら、もとにもどす
    const markNeed = keys => w.querySelectorAll("[data-opt]").forEach(grp => {
      const on = keys.includes(grp.dataset.opt);
      grp.classList.toggle("need", on);
      grp.querySelector(".opt-need").hidden = !on;
    });
    const clearNeed = grp => {
      if (!grp.classList.contains("need")) return;
      grp.classList.remove("need");
      grp.querySelector(".opt-need").hidden = true;
      const left = [...w.querySelectorAll(".opt.need")].map(x => x.dataset.opt);
      g("#iErr").textContent = left.length ? `えらんでいない行があります（${left.join("・")}）` : "";
    };
    // えらびなおしたら、出す行・出さない行を決めなおす（⚙ 設定の「この行を出すとき」。10/21）
    //   出さなくなった行は、えらんだ値と「ほか…」の字を消す。新しく出た行に「はじめからえらんでおくボタン」があれば入れる
    const refreshRows = () => {
      if (it.free) return;
      for (let n = 0; n <= it.opts.length; n++) {
        dropHidden(it, vals);
        const now = it.opts.filter(([k]) => rowShown(it, k, vals)).map(([k]) => k);
        const add = now.filter(k => !shown.has(k) && !vals[k] && rowDef(it, k));
        add.forEach(k => { vals[k] = rowDef(it, k); });
        shown = new Set(now);
        if (!add.length) break;
      }
      w.querySelectorAll("[data-opt]").forEach(grp => {
        const k = grp.dataset.opt, on = shown.has(k);
        if (grp.hidden !== !on) grp.hidden = !on;
        grp.querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", vals[k] === b.dataset.v));
        if (!on) {
          const inp = grp.querySelector("[data-othin]");
          inp.hidden = true;
          inp.value = "";
          grp.querySelector("[data-oth]").setAttribute("aria-pressed", "false");
          clearNeed(grp);
        }
      });
    };
    const readQty = () => { const n = parseFloat(String(g("#iQty").value).normalize("NFKC")); return Number.isFinite(n) && n > 0 ? n : 0; };
    const preview = () => {
      const spec = buildSpec(it, vals), n = g("#iNote").value.trim(), q = readQty();
      const extra = web ? [photos.length ? `写真${photos.length}枚` : "", safeLink(g("#iLink").value) ? "リンク" : ""].filter(Boolean).join("・") : "";
      g("#iPrev").textContent = spec || n
        ? `${(spec + (n ? " " + n : "")).trim()}　${q ? fmtQty(q) : "?"}${g("#iUnit").value}${extra ? `（${extra}つき）` : ""}`
        : "（まだ何もえらんでいません）";
      keep();
    };
    // 書きかけを端末にしまう（preview は中身がかわるたびに呼ばれるので、そこから呼ぶ）
    const keep = () => !o.noDraft && saveDraft({
      kind: "item", key, editUid, vals, note: g("#iNote").value, qty: g("#iQty").value, unit: g("#iUnit").value,
      photos, photos0, link: web ? g("#iLink").value : "",
    });
    // ネットでさがす：品名の言葉で、お店の検索を新しいタブで開くだけ
    const words = () => (it.free ? g("#iFree").value : `${buildSpec(it, vals)} ${g("#iNote").value}`).trim().replace(/\s+/g, " ");
    const upShops = () => {
      if (!web) return;
      const q = words();
      w.querySelectorAll("[data-shop]").forEach(a => {
        a.href = q ? SHOPS.find(sh => sh.id === a.dataset.shop).url(q) : "#";
        a.setAttribute("aria-disabled", String(!q));
      });
    };
    const upLink = () => {
      if (!web) return;
      const v = g("#iLink").value.trim(), h = g("#iLinkHint"), ok = safeLink(v);
      // 写真のリンク（商品の写真を長押ししてコピーしたもの）は知らせる。モノタロウの写真は、商品のページに直して送る（10/15）
      const page = ok ? pageLink(ok) : "", img = !!page && isImageLink(page);
      h.className = "hint" + (v ? (ok && !img ? " ok" : " bad") : "");
      h.textContent = !v ? "" : !ok ? "https:// ではじまるリンクをはりつけてください"
        : img ? "これは写真のリンクです。お店のページのリンクをはってください（Safari の「共有」→「コピー」）"
        : page !== ok ? `${linkLabel(page)} の品物のページにして送ります（写真のリンクから直しました）`
        : `${linkLabel(ok)} のページ`;
    };
    let picker = null;
    if (web) { picker = photoPicker(g("#iPhotos"), photos, preview); upShops(); upLink(); }

    w.addEventListener("click", e => {
      const shop = e.target.closest("[data-shop]");
      if (shop) {
        if (!words()) {
          e.preventDefault();
          const h = g("#iShopHint");
          h.textContent = "先に品名を書いてください（その言葉でさがします）";
          h.className = "hint bad";
          (g("#iFree") || g("#iNote")).focus();
        }
        return;
      }
      const chip = e.target.closest("[data-v]"), oth = e.target.closest("[data-oth]");
      if (chip || oth) {
        const grp = e.target.closest("[data-opt]"), k = grp.dataset.opt, inp = grp.querySelector("[data-othin]");
        if (chip) {
          const v = chip.dataset.v;
          if (vals[k] === v) delete vals[k]; else vals[k] = v;   // もう一度押すと、えらぶのをやめる
          inp.hidden = true;
          inp.value = "";
        } else {
          const open = inp.hidden;
          inp.hidden = !open;
          if (open) {
            inp.focus({ preventScroll: true });
            inp.scrollIntoView({ block: "nearest" });
            if (inp.value.trim()) vals[k] = inp.value.trim(); else delete vals[k];
          } else {
            inp.value = "";
            delete vals[k];
          }
        }
        grp.querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", vals[k] === b.dataset.v));
        grp.querySelector("[data-oth]").setAttribute("aria-pressed", !inp.hidden);
        if (vals[k]) clearNeed(grp);
        refreshRows();
        preview();
        return;
      }
      if (e.target.closest("#iDrop")) { closeSheet(); toast("書きかけをすてました"); return; }
      if (e.target.closest("#qMinus")) { g("#iQty").value = fmtQty(Math.max(1, (readQty() || 1) - 1)); preview(); return; }
      if (e.target.closest("#qPlus")) { g("#iQty").value = fmtQty((readQty() || 0) + 1); preview(); return; }
      if (e.target.closest("#addCart")) {
        if (it.free) vals.__free = g("#iFree").value;
        const spec = buildSpec(it, vals), n = g("#iNote").value.trim(), q = readQty(), err = g("#iErr");
        if (it.free && !spec) { err.textContent = "品名・寸法を書いてください"; g("#iFree").focus(); return; }
        // えらんでいない行（「えらばなくてもよい」でない行）があれば入れない。その行をオレンジにして「○○をえらんでください」（10/14）
        if (!it.free) {
          const need = it.opts.filter(([k, , optional]) => !optional && !vals[k] && rowShown(it, k, vals)).map(([k]) => k);   // 出していない行は聞かない
          if (need.length) {
            markNeed(need);
            err.textContent = `えらんでいない行があります（${need.join("・")}）`;
            const first = w.querySelector(".opt.need");
            if (first) first.scrollIntoView({ block: "center", behavior: "smooth" });
            return;
          }
        }
        // 行が全部「えらばなくてもよい」の品物は、何かえらぶか、寸法・メモを書く。ボタンのない品物（「タブに足す」「品物を足す」で足したもの）は、数だけでよい
        if (!it.free && it.opts.length && !Object.keys(vals).length && !n) { err.textContent = "材質や大きさを1つ以上えらぶか、寸法・メモを書いてください"; return; }
        if (!q) { err.textContent = "数を入れてください"; g("#iQty").focus(); return; }
        if (picker && picker.isBusy()) { err.textContent = "写真を上げています。少し待ってください"; return; }
        const lk = web ? g("#iLink").value.trim() : "";
        if (lk && !safeLink(lk)) { err.textContent = "リンクの形がちがいます（https:// ではじまるもの）"; g("#iLink").focus(); return; }
        const line = { uid: (src && src.uid) || newUid(), key, cat: it.cat, name: it.name, vals: { ...vals }, spec, note: n, qty: q, unit: g("#iUnit").value };
        if (web) { line.photos = [...photos]; line.link = pageLink(safeLink(lk)); }   // モノタロウの写真のリンクは、商品のページにしてしまう
        saved = true;
        // 外した写真（はじめについていて、いまはない）は、置き場から消す
        photos0.filter(p => !photos.includes(p)).forEach(deletePhoto);
        closeSheet();
        onSave(line, !!(src && src.uid));
      }
    });
    w.addEventListener("input", e => {
      const inp = e.target.closest("[data-othin]");
      if (inp) {
        const k = inp.closest("[data-opt]").dataset.opt, v = inp.value.trim();
        if (v) { vals[k] = v; clearNeed(inp.closest("[data-opt]")); } else delete vals[k];
        refreshRows();
      }
      if (e.target.id === "iFree") vals.__free = e.target.value;
      if (e.target.id === "iLink") upLink();
      upShops();
      preview();
    });
    w.addEventListener("change", e => { if (e.target.id === "iUnit") preview(); });
    preview();
  }, {
    // 「← 戻る」・スマホの戻るで閉じるときは、書いていたら「閉じますか？」と聞く（×は、いままでどおり）。書きかけからもどした画面は、はじめから聞く（11/28）
    backGuard: draft ? () => true : true,
    // 入れずに閉じたら、この画面でつけた写真（はじめにはなかった写真）は、置き場から消す
    onClose: () => {
      if (!o.noDraft) clearDraft();
      if (!saved) photos.filter(p => !photos0.includes(p)).forEach(deletePhoto);
      if (!saved && o.onCancel) setTimeout(o.onCancel, 0);   // えらばずに閉じた（預かりの台帳にもどる）
    },
  });
}
