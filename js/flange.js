// 配管用ボルト・ナット（フランジ用）（12/5 持ち主 案A）
// - 品物一覧の品物に calc: "flangeBolt" と表（table）を入れておく（⚙ 設定の「表を直す」で直せる）。
//   table の1行＝{ p: 圧力 "10K", a: 配管の太さ "25A", d: ボルトの太さ "M16", n: 1か所の本数, len: 長さ(mm), memo: 事務所のメモ }
//   ほかに pressDef（はじめにえらんでおく圧力）・mats（材質のボタン）・hexKey（入れる六角ボルト。ふだん bolt:hex）・set（"(B,N)"）・max（フランジの数の上限 100）・warn（注意の字）
// - スマホ：圧力 → 配管の太さ → 材質 → フランジの数 で、表からボルトの太さ・長さ・1か所の本数を出す
// - カートには、ふつうの六角ボルト＋メモ「（10K 25A用・3か所）」で入れる。数＝1か所の本数 × か所。
//   事務所・材料屋・工場の在庫から見ると、ふつうの六角ボルトと同じ（「工場に在庫あり」も、そのまま出る）
// - カートの行には fb（この画面で入れた中身）をつけておく。カートでなおすと、この画面を開く。事務所に送るとき fb は送らない
//   （送った行や ★いつもの は、メモ「（10K 25A用・3か所）」から、この画面を開く）
// - 長さの前提：SOP-FF の鋼製フランジどうし・ガスケット3mm・六角ボルト＋ナット・座金なし（docs/kakaku/flange-bolt.csv）
// - 古いアプリのため（入れた直後、まだ古いプログラムのスマホ。12/5 持ち主）：品物には、ふつうの品物と同じ opts（圧力・配管の太さ・材質）・
//   tpl「{材質} フランジ用ボルト {圧力} {配管の太さ}」・def・unit「か所」も入れておく。古いアプリでは、ふつうの品物の画面になって
//   「SUS304 フランジ用ボルト 10K 25A ×3か所」と送られる（品名が空にならない）。新しいアプリは opts・tpl・unit を使わない（この画面を開く）。
//   全部のスマホが新しくなったら消してよい（残しても困らない）
import { esc, toast, openSheet, closeSheet, saveDraft, clearDraft } from "./common.js";
// tanomu.js（品物の画面）からよばれるので、tanomu.js は読まない（おたがいに読み合わないように）。品名を作る buildSpec は、よぶほうからもらう

export const FB_CALC = "flangeBolt";
export const FB_MAX = 100;
export const FB_WARN = "バルブ（バタフライなど）をはさむ所や、機械とつなぐ所は長さが変わります。六角ボルトで頼んでください";
const arr = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(x => x != null);
const str = v => (v == null ? "" : String(v).trim());
const fmtQty = n => { const x = Number(n); return Number.isFinite(x) ? String(x) : String(n || ""); };

/** 表の行（形のおかしい行はのぞく）→ [{p, a, d, n, len, memo}] */
export function fbRows(it) {
  return arr(it && it.table).map(r => ({ p: str(r.p), a: str(r.a), d: str(r.d), n: Number(r.n), len: Number(r.len), memo: str(r.memo) }))
    .filter(r => r.p && r.a && /^M\d+$/.test(r.d) && Number.isInteger(r.n) && r.n > 0 && r.len > 0);
}
export const fbPresses = it => [...new Set(fbRows(it).map(r => r.p))];
export const fbSizes = (it, p) => fbRows(it).filter(r => r.p === p);
export const fbRow = (it, p, a) => fbRows(it).find(r => r.p === p && r.a === a) || null;
export const fbMats = it => { const m = arr(it && it.mats).map(str).filter(Boolean); return m.length ? m : ["SUS304", "ユニクロ"]; };
export const fbMax = it => (Number(it && it.max) > 0 ? Math.floor(Number(it.max)) : FB_MAX);
export const fbHexKey = it => str(it && it.hexKey) || "bolt:hex";
export const fbBolt = r => `${r.d}×${fmtQty(r.len)}`;
/** カートの行のメモ（例「（10K 25A用・3か所）」。メモを書いたら、うしろにつける） */
export const fbNote = (p, a, count, memo = "") => `（${p} ${a}用・${count}か所）` + (memo ? " " + memo : "");
/** メモから、この画面の中身にもどす（送った行・★いつもの から開くとき）→ {p, a, count, memo} か null */
export function fbFromNote(note) {
  const m = String(note || "").match(/^（(\S+) (\S+)用・(\d+)か所）\s*(.*)$/);
  return m ? { p: m[1], a: m[2], count: Number(m[3]), memo: m[4].trim() } : null;
}

/** カートの行を作る（uid なし）。it＝フランジの品物、hex＝六角ボルトの品物（normCatalog の item）、buildSpec＝tanomu.js の品名を作る関数。表にない・足りないときは null */
export function fbLine(it, hex, { p, a, mat, count, memo = "" }, buildSpec) {
  const r = fbRow(it, p, a), c = Number(count);
  if (!r || !hex || !str(mat) || !Number.isInteger(c) || c < 1 || c > fbMax(it)) return null;
  const vals = { "材質": str(mat), "サイズ": r.d, "長さ": fmtQty(r.len), "セット": str(it.set) || "(B,N)" };
  return {
    key: hex.key, cat: hex.cat, name: hex.name, vals, spec: buildSpec(hex, vals), note: fbNote(p, a, c, str(memo)),
    qty: r.n * c, unit: hex.unit || "組", fb: { item: it.key, p, a, mat: str(mat), count: c, memo: str(memo) },   // 品物の unit は「か所」（古いアプリ用）なので、六角ボルトの単位
  };
}

/** この品物の画面を、フランジの画面で開くか → フランジの品物のキー（開かないときは ""）
 *  key＝えらんだ品物、src＝なおすカートの行・前と同じ内容、draft＝書きかけ */
export function fbTarget(catalog, key, src, draft) {
  const ok = k => { const x = k && catalog.item.get(k); return x && x.calc === FB_CALC && fbRows(x).length ? k : ""; };
  if (draft) return draft.fb ? ok(draft.key) : "";
  if (ok(key)) return key;
  if (src && src.fb) return ok(src.fb.item);
  const n = src && fbFromNote(src.note);
  if (!n) return "";
  // 送った行・★いつもの（fb がない）：六角ボルトで、メモが「（10K 25A用・3か所）」の形で、表にあるとき
  const hit = [...catalog.item.values()].find(x => x.calc === FB_CALC && fbHexKey(x) === key && fbRow(x, n.p, n.a));
  return hit ? hit.key : "";
}

/* ---------- スマホの画面（下から出る。品物の画面 openItem と同じ形） ---------- */
export function openFlange(catalog, fk, src, onSave, draft = null, o = {}, buildSpec) {
  const it = catalog.item.get(fk), hex = it && catalog.item.get(fbHexKey(it));
  if (!it || !hex) { toast(!it ? "この品物は、もう一覧にありません" : "六角ボルトが品物一覧にありません。事務所に知らせてください"); if (!o.noDraft) clearDraft(); return; }
  const presses = fbPresses(it), mats = fbMats(it), max = fbMax(it);
  const v = (src && src.vals) || {};
  const from = (draft && draft.fb) || (src && src.fb)
    || (src && fbFromNote(src.note) ? { ...fbFromNote(src.note), mat: v["材質"] || "" } : null)
    // 古いアプリで入れた行（この品物のまま「SUS304 フランジ用ボルト 10K 25A ×3か所」。下の「古いアプリのため」）
    || (src && (v["圧力"] || v["配管の太さ"]) ? { p: v["圧力"] || "", a: v["配管の太さ"] || "", mat: v["材質"] || "", count: src.unit === "か所" && Number(src.qty) >= 1 ? Math.round(Number(src.qty)) : 1, memo: src.note || "" } : null);
  const S = from
    ? { p: from.p || "", a: from.a || "", mat: from.mat || "", count: Number(from.count) || 1, memo: from.memo || "" }
    : { p: presses.includes(str(it.pressDef)) ? str(it.pressDef) : presses.includes("10K") ? "10K" : presses[0] || "", a: "", mat: mats.includes(str(it.matDef)) ? str(it.matDef) : mats[0], count: 1, memo: "" };
  if (S.p && !presses.includes(S.p)) S.p = "";
  if (S.a && !fbRow(it, S.p, S.a)) S.a = "";
  const editUid = (src && src.uid) || "";
  let saved = false;
  const matOther = !!S.mat && !mats.includes(S.mat);
  const chip = (v, on, hint = "") => `<button type="button" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}${hint ? `<small class="chip-hint">${esc(hint)}</small>` : ""}</button>`;
  const sizesHTML = () => S.p
    ? fbSizes(it, S.p).map(r => chip(r.a, r.a === S.a, fbBolt(r))).join("")
    : '<span class="muted">先に圧力をえらんでください</span>';

  const html = `
    <div class="pw" id="fbWrap">
      <div class="panel-head"><div><span class="eyebrow">${esc(it.catName)}</span><h2 id="panelTitle">${esc(it.name)}</h2></div>
        <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
      <div class="opt" data-fopt="p"><span class="lab">圧力</span>
        <p class="opt-need" hidden>圧力をえらんでください</p>
        <div class="opt-chips">${presses.map(v => chip(v, v === S.p)).join("")}</div></div>
      <div class="opt" data-fopt="a"><span class="lab">配管の太さ</span>
        <p class="opt-need" hidden>配管の太さをえらんでください</p>
        <div class="opt-chips" id="fbSizes">${sizesHTML()}</div></div>
      <div class="opt" data-fopt="mat"><span class="lab">材質</span>
        <p class="opt-need" hidden>材質をえらんでください</p>
        <div class="opt-chips">${mats.map(v => chip(v, v === S.mat)).join("")}
          <button type="button" class="oth" data-oth aria-pressed="${matOther}">ほか…</button></div>
        <input class="inp" id="fbMatIn" placeholder="材質を書く" aria-label="材質を書く" value="${matOther ? esc(S.mat) : ""}"${matOther ? "" : " hidden"}></div>
      <div class="qtyrow"><span class="lab">フランジの数</span>
        <div class="stepper"><button type="button" id="fbMinus" aria-label="へらす">−</button><input id="fbCount" inputmode="numeric" value="${esc(String(S.count))}" aria-label="フランジの数"><button type="button" id="fbPlus" aria-label="ふやす">＋</button></div>
        <span class="fb-unit">か所</span></div>
      <span class="hint">フランジとフランジをつなぐ所1つを「1か所」と数えます（${max}か所まで）</span>
      <div class="fb-res" id="fbRes" aria-live="polite"></div>
      <p class="fb-warn">${esc(str(it.warn) || FB_WARN)}</p>
      <div class="field"><label for="fbMemo">メモ（あれば）</label>
        <input id="fbMemo" class="inp" value="${esc(S.memo)}" placeholder="例　ミルシート"></div>
      <div class="sheet-foot">
        <div class="preview"><span class="lab">こう書いて送ります</span><p id="fbPrev"></p></div>
        <p class="err" id="fbErr" role="alert"></p>
        ${draft ? '<div class="row draft-row"><span class="muted">書きかけの品物です</span><button type="button" class="btn" id="fbDrop">すてる</button></div>' : ""}
        <button type="button" class="btn primary big full" id="fbAdd">${esc(o.label || (editUid ? "なおす" : "カートに入れる"))}</button>
      </div>
    </div>`;

  openSheet(html, p => {
    const w = p.querySelector("#fbWrap"), g = s => w.querySelector(s);
    const grp = k => w.querySelector(`[data-fopt="${k}"]`);
    const need = (k, on) => { const x = grp(k); x.classList.toggle("need", on); x.querySelector(".opt-need").hidden = !on; };
    const readCount = () => { const n = Number(String(g("#fbCount").value).normalize("NFKC").trim()); return Number.isInteger(n) ? n : NaN; };
    const cur = () => ({ ...S, count: readCount(), memo: g("#fbMemo").value.trim() });
    const keep = () => !o.noDraft && saveDraft({ kind: "item", key: fk, editUid, fb: cur() });
    const show = () => {
      const r = fbRow(it, S.p, S.a), c = readCount(), okC = Number.isInteger(c) && c >= 1 && c <= max;
      g("#fbRes").innerHTML = r
        ? `<span class="lab">入るボルト</span><b class="fb-big">${esc(fbBolt(r))} のボルト・ナット</b>
           <span class="fb-calc">1か所 ${esc(fmtQty(r.n))}組${okC ? ` × ${esc(fmtQty(c))}か所 ＝ <b>${esc(fmtQty(r.n * c))}組</b>` : ""}</span>`
        : `<span class="muted">${S.p ? "配管の太さ" : "圧力と配管の太さ"}をえらぶと、ボルトの太さ・長さと数が出ます</span>`;
      const line = fbLine(it, hex, cur(), buildSpec);
      g("#fbPrev").textContent = line ? `${line.spec} ${line.note}　${fmtQty(line.qty)}${line.unit}` : "（まだ全部えらんでいません）";
      keep();
    };
    const press = (k, v) => {
      if (k === "p") { if (S.p === v) return; S.p = v; if (!fbRow(it, S.p, S.a)) S.a = ""; g("#fbSizes").innerHTML = sizesHTML(); }
      else if (k === "a") S.a = S.a === v ? "" : v;   // もう一度押すと、えらぶのをやめる
      else { S.mat = S.mat === v ? "" : v; const inp = g("#fbMatIn"); inp.hidden = true; inp.value = ""; grp("mat").querySelector("[data-oth]").setAttribute("aria-pressed", "false"); }
      grp(k).querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", String(S[k] === b.dataset.v)));
      if (S[k]) need(k, false);
      if (k === "p") need("a", false);
      g("#fbErr").textContent = "";
      show();
    };
    w.addEventListener("click", e => {
      const b = e.target.closest("[data-v]");
      if (b) { press(b.closest("[data-fopt]").dataset.fopt, b.dataset.v); return; }
      if (e.target.closest("[data-oth]")) {
        const inp = g("#fbMatIn"), open = inp.hidden;
        inp.hidden = !open;
        grp("mat").querySelectorAll("[data-v]").forEach(x => x.setAttribute("aria-pressed", "false"));
        e.target.closest("[data-oth]").setAttribute("aria-pressed", String(open));
        S.mat = open ? inp.value.trim() : "";
        if (open) { inp.focus({ preventScroll: true }); inp.scrollIntoView({ block: "nearest" }); } else inp.value = "";
        show();
        return;
      }
      if (e.target.closest("#fbMinus") || e.target.closest("#fbPlus")) {
        const c = readCount(), n = Number.isInteger(c) ? c : 1;
        g("#fbCount").value = String(Math.min(max, Math.max(1, n + (e.target.closest("#fbPlus") ? 1 : -1))));
        g("#fbErr").textContent = "";
        show();
        return;
      }
      if (e.target.closest("#fbDrop")) { closeSheet(); toast("書きかけをすてました"); return; }
      if (e.target.closest("#fbAdd")) {
        const err = g("#fbErr"), miss = [];
        if (!S.p) miss.push(["p", "圧力"]);
        if (!S.a) miss.push(["a", "配管の太さ"]);
        if (!S.mat) miss.push(["mat", "材質"]);
        if (miss.length) {
          miss.forEach(([k]) => need(k, true));
          err.textContent = `えらんでいない行があります（${miss.map(([, l]) => l).join("・")}）`;
          grp(miss[0][0]).scrollIntoView({ block: "center", behavior: "smooth" });
          return;
        }
        const c = readCount();
        if (!Number.isInteger(c) || c < 1) { err.textContent = "フランジの数を入れてください（1、2、3…）"; g("#fbCount").focus(); return; }
        if (c > max) { err.textContent = `フランジの数は ${max}か所までです。もっと多いときは、事務所に知らせてください`; g("#fbCount").focus(); return; }
        const line = fbLine(it, hex, cur(), buildSpec);
        if (!line) { err.textContent = "この組み合わせは表にありません。事務所に知らせてください"; return; }
        saved = true;
        closeSheet();
        onSave({ uid: editUid || newUid(), ...line }, !!editUid);
      }
    });
    w.addEventListener("input", e => {
      if (e.target.id === "fbMatIn") { S.mat = e.target.value.trim(); if (S.mat) need("mat", false); }
      if (e.target.id === "fbCount") g("#fbErr").textContent = "";
      show();
    });
    show();
  }, {
    // 品物の画面と同じ：戻るで閉じるときは、書いていたら聞く。書きかけからもどした画面は、はじめから聞く
    backGuard: draft ? () => true : true,
    onClose: () => {
      if (!o.noDraft) clearDraft();
      if (!saved && o.onCancel) setTimeout(o.onCancel, 0);
    },
  });
}
const newUid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
