// 事務所：加工品の注文（図面つき）を入れる（10/15 事務所の相談「加工品の材料注文」の2）
// - 1つの画面で、注文の中身（材質・品名・数・単位）と、ファイル（注文書・図面）をいっしょに入れる
// - 品物は注文書（docs の 00注文書）と同じ「材質・品名・数量」の並び。品名は「材質 品名」の形にして、材質は vals.材質 にも残す
// - 「注文を入れる」を押したら、ファイルを置き場に上げてから注文をしまう（上げている途中でしっぱいしたら、上げた分は消して、注文はしまわない）
// - 注文は「材料がまだ届いていない」に入り、kind:"kakou"（一覧に「加工品」の印）・unsent:true（まだ送っていない）。
//   注文の画面の「メールで送る」で送って、Gmail で送信したあとに「送った」を押すと unsent が消える（jimusho-app.js。今の「注文した」と同じ考え方）
// - 品物の行・ファイルをえらぶ所・注番の欄は、見積依頼（js/mitsumori.js）でも使う（下の「入れる部品」）
// - 12/23（野村さん・事務員さん）：「文を貼ってまとめて入れる」（見積依頼・加工品）。LINE の文を貼ると、品物が1行ずつ並び、注番・工事件名も入る。
//   AI は使わず、書いたままの字を分けるだけ（読み方は js/line-parse.js の parseItemsText）
import { ref, get, push, set, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth } from "./firebase.js";
import { esc, zenkana, toast, openSheet, closeSheet } from "./common.js";
import { ymd } from "./tanomu.js";
import { normalizeChuban } from "./kouji.js";
import { watchJobs, CHUBAN_RE, NOT_PERSON } from "./nippo.js";
import { errorText } from "./touroku.js";
import { okFiles, uploadFile, removeUploaded, sizeText } from "./fairu.js";
import { isAppSup } from "./chumon.js";
import { placePickHTML, pickPlace, onFreeInput, placeOf, wirePlaceHint } from "./basho.js";
import { parseItemsText } from "./line-parse.js";
import { splitLine } from "./line-chumon.js";

export const byOrder = ([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999);
const MATS = ["SS400", "SUS304", "SUS316L", "SPHC", "SPCC", "SECC", "A5052", "SGP", "STK400", "STKR400"];   // 材質の候補（ほかも書ける）
export const unitsOr = units => (units && units.length ? units : ["個", "本", "枚", "組", "m", "kg", "式", "セット"]);
export const sendWord = s => (s.send === "mail" ? "メール" : s.send === "line" ? "LINE" : s.send === "fax" ? "FAX" : s.send === "net" ? "ネットで買う" : "");

/* ==================== 入れる部品（加工品・見積依頼） ==================== */
/** 品物の1行（材質・品名・数・単位・×）。v＝はじめの中身 { mat, spec, qty, unit, ask（貼った文に数がなかった行。数の欄をオレンジに） } */
export function itemRowHTML(us, v = {}) {
  const unit = v.unit && !us.includes(v.unit) ? [...us, v.unit] : us;
  return `
    <div class="krow">
      <input class="inp k-mat" list="matList" maxlength="30" placeholder="材質" aria-label="材質" autocomplete="off" value="${esc(v.mat || "")}">
      <textarea class="inp oneline k-spec" rows="1" maxlength="250" placeholder="品名・寸法・加工" aria-label="品名・寸法・加工" data-oneline>${esc(v.spec || "")}</textarea>
      <input class="inp num k-qty${v.ask ? " ask" : ""}" inputmode="decimal" placeholder="数" aria-label="数" value="${esc(v.qty == null ? "" : String(v.qty))}">
      <select class="inp k-unit" aria-label="単位">${unit.map(u => `<option${u === v.unit ? " selected" : ""}>${esc(u)}</option>`).join("")}</select>
      <button type="button" class="k-del" data-kdel aria-label="この行を外す">×</button>
    </div>`;
}
/** 品物の欄（見出し・行・＋ 行を足す）。rows＝はじめの行（なければ空の1行） */
export function itemsFieldHTML(us, label, rows = []) {
  return `
    <div class="field"><span class="lab">${esc(label)}<span class="req">必ず</span></span>
      <div class="krows" id="kRows">
        <div class="krow head" aria-hidden="true"><span>材質</span><span>品名・寸法・加工</span><span>数</span><span>単位</span><span></span></div>
        ${(rows.length ? rows : [{}]).map(v => itemRowHTML(us, v)).join("")}
      </div>
      <datalist id="matList">${MATS.map(m => `<option value="${m}"></option>`).join("")}</datalist>
      <div class="row"><button type="button" class="btn" id="kAdd">＋ 行を足す</button></div>
      <span class="hint">注文書の「材質・品名・数量」と同じ並びです。材質は、空でもかまいません。長い品名は折りかえして全部見えます。</span>
      <p class="err" id="eRows"></p></div>`;
}
/** 品物の行の「＋ 行を足す」「×」と、Enter で改行しない */
export function wireItems(p, us) {
  p.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches && e.target.matches("[data-oneline]")) e.preventDefault(); });
  p.addEventListener("click", e => {
    if (e.target.closest("#kAdd")) {
      p.querySelector("#kRows").insertAdjacentHTML("beforeend", itemRowHTML(us));
      const rows = p.querySelectorAll(".krow:not(.head)");
      rows[rows.length - 1].querySelector(".k-mat").focus();
    } else if (e.target.closest("[data-kdel]")) {
      const rows = p.querySelectorAll(".krow:not(.head)"), row = e.target.closest(".krow");
      if (rows.length > 1) row.remove();
      else row.querySelectorAll("input, textarea").forEach(x => { x.value = ""; });   // 1行だけのときは、中を空にする
    }
  });
  p.addEventListener("input", e => {
    if (!e.target.closest(".krow")) return;
    p.querySelector("#eRows").textContent = "";
    if (e.target.matches(".k-qty.ask") && e.target.value.trim()) e.target.classList.remove("ask");
  });
}

/** 「文を貼ってまとめて入れる」欄（12/23）。head＝注番・工事件名も入れるか（見積依頼を直すときは、品物だけ） */
export function pasteFieldHTML(head = true) {
  return `
      <div class="field paste"><label for="kPaste">文を貼ってまとめて入れる</label>
        <textarea id="kPaste" class="inp ta" rows="4" placeholder="LINE の書き込みなどをコピーして、ここに貼ってください。品物が1行ずつ、下の欄に並びます${head ? "（注番・工事件名も入ります）" : ""}。"></textarea>
        <div class="row"><button type="button" class="btn" id="kRead">読んで並べる</button>
          <span class="hint">手で入れるときは、そのまま下の欄へ。</span></div>
        <div id="kReadOut" class="k-read" role="status" hidden></div></div>`;
}
/** 貼った文を読んで、品物の行に並べる。もう書いてある行はのこして、その下に足す。読んだら貼る欄は空にする（2つめの文を貼っても、前の文を2回入れない）。
 *  put(注番, 工事件名)＝注番の欄に入れる（wireChuban の put。直すときはなし）・chuban＝直すときの、この見積の注番 */
export function wirePaste(p, us, { put = null, chuban = "" } = {}) {
  const box = p.querySelector("#kPaste"), out = p.querySelector("#kReadOut");
  let last = "", added = [];   // 前に読んだ文と、そのとき足した行（同じ文を2回貼っても、2回足さない）
  const say = html => { out.hidden = false; out.innerHTML = html; };
  const read = () => {
    const text = box.value.trim();
    if (!text) { say('<p class="hint bad">先に、LINE の書き込みなどの文を貼ってください。</p>'); return; }
    if (text === last && added.some(r => r.isConnected)) { box.value = ""; say('<p class="hint warn">同じ文は、もう下の欄に並べています。</p>'); return; }
    const r = parseItemsText(text, splitLine);
    if (put && (r.chuban || r.kenmei)) put(r.chuban, r.kenmei);
    const wrap = p.querySelector("#kRows"), old = [...wrap.querySelectorAll(".krow:not(.head)")];
    if (r.rows.length) {
      old.filter(x => ![...x.querySelectorAll("input, textarea")].some(i => i.value.trim())).forEach(x => x.remove());   // 空の行はかたづける
      const n = wrap.children.length;
      wrap.insertAdjacentHTML("beforeend", r.rows.map(x => itemRowHTML(us, { ...x, ask: x.qty == null })).join(""));
      added = [...wrap.children].slice(n);
      last = text;
      box.value = "";
      p.querySelector("#eRows").textContent = "";
    }
    const noQty = r.rows.filter(x => x.qty == null).length, heads = Object.entries(r.heads);
    const got = [r.rows.length ? `品物 ${r.rows.length}行` : "", put && r.chuban ? `注番 ${r.chuban}` : "", put && r.kenmei ? "工事件名" : ""].filter(Boolean).join("・");
    const other = !put && r.chuban && normalizeChuban(r.chuban) !== chuban;   // 見積依頼を直すとき：べつの注番の文
    say(`
      <p class="hint ${!r.rows.length ? "bad" : noQty ? "warn" : "ok"}">${got ? `${esc(got)}を入れました。` : ""}${r.rows.length ? "下の欄をたしかめてください。" : "品物の行が見つかりませんでした。1行に1つ「品名 ×2本」のように書いてあるか、見てください。"}</p>
      ${noQty ? `<p class="hint warn">数が読めない行が ${noQty}行あります（オレンジの欄）。数を入れてください。品物でない行は × で消してください。</p>` : ""}
      ${other ? `<p class="hint warn">貼った文の注番は ${esc(r.chuban)} です（この見積は ${esc(chuban)}）。注番はかえていません。</p>` : ""}
      ${heads.length ? `<p class="hint">${esc(heads.map(([m, n]) => `「${m}」の下の ${n}行`).join("・"))}に、材質を入れました。</p>` : ""}
      ${r.rest.length ? `<div class="hint">品物に入れなかった行（いるものは、手で入れてください）：<ul>${r.rest.map(s => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}
      ${r.rows.length ? `<details><summary>貼った文を見る</summary><pre class="src-text">${esc(text)}</pre></details>` : ""}`);
  };
  p.querySelector("#kRead").addEventListener("click", read);
  box.addEventListener("paste", () => setTimeout(read, 0));   // 貼ったら、すぐ読む（LINE の注文と同じ）
}
const qtyOf = s => { const n = parseFloat(String(s).normalize("NFKC").replace(/[,，]/g, "")); return Number.isFinite(n) && n > 0 && n < 100000 ? n : 0; };
/** 品物の行を読む → { rows: [{ mat, spec, qty, unit }] } か { err, focus }（材質も品名も数も空の行は、とばす） */
export function readItems(p) {
  const all = [...p.querySelectorAll(".krow:not(.head)")].map(r => ({
    el: r, mat: r.querySelector(".k-mat").value.trim(), spec: r.querySelector(".k-spec").value.replace(/\s*\n\s*/g, " ").trim(),
    qtyRaw: r.querySelector(".k-qty").value.trim(), unit: r.querySelector(".k-unit").value,
  })).filter(x => x.mat || x.spec || x.qtyRaw);
  if (!all.length) return { err: "品物を1つ以上入れてください", focus: p.querySelector(".k-spec") };
  const noSpec = all.find(x => !x.spec);
  if (noSpec) return { err: "品名がない行があります", focus: noSpec.el.querySelector(".k-spec") };
  const noQty = all.find(x => !qtyOf(x.qtyRaw));
  if (noQty) return { err: "数がない（か、数でない）行があります", focus: noQty.el.querySelector(".k-qty") };
  return { rows: all.map(x => ({ mat: x.mat, spec: x.spec, qty: qtyOf(x.qtyRaw), unit: x.unit })) };
}
/** 品物の行 → 注文・見積の lines（品名は「材質 品名」、材質は vals.材質 にも） */
export function rowsToLines(rows) {
  const lines = {};
  rows.forEach((x, i) => {
    lines["l" + String(i + 1).padStart(2, "0")] = {
      spec: (x.mat ? `${x.mat} ${x.spec}` : x.spec).slice(0, 300), qty: x.qty, unit: x.unit,
      ...(x.mat ? { vals: { 材質: x.mat.slice(0, 200) } } : {}),
    };
  });
  return lines;
}
/** lines → 品物の行（直すとき） */
export const linesToRows = lines => Object.entries(lines || {}).sort(([a], [b]) => a.localeCompare(b)).map(([, l]) => {
  const mat = (l.vals && l.vals.材質) || "";
  const spec = mat && String(l.spec || "").startsWith(mat + " ") ? l.spec.slice(mat.length + 1) : l.spec || "";
  return { mat, spec, qty: l.qty, unit: l.unit };
});

/** ファイルをえらぶ所（えらんだものは picked に入る。上げるのは、入れるとき） */
export function filePickHTML(label, hint) {
  return `
    <div class="field"><span class="lab">${esc(label)}</span>
      <ul class="flist" id="kFiles" hidden></ul>
      <div class="drop" id="kDrop">ここにファイルをドラッグ、または
        <label class="btn">＋ ファイルをえらぶ<input type="file" multiple id="kFileIn" hidden></label></div>
      <span class="hint">${esc(hint)}</span></div>`;
}
export function wireFilePick(p, picked) {
  const draw = () => {
    const ul = p.querySelector("#kFiles");
    ul.hidden = !picked.length;
    ul.innerHTML = picked.map((x, i) => `<li><span class="fname">${esc(x.name)}<small class="hint">${sizeText(x.size)}</small></span>
      <span class="fbtns"><button type="button" class="linkbtn muted" data-fout="${i}">外す</button></span></li>`).join("");
  };
  const add = list => {
    for (const x of okFiles(list)) if (!picked.some(y => y.name === x.name && y.size === x.size)) picked.push(x);
    draw();
  };
  p.querySelector("#kFileIn").addEventListener("change", e => { add(e.target.files || []); e.target.value = ""; });
  const drop = p.querySelector("#kDrop");
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer && e.dataTransfer.files) add(e.dataTransfer.files); });
  p.addEventListener("click", e => {
    const b = e.target.closest("[data-fout]");
    if (b) { picked.splice(Number(b.dataset.fout), 1); draw(); }
  });
}
/** えらんだファイルを、owner（注文・見積の番号）の置き場に上げる。prog＝ようすを出す所。返り値 { files, paths }（しっぱいしたら上げた分を消して投げる） */
export async function uploadPicked(owner, picked, me, prog) {
  const files = {}, paths = [];
  try {
    for (const [i, x] of picked.entries()) {
      const show = pct => { prog.hidden = false; prog.textContent = `ファイルを上げています（${picked.length > 1 ? `${i + 1}/${picked.length}つめ・` : ""}${x.name}）… ${pct}%`; };
      show(0);
      const { fid, entry } = await uploadFile(owner, x, me, show);
      files[fid] = entry;
      paths.push(entry.path);
    }
  } catch (ex) {
    await removeUploaded(paths);
    throw ex;
  }
  return { files, paths };
}

/** 注番の欄：日報の工事なら、件名・担当を入れる（日報は読むだけ）。sel＝{ chuban, kenmei, tantou?, hint, list, kerr, koji? }。返り値 stop()
 *  koji＝{ hint, list }：見積依頼の「工事担当」（10/29）。人の名前でない担当（なし・よつば・その他）は入れない。担当が入らないときは
 *  hint に「書かなければ文に入らない」と出す。日報にない注番に変えたら、自動で入れた担当は消す。list（datalist）に日報の担当者（工事の多い順）
 *  返り値の stop.put(注番, 工事件名)＝貼った文から入れる（12/23。日報にある注番なら、日報の件名に入れかわる。LINE の注文と同じ） */
export function wireChuban(p, sel) {
  const g = s => p.querySelector(s);
  let jobs = null, autoKenmei = "", autoTantou = "";
  const koji = sel.koji ? { hint: g(sel.koji.hint), list: g(sel.koji.list) } : null;
  let kojiFrom = null;   // 日報から分かった工事担当 { who（人の名前。なければ ""）, job（日報にある注番か） }。null＝まだ分からない
  const kojiNote = () => {
    if (!koji) return;
    const v = g(sel.tantou).value.trim(), f = kojiFrom;
    koji.hint.className = "hint" + (f && !v ? " warn" : f && v === f.who ? " ok" : "");
    koji.hint.textContent = !f ? "" : !v ? `${f.job && !f.who ? "日報に担当がない注番です。" : ""}書かなければ、文に「工事担当」の行は入りません`
      : v === f.who ? "日報から入りました。直すこともできます" : "";
  };
  const check = () => { kojiFrom = null; look(); kojiNote(); };
  const look = () => {
    const el = g(sel.chuban), h = g(sel.hint);
    const v = normalizeChuban(el.value);
    if (el.value && el.value !== v) el.value = v;
    h.className = "hint";
    h.textContent = "";
    if (!v) return;
    if (!CHUBAN_RE.test(v)) { h.textContent = "形がちがうかも（例 AB26123）"; h.classList.add("bad"); return; }
    if (!jobs) { h.textContent = "日報を読んでいます…"; return; }
    const j = jobs.all.get(v), t = sel.tantou ? g(sel.tantou) : null;
    if (!j) {
      h.textContent = "日報にない注番です。たしかめてください"; h.classList.add("warn");
      if (koji) { kojiFrom = { who: "", job: false }; if (t.value === autoTantou) t.value = autoTantou = ""; }
      return;
    }
    h.textContent = j.closed ? "日報では終わった工事です。たしかめてください" : "日報の工事です";
    h.classList.add(j.closed ? "warn" : "ok");
    const k = g(sel.kenmei);
    if (!k.value.trim() || k.value === autoKenmei) { k.value = autoKenmei = zenkana(j.kenmei); g(sel.kerr).textContent = ""; }
    const jt = String(j.tantou || "").trim(), who = !koji ? j.tantou || "" : NOT_PERSON.test(jt) ? "" : jt;
    if (koji) kojiFrom = { who, job: true };
    if (t && (!t.value.trim() || t.value === autoTantou)) t.value = autoTantou = who;
  };
  const stop = watchJobs(d => {
    jobs = d;
    g(sel.list).innerHTML = [...d.open, ...d.fixed].map(j => `<option value="${esc(j.chuban)}">${esc(zenkana(j.kenmei))}</option>`).join("");
    if (koji) {
      const n = new Map();
      for (const j of [...d.open, ...d.fixed]) { const w = String(j.tantou || "").trim(); if (w && !NOT_PERSON.test(w)) n.set(w, (n.get(w) || 0) + 1); }
      koji.list.innerHTML = [...n].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], "ja")).map(([w]) => `<option value="${esc(w)}"></option>`).join("");
    }
    check();
  }, () => {
    g(sel.hint).textContent = "日報を読めませんでした。件名は手で書いてください";
    if (koji) { kojiFrom = { who: "", job: false }; kojiNote(); }
  });
  g(sel.chuban).addEventListener("change", check);
  g(sel.chuban).addEventListener("input", () => { if (CHUBAN_RE.test(normalizeChuban(g(sel.chuban).value))) check(); });
  g(sel.kenmei).addEventListener("input", () => { g(sel.kerr).textContent = ""; });
  if (koji) g(sel.tantou).addEventListener("input", kojiNote);
  const put = (chuban, kenmei) => {
    if (chuban) g(sel.chuban).value = normalizeChuban(chuban);
    if (kenmei) { g(sel.kenmei).value = autoKenmei = kenmei.slice(0, 100); g(sel.kerr).textContent = ""; }
    check();
  };
  return Object.assign(() => stop(), { put });
}
/** 注文する人・事務所の人の候補（⚙ 設定の「注文する人」） */
export function fillStaff(dl) {
  get(ref(db, "zairyo/master/staff")).then(s => {
    const v = s.val() || {};
    dl.innerHTML = Object.keys(v).filter(n => !(v[n] && v[n].hidden)).sort((a, b) => a.localeCompare(b, "ja"))
      .map(n => `<option value="${esc(n)}"></option>`).join("");
  }, () => { });
}

/* ==================== 加工品の注文 ==================== */
/** 加工品の注文を入れる画面を開く。opts = { sups, places, units, me, onPlaced(注文の番号) } */
export function openKakouOrder({ sups, places, units, me, onPlaced }) {
  const supList = Object.entries(sups || {}).filter(([, s]) => !s.hidden).sort(byOrder);
  const placeList = Object.entries(places || {}).filter(([, p]) => !p.hidden).sort(byOrder);
  const us = unitsOr(units);
  const f = { basho: placeList.length ? placeList[0][0] : "", kibou: "最短", kind: "kakou" };   // kind：加工品（kakou）・めっき（mekki。10/15）
  const picked = [];   // えらんだファイル（「注文を入れる」まで、パソコンの中だけ）
  let stopJobs = null, busy = false;

  const html = `
    <div class="pw" id="kakouWrap">
      <div class="panel-head"><div><span class="eyebrow">事務所から注文を入れる</span><h2 id="panelTitle">加工品・めっきの注文（図面つき）</h2></div>
        <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
      <p class="hint">注文の中身と、注文書・図面のファイルを、いっしょに入れます。入れたあと、注文の画面の「メールで送る」で材料屋に送ります。</p>
      ${pasteFieldHTML()}
      <form id="kakouForm" class="stack" novalidate>
        <div class="field"><label for="kSup">注文先<span class="req">必ず</span></label>
          <select id="kSup" class="inp" data-autofocus>
            <option value="">えらんでください</option>
            ${supList.map(([id, s]) => { const w = isAppSup(s) ? "アプリ" : sendWord(s);   // 材料屋のアプリで受ける材料屋は「（アプリ）」（2-6 持ち主）
              return `<option value="${esc(id)}">${esc(s.name)}${w ? `（${w}）` : ""}</option>`; }).join("")}
          </select>
          <span class="hint">送り方が「メール」の材料屋なら、送るときにファイルを「ダウンロード」に出します。一覧にない材料屋は、⚙ 設定 →「材料屋」で足してください。</span>
          <p class="err" id="eSup"></p></div>
        <div class="field"><span class="lab">種類</span>
          <div class="pick"><button type="button" data-kind="kakou" aria-pressed="true">加工品</button><button type="button" data-kind="mekki" aria-pressed="false">めっき</button></div>
          <span class="hint">めっきをえらぶと、一覧に「めっき」の印がつきます。めっき代は材料費に入りますが、「工事（注番）ごと」で、めっき代だけを分けて見られます。</span></div>
        <div class="two">
          <div class="field"><label for="kChuban">注文番号（注番）<span class="req">必ず</span></label>
            <input id="kChuban" class="inp" list="kJobList" placeholder="例 AB26123" autocomplete="off" autocapitalize="characters" maxlength="12">
            <datalist id="kJobList"></datalist><span class="hint" id="hChuban"></span></div>
          <div class="field"><label for="kKenmei">工事件名<span class="req">必ず</span></label>
            <textarea id="kKenmei" class="inp oneline" rows="1" maxlength="100" autocomplete="off" data-oneline></textarea><p class="err" id="eKenmei"></p></div>
        </div>
        ${itemsFieldHTML(us, "品物（加工品）")}
        ${filePickHTML("ファイル（注文書・図面）", "Excel・DXF・DWG・JWW・PDF など。1つ 200MB まで。「注文を入れる」を押したときに上げます。")}
        <div class="field"><span class="lab">納入希望日</span>
          <div class="pick"><button type="button" data-kibou="最短" aria-pressed="true">最短</button><button type="button" data-kibou="__date" aria-pressed="false">日付をえらぶ</button></div>
          <input id="kDate" class="inp" type="date" aria-label="納入希望日" hidden></div>
        <div class="field"><span class="lab">届け先</span>
          ${placePickHTML(placeList, f.basho, { attr: "basho" })}<p class="err" id="eBasho"></p><div data-phbox="basho"></div></div>
        <div class="two">
          <div class="field"><label for="kChu">注文者（たのんだ人）</label>
            <input id="kChu" class="inp" list="kStaffList" maxlength="20" autocomplete="off" value="${esc(me.name || "")}"><datalist id="kStaffList"></datalist></div>
          <div class="field"><label for="kTan">担当者（工事の担当）</label>
            <input id="kTan" class="inp" maxlength="20" autocomplete="off"></div>
        </div>
        <div class="field"><label for="kMemo">メモ</label><textarea id="kMemo" class="inp ta" rows="2" maxlength="500"></textarea></div>
        <p class="hint ok" id="kProg" role="status" hidden></p>
        <p class="err" id="eAll"></p>
        <div class="row"><button type="submit" class="btn primary big" id="kGo">注文を入れる</button>
          <button type="button" class="btn" data-close>やめる</button></div>
        <p class="hint">入れると「材料がまだ届いていない」に「まだ送っていない」の印つきで入って、その注文の画面が開きます。つぎに「メールで送る」で送って、送信したら「送った」を押してください。</p>
      </form>
    </div>`;

  openSheet(html, panel => {
    const p = panel.querySelector("#kakouWrap");
    const g = s => p.querySelector(s);
    stopJobs = wireChuban(p, { chuban: "#kChuban", kenmei: "#kKenmei", tantou: "#kTan", hint: "#hChuban", list: "#kJobList", kerr: "#eKenmei" });
    fillStaff(g("#kStaffList"));
    wireItems(p, us);
    wirePaste(p, us, { put: stopJobs.put });
    wireFilePick(p, picked);
    p.addEventListener("click", e => {
      const k = e.target.closest("[data-kibou]"), b = e.target.closest("[data-basho]"), kd = e.target.closest("[data-kind]");
      if (kd) {
        f.kind = kd.dataset.kind;
        p.querySelectorAll("[data-kind]").forEach(x => x.setAttribute("aria-pressed", x === kd));
        return;
      }
      if (k) {
        const date = k.dataset.kibou === "__date";
        p.querySelectorAll("[data-kibou]").forEach(x => x.setAttribute("aria-pressed", x === k));
        g("#kDate").hidden = !date;
        if (date) { g("#kDate").min = ymd(0); g("#kDate").focus(); }
        f.kibou = date ? (g("#kDate").value || "") : "最短";
      } else if (b) {
        f.basho = b.dataset.basho;
        pickPlace(p, "basho", f.basho);
        g("#eBasho").textContent = "";
      }
    });
    p.addEventListener("input", e => { if (onFreeInput(e)) g("#eBasho").textContent = ""; });   // 届け先を手で書く欄（11/27）
    // メモに「東方工場」など、ほかの届け先の名前があって、届け先がいちばん上のままなら知らせる（12/16 野村さん 案A。勝手には切りかえない）
    wirePlaceHint(p, { attr: "basho", list: () => placeList, cur: () => f.basho, texts: () => [["メモ", g("#kMemo").value]], inputs: "#kMemo" });
    g("#kDate").addEventListener("change", e => { f.kibou = e.target.value; });
    g("#kSup").addEventListener("change", () => { g("#eSup").textContent = ""; });

    /* 入れる */
    g("#kakouForm").addEventListener("submit", e => {
      e.preventDefault();
      submit().catch(ex => {
        busy = false;
        g("#kGo").disabled = false;
        g("#kGo").textContent = "注文を入れる";
        g("#kProg").hidden = true;
        g("#eAll").textContent = errorText(ex) + "（注文は、まだ入っていません）";
      });
    });
    async function submit() {
      if (busy) return;
      const errs = [];
      const supId = g("#kSup").value, sup = (sups || {})[supId];
      const chuban = normalizeChuban(g("#kChuban").value), kenmei = g("#kKenmei").value.replace(/\s*\n\s*/g, " ").trim();
      if (!sup) { g("#eSup").textContent = "注文先をえらんでください"; errs.push(g("#kSup")); }
      if (!CHUBAN_RE.test(chuban)) { const h = g("#hChuban"); h.textContent = chuban ? "形がちがいます（例 AB26123）" : "注番を入れてください"; h.className = "hint bad"; errs.push(g("#kChuban")); }
      if (!kenmei) { g("#eKenmei").textContent = "工事件名を入れてください"; errs.push(g("#kKenmei")); }
      const it = readItems(p);
      if (it.err) { g("#eRows").textContent = it.err; errs.push(it.focus); }
      if (!f.kibou) { toast("納入希望日の日付をえらんでください"); errs.push(g("#kDate")); }
      const place = placeOf(places, f.basho, p, "basho");   // 届け先（手で書いた所も。11/27）
      if (!place) { g("#eBasho").textContent = "届け先を書いてください"; errs.push(p.querySelector("[data-freeplace=\"basho\"]")); }
      if (errs.length) {
        const el = errs.find(Boolean);
        if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "center" }); }
        return;
      }
      g("#eAll").textContent = "";
      busy = true;
      const go = g("#kGo");
      go.disabled = true;
      go.textContent = "入れています…";

      const key = push(ref(db, "zairyo/orders")).key;
      const prog = g("#kProg");
      // ファイルを上げる（1つずつ。しっぱいしたら、上げた分を消して、注文はしまわない）
      const { files, paths } = await uploadPicked(key, picked, me, prog);
      try {
        const order = {
          supplier: supId, supplierName: sup.name, to: sup.to || "御中",
          chuban, kenmei, tantou: g("#kTan").value.trim().slice(0, 20), chumonsha: g("#kChu").value.trim().slice(0, 20),
          kibou: f.kibou, basho: place.basho, bashoText: place.bashoText,
          contacted: false, memo: g("#kMemo").value.trim().slice(0, 500),
          status: "wait", kind: f.kind, unsent: true, lines: rowsToLines(it.rows),
          orderedAt: serverTimestamp(), orderedBy: me.name, orderedByUid: auth.currentUser.uid,
          ...(paths.length ? { files } : {}),
        };
        prog.textContent = "注文をしまっています…";
        await set(ref(db, `zairyo/orders/${key}`), order);
      } catch (ex) {
        await removeUploaded(paths);
        throw ex;
      }
      busy = false;
      closeSheet();
      toast(`${sup.name} への${f.kind === "mekki" ? "めっき" : "加工品"}の注文を入れました。${isAppSup(sup) ? "「アプリに送る」で送ってください" : "「メールで送る」で送ってください"}`);   // アプリで受ける材料屋（2-6 持ち主）
      if (onPlaced) onPlaced(key);
    }
  }, {
    side: true,
    guard: true,   // 書いたあとに閉じるときは「閉じますか？」（11/2）
    onClose: () => { if (stopJobs) stopJobs(); },
  });
}
