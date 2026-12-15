// 納品書の取りこみ（11章 7-5a。試作の「納品書の取り込み」と同じ考え方）
// - スキャン（PDF・写真）をえらぶかドラッグ → 1ページずつ絵にして、AI（サーバーの zairyoAi task "slip"）で読む
// - 縦長の紙は上と下に分けて送る（小さい字も読めるように）。PDF は pdf.js で絵にする。6ページ目からは「読む」を押してから
// - 1枚に注番がいくつかあれば、注番ごとに分ける。注番の読みまちがい（数字の所の O→0、I・L→1）は直す
// - 注番＋材料屋で注文をさがして「この注文に入れる」。なければ「新しい注文として入れる」か「入れない」
// - たしかめてほしい所：AI が読みにくかった所・明細の合計と納品書の合計のちがい・金額が読めない行・知らない頭文字
// - 入れると、注文の「納品書の金額」に入る（5-4 の addSlip と同じ）。まだ届いていない注文は「届いた」になる。
//   金額のない納品書は「届いた」にして、明細とスキャンを残す（金額は入れない。11/4）
// - 7-5b：材料集計表（Excel・CSV・はりつけた表）も同じ画面で読む（js/hyou.js。AI は使わない）。注番＋材料屋＋納品書番号（なければ日付）ごとにまとめる
// - 7-5c：同じ納品書はもう入っていれば「入れない」にして知らせる（同じ材料屋で同じ納品書番号・同じ注文に同じ金額と日付・この取りこみの中で同じもの）。
//   10/30（持ち主。事務員さんが中を見ずに入れても困らないように）：どれも「入れない」にしておくだけで、入れる先をえらびなおせば入れられる
//   ① 金額のない紙（送り状・受領書など）は、入れる先の注文がなければ「入れない」（「新しい注文として入れる」は、えらびなおせばできる）
//   ② 同じ紙：材料屋と注番が同じで、番号が同じ（金額がちがっても）か、番号がどちらかになければ日付が同じで合計金額か品名と数が同じ。
//      番号が同じでも注番がちがえば別の納品書（1枚に注番が2つの納品書）。金額のない紙は、金額のある紙と品名と数が同じなら「入れない」
//   ③ 金額がぜんぶ 0 の紙は、金額のない紙と同じ（入れると「届いた」にするだけ）。金額の欄に数を書けば、金額のある納品書になる
//   ⑤ 新しく作った注文には kind:"nouhin"（一覧に「納品書から」の印・しぼりこみ。jimusho-app.js）
//   入れたら取りこみの記録（/zairyo/imports：いつ・だれが・どのファイル・どの注文に何を入れたか）。「前の取りこみ」から、まとめて取り消せる
//   （入れた納品書の金額と単価の記録を消す・「届いた」にした注文はもどす・新しく作った注文は取り消す・請求ずみの注文はさわらない）。
//   元のスキャンは Storage の zairyo/scans/{端末の番号}/{番号}.jpg に保存して、注文の納品書から見られる
// - 11/2（事務員さん「入れない」になっていて、どうすればよいか分からなかった）：「入れる先」→「どの注文に入れますか？」。
//   注番・材料屋の注文がアプリにないときは、その場に説明（引き取りなど、アプリで注文していない分→「新しい注文として入れる」／
//   送り状・控え→「入れない」のまま）と2つのボタン。金額のない紙に単価・金額を書いたら、自動の「入れない」を外して、えらびなおしてもらう。
//   数がない行に単価だけ書いたら「数を入れると、金額が出ます」
// - 11/4（事務員さん）：注番を打ちなおしたら、7字そろったときに（欄から出たときも）すぐ合う注文をさがしなおす。知らせと
//   「どの注文に入れますか？」だけかきなおす（全部かきなおすと、押したボタンが入れかわって1回目が効かなかった）。
//   材料屋・注番の知らせは、いまの材料屋・注番で毎回出す（正しく直したら消える）。説明の箱に「上の注番・材料屋を直すと、合う注文が出ます」。
//   注番が1字ちがい（となりの2字の入れかわりも）の同じ材料屋の注文があれば「この注文ではありませんか？」（押すと注番を直して、その注文に入れる）
// - 11/4（事務員さん。明細をアプリで見たい）：金額のない紙も、明細（金額なし）とスキャンを注文の npSlips に残す（材料費は変わらない。chumon.js）。
//   入れる先の注文の品物にない行があれば「注文にない品物が入っています」。「注文の品物」を押すと、その行は外す（ord:true）
// - 11/4（YY26079：10X25 の納品書が M6×15 の注文に入り、あとで M10×25 にも入れて2回になった）：
//   A 同じ注番・同じ材料屋の注文が2つ以上なら、品名とサイズがいちばん合う注文をはじめからえらぶ（chumon.js の matchScore）。合わない方をえらんだら「注文の品物とちがうようです」
//   B もう取りこんで入っている納品書と同じ紙は「入れない」か「移す」（前の注文からは消す。chumon.js の moveSlip）。「両方に入れる」は出さない（持ち主）
//   C 手で入れた納品書の金額がある注文は、「入れない／置きかえる／べつの納品書として足す」をえらぶまで入れない。手で入れた金額と同じ紙なら「入れない／置きかえる」
// - 11/4（OS26315 大岡産業 No.21269 の 2枚つづき：2/2 を読むと番号が同じで「もう入っています」→「移す」で 1/2 が動き、手入力で5行が2回）：
//   2枚つづき（同じ材料屋・同じ伝票番号・同じ注番で、中身がちがう紙）は1枚の納品書としてあつかう。AI は「1/2」「2/2」も読む（page・pages）。
//   いっしょに読んだら1つにまとめる（joinPages。スキャンは scan・scan2・3枚目から scans/3 …（11/10））。あとから読んだつづきの紙は、前に入れた納品書に自動で足す（chumon.js addToSlip）。
//   この紙の行がぜんぶ入っているときだけ「もう入っています」。合計は最後の紙の合計でくらべる（totalDoubt）。まとめて取り消すと、足した行と金額だけ消す
// - 11/25（事務員さん：小野建 26-077727・YE26025。1枚の納品書に同じ注番・同じ材料屋の注文2つ分）：「どの注文に入れますか？」の下に、
//   同じ注番・同じ材料屋のほかの注文（まだ納品書がない「待ち」「届いた」）を1つずつ出して、チェックでえらぶ（はじめはチェックなし・注文の日付と品物）。
//   えらんだ注文は「届いた」・0円・この納品書にまとめて入っている（withSlip）。取り消すと、もとにもどす（取りこみの記録の with）
import { ref, get, push, set, update, query, limitToLast, onValue, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { ref as sref, uploadBytes, deleteObject } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-storage.js";
import { db, auth, call, storage } from "./firebase.js";
import { esc, zenkana, toast, openSheet } from "./common.js";
import { ymd, fmtQty } from "./tanomu.js";
import { addSlip, yen, toPrice, toSigned, slipScans, isReturnSlip, ST, slipsOf, npSlipsOf, addNpSlip, sameItems, sameDay, notInOrder, handSlipsOf, moveSlip, matchScore, bestOrder, linesShort, rowIn, addToSlip,
  checksOrd, sameThing, lineScore, specKey, NOT_ITEM, isKakou, isKakouRow, sameSpecLine, partOf, withUpd, lineStates, CX_WHY, uncancelUpd, gotNoMatch, PAPER_KIND } from "./chumon.js";
import { watchJobs, getJob, CHUBAN_RE } from "./nippo.js";
import { matchSupplier, memoDbKey } from "./line-parse.js";
import { errorText } from "./touroku.js";
import { TABLE_OK, readTableFile, textToTable, tableToRows } from "./hyou.js";

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/";
// 字の形が入っていない文字の PDF（小野建の納品書兼請求書＝ＭＳ明朝・90ms-RKSJ-H など）は、字の決まり（cMap）がないと字が出ずに白い絵になる（11/5）。
// cdnjs には cMap がないので、同じ版を jsDelivr から読む
const PDFJS_DATA = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/";
const PDF_OPTS = { cMapUrl: PDFJS_DATA + "cmaps/", cMapPacked: true, standardFontDataUrl: PDFJS_DATA + "standard_fonts/" };
const FIRST_PAGES = 5;        // これより多いページは「読む」を押してから（お金がかかるので）
const SCAN_OK = /\.(pdf|jpe?g|png|webp)$/i;
const byOrder = ([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999);

/* ---------- 絵にする ---------- */
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import(PDFJS + "pdf.min.mjs").then(m => { m.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs"; return m; })
      .catch(err => { pdfjsP = null; throw err; });
  }
  return pdfjsP;
}
/** ファイル → { count, page(k) → canvas }（長い辺 2000px くらい） */
export async function openScan(file) {
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), ...PDF_OPTS }).promise;
    return {
      count: doc.numPages,
      page: async k => {
        const pg = await doc.getPage(k + 1);
        const v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 2000 / Math.max(v1.width, v1.height) });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvasContext: x, viewport: vp }).promise;
        return c;
      },
      // ページの中の字（パソコンで作った PDF だけ。摘要の注番をさがすのに使う。11/5）
      text: async k => (await (await doc.getPage(k + 1)).getTextContent()).items.map(i => i.str).join(" "),
    };
  }
  const bmp = await createImageBitmap(file);
  return {
    count: 1,
    page: async () => {
      const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
      const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(bmp, 0, 0, c.width, c.height);
      return c;
    },
  };
}
const b64 = c => c.toDataURL("image/jpeg", 0.85).split(",")[1];
/** 縦長の紙は上と下に分ける（少し重ねて切る） */
export function scanParts(c) {
  if (c.height <= c.width * 1.15) return [b64(c)];
  const half = Math.ceil(c.height / 2), ov = Math.round(c.height * 0.06);
  return [[0, half + ov], [half - ov, c.height - half + ov]].map(([y, h]) => {
    const p = document.createElement("canvas");
    p.width = c.width; p.height = h;
    p.getContext("2d").drawImage(c, 0, y, c.width, h, 0, 0, c.width, h);
    return b64(p);
  });
}
function thumbOf(c) {
  const s = Math.min(1, 1400 / Math.max(c.width, c.height));
  const t = document.createElement("canvas");
  t.width = Math.round(c.width * s); t.height = Math.round(c.height * s);
  t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL("image/jpeg", 0.8);
}

/* ---------- 読んだものを、注番ごとのまとまりにする（試作の scanToGroups） ---------- */
const num = v => (typeof v === "number" && Number.isFinite(v) ? v : toSigned(v));   // マイナス（出精値引など）もよい（11/10）
/** 単価・金額の欄に出す形（3けたごとにカンマ。直すときはカンマがあってもよい＝toPrice が読む） */
const comma = v => (v == null || v === "" ? "" : Number(v).toLocaleString("ja-JP", { maximumFractionDigits: 3 }));
const REPAIR = /修理|工賃|技術料|出張費/;   // 修理・工賃の行（工賃は日報から台帳へ行くので、材料費には入れない）
function fixChuban(s) {
  const v = String(s || "").normalize("NFKC").toUpperCase().replace(/\s/g, "");
  const m = v.match(/^([A-Z]{2})([0-9OIL]{5})$/);
  return m ? m[1] + m[2].replace(/O/g, "0").replace(/[IL]/g, "1") : v;
}
/** 文の中から注番を取り出す（例「OT26250・松本」→ OT26250）。数字が2で始まるものだけ（容器番号などはひろわない） */
function extractChubans(s) {
  const v = String(s || "").normalize("NFKC").toUpperCase();
  return [...new Set((v.match(/[A-Z]{2}\s*2[0-9OIL]{4}(?![0-9])/g) || []).map(x => fixChuban(x)))];
}
const okDate = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || "") ? s : "");
/** 摘要・備考・欄外の字（AI が写した remarks）と、PDF の中の字から注番をさがす（注文番号の欄も品名の欄も空のとき。11/5）
 *  小野建の納品書兼請求書は、摘要に「ND26113 / 渡部」。うしろの名前は入れない（extractChubans が注番の形だけ取る）。
 *  2つ以上あるときは、日報にある注番だけにしぼる（known）。しぼれなければ、そのまま（あとで「注番が A・B とあります」と出る） */
function noteChubans(texts, known) {
  for (const t of texts) {
    let c = extractChubans(t);
    if (c.length > 1 && known) { const k = c.filter(x => known.has(x)); if (k.length) c = k; }
    if (c.length) return c;
  }
  return [];
}

/* ---------- 同じ紙か（10/30 ②。品名と数のくらべ方 sameItems・sameDay は chumon.js） ---------- */
const noKey = s => String(s || "").normalize("NFKC").toUpperCase().replace(/\s/g, "");
const sameNo = (a, b) => !!a && !!b && noKey(a) === noKey(b);
/** 金額のない紙か（どの行にも金額がない・ぜんぶ 0 も同じ。③）。材料集計表は、いつも金額のある表 */
const noPriceOf = gr => !gr.table && !gr.hand && gr.rows.every(r => r.amount == null || r.amount === 0);
/** 手で入れる納品書（12/12 ④）：空の行・まだ何も書いていないか */
const blankRow = () => ({ spec: "", qty: null, unit: "", price: null, amount: null });
const blankHand = gr => !!gr.hand && !gr.chuban && !gr.supId && !gr.no && gr.rows.every(r => !r.spec && r.qty == null && r.price == null && r.amount == null);

const pageNum = v => { const n = num(v); return n != null && n >= 1 && n <= 20 ? Math.round(n) : null; };
function toGroups(res, supList, extra = {}) {
  let head = extractChubans(res.chuban);
  const notes = [];
  // 注文番号の欄にも、品名の欄にも注番がなければ、摘要・備考（AI が写した字）→ PDF の中の字の順にさがす（11/5 小野建）
  if (!head.length && !(res.rows || []).some(r => extractChubans(r.chuban).length || extractChubans(r.name).length)) {
    head = noteChubans([res.remarks, extra.text], extra.known);
    if (head.length) notes.push("注番は摘要・備考の欄から読みました（注文番号の欄は空）");
  }
  let fromName = false;
  const rows = (res.rows || []).map(r => {
    const qty = num(r.qty), price = num(r.price);
    let amount = num(r.amount);
    if (amount == null && qty != null && price != null) amount = Math.round(qty * price);
    let ch = extractChubans(r.chuban)[0] || "";
    if (!ch && head.length === 1) ch = head[0];
    if (!ch && !head.length) { ch = extractChubans(r.name)[0] || ""; if (ch) fromName = true; }
    return { chuban: ch, spec: String(r.name || "（品名なし）").trim().slice(0, 300), qty, unit: String(r.unit || "").trim().slice(0, 10), price, amount };
  });
  if (!rows.length) return [];
  if (fromName) { const f = rows.find(r => r.chuban).chuban; rows.forEach(r => { if (!r.chuban) r.chuban = f; }); notes.push("注番は品名の欄から読みました（注文番号の欄は空）"); }
  if (head.length > 1 && rows.some(r => !r.chuban)) { rows.forEach(r => { if (!r.chuban) r.chuban = head[0]; }); notes.push(`注番が ${head.join("・")} とあります。行ごとの注番をたしかめてください`); }
  const by = new Map();
  rows.forEach(r => { if (!by.has(r.chuban)) by.set(r.chuban, []); by.get(r.chuban).push(r); });
  const m = matchSupplier(res.supplier || "", supList);
  const total = num(res.total);
  const all = rows.reduce((s, r) => s + (r.amount || 0), 0);
  const doubt0 = (res.doubt || []).map(String).filter(Boolean);
  return [...by].map(([chuban, rs]) => {
    const g = {
      chuban, supId: m.id || "", supRaw: res.supplier || "", no: String(res.slipNo || "").trim().slice(0, 40), date: okDate(res.date),
      rows: rs, dest: "", saved: false, err: "",
      page: pageNum(res.page), pages: pageNum(res.pages),   // 2枚つづきの何枚目・何枚中（11/4。読めなければ null）
    };
    g.doubt = [...doubt0, ...notes];
    if (by.size > 1) g.doubt.unshift(`1枚の納品書を注番ごとに ${by.size}つに分けました`);
    // 紙の合計：1つの注番の紙は、あとでくらべる（2枚つづきは、つないだ明細と最後の紙の合計で。openImport の totalDoubt）
    if (by.size === 1) g.total = total;
    else if (total != null && Math.abs(total - all) > 1) g.doubt.push(`明細の合計 ${yen(all)}円 と、納品書の合計 ${yen(total)}円 がちがいます`);
    if (noPriceOf(g)) { if (rs.some(r => r.amount === 0)) g.doubt.push("金額がぜんぶ 0 です。金額のない紙としてあつかいます"); }
    else if (rs.some(r => r.amount == null)) g.doubt.push("金額が読めない行があります");
    if (rs.some(r => REPAIR.test(r.spec))) g.doubt.push("修理・工賃の行があります。材料費に入れないなら、その行を消してください（×）");
    return g;   // 材料屋・注番の知らせは、いまの材料屋・注番で毎回出す（openImport の keyDoubts）
  });
}

/** 納品書の取りこみの画面を開く。opts = { sups, getOrders() → 注文の並び, me } */
export function openImport({ sups, getOrders, me, hand = false }) {
  const supList = Object.entries(sups || {}).sort(byOrder);
  const cards = [];   // [{ name, page, thumb, parts, status: "wait"|"reading"|"done"|"err"|"notslip", kind, err, groups }]
  let jobs = null, stopJobs = null, closeLog = null, kaisha = {}, kotei = {}, codesOk = false, alias = {};   // alias＝材料屋ごとに覚えた納品書の書き方（11/19）
  const prefixOk = ch => !!kaisha[ch.slice(0, 2)] || Object.keys(kotei).some(k => k.slice(0, 2) === ch.slice(0, 2));

  const html = `
    <div class="pw" id="impWrap">
      <div class="panel-head"><div><span class="eyebrow">スキャンした納品書（PDF・写真）</span><h2 id="panelTitle">納品書の取りこみ</h2></div>
        <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
      <p class="hint" id="impHint">納品書のスキャンをえらぶか、ここにドラッグしてください。AI が読んで表にします（1枚 10〜20秒）。読んだものとスキャンを見くらべて、注文に入れます。</p>
      <label class="imp-drop" id="impDrop"><input type="file" id="impFile" accept=".pdf,image/*,.xlsx,.xls,.csv,.tsv,.txt" multiple hidden>
        <span class="btn">ファイルをえらぶ</span><span class="hint">スキャンした PDF・写真（JPEG・PNG）／材料集計表の Excel・CSV。何枚でもいっしょに入れられます</span></label>
      <details class="block hidbox" id="impPasteBox"><summary>表をはりつける（Excel からコピーした表）</summary>
        <textarea id="impPaste" class="inp ta" rows="5" placeholder="見出しの行（注番・品名・金額 など）もいっしょにコピーして、ここにはりつけてください"></textarea>
        <div class="row"><button type="button" class="btn" id="impPasteGo">読み取る</button></div></details>
      <details class="block hidbox" id="impLog"><summary>前の取りこみ（まとめて取り消す）</summary><div id="impLogList" class="stack"><p class="muted">読んでいます…</p></div></details>
      <div id="impList" class="stack"></div>
      <div class="imp-hand-add"><button type="button" class="btn" id="impHandAdd">＋ 納品書を手で入れる（スキャンのない納品書）</button></div>
      <div class="sheet-foot" id="impFoot" hidden><p class="err" id="impErr"></p>
        <button type="button" class="btn primary big full" id="impGo"></button></div>
    </div>`;

  openSheet(html, panel => {
    const w = panel.querySelector("#impWrap");
    const g = s => w.querySelector(s);
    stopJobs = watchJobs(d => { jobs = d; }, () => { });
    Promise.all([get(ref(db, "common/kaisha")).then(s => { kaisha = s.val() || {}; }), get(ref(db, "common/kotei")).then(s => { kotei = s.val() || {}; })])
      .then(() => { codesOk = true; }, () => { });   // 読めるまでは、頭文字の知らせは出さない（まちがって出さないように）
    get(ref(db, "zairyo/master/slipAlias")).then(s => { alias = s.val() || {}; refresh(); }, () => { });   // 覚えた納品書の書き方（11/19）
    if (hand) {   // 「納品書を手で入れる」から開いた（12/12 ④）：スキャン・表の所はしまって、空の納品書を1枚
      g("#panelTitle").textContent = "納品書を手で入れる";
      g(".panel-head .eyebrow").textContent = "スキャンのない納品書";
      for (const s of ["#impHint", "#impDrop", "#impPasteBox"]) g(s).style.display = "none";
      g("#impHandAdd").textContent = "＋ もう1枚、手で入れる";
    }

    /* ---------- 読む ---------- */
    async function addFiles(files) {
      for (const file of [...files]) {
        if (TABLE_OK.test(file.name)) {
          try {
            const sheets = await readTableFile(file);
            if (!sheets.length) toast(`${file.name} に、見出しの行（金額と、注番か品名）が見つかりませんでした`);
            sheets.forEach(sh => addTable(`${file.name}${sh.sheet ? `（${sh.sheet}）` : ""}`, sh.rows));
          } catch (ex) { toast(`${file.name} を読めませんでした`); }
          continue;
        }
        if (!SCAN_OK.test(file.name)) { toast(`${file.name} は読めません（PDF・写真・Excel・CSV だけ）`); continue; }
        let scan;
        try { scan = await openScan(file); } catch (ex) { toast(`${file.name} を開けませんでした`); continue; }
        for (let k = 0; k < scan.count; k++) {
          const c = { name: file.name, page: scan.count > 1 ? k + 1 : 0, scan, k, status: k < FIRST_PAGES ? "reading" : "wait", groups: [] };
          cards.push(c);
        }
      }
      render();
      for (const c of cards.filter(x => x.status === "reading" && !x.started)) await readCard(c);
    }
    /** 材料集計表の行 → 注番＋材料屋＋納品書番号（なければ日付）ごとのまとまり */
    function addTable(name, rows) {
      const by = new Map();
      rows.forEach(r => {
        const k = [fixChuban(r.chuban), r.supRaw, r.no || r.date].join("|");
        if (!by.has(k)) by.set(k, []);
        by.get(k).push(r);
      });
      const groups = [...by.values()].map(rs => {
        const r0 = rs[0], m = matchSupplier(r0.supRaw || "", supList), chuban = fixChuban(r0.chuban);
        const gr = {
          chuban, supId: m.id || "", supRaw: r0.supRaw, no: r0.no.slice(0, 40), date: rs.map(r => r.date).find(Boolean) || "",
          rows: rs.map(r => ({ spec: r.spec.slice(0, 300), qty: r.qty, unit: r.unit.slice(0, 10), price: r.price, amount: r.amount })),
          dest: "", saved: false, err: "", table: true,
          doubt: [`表の ${rs.map(r => r.at).join("・")} 行目`],
        };
        if (rs.some(r => REPAIR.test(r.spec))) gr.doubt.push("修理・工賃の行があります。材料費に入れないなら、その行を消してください（×）");
        gr.dest = defaultDest(gr);
        return gr;
      });
      cards.push({ name, table: true, status: "done", groups });
      render();
    }

    /** 手で入れる納品書（12/12 ④）：アプリで注文していない納品書（電話で頼んだ分・お店で買った分など）を、材料屋・注番・品物と金額で入れる。
     *  入れ方は取りこみと同じ（同じ注番・同じ材料屋の注文があれば「その注文の納品書ですか？」・なければ新しい注文として入れる・まとめて取り消す） */
    function addHand() {
      const gr = { chuban: "", supId: "", supRaw: "", no: "", date: ymd(0), rows: [blankRow(), blankRow()], dest: "", saved: false, err: "", hand: true, chEdited: true, doubt: [] };
      cards.push({ name: "手で入れた納品書", hand: true, status: "done", groups: [gr] });
      render();
      const box = g(`.imp-g[data-c="${cards.length - 1}"]`);
      if (box) { box.scrollIntoView({ block: "start" }); const f = box.querySelector('[data-f="supId"]'); if (f) f.focus({ preventScroll: true }); }
    }
    async function readCard(c, force = false) {
      c.started = true;
      c.status = "reading";
      render();
      try {
        if (!c.parts) {
          const cv = await c.scan.page(c.k);
          c.thumb = thumbOf(cv);
          c.parts = scanParts(cv);
          c.full = await new Promise(res => cv.toBlob(res, "image/jpeg", 0.85));   // 入れるときに Storage に保存する
          c.text = c.scan.text ? await c.scan.text(c.k).catch(() => "") : "";   // PDF の中の字（摘要の注番さがし。11/5）
        }
        render();
        const r = (await call("zairyoAi", { timeout: 300000 })({ task: "slip", images: c.parts, force })).data;
        const s = r.slip;
        if (!s.isSlip) { c.status = "notslip"; c.kind = s.kind || "納品書ではない書類"; }
        else {
          c.status = "done";
          c.groups = toGroups(s, supList, { text: c.text, known: jobs ? new Set(jobs.all.keys()) : null });
          if (!c.groups.length) { c.status = "err"; c.err = "品物の行が読めませんでした"; }
          else joinPages(c);   // 2枚つづきのつづきの紙なら、前の紙につなげる（11/4）
          // 入れる先は、自分でえらんでいない紙は全部決めなおす（あとから読んだ金額のある紙と、前に読んだ金額のない紙が同じ品物のときのため。②）
          cards.forEach(x => x.groups.forEach(gr => { if (!gr.saved && !gr.picked) gr.dest = defaultDest(gr); }));
        }
      } catch (ex) {
        c.status = "err";
        c.err = errorText(ex);
      }
      render();
    }

    /* ---------- 入れる先（注番＋材料屋の注文） ---------- */
    const candidates = gr => (getOrders() || []).filter(o => o.status !== "cancelled" && o.chuban === gr.chuban)
      .sort((a, b) => (a.supplier === gr.supId ? 0 : 1) - (b.supplier === gr.supId ? 0 : 1) || (b.orderedAt || 0) - (a.orderedAt || 0));
    /** 同じ紙か（②）。材料屋と注番が同じで、番号が同じか、番号がどちらかになければ日付が同じで合計金額か品名と数が同じ。
     *  rows・amt・date・no は、くらべる相手（前に入れた納品書、またはこの取りこみの紙） */
    const samePaper = (gr, x) => sameNo(gr.no, x.no) || ((!gr.no || !x.no) && sameDay(gr.date, x.date) && (x.amt === sumOf(gr) || sameItems(gr.rows, x.rows)));
    /** もう入っている納品書か → { o, s, amt, priced? }（前に入れた納品書）／{ c, amt, priced? }（この取りこみの中の紙）／null
     *  priced：金額のない紙が、金額のある納品書と同じ品物（金額は、その納品書のほうで入れる） */
    function dupOf(gr) {
      const np = noPriceOf(gr);
      const same = [];   // 番号が同じ、前に入れた納品書（11/4 OS26315）
      for (const o of getOrders() || []) {
        if (o.status === "cancelled" || o.supplier !== gr.supId || o.chuban !== gr.chuban) continue;   // 番号が同じでも、注番がちがえば別の納品書
        for (const [sid, s] of slipsOf(o)) {
          const x = { no: s.no, date: s.date, amt: s.amount, rows: Object.values(s.rows || {}) };
          if (np) { if (sameItems(gr.rows, x.rows) && sameDay(gr.date, x.date)) return { o, s, sid, amt: s.amount, priced: true }; continue; }
          // 番号が同じでも、中身がちがえば同じ紙ではない（2/2 を読んで「もう入っています」→「移す」で 1/2 が動いた）。
          // 番号が同じ納品書は、あとでまとめてくらべる（2枚つづきは、いくつかに分かれて入っていることもある。「1枚だけの紙」と読めたときはのぞく）
          if (sameNo(gr.no, s.no) && gr.pages !== 1) { same.push({ o, s, sid, rows: x.rows }); continue; }
          if (samePaper(gr, x)) return { o, s, sid, amt: s.amount };
        }
        if (np) for (const [, p] of npSlipsOf(o)) {   // 金額のない紙：前に入れた金額のない紙と同じ紙（11/4）。金額のある紙は止めない
          if (sameNo(gr.no, p.no) || ((!gr.no || !p.no) && sameDay(gr.date, p.date) && sameItems(gr.rows, Object.values(p.rows || {})))) return { o, s: p, amt: null, paper: true };
        }
      }
      // 番号が同じ納品書：この紙の行がぜんぶ（分かれていても）入っていれば同じ紙（multi＝いくつかに分かれて入っている）。
      // ちがえば、つづきの紙として、まだ入っていない行（add）だけを、取りこんだ納品書（行がいちばん多い紙）に足す
      let cont = null;
      if (same.length) {
        const all = same.flatMap(x => x.rows), main = same.slice().sort((a, b) => (b.s.imp ? 1 : 0) - (a.s.imp ? 1 : 0) || b.rows.length - a.rows.length)[0];
        const base = { o: main.o, s: main.s, sid: main.sid, amt: main.s.amount };
        if (gr.rows.every(r => rowIn(r, all))) return { ...base, multi: same.length > 1 ? same : null };
        cont = { ...base, cont: true, add: gr.rows.filter(r => !rowIn(r, all)), before: same.reduce((t, x) => t + (Number(x.s.amount) || 0), 0) };
      }
      const mine = cards.flatMap(c => c.groups.map(x => ({ c, x })));
      const at = mine.findIndex(m => m.x === gr);
      for (const [i, { c, x }] of mine.entries()) {
        if (x === gr || x.supId !== gr.supId || x.chuban !== gr.chuban) continue;
        const xnp = noPriceOf(x);
        if (np && !xnp) {   // 金額のない紙：金額のある紙（前でもあとでも）と同じ品物なら入れない
          if (sameItems(gr.rows, x.rows) && sameDay(gr.date, x.date)) return { c, amt: sumOf(x), priced: true };
          continue;
        }
        if (i > at || (!np && xnp)) continue;   // ここからは前の紙だけ。金額のある紙は、金額のない紙では止めない
        if (samePaper(gr, { no: x.no, date: x.date, amt: sumOf(x), rows: x.rows })) return { c, amt: sumOf(x) };
      }
      return cont;
    }
    /** 2枚つづきの納品書（同じ材料屋・同じ伝票番号・同じ注番で、中身がちがう紙）を、この取りこみで前に読んだ紙につなげて1つにする（11/4 OS26315）。
     *  何枚目かが読めていれば、その順に行を並べる。合計は最後の紙の合計（何枚目か分からなければ、あとで読んだ紙） */
    function joinPages(c) {
      if (c.groups.length !== 1) return;
      const g = c.groups[0];
      if (!g.no || !g.supId || g.pages === 1) return;
      for (const x of cards) {
        if (x === c) continue;
        const y = x.groups.find(t => !t.saved && t.supId === g.supId && t.chuban === g.chuban && sameNo(t.no, g.no) && noPriceOf(t) === noPriceOf(g));
        if (!y || g.rows.every(r => rowIn(r, y.rows))) continue;   // 同じ紙をもう1回読んだときは、つながない（「同じ納品書が前のほうにも」）
        const gFirst = !!(g.page && y.page && g.page < y.page);
        y.rows = gFirst ? [...g.rows, ...y.rows] : [...y.rows, ...g.rows];
        if (!gFirst) y.total = g.total ?? null;   // 最後の紙の合計でたしかめる
        y.cards = [...(y.cards || [x]), c];
        y.pages = Math.max(y.pages || 0, g.pages || 0, y.cards.length);
        y.doubt = [...new Set([...y.doubt, ...g.doubt])];
        if (!y.picked) y.dest = defaultDest(y);
        c.groups = [];
        c.joined = { no: g.no, to: pageName(x), pages: y.pages };
        return;
      }
    }
    /** 入れる先になる注文（注番＋材料屋で、まだ届いていないか届いた注文） */
    const hitsOf = gr => candidates(gr).filter(o => o.supplier === gr.supId && (o.status === "wait" || o.status === "arrived"));
    /** 入れる先の注文。2つ以上あれば、品名とサイズがいちばん合う注文（11/4 YY26079：前は新しい注文で、10X25 の納品書が M6×15 に入った） */
    const hitOf = gr => {
      const hs = hitsOf(gr), byNo = hs.filter(o => gotNoMatch(o, gr.no).length);
      if (byNo.length) return bestOrder(byNo, gr.rows);   // 伝票番号が「届いた」の番号と同じ注文を先に（12/12 ②）
      const ks = kakouSlip(gr) ? hs.filter(isKakou) : [];
      return ks.length ? bestKakou(ks, gr) : bestOrder(hs, gr.rows);
    };
    /** 加工の納品書か（型切・レーザー・加工・図面・一式 などの行がある。12/16 小野建 OS26313：レーザー加工の納品書が、SS400 と数字で材料の注文に入りかけた） */
    const kakouSlip = gr => gr.rows.some(isKakouRow);
    /** 加工の納品書は、同じ注番・同じ材料屋の加工品の注文に入れる：納品書の日付より前にたのんだ注文の中で、品名（図面の番号など）がいちばん合う注文。
     *  同じなら、まだ届いていなくて納品書がない、いちばん古い注文（先にたのんだ分から届く） */
    const dayOf = t => { const d = new Date(Number(t) || 0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const bestKakou = (ks, gr) => { const before = /^\d{4}-\d{2}-\d{2}$/.test(gr.date || "") ? ks.filter(o => !o.orderedAt || dayOf(o.orderedAt) <= gr.date) : []; return kakouPick(before.length ? before : ks, gr.rows); };
    const kakouPick = (ks, rows) => ks.map(o => [matchScore(o, rows), o.status === "wait" && !slipsOf(o).length ? 0 : 1, o.orderedAt || 0, o]).sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2])[0][3];   // 伝票番号が「届いた」の番号と同じ注文を先に（12/12 ②）
    /** 前に入れた納品書と同じ紙（B・C で、えらんでもらう）：取りこんだ納品書なら「入れない／移す」、手で入れた金額なら「入れない／置きかえる」 */
    const storedDup = d => !!(d && d.o && !d.priced && !d.paper && !d.cont);
    /** えらんだこと（gr.act）は、いまの入れる先のときだけ生きている（入れる先が変わったら、えらびなおし） */
    const actOf = gr => (gr.act && gr.act.dest === gr.dest ? gr.act : null);
    const orderOf = id => (getOrders() || []).find(o => o.id === id);
    /** 手で入れた金額がある注文に、金額のある納品書を入れるとき、「入れない・置きかえる・足す」をえらぶまで止める（C） */
    const handWait = gr => { const o = !noPriceOf(gr) && !dupOf(gr) && orderOf(gr.dest); return !!(o && handSlipsOf(o).length); };
    function defaultDest(gr) {
      const d = dupOf(gr);
      if (d) return d.cont ? d.o.id : "skip";   // 2枚つづきのつづきの紙は、前の紙の注文に（11/4）
      if (gr.hand) {   // 手で入れる納品書（④）：同じ注番・同じ材料屋の注文があれば、えらんでもらう（伝票番号が合えばその注文）。なければ新しい注文
        if (!CHUBAN_RE.test(gr.chuban) || !gr.supId) return "";
        const hs = hitsOf(gr), byNo = hs.filter(o => gotNoMatch(o, gr.no).length);
        return byNo.length === 1 ? byNo[0].id : hs.length ? "" : "new";
      }
      const hit = hitOf(gr);
      if (hit) return hit.id;
      return noPriceOf(gr) ? "skip" : "";   // 合う注文がないときは、事務員さんが「新しい注文として入れる」か「入れない」をえらぶ。金額のない紙は「入れない」（①）
    }
    /** 注番が1字ちがいか、となりの2字が入れかわっている（11/4 読みまちがいかもしれない注番） */
    function nearChuban(a, b) {
      if (!a || !b || a === b || a.length !== b.length) return false;
      const d = [...a].flatMap((c, i) => (c === b[i] ? [] : [i]));
      return d.length === 1 || (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]);
    }
    /** 「この注文ではありませんか？」：注番が近い、同じ材料屋の注文（まだ届いていないか届いた。待ち・新しい順に3つまで） */
    const nearOf = gr => (getOrders() || []).filter(o => o.supplier === gr.supId && (o.status === "wait" || o.status === "arrived") && nearChuban(o.chuban, gr.chuban))
      .sort((a, b) => (a.status === "wait" ? 0 : 1) - (b.status === "wait" ? 0 : 1) || (b.orderedAt || 0) - (a.orderedAt || 0)).slice(0, 3);

    /** 材料屋・注番の知らせ（11/4：いまの材料屋・注番で毎回出す。前は読んだときのままで、正しく直しても消えなかった） */
    function keyDoubts(gr) {
      const d = [];
      if (!gr.supId && gr.supRaw) d.push(`材料屋「${gr.supRaw}」が分かりません。えらんでください`);
      else if (!gr.supId && (gr.table || gr.hand)) d.push(gr.hand ? "材料屋をえらんでください" : "材料屋の列がありません。えらんでください");
      if (!CHUBAN_RE.test(gr.chuban)) d.push(gr.hand && !gr.chuban ? "注番を入れてください（例 AB26123）" : gr.chEdited ? "注番を正しく入れてください（例 AB26123）" : "注番が読めませんでした。入れてください");
      else if (codesOk && !prefixOk(gr.chuban)) d.push(`注番の頭文字「${gr.chuban.slice(0, 2)}」が、注番の会社の表にありません`);
      const t = totalDoubt(gr);
      if (t) d.push(t);
      return d;
    }
    /** 紙の合計と、明細の合計がちがう（11/4：2枚つづきは、つないだ明細（前に入れた紙の分もふくむ）と、最後の紙の合計でくらべる） */
    function totalDoubt(gr) {
      if (gr.total == null || noPriceOf(gr)) return "";
      const d = dupOf(gr), on = d && d.cont && gr.dest === d.o.id, before = on ? d.before : 0, sum = before + (on ? addSum(d) : sumOf(gr));
      return Math.abs(gr.total - sum) > 1 ? `明細の合計 ${yen(sum)}円${before ? "（前の紙の分もふくむ）" : ""} と、納品書の合計 ${yen(gr.total)}円 がちがいます` : "";
    }
    /** 注番が変わった（11/4）：合う注文をさがしなおして、知らせと「どの注文に入れますか？」だけかきなおす */
    function setChuban(gr, v) {
      gr.chuban = v;
      gr.chEdited = true;
      gr.picked = false;   // 前の注番でえらんだ入れる先は、えらびなおし
      gr.dest = defaultDest(gr);
      refresh();
    }

    /* ---------- 画面 ---------- */
    const sumOf = gr => gr.rows.reduce((s, r) => s + (r.amount || 0), 0);
    const md = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
    const sumHTML = gr => (noPriceOf(gr) ? "金額のない納品書です（入れると「届いた」にして、明細を残します。金額は入りません）。単価か金額を入れると、その金額で入ります" : `明細の合計 <span class="money" data-sum>${yen(sumOf(gr))}</span> 円（税抜）`);
    const pageName = c => `${c.name}${c.page ? `（${c.page}ページ）` : ""}`;
    /** つづきの紙で、まだ入っていない行の金額（11/4） */
    const addSum = d => d.add.reduce((t, r) => t + (r.amount || 0), 0);
    function dupHTML(gr) {
      const d = dupOf(gr), skip = gr.dest === "skip" ? "「入れない」にしています。入れるときは、どの注文に入れるかをえらびなおしてください。" : "";
      if (!d || storedDup(d) || d.cont) return "";   // ① 金額のない紙で、合う注文がないときの説明は、下の「どの注文に入れますか？」に出す（11/2）。前に入れた納品書と同じ紙も、下の箱で（11/4）
      const where = d.o ? `${esc(d.o.supplierName)}・${esc(d.o.chuban)}${d.s.at ? `・${md(d.s.at)} ${esc(d.s.by || "")}` : ""}` : esc(pageName(d.c));
      if (d.priced) return `<p class="okmsg">${d.o ? `金額のある納品書が、もう入っています（${where}）` : `金額のある納品書（${where}）と同じ品物です`}。金額は納品書のほうで入れます。${skip}</p>`;
      const diff = d.amt != null && d.amt !== sumOf(gr) ? `金額がちがいます（${yen(d.amt)}円 と ${yen(sumOf(gr))}円）。どちらかの読みまちがいかもしれません。` : "";
      return `<p class="okmsg">${d.o ? `この${d.paper ? "金額のない紙" : "納品書"}は、もう入っています（${where}）` : `同じ納品書${gr.no ? `（番号 ${esc(gr.no)}）` : ""}が、この取りこみの前のほうにもあります（${where}）`}。${diff}${skip}</p>`;
    }
    /** 数がなくて、単価だけの行（金額が出ない。11/2） */
    const needQty = r => r.price != null && r.qty == null && r.amount == null;
    /* ---------- 注文の品物と、納品書の行を左右に並べて合わせる（11/19 事務員さん「納品書の書き方が注文の品名とちがう」） ----------
       合わせ方：えらんだ（r.pick）→ 覚えた書き方（材料屋ごと。/zairyo/master/slipAlias/{材料屋}/{書き方}＝{spec: 注文の品名}）→
       加工品で品物が1つ → 品名の言葉・サイズが合う。合わない行は「どの注文の品物？」をえらべる。えらんだ書き方は、入れるときに覚える（次から自動で合う） */
    const aliasSpec = (supId, spec) => (((alias || {})[supId] || {})[memoDbKey(spec)] || {}).spec || "";
    /** 行ごとの合わせ先 [{ lid, via: "pick"|"alias"|"kakou"|"name"|"minus"|"none"|"" }] */
    function pairOf(gr, o) {
      const ls = Object.entries(o.lines || {}), kakou = kakouSlip(gr);
      return gr.rows.map(r => {
        if (r.pick === "none") return { lid: "", via: "none" };
        if (r.pick && (o.lines || {})[r.pick]) return { lid: r.pick, via: "pick" };
        if (Number(r.amount) < 0 && !(Number(r.qty) < 0)) return { lid: "", via: "minus" };   // 出精値引など（品物ではない）
        if (NOT_ITEM.test(String(r.spec || ""))) return { lid: "", via: "fee" };   // 送料・運賃など（品物ではない）
        const a = aliasSpec(gr.supId, r.spec), hit = a && ls.find(([, l]) => specKey(l.spec) === specKey(a));
        if (hit) return { lid: hit[0], via: "alias" };
        if (isKakou(o) && ls.length === 1 && !NOT_ITEM.test(String(r.spec || ""))) return { lid: ls[0][0], via: "kakou" };
        if (!checksOrd(o)) return { lid: "", via: "" };   // めっき（品名をくらべない）
        if (kakou) { const sl = sameSpecLine(o, r); return sl ? { lid: sl, via: "name" } : { lid: "", via: "" }; }   // 加工の納品書（型切・レーザー・一式 などの行がある）は、材料の品物に自動で当てない。品名がそろえて同じならよい（12/16 小野建：SS400 とサイズの数字で、縞板がアングル・チャンネルに当たった）
        let best = "", top = 0;
        for (const [lid, l] of ls) {
          if (!sameThing(l.spec, r.spec)) continue;
          const sc = lineScore(l.spec, r.spec) + (Number(l.qty) === Math.abs(Number(r.qty)) ? 2 : 0);
          if (sc > top) { top = sc; best = lid; }
        }
        return best ? { lid: best, via: "name" } : { lid: "", via: "" };
      });
    }
    const VIA = { pick: "えらんだ", alias: "前に覚えた書き方", kakou: "加工品（品物が1つ）", name: "品名が合う" };
    function pairHTML(gr) {
      const o = (getOrders() || []).find(x => x.id === gr.dest);
      const ls = o ? Object.entries(o.lines || {}) : [];
      if (!o || !ls.length || o.kind === "mekki") return "";
      const prs = pairOf(gr, o), sup = (sups[gr.supId] || {}).name || "この材料屋";
      const now = isKakou(o) ? partOf(o) : null;   // 加工品：もう届いた数（11/19）
      const left = ls.map(([lid, l]) => {
        const rs = prs.map((p, i) => [p, i]).filter(([p]) => p.lid === lid);
        const add = rs.reduce((t, [, i]) => t + (Number(gr.rows[i].qty) || 0), 0);
        const p0 = now && now.per.find(x => x.lid === lid);
        const cnt = p0 ? `<span class="pr-cnt">${p0.want}${esc(l.unit || "")}中 ${p0.got ? `前に ${p0.got}・` : ""}この納品書で ${add} → ${p0.got + add}/${p0.want}${p0.got + add >= p0.want ? "（そろう）" : `（のこり ${p0.want - p0.got - add}）`}</span>` : "";
        return `<div class="pr-it ${rs.length ? "ok" : "ng"}"><b>${esc(l.spec)}</b>×${esc(String(l.qty ?? ""))}${esc(l.unit || "")}
          <span class="pr-st">${rs.length ? `✓ 右の ${rs.map(([, i]) => i + 1).join("・")}行目と合っています` : "？ 合う行がまだありません"}</span>${cnt}</div>`;
      }).join("");
      const right = gr.rows.map((r, i) => {
        const p = prs[i], ok = !!p.lid, hide = p.via === "minus" || p.via === "fee";
        const opts = `<option value="">${ok ? "（自動）" : "どの注文の品物？（えらぶ）"}</option>` + ls.map(([lid, l]) => `<option value="${esc(lid)}"${r.pick === lid ? " selected" : ""}>${esc(l.spec)} ×${esc(String(l.qty ?? ""))}${esc(l.unit || "")}</option>`).join("") +
          `<option value="none"${r.pick === "none" ? " selected" : ""}>注文にない品物（引き取り・ほかの品物）</option>`;
        const st = hide ? (p.via === "fee" ? "送料・運賃など（品物ではない）" : "値引きなど（品物ではない）") : ok ? `✓ ${VIA[p.via] || ""}：${esc((o.lines[p.lid] || {}).spec || "")}` : p.via === "none" ? "注文にない品物（えらんだ）" : "？ 注文にない品物かもしれません";
        return `<div class="pr-it ${hide || p.via === "none" ? "mu" : ok ? "ok" : "ng"}"><b>${esc(r.spec)}</b>${r.qty != null ? esc(String(r.qty)) : ""}${esc(r.unit || "")}${r.amount != null ? `　${yen(r.amount)}円` : ""}
          <span class="pr-st">${st}</span>
          ${hide ? "" : `<select class="inp" data-rpair="${i}" aria-label="${esc(r.spec)} は、どの注文の品物か">${opts}</select>`}
          ${r.pick && r.pick !== "none" ? `<label class="pr-learn"><input type="checkbox" data-rlearn="${i}"${r.learn === false ? "" : " checked"}>この書き方を、${esc(sup)}の書き方として覚える（次から自動で合う）</label>` : ""}</div>`;
      }).join("");
      const ng = prs.filter(p => !p.lid && !["minus", "fee", "none"].includes(p.via)).length;
      return `<details class="pr-box"${ng || isKakou(o) ? " open" : ""}><summary>注文の品物とくらべる${ng ? `（合わない行 ${ng}）` : "（ぜんぶ合っています）"}</summary>
        <p class="hint">左が注文の品物、右が納品書の行です。合う所は青、合わない所はオレンジ。合わない行は「どの注文の品物？」をえらんでください。引き取りの分などなら「注文にない品物」のままで入れてよいです。</p>
        <div class="pr-pair"><div class="pr-col"><h5>注文の品物（アプリの注文）</h5>${left}</div><div class="pr-col"><h5>納品書の行（紙）</h5>${right}</div></div>
        ${now ? '<p class="hint">加工品は、全部そろうまで「材料がまだ届いていない」のまま（カードに「一部届いた」）です。そろったら「届いた」になります。</p>' : ""}</details>`;
    }
    /* ---------- この納品書で届いた品物（12/12 ③ 野村さん・事務員さん「丸棒・平板は来たのにメッシュはまだ」） ----------
       品物2つ以上の「まだ」の注文（加工品・めっきはのぞく）は、納品書にのっている品物だけ「届いた」にする。
       はじめは「注文の品物とくらべる」で合った品物にチェック。届いた数は、合った行の数（単位が注文と同じときだけ。のこりより多くしない）、ほかは、のこり全部。
       チェックで変えられる。のっていない品物は「まだ」のまま。その場で「取り消す」もできる（取りこみの記録に cx。まとめて取り消すと、もどる）。
       もう「届いた」の品物は、チェックを変えられない（合っていれば、この納品書をつける） */
    const unitKey = s => String(s || "").replace(/\s/g, "");
    function pickOf(gr) {
      if (!gr.dest || gr.dest === "new" || gr.dest === "skip") return null;
      const o = orderOf(gr.dest), a = actOf(gr), d = dupOf(gr);
      if (!o || o.status !== "wait" || isKakou(o) || o.kind === "mekki" || (a && a.kind === "move") || (d && d.cont)) return null;
      const st = lineStates(o).filter(x => !x.l.cx);
      if (st.length < 2) return null;
      const prs = pairOf(gr, o), lp = gr.lp || {}, lcx = gr.lcx || {}, noLids = new Set(gotNoMatch(o, gr.no).map(([, g]) => g.line));
      return st.map(x => {
        const rs = gr.rows.filter((r, i) => prs[i] && prs[i].lid === x.lid);
        const byNo = noLids.has(x.lid), att = x.st === "a" || (x.st === "p" && byNo);   // att：もう届いている分に、この紙をつけるだけ（12/12 ②：一部届いたでも、伝票番号が同じなら）
        if (att) return { ...x, att, byNo, rest: 0, match: rs, on: rs.length > 0 || byNo, qty: "", cx: "" };
        const rest = x.st === "p" ? Math.max(0, x.want - x.got) : x.want;
        const same = rs.length && rs.every(r => Number(r.qty) > 0 && unitKey(r.unit) === unitKey(x.l.unit));
        const auto = same ? Math.min(rest, rs.reduce((t, r) => t + Number(r.qty), 0)) : rest;
        const u = lp[x.lid] || {}, on = u.on != null ? u.on : rs.length > 0;
        return { ...x, att: false, byNo, rest, match: rs, on, qty: u.qty != null ? u.qty : fmtQty(auto), cx: !on ? lcx[x.lid] || "" : "" };
      });
    }
    /** 入れたらどうなるか（「2品が届いた・1品はまだ」など） */
    function pickSum(pk) {
      const w = pk.filter(x => !x.att), on = w.filter(x => x.on);
      const cx = w.filter(x => !x.on && x.cx).length, off = w.filter(x => !x.on && !x.cx).length + pk.filter(x => x.att && x.st === "p").length;   // 一部届いた分に紙をつけるだけの品物は、のこりが「まだ」
      const part = on.filter(x => { const q = toPrice(x.qty); return q != null && q < x.rest; }).length;
      if (!on.length) return pk.some(x => x.att && x.on) ? `この納品書の品物は、もう「届いた」になっています${off ? `（のこり${off}品はまだ）` : ""}${cx ? `・${cx}品は取り消し` : ""}` : "";
      if (!off && !cx && !part) return `${pk.some(x => x.st === "a" || x.st === "p") ? "のこりが全部届いた" : "全部届いた"}（${on.length}品）`;
      return `${on.length}品が届いた${part ? `（うち${part}品は一部）` : ""}${off ? `・${off}品はまだ` : ""}${cx ? `・${cx}品は取り消し` : ""}`;
    }
    /** 品物は分けない（12/16）：入れる先をえらんだときだけ（入れる先が変わったら、えらびなおし） */
    const noneOf = gr => !!gr.lpNone && gr.lpNone === gr.dest;
    const NONE_SUM = "入れると：金額と明細だけ入ります（この注文の品物は、どれも「届いた」にしません。届いたら、あとで「届いた」を押せます）";
    const pickSumLine = (pk, gr) => { if (gr && noneOf(gr)) return NONE_SUM; const t = pickSum(pk); return t ? `入れると：${t}` : "この納品書で届いた品物にチェックしてください"; };
    function pickErr(gr) {
      const pk = pickOf(gr);
      if (!pk) return "";
      if (noneOf(gr)) return "";   // 品物は分けない（12/16）
      for (const x of pk) if (!x.att && x.on) { const q = toPrice(x.qty); if (q == null || !(q > 0)) return `「${x.l.spec}」の届いた数を入れてください`; }
      return pk.some(x => x.on) ? "" : "この納品書で届いた品物にチェックするか、上の「品物は分けない」にチェックしてください（のっていない品物は「まだ」のまま）";
    }
    function pickHTML(gr) {
      const pk = pickOf(gr);
      if (!pk) return "";
      const row = x => {
        const u = esc(x.l.unit || ""), nm = `<b>${esc(x.l.spec)}</b>${x.l.note ? " " + esc(x.l.note) : ""}　×${esc(fmtQty(x.want))}${u}`;
        const from = x.match.length ? `<span class="lp-from">納品書の「${esc(x.match.map(r => r.spec).join("」「"))}」${x.match.some(r => r.qty != null) ? `（${x.match.map(r => esc(fmtQty(r.qty ?? "")) + esc(r.unit || "")).join("・")}）` : ""}</span>` : "";
        if (x.att) return `<div class="lp-row a"><label class="lp-ck"><input type="checkbox" disabled${x.on ? " checked" : ""}><span>${nm}</span></label>
          <span class="lp-sub">${(w => (x.st === "p" ? `一部届いた（${esc(fmtQty(x.got))}${u}${w ? "・" + w : ""}）` : `もう「届いた」${w ? `（${w}）` : ""}`))(x.paper ? esc(x.paper) : dayMD(x.day))}${x.on ? ` → この納品書の分${x.st === "p" ? `（のこり ${esc(fmtQty(x.want - x.got))}${u} はまだ）` : ""}` : ""}</span></div>`;
        const sub = x.on
          ? `<span class="lp-sub">届いた数<input class="inp num sm" data-lpq="${esc(x.lid)}" inputmode="decimal" value="${esc(x.qty)}" aria-label="${esc(x.l.spec)} の届いた数">${u}${x.st === "p" ? `（前に ${esc(fmtQty(x.got))}${u} 届いている）` : ""}${from}</span>`
          : x.cx ? `<span class="lp-sub cx">${x.st === "p" ? "のこりを取り消す" : "取り消す"}：<select class="inp sm" data-lpcxw="${esc(x.lid)}" aria-label="取り消すわけ">${Object.entries(CX_WHY).map(([k, v]) => `<option value="${k}"${x.cx === k ? " selected" : ""}>${esc(v)}</option>`).join("")}</select><button type="button" class="linkbtn muted" data-lpcxno="${esc(x.lid)}">やめる</button></span>`
          : `<span class="lp-sub w">納品書にのっていません → まだのまま（届いていればチェック）<button type="button" class="linkbtn" data-lpcx="${esc(x.lid)}">${x.st === "p" ? "のこりを取り消す" : "取り消す"}</button></span>`;
        return `<div class="lp-row${x.on ? "" : " off"}${x.cx ? " cxp" : ""}"><label class="lp-ck"><input type="checkbox" data-lpon="${esc(x.lid)}"${x.on ? " checked" : ""} aria-label="${esc(x.l.spec)} はこの納品書で届いた"><span>${nm}</span></label>${sub}</div>`;
      };
      return `<div class="lp-box">
          <h5>この納品書で届いた品物</h5>
          <p class="hint">「注文の品物とくらべる」で合った品物にチェックしています。チェックした品物が「届いた」になります（数が足りなければ一部届いた）。のっていない品物は「まだ」のままです。</p>
          <label class="lp-ck lp-none"><input type="checkbox" data-lpnone${noneOf(gr) ? " checked" : ""}><span><b>品物は分けない</b>（一式の納品書・加工の納品書など。金額と明細だけ入れて、この注文の品物は、どれも「届いた」にしない）</span></label>
          ${noneOf(gr) ? "" : pk.map(row).join("")}
          <p class="lp-sum" data-lpsum>${esc(pickSumLine(pk, gr))}</p>
        </div>`;
    }
    /** 伝票番号が、先に「届いた」で入れた送り状・手配連絡表の番号と同じ（12/12 ②）：入れる先がその注文なら「合いました」。ほかの注文なら「この注文に入れる」 */
    const dayMD = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : "");
    function noHitHTML(gr) {
      if (!gr.no || !gr.supId) return "";
      const cur = gr.dest && gr.dest !== "new" && gr.dest !== "skip" ? orderOf(gr.dest) : null;
      const via = o => { const [, g] = gotNoMatch(o, gr.no)[0]; return `${dayMD(g.date) ? dayMD(g.date) + " に" : ""}「届いた」で入れた分（${PAPER_KIND[g.paper] || "伝票"} No.${g.no}${g.by ? "・" + g.by : ""}）`; };
      if (cur && gotNoMatch(cur, gr.no).length) return `<p class="ok-line">✔ 伝票番号 ${esc(gr.no)} が合いました：${esc(via(cur))}</p>`;
      const o = (getOrders() || []).filter(x => x !== cur && x.supplier === gr.supId && (x.status === "wait" || x.status === "arrived") && gotNoMatch(x, gr.no).length)
        .sort((a, b) => (a.status === "wait" ? 0 : 1) - (b.status === "wait" ? 0 : 1) || (b.orderedAt || 0) - (a.orderedAt || 0))[0];
      if (!o) return "";
      const same = o.chuban === gr.chuban;
      return `<div class="notbox">伝票番号 ${esc(gr.no)} が合う注文があります
          <span>${esc(o.supplierName)}・${esc(o.chuban)}［${esc(linesShort(o, 24))}］：${esc(via(o))}${same ? "" : `。注番がちがいます（納品書は ${esc(gr.chuban || "なし")}）。押すと、注番も直します`}</span>
          <button type="button" class="btn" ${same ? "data-best" : "data-near"}="${esc(o.id)}">この注文に入れる</button></div>`;
    }
    /** 同じ注番・同じ材料屋の注文が2つ以上（A。11/4）：品名がいちばん合う注文をえらんだと知らせる。合わない方をえらんでいたら「注文の品物とちがうようです」 */
    function whichHTML(gr, hs) {
      const cur = hs.find(o => o.id === gr.dest);
      if (hs.length < 2 || !cur || gotNoMatch(cur, gr.no).length) return "";   // 伝票番号で合ったときは「合いました」だけ
      if (kakouSlip(gr) && isKakou(cur)) {   // 加工の納品書（12/16）：加工品の注文の中からえらんだことを知らせる（材料の注文のほうが「合う」とは出さない）
        const n = hs.filter(isKakou).length;
        return `<p class="hint${n > 1 ? " warn" : ""}">加工の納品書なので、同じ注番・同じ材料屋の加工品の注文${n > 1 ? `（${n}つ）から、納品書の日付までにたのんだ、品名がいちばん合う注文（同じなら、まだ届いていない、いちばん古い注文）` : ""}をえらびました。${n > 1 ? "どの注文か、たしかめてください。ほかの加工品の注文の分ものっていれば、下の「ほかにもあります」でチェックできます。" : ""}</p>`;
      }
      const sc = o => matchScore(o, gr.rows), best = bestOrder(hs, gr.rows), top = sc(best);
      if (hs.filter(o => sc(o) === top).length > 1) return `<p class="hint warn">同じ注番・同じ材料屋の注文が ${hs.length}つ あります。品名では見分けられないので、どの注文か、たしかめてください。</p>`;
      if (cur === best) return `<p class="hint">同じ注番・同じ材料屋の注文が ${hs.length}つ あります。品名とサイズがいちばん合う注文（${esc(linesShort(best))}）をえらびました。</p>`;
      return `<div class="notbox">注文の品物とちがうようです
          <span>えらんだ注文（${esc(linesShort(cur))}）より、${esc(linesShort(best))} の注文のほうが品名が合います。</span>
          <button type="button" class="btn" data-best="${esc(best.id)}">${esc(linesShort(best, 24))} の注文に入れる</button></div>`;
    }
    /** 2枚つづきのつづきの紙（11/4 OS26315）：前に入れた紙（同じ伝票番号）に、自動で足す。「もう入っています」で止めない */
    function contHTML(gr, d) {
      const on = gr.dest === d.o.id, before = d.before, more = d.add.length < gr.rows.length, sum = before + addSum(d);
      const ok = gr.total != null && Math.abs(gr.total - sum) <= 1;
      return `<div class="dest-q">
          <h4>${Math.max(Number(gr.pages) || 0, Number(d.s.pages) || 0) >= 2 ? Math.max(Number(gr.pages) || 0, Number(d.s.pages) || 0) + "枚" : "何枚か"}つづきの納品書（No.${esc(d.s.no || gr.no)}）の、つづきの紙です</h4>
          <p>${esc(d.o.supplierName)}・${esc(d.o.chuban)}［${esc(linesShort(d.o, 24))}］の注文に入っている前の紙に、${on ? "この紙の行を足します" : "足しません（「入れない」にしています）"}。</p>
          <p class="hint">前の紙 ${yen(before)}円 ＋ この紙${more ? `のうち、まだ入っていない ${d.add.length}行` : ""} ${yen(addSum(d))}円 ＝ ${yen(sum)}円${ok ? `（最後の紙の合計 ${yen(gr.total)}円 と同じです）` : ""}</p>
          ${on ? '<button type="button" class="linkbtn muted" data-hact="skip">足さない（入れない）</button>' : `<button type="button" class="linkbtn" data-best="${esc(d.o.id)}">前の紙に足す</button>`}
        </div>`;
    }
    /** もう取りこんで入っている納品書と同じ紙（B。11/4 YY26079）：「入れない」か、ちがう注文に入っていたなら「移す」（前の注文からは消す）。
     *  「両方に入れる」は、2回入るもとなので出さない（持ち主） */
    function moveHTML(gr, d) {
      const hs = hitsOf(gr), others = d.multi ? [] : hs.filter(o => o.id !== d.o.id).sort((a, b) => matchScore(b, gr.rows) - matchScore(a, gr.rows));
      const a = actOf(gr), here = linesShort(d.o, 24), best = bestOrder(hs, gr.rows);
      const part = !!d.multi || Object.keys(d.s.rows || {}).length > gr.rows.length;   // 2枚つづきの納品書の、1枚分・いくつかに分かれて入っている（11/4）
      const diff = !part && d.amt != null && d.amt !== sumOf(gr) ? `金額がちがいます（${yen(d.amt)}円 と ${yen(sumOf(gr))}円）。どちらかの読みまちがいかもしれません。` : "";
      return `<div class="dest-q">
          <h4>この納品書は、もう入っています</h4>
          <p>${esc(d.o.supplierName)}・${esc(d.o.chuban)}［${esc(here)}］の注文に入っています（${d.s.at ? md(d.s.at) + " " : ""}${esc(d.s.by || "")}）。${d.multi ? `この紙の行は、番号 ${esc(gr.no)} の納品書（${d.multi.length}つに分かれて入っています）の中に、ぜんぶ入っています。` : part ? `この紙の行は、何枚かつづきの納品書（${yen(d.amt)}円）の中に、ぜんぶ入っています。` : ""}${diff}${best && best.id === d.o.id && others.length ? "品名は、この注文がいちばん合っています。" : ""}</p>
          ${others.length ? "<p class=\"hint\">ちがう注文に入っていたときは「移す」を押してください。前の注文からは消して、えらんだ注文に入れます（2回は入りません）。</p>" : ""}
          <div class="choice"><button type="button" class="btn" data-hact="skip" aria-pressed="${!a}">入れない</button>
            ${others.map(o => `<button type="button" class="btn" data-move="${esc(o.id)}" aria-pressed="${!!a && a.dest === o.id}">［${esc(linesShort(o, 24))}］の注文に移す（［${esc(here)}］からは消す）</button>`).join("")}</div>
        </div>`;
    }
    /** 手で入れた納品書の金額がある注文（C。11/4）。same：前に手で入れた金額と同じ紙（番号・日付・合計など）→「入れない／置きかえる」。
     *  ほかは「入れない／置きかえる／べつの納品書として足す」をえらぶまで止める。合計が同じなら「同じ紙かもしれません」 */
    function handHTML(gr, o, hand, same) {
      const a = actOf(gr), sids = hand.map(([sid]) => sid).join(",");
      const list = hand.map(([, s]) => `${yen(s.amount)}円${s.date ? "・" + Number(s.date.slice(5, 7)) + "/" + Number(s.date.slice(8)) : ""}${s.src === "sup" ? "（材料屋のアプリ）" : s.by ? `（${esc(s.by)}）` : ""}`).join("・");
      const eq = !same && hand.some(([, s]) => s.amount === sumOf(gr));
      const btn = (v, label) => `<button type="button" class="btn" data-hact="${v}" data-hto="${esc(o.id)}" data-hsids="${esc(sids)}" aria-pressed="${v === "skip" ? gr.dest === "skip" : !!a && a.kind === v}">${label}</button>`;
      return `<div class="dest-q">
          <h4>${same ? "手で入れた納品書の金額と、同じ紙のようです" : "この注文には、手で入れた納品書の金額があります"}</h4>
          <p>${esc(o.supplierName)}・${esc(o.chuban)}［${esc(linesShort(o, 24))}］：${list}</p>
          <p class="hint">${same ? "同じ紙なら「置きかえる」で、手で入れた金額を消して、この納品書（明細つき）を入れます。" : `${eq ? `<b>合計が同じ（${yen(sumOf(gr))}円）なので、同じ紙かもしれません。</b>` : ""}同じ紙なら「置きかえる」、べつの日に届いたべつの納品書なら「べつの納品書として足す」。`}</p>
          <div class="choice${same ? "" : " c3"}">${btn("skip", "入れない")}${btn("replace", "置きかえる（手で入れた金額を消して、この納品書を入れる）")}${same ? "" : btn("add", "べつの納品書として足す")}</div>
        </div>`;
    }
    /** 同じ注番・同じ材料屋のほかの注文で、この納品書にまとめられるもの（11/25 事務員さん：1枚の納品書に注文2つ分がのっていた）。
     *  入れる先の注文のほか、まだ納品書がない・まとめていない「待ち」「届いた」の注文。金額のない紙・2枚つづきのつづきのときは出さない */
    function withCands(gr) {
      const o = gr.dest && gr.dest !== "new" && gr.dest !== "skip" ? orderOf(gr.dest) : null;
      if (!o || noPriceOf(gr)) return [];
      const d = dupOf(gr);
      if (d && (d.cont || storedDup(d))) return [];
      return (getOrders() || []).filter(x => x.id !== o.id && x.supplier === o.supplier && x.chuban === o.chuban
        && (x.status === "wait" || x.status === "arrived") && !slipsOf(x).length && !x.withSlip)
        .sort((a, b) => (a.orderedAt || 0) - (b.orderedAt || 0));
    }
    /** 「ほかの注文もまとめる」：同じ注番・同じ材料屋の注文が2つ以上あるときだけ。1つずつチェック（はじめはチェックなし）・注文の日付と品物も */
    function withHTML(gr) {
      const list = withCands(gr);
      if (!list.length) return "";
      const on = gr.with || new Set();
      return `<div class="with-box">
          <p class="with-h">同じ注番（${esc(gr.chuban)}）・同じ材料屋の注文が、ほかにもあります</p>
          <p class="hint">この納品書に、その注文の品物ものっていれば、チェックしてください。チェックした注文も「届いた」にして、金額は0円（この納品書にまとめて入っている）にします。まだ届いていない注文は、チェックしないでください。</p>
          ${list.map(x => `<label class="with-row"><input type="checkbox" data-with="${esc(x.id)}"${on.has(x.id) ? " checked" : ""}>
            <span><b>${esc(md(x.orderedAt))} 注文</b>・${esc(ST[x.status].chip)}・${esc(linesShort(x, 60))}</span></label>`).join("")}
        </div>`;
    }
    /** どの注文に入れますか（11/2 事務員さん。前は「入れる先」で、「入れない」のときに何をすればよいか分からなかった）。
     *  この注番・材料屋の注文がアプリにないときは、その場に説明（引き取りなど→新しい注文／送り状・控え→入れない）。
     *  同じ注番の注文が1つもなければ2つのボタン、ほかの材料屋の注文があれば、えらぶ所。
     *  11/4：いちばん上に「上の注番・材料屋を直すと、合う注文が出ます」。注番が1字ちがいの注文があれば「この注文ではありませんか？」 */
    function destHTML(gr) {
      if (gr.hand && (!CHUBAN_RE.test(gr.chuban) || !gr.supId)) return '<p class="hint">材料屋と注番を入れると、同じ注番・同じ材料屋の注文がアプリにあるか、さがします。</p>';
      const cand = candidates(gr), hs = hitsOf(gr), d = dupOf(gr);
      if (storedDup(d)) return d.multi || d.s.imp ? moveHTML(gr, d) : handHTML(gr, d.o, [[d.sid, d.s]], true);
      if (d && d.cont) return contHTML(gr, d);
      const about = o => `${esc(zenkana(o.kenmei || ""))}（${ST[o.status].chip}・${md(o.orderedAt)} 注文）${hs.length > 1 && hs.includes(o) ? `［${esc(linesShort(o, 24))}］` : ""}`;
      // この納品書の材料屋の注文と、ほかの材料屋の注文を、べつのかたまりに（11/25 菅機械の納品書が小野建の注文に入った）
      const opt = o => `<option value="${esc(o.id)}"${gr.dest === o.id ? " selected" : ""}>${esc(o.supplierName)}・${esc(o.chuban)} ${about(o)}</option>`;
      const mine = cand.filter(o => !gr.supId || o.supplier === gr.supId), others = cand.filter(o => gr.supId && o.supplier !== gr.supId);
      const supNm = (sups[gr.supId] || {}).name || "";
      const opts = `<option value=""${gr.dest ? "" : " selected"}>えらんでください</option>` +
        (mine.length ? (others.length ? `<optgroup label="${esc(supNm)}の注文">${mine.map(opt).join("")}</optgroup>` : mine.map(opt).join("")) : "") +
        (others.length ? `<optgroup label="ほかの材料屋の注文（材料屋がちがいます）">${others.map(opt).join("")}</optgroup>` : "") +
        `<option value="new"${gr.dest === "new" ? " selected" : ""}>新しい注文として入れる（アプリで注文していない分）</option><option value="skip"${gr.dest === "skip" ? " selected" : ""}>入れない（送り状・控えなど）</option>`;
      // 日報にない注番なら、そう知らせる（11/4 ①。件名・担当が日報から入らない。日報にあるときは、いまの1行のまま）
      const noJob = gr.dest === "new" && CHUBAN_RE.test(gr.chuban) && jobs && !jobs.all.has(gr.chuban);
      const newHint = gr.dest !== "new" || !gr.chuban ? ""
        : noJob ? `<p class="hint warn">日報に、この注番（${esc(gr.chuban)}）がありません。件名は「（納品書から入れた注文）」、担当は空で作ります（あとで注文の画面の「注文を直す」で入れられます）。</p>`
        : `<p class="hint">注番 ${esc(gr.chuban)} で、新しい注文を作ってから入れます（工事件名は日報から）。</p>`;
      const none = !d && CHUBAN_RE.test(gr.chuban) && gr.supId && !cand.some(o => o.supplier === gr.supId);
      if (!none) {
        const a = actOf(gr), ho = handWait(gr) ? orderOf(gr.dest) : a && a.kind === "skip" ? orderOf(a.to) : null;   // 「入れない」を押したあとも、箱は出しておく
        // 手で入れる納品書（④）：同じ注番・同じ材料屋の注文があれば、先に聞く（2回入らないように）
        const askHand = gr.hand && !gr.picked && !gr.dest && hs.length ? `<div class="notbox">同じ注番・同じ材料屋の注文が、アプリにあります
            <span>その注文の納品書なら、その注文に入れてください（2回入らないように）。アプリで注文していない分なら「べつの納品書」。</span>
            ${hs.slice(0, 3).map(o => `<button type="button" class="btn" data-best="${esc(o.id)}">［${esc(linesShort(o, 24))}］（${md(o.orderedAt)} 注文・${ST[o.status].chip}）の納品書として入れる</button>`).join("")}
            <button type="button" class="btn" data-dest="new">べつの納品書（新しい注文として入れる）</button></div>` : "";
        return `${askHand}<label class="mini">どの注文に入れますか？<select class="inp" data-f="dest">${opts}</select></label>${noHitHTML(gr)}${supWarnHTML(gr)}${newHint}${withHTML(gr)}${whichHTML(gr, hs)}${pairHTML(gr)}${pickHTML(gr)}${ho ? handHTML(gr, ho, handSlipsOf(ho), false) : ""}`;
      }
      const btn = (v, label) => `<button type="button" class="btn" data-dest="${v}" aria-pressed="${gr.dest === v}">${label}</button>`;
      const near = nearOf(gr);
      const dif = ch => [...ch].map((c, i) => (c === gr.chuban[i] ? esc(c) : `<span class="dif">${esc(c)}</span>`)).join("");   // ちがう字に線
      const nearHTML = near.length ? `<div class="dest-near">
          <p class="dest-near-h">この注文ではありませんか？</p>
          ${near.map(o => `<div class="near-row"><span>${esc(o.supplierName)}・<b>${dif(o.chuban)}</b> ${about(o)}</span><button type="button" class="btn" data-near="${esc(o.id)}">この注文に入れる</button></div>`).join("")}
          <p class="hint">押すと、上の注番をその注文の注番に直して、その注文に入れます。</p>
        </div>` : "";
      if (gr.hand) return `<div class="dest-q">
          <h4>新しい注文として入れます</h4>
          <p>この注番（${esc(gr.chuban)}）・${esc((sups[gr.supId] || {}).name || "")} の注文は、アプリにありません。入れると「納品書から入れた注文」を作って「届いた」にします。</p>
          ${noHitHTML(gr)}${nearHTML}
        </div>${newHint}`;   // 手で入れる納品書（④）：読みまちがいの話・「入れない」は出さない
      return `<div class="dest-q">
          <h4>どの注文に入れますか？</h4>
          <p class="dest-tip">注番や材料屋の読みまちがいかもしれないときは、上の注番・材料屋を直すと、合う注文が出ます。</p>
          <p>${gr.handPriced && !noPriceOf(gr) ? "<b>金額を入れたので、金額のある納品書として入れます。</b>" : ""}この注番（${esc(gr.chuban)}）・${esc((sups[gr.supId] || {}).name || "")} の注文は、アプリにありません。</p>
          ${noHitHTML(gr)}${nearHTML}
          <ul><li>職員が引き取りに行った分など、<b>アプリで注文していない分</b> →「新しい注文として入れる」</li>
            <li><b>送り状・控え</b>（納品書がべつにある）→「入れない」${gr.dest === "skip" ? "のまま" : ""}</li></ul>
          ${cand.length ? `<select class="inp" data-f="dest" aria-label="どの注文に入れますか">${opts}</select>${supWarnHTML(gr)}`
            : `<div class="choice">${btn("new", "新しい注文として入れる")}${btn("skip", "入れない（送り状・控え）")}</div>`}
        </div>${newHint}`;
    }
    /** 入れる先が、この納品書とちがう材料屋の注文なら、その注文（11/25：菅機械の納品書が小野建の注文に入った） */
    const supMismatch = gr => { const o = gr.dest && gr.dest !== "new" && gr.dest !== "skip" ? orderOf(gr.dest) : null; return o && gr.supId && o.supplier !== gr.supId ? o : null; };
    /** ちがう材料屋の注文をえらんだときの知らせ（オレンジ）と「それでも、この注文に入れる」 */
    function supWarnHTML(gr) {
      const o = supMismatch(gr);
      if (!o) return "";
      const nm = (sups[gr.supId] || {}).name || "（えらんだ材料屋）";
      return `<div class="sup-warn">
          <p><b>材料屋がちがいます。</b>この納品書は「${esc(nm)}」の納品書ですが、えらんだのは「${esc(o.supplierName)}」の注文です。</p>
          <p>ちがう材料屋の注文に入れると、材料費や単価の記録が「${esc(o.supplierName)}」の分になります。${esc(nm)}の注文がアプリにないときは、「新しい注文として入れる」をえらんでください。</p>
          <label class="sup-ok"><input type="checkbox" data-supok${gr.supOk ? " checked" : ""}> それでも、この注文に入れる</label>
        </div>`;
    }
    function groupHTML(gr, ci, gi) {
      if (gr.saved) return `<div class="imp-g done"><p class="okmsg">${gr.savedLabel || "入れました"}：${esc(gr.savedText || "")}</p></div>`;
      return `
        <div class="imp-g" data-c="${ci}" data-g="${gi}">
          <div class="imp-top" data-topbox>${topHTML(gr)}</div>
          <div class="imp-f">
            <label class="mini">材料屋<select class="inp" data-f="supId"><option value="">えらんでください</option>${supList.map(([id, s]) => `<option value="${esc(id)}"${gr.supId === id ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
            <label class="mini">注番<input class="inp" data-f="chuban" value="${esc(gr.chuban)}" maxlength="12" autocapitalize="characters"></label>
            <label class="mini">納品書番号<input class="inp" data-f="no" value="${esc(gr.no)}" maxlength="40"></label>
            <label class="mini">日付<input class="inp" type="date" data-f="date" value="${esc(gr.date)}"></label>
          </div>
          <div class="imp-rows">
            ${gr.rows.map((r, ri) => `<div class="imp-row" data-r="${ri}">
              <div class="imp-rhead"><span>品名</span><button type="button" class="linkbtn muted" data-rdel="${ri}">この行を消す ×</button></div>
              <textarea class="inp imp-spec" data-rf="spec" rows="${Math.min(4, Math.max(1, Math.ceil([...r.spec].length / 28)))}" aria-label="品名"${gr.hand ? ' placeholder="品名（例 SUS 六角ボルト M12×40）"' : ""}>${esc(r.spec)}</textarea>
              <div class="imp-nums">
                <label class="mini n-qty">数<input class="inp num" data-rf="qty" inputmode="decimal" value="${r.qty ?? ""}"></label>
                <label class="mini n-unit">単位<input class="inp" data-rf="unit" value="${esc(r.unit)}"></label>
                <label class="mini n-price">単価<input class="inp num" data-rf="price" inputmode="decimal" value="${comma(r.price)}"></label>
                <label class="mini n-amount">金額<input class="inp num" data-rf="amount" inputmode="numeric" value="${comma(r.amount)}"></label>
              </div>
              <p class="hint warn" data-rhint${needQty(r) ? "" : " hidden"}>数を入れると、金額が出ます（金額を直接入れてもよい）</p>
            </div>`).join("")}
          </div>
          ${gr.hand ? '<button type="button" class="linkbtn imp-radd" data-radd>＋ 行を足す</button>' : ""}
          ${isReturnSlip({ rows: gr.rows }) ? '<p class="hint"><span class="tag ret-tag">返品・交換</span>数がマイナスの行（返品）があります。材料費には、マイナスの分も入れます（単価の記録にはしません）。</p>' : ""}
          <p class="imp-sum">${sumHTML(gr)}</p>
          <div class="imp-dest" data-destbox>${destHTML(gr)}</div>
          ${gr.err ? `<p class="err">${esc(gr.err)}</p>` : ""}
        </div>`;
    }
    function cardHTML(c, ci) {
      const title = `${esc(c.name)}${c.page ? `（${c.page}ページ）` : ""}`;
      if (c.hand) return `
        <section class="imp-card hand">
          <div class="imp-body"><div class="imp-hand-h"><b>手で入れる納品書</b>${c.groups.some(x => x.saved) ? "" : `<button type="button" class="linkbtn muted" data-hdel="${ci}">この納品書をやめる ×</button>`}</div>
            ${c.groups.some(x => x.saved) ? "" : '<p class="hint">納品書を見ながら、材料屋・注番・品物と金額を入れてください。品物ごとに書かなくても、1行目に合計の金額だけでも入れられます（品名は「納品書のとおり」になります）。</p>'}
            ${c.groups.map((gr, gi) => groupHTML(gr, ci, gi)).join("")}</div>
        </section>`;
      if (c.table) {
        return `
        <section class="imp-card table">
          <div class="imp-body"><span class="muted">材料集計表：${title}（${c.groups.length}件）</span>${c.groups.map((gr, gi) => groupHTML(gr, ci, gi)).join("")}</div>
        </section>`;
      }
      let body;
      if (c.status === "wait") body = `<p class="muted">まだ読んでいません。</p><button type="button" class="btn" data-read="${ci}">このページを読む</button>`;
      else if (c.status === "reading") body = '<p class="muted">AI が読んでいます…</p>';
      else if (c.status === "err") body = `<p class="warn">${esc(c.err)}</p><button type="button" class="btn" data-read="${ci}">もう一度読む</button>`;
      else if (c.status === "notslip") body = `<p class="warn">材料の納品書ではないようです（${esc(c.kind)}）。入れません。</p><button type="button" class="linkbtn" data-force="${ci}">納品書として読む</button>`;
      else if (c.joined) body = `<p class="okmsg">${c.joined.pages >= 2 ? c.joined.pages + "枚" : "何枚か"}つづきの納品書（No.${esc(c.joined.no)}）のつづきの紙です。前の紙（${esc(c.joined.to)}）といっしょにしました。</p>`;   // 11/4
      else body = c.groups.map((gr, gi) => groupHTML(gr, ci, gi)).join("");
      return `
        <section class="imp-card">
          <div class="imp-img">${c.thumb ? `<button type="button" class="imp-zoom" data-zoom="${ci}" aria-label="スキャンを大きく見る"><img src="${c.thumb}" alt=""></button>` : '<div class="imp-noimg"></div>'}
            <span class="muted">${title}</span></div>
          <div class="imp-body">${body}</div>
        </section>`;
    }
    const ready = () => cards.flatMap(c => c.groups.filter(gr => !gr.saved && gr.dest && gr.dest !== "skip" && !(handWait(gr) && !actOf(gr))));   // C：えらぶまで入れない
    function render() {
      g("#impList").innerHTML = cards.map(cardHTML).join("");
      drawFoot();
    }
    /** 1枚の上の知らせ（同じ納品書・たしかめてほしい所） */
    function topHTML(gr) {
      const d = [...gr.doubt, ...keyDoubts(gr)];
      return dupHTML(gr) + (d.length ? `<ul class="imp-doubt">${d.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
    }
    /** 中が変わったときだけ入れかえる（同じなら、そのまま。押そうとしているボタンを入れかえない） */
    const put = (el, html) => { if (el && el._html !== html) { el.innerHTML = html; el._html = html; } };
    /** 知らせと「どの注文に入れますか？」と下のボタンだけ、かきなおす（11/4）。
     *  全部かきなおすと、打っている欄や、押そうとしたボタンが入れかわって、1回目のボタンが効かなかった */
    function refresh() {
      cards.forEach((c, ci) => c.groups.forEach((gr, gi) => {
        const box = g(`.imp-g[data-c="${ci}"][data-g="${gi}"]`);
        if (!box) return;
        put(box.querySelector("[data-topbox]"), topHTML(gr));
        put(box.querySelector("[data-destbox]"), destHTML(gr));
      }));
      drawFoot();
    }
    /** いちばん下の「○件を入れる」 */
    function drawFoot() {
      const n = ready().length, reading = cards.some(c => c.status === "reading");
      g("#impFoot").hidden = !cards.some(c => c.groups.length);
      const go = g("#impGo");
      go.disabled = !n || reading;
      go.textContent = reading ? "読んでいます…" : n ? `${n}件を入れる` : "どの注文に入れるか、えらんでください";
    }
    const groupAt = el => { const d = el.closest("[data-g]"); return d ? cards[Number(d.dataset.c)].groups[Number(d.dataset.g)] : null; };

    /* ---------- 押したとき・書いたとき ---------- */
    w.addEventListener("click", e => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.read) readCard(cards[Number(t.dataset.read)]);
      else if (t.dataset.force) readCard(cards[Number(t.dataset.force)], true);
      else if (t.dataset.zoom) zoom(cards[Number(t.dataset.zoom)].thumb);
      else if (t.dataset.dest) { const gr = groupAt(t); gr.dest = t.dataset.dest; gr.picked = true; render(); }   // 「新しい注文として入れる」「入れない」のボタン（11/2）
      else if (t.dataset.best) { const gr = groupAt(t); gr.dest = t.dataset.best; gr.picked = true; render(); }   // A「注文の品物とちがうようです」→ 合う注文に（11/4）
      else if (t.dataset.move) {   // B「移す」（11/4）：前の注文からは消して、えらんだ注文に入れる
        const gr = groupAt(t), d = gr && dupOf(gr);
        if (!storedDup(d)) return;
        gr.dest = t.dataset.move;
        gr.act = { dest: gr.dest, kind: "move", from: d.o.id, sid: d.sid };
        gr.picked = true;
        render();
      }
      else if (t.dataset.hact) {   // B・C「入れない」、C「置きかえる」「べつの納品書として足す」（11/4）
        const gr = groupAt(t), v = t.dataset.hact, to = t.dataset.hto || "";
        gr.picked = true;
        if (v === "skip") { gr.dest = "skip"; gr.act = to ? { dest: "skip", kind: "skip", to } : null; }
        else { gr.dest = to; gr.act = { dest: to, kind: v, sids: v === "replace" ? (t.dataset.hsids || "").split(",").filter(Boolean) : [] }; }
        render();
      }
      else if (t.dataset.near) {   // 「この注文ではありませんか？」の「この注文に入れる」（11/4）：注番をその注文の注番に直して、その注文に入れる
        const gr = groupAt(t), o = (getOrders() || []).find(x => x.id === t.dataset.near);
        if (!gr || !o) return;
        gr.chuban = o.chuban;
        gr.chEdited = true;
        const d = dupOf(gr);   // もうその注文に入っている納品書なら「入れない」（同じ納品書の知らせが出る）
        gr.dest = d ? "skip" : o.id;
        gr.picked = !d;
        render();
      }
      else if (t.dataset.lpcx) { const gr = groupAt(t); (gr.lcx = gr.lcx || {})[t.dataset.lpcx] = "nai"; refresh(); }   // のっていない品物を取り消す（12/12）
      else if (t.dataset.lpcxno) { const gr = groupAt(t); if (gr.lcx) delete gr.lcx[t.dataset.lpcxno]; refresh(); }
      else if ("radd" in t.dataset) {   // 手で入れる納品書（④）：行を足す
        const gr = groupAt(t);
        gr.rows.push(blankRow());
        render();
        const box = t.dataset && g(`.imp-g[data-c="${cards.findIndex(c => c.groups.includes(gr))}"]`), rs = box ? box.querySelectorAll('[data-rf="spec"]') : [];
        if (rs.length) rs[rs.length - 1].focus();
      }
      else if (t.dataset.hdel) { cards.splice(Number(t.dataset.hdel), 1); render(); }   // 手で入れる納品書をやめる
      else if (t.id === "impHandAdd") addHand();
      else if (t.dataset.rdel) {
        const gr = groupAt(t);
        gr.rows.splice(Number(t.dataset.rdel), 1);
        if (!gr.rows.length && !gr.hand) gr.dest = "skip";
        render();
      }
      else if (t.id === "impPasteGo") {
        const rows = tableToRows(textToTable(g("#impPaste").value));
        if (!rows || !rows.length) { toast("見出しの行（金額と、注番か品名）が見つかりませんでした"); return; }
        addTable("はりつけた表", rows);
        g("#impPaste").value = "";
        g("#impPasteBox").open = false;
      }
      else if (t.id === "impGo") saveAll().catch(ex => { g("#impErr").textContent = errorText(ex); render(); });
    });
    g("#impFile").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
    const drop = g("#impDrop");
    w.addEventListener("dragover", e => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); drop.classList.add("on"); } });
    w.addEventListener("dragleave", () => drop.classList.remove("on"));
    w.addEventListener("drop", e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); drop.classList.remove("on"); addFiles(e.dataTransfer.files); });
    // 品名の欄で Enter を押しても、改行しない（品名は1行。長いときは折りかえして見せるだけ）
    w.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.classList && e.target.classList.contains("imp-spec")) e.preventDefault(); });
    w.addEventListener("input", e => {
      const t = e.target, gr = groupAt(t);
      if (!gr) return;
      if (t.dataset.lpq) {   // この納品書で届いた数（12/12）：下の「入れると：…」だけ、かきなおす（打っている欄はそのまま）
        gr.lp = gr.lp || {};
        gr.lp[t.dataset.lpq] = { ...(gr.lp[t.dataset.lpq] || {}), on: true, qty: t.value.trim() };
        const s = t.closest(".lp-box") && t.closest(".lp-box").querySelector("[data-lpsum]"), pk = pickOf(gr);
        if (s && pk) s.textContent = pickSumLine(pk, gr);
        return;
      }
      if (t.dataset.rf) {
        const r = gr.rows[Number(t.closest("[data-r]").dataset.r)], f = t.dataset.rf;
        const np0 = noPriceOf(gr);
        if (f === "spec") r.spec = t.value.replace(/\s*\n\s*/g, " ").trim();   // 品名は1行（折りかえして見せるだけ）
        else if (f === "unit") r.unit = t.value.trim();
        else r[f] = toSigned(t.value);   // 数・単価・金額はマイナスもよい（出精値引 11/10・返品 ×−5 11/19）
        const am = t.closest("[data-r]").querySelector('[data-rf="amount"]');
        if ((f === "qty" || f === "price") && r.qty != null && r.price != null && !am.dataset.touched) {
          r.amount = Math.round(r.qty * r.price);
          am.value = comma(r.amount);
        }
        if (f === "amount") t.dataset.touched = "1";
        const box = t.closest(".imp-g"), s = box.querySelector(".imp-sum");
        if (s) s.innerHTML = sumHTML(gr);   // 金額を書くと、金額のない紙から金額のある納品書になる（③）
        const rh = t.closest("[data-r]").querySelector("[data-rhint]");
        if (rh) rh.hidden = !needQty(r);   // 数がなくて単価だけ → 金額が出ない（11/2）
        // 金額を書いて、金額のない紙が金額のある納品書になった（または、もどった）：自分でえらんでいなければ、どの注文に入れるかを決めなおす。
        // 前は自動の「入れない」のままで、気づかないと入らなかった（11/2）。書いている欄はそのまま（下の所だけ、かきなおす）
        if (np0 !== noPriceOf(gr)) {
          gr.handPriced = !noPriceOf(gr);
          if (!gr.picked) gr.dest = defaultDest(gr);
          refresh();
        } else if (f === "spec") refresh();   // 品名を直したら「注文にない品物」も見なおす（11/4）
      } else if (t.dataset.f === "chuban") {
        // 7字そろったら（例 AB26123）、欄から出るのを待たずに、すぐ合う注文をさがしなおす（11/4）。そろっていない間は、欄から出たとき（change）
        const v = fixChuban(t.value);
        if (CHUBAN_RE.test(v) && v !== gr.chuban) setChuban(gr, v);
      } else if (t.dataset.f === "no") {
        gr.no = t.value.trim();
        if (gr.hand && !gr.picked) { gr.dest = defaultDest(gr); refresh(); }   // 手で入れる納品書：伝票番号が「届いた」の番号と合えば、その注文に（②）
      }
    });
    w.addEventListener("change", e => {
      const t = e.target, gr = groupAt(t);
      // 注文の品物とくらべる（11/19）：「どの注文の品物？」をえらんだ・「この書き方を覚える」
      if (gr && t.dataset.rpair != null) { const r = gr.rows[Number(t.dataset.rpair)]; if (r) { r.pick = t.value || undefined; if (r.learn == null) r.learn = true; refresh(); } return; }
      if (gr && t.dataset.rlearn != null) { const r = gr.rows[Number(t.dataset.rlearn)]; if (r) r.learn = t.checked; return; }
      // この納品書で届いた品物（12/12）：チェック・取り消すわけ。届いた数は、打っているときに入れてある
      if (gr && "lpnone" in t.dataset) { gr.lpNone = t.checked ? gr.dest : ""; refresh(); return; }   // 品物は分けない（12/16）
      if (gr && t.dataset.lpon) { gr.lp = gr.lp || {}; gr.lp[t.dataset.lpon] = { ...(gr.lp[t.dataset.lpon] || {}), on: t.checked }; if (t.checked && gr.lcx) delete gr.lcx[t.dataset.lpon]; refresh(); return; }
      if (gr && t.dataset.lpcxw) { (gr.lcx = gr.lcx || {})[t.dataset.lpcxw] = t.value; return; }
      if (gr && t.dataset.lpq) return;
      // 同じ注番・同じ材料屋のほかの注文も、この納品書にまとめる（11/25）：チェックした注文だけ
      if (gr && t.dataset.with) { gr.with = gr.with || new Set(); if (t.checked) gr.with.add(t.dataset.with); else gr.with.delete(t.dataset.with); return; }
      if (gr && t.dataset.supok != null) { gr.supOk = t.checked; if (t.checked) { const err = t.closest(".imp-g") && t.closest(".imp-g").querySelector(".imp-err, .err"); if (err && /材料屋がちがう/.test(err.textContent)) err.textContent = ""; } return; }   // 材料屋がちがう注文に「それでも、この注文に入れる」（11/25）
      if (!gr || !t.dataset.f) return;
      if (t.dataset.f === "chuban") {   // 欄から出たとき：7字でない注番も、ここでさがしなおす。全部はかきなおさない（押そうとしたボタンが入れかわらないように。11/4）
        const v = fixChuban(t.value);
        t.value = v;
        if (v !== gr.chuban) setChuban(gr, v);
        return;
      }
      if (t.dataset.f === "supId") { gr.supId = t.value; gr.dest = defaultDest(gr); }
      else if (t.dataset.f === "date") gr.date = t.value;
      else if (t.dataset.f === "dest") { gr.dest = t.value; gr.picked = true; gr.supOk = false; }   // 自分でえらんだ入れる先は、あとで読んだ紙では変えない（材料屋がちがう注文の「それでも」は、えらびなおしたら、もう一度）
      render();
    });

    /* ---------- 入れる ---------- */
    async function saveAll() {
      const list = ready();
      g("#impErr").textContent = "";
      for (const gr of list) if (gr.hand) {   // 手で入れる納品書（④）：何も書いていない行は入れない。品名がなければ「納品書のとおり」
        const keep = gr.rows.filter(r => r.spec || r.qty != null || r.price != null || r.amount != null);
        keep.forEach(r => { if (!r.spec) r.spec = "納品書のとおり"; });
        gr.handEmpty = !keep.length;
        gr.rows = keep.length ? keep : [blankRow()];   // 何も書いていなければ、空の行を1つのこして止める
      }
      for (const gr of list) {
        gr.err = "";
        if (!CHUBAN_RE.test(gr.chuban)) gr.err = "注番を正しく入れてください（例 AB26123）";
        else if (!gr.supId) gr.err = "材料屋をえらんでください";
        else if (gr.hand && gr.handEmpty) gr.err = "品物か金額を入れてください（合計の金額だけでもよい）";
        else if (!noPriceOf(gr) && gr.rows.some(r => r.amount == null)) gr.err = "金額が入っていない行があります";
        else if (supMismatch(gr) && !gr.supOk && !(actOf(gr) && actOf(gr).kind === "move")) gr.err = "材料屋がちがう注文です。入れる先を直すか、「それでも、この注文に入れる」にチェックしてください";   // 11/25
        else if (pickErr(gr)) gr.err = pickErr(gr);   // この納品書で届いた品物（12/12）
      }
      if (list.some(gr => gr.err)) { render(); g("#impErr").textContent = "直してほしい所があります（赤い字）"; return; }
      const go = g("#impGo");
      go.disabled = true;
      go.textContent = "入れています…";
      const imp = push(ref(db, "zairyo/imports")).key;   // この取りこみの番号（記録と、納品書の imp）
      const items = [], used = new Set(), learn = {};   // learn＝材料屋ごとに覚える書き方（11/19）
      let moved = 0;
      for (const gr of list) {
        const c = cards.find(x => x.groups.includes(gr));
        try {
          const act = actOf(gr);
          if (act && act.kind === "move") {   // B「移す」（11/4）：新しく入れる物はない（取りこみの記録にも足さない）
            const from = orderOf(act.from), to = orderOf(gr.dest);
            if (!from || !to) throw new Error("移す先・移す元の注文が見つかりません");
            await moveSlip(from, to, act.sid, me);
            moved++;
            gr.saved = true;
            gr.savedLabel = "移しました";
            gr.savedText = `${to.supplierName}・${to.chuban}［${linesShort(to, 24)}］へ（［${linesShort(from, 24)}］からは消しました）`;
            continue;
          }
          const created = gr.dest === "new", np = noPriceOf(gr), d = !np && dupOf(gr);
          const o = created ? await newOrder(gr) : (getOrders() || []).find(x => x.id === gr.dest);
          if (!o) throw new Error("入れる先の注文が見つかりません");
          const item = { orderId: o.id, created, arrived: o.status === "wait", amount: np ? 0 : sumOf(gr), chuban: o.chuban, sup: o.supplier, no: gr.no || "" };
          // この納品書で届いた品物（12/12）：チェックした品物と届いた数（もう「届いた」の品物は、この紙をつけるだけ）・いっしょに取り消す品物
          const pk = created ? null : pickOf(gr);
          const pick = pk && noneOf(gr) ? { lines: {}, cancel: {} } : pk ? { lines: Object.fromEntries(pk.filter(x => x.on).map(x => [x.lid, x.att ? null : toPrice(x.qty)])), cancel: Object.fromEntries(pk.filter(x => !x.on && x.cx).map(x => [x.lid, x.cx])) } : {};
          if (pick.cancel && Object.keys(pick.cancel).length) item.cx = pick.cancel;   // まとめて取り消すときに、もどす
          const pickText = pk ? (noneOf(gr) ? "品物は分けない（金額と明細だけ）" : pickSum(pk)) : "";
          // AI が読んだ材料屋（紙の字）と、取りこみの画面の材料屋（11/25：あとで、どうしてこの注文に入ったかを、しらべられるように）
          if (gr.supRaw) item.readSup = String(gr.supRaw).slice(0, 60);
          if (gr.supId) item.slipSup = gr.supId;
          // 明細の行（金額のない紙は、金額なし）。「注文の品物」を押した行は ord:true（11/4）
          const rows = {}, prs = !created && Object.keys(o.lines || {}).length && o.kind !== "mekki" ? pairOf(gr, o) : [];   // 注文の品物と合わせた行（11/19）
          gr.rows.forEach((r, i) => {
            const x = { spec: r.spec || "（品名なし）" };
            if (!np) x.amount = Math.round(r.amount || 0);
            if (r.qty != null) x.qty = r.qty;
            if (r.unit) x.unit = r.unit;
            if (!np && r.price != null) x.price = r.price;
            if (r.ord != null) x.ord = r.ord;
            const p = prs[i];
            if (p && p.lid) { x.line = p.lid; x.ord = true; }   // どの注文の品物か（加工品の届いた数にも使う）
            else if (p && p.via === "none") x.ord = false;   // 「注文にない品物」をえらんだ
            // えらんだ書き方を、材料屋ごとに覚える（次から自動で合う）
            if (p && p.via === "pick" && r.learn !== false && gr.supId) learn[`zairyo/master/slipAlias/${gr.supId}/${memoDbKey(r.spec)}`] = { spec: String((o.lines[p.lid] || {}).spec || "").slice(0, 300), at: serverTimestamp() };
            rows["r" + String(i + 1).padStart(2, "0")] = x;
          });
          if (np) {   // 金額のない紙も、明細とスキャンを残す（11/4。前は「届いた」にするだけ）。材料費は変わらない
            const paper = { date: gr.date || ymd(0), rows, imp };
            if (gr.no) paper.no = gr.no;
            const scan = await scanOf(c);
            if (scan) paper.scan = scan;
            item.npId = (await addNpSlip(o, paper, me, pick)).npId;
          } else if (d && d.cont && d.o.id === o.id) {   // 2枚つづきのつづきの紙：前に入れた納品書に足す（11/4 OS26315）
            const keep = gr.rows.map((r, i) => (d.add.includes(r) ? Object.values(rows)[i] : null)).filter(Boolean);   // まだ入っていない行だけ
            item.amount = addSum(d);
            const r = await addToSlip(o, d.sid, { rows: keep, amount: item.amount, scan: await scanOf(gr.cards ? gr.cards[gr.cards.length - 1] : c), pages: gr.pages }, me);   // 2枚をつないだ紙なら、あとの紙のスキャン
            item.slipId = d.sid;
            item.cont = true;
            item.rowKeys = r.rowKeys;
            if (r.priceIds.length) item.priceIds = r.priceIds;
          } else {
            const slip = { date: gr.date || ymd(0), amount: sumOf(gr), rows, imp };
            if (gr.no) slip.no = gr.no;
            const scan = await scanOf(c);
            if (scan) slip.scan = scan;
            if (gr.cards && gr.cards.length > 1) {   // この取りこみで2枚・3枚…をつないだ納品書（11/4・11/10）：2枚目は scan2、3枚目からは scans/3 …
              const scan2 = await scanOf(gr.cards[1]);
              if (scan2) slip.scan2 = scan2;
              for (let i = 2; i < gr.cards.length && i < 20; i++) { const sc = await scanOf(gr.cards[i]); if (sc) (slip.scans = slip.scans || {})[String(i + 1)] = sc; }
              slip.pages = Math.min(20, Math.max(2, gr.pages || 0, gr.cards.length));
            }
            const withs = withCands(gr).filter(x => gr.with && gr.with.has(x.id));   // まとめる注文（11/25）：入れる前にえらんだもの
            const r = await addSlip(o, slip, me, { replace: act && act.kind === "replace" ? act.sids : [], ...pick });   // C「置きかえる」は手で入れた金額を消す・えらんだ品物だけ「届いた」（12/12）
            item.slipId = r.sid;
            if (r.priceIds.length) item.priceIds = r.priceIds;
            if (withs.length) {   // ほかの注文も「届いた」・0円・この納品書にまとめて入っている。取り消すときに、もとにもどせるように記録する
              const u = {};
              withs.forEach(x => withUpd(u, x, o.id, r.sid, me, o.orderedAt));
              await update(ref(db), u);
              item.with = withs.map(x => ({ o: x.id, was: x.status }));
              gr.withText = `（同じ注番のほかの注文 ${withs.length}件も、この納品書にまとめました）`;
            }
          }
          items.push(item);
          used.add(c);
          (gr.cards || []).forEach(x => used.add(x));
          gr.saved = true;
          gr.savedText = `${o.supplierName}・${o.chuban}${np ? (pickText ? `（${pickText}）` : "（届いたにしました）") : `・${yen(sumOf(gr))}円${pickText ? `（${pickText}）` : ""}`}${gr.withText || ""}`;
        } catch (ex) {
          gr.err = errorText(ex);
        }
      }
      // 覚えた書き方（11/19）：覚えられなくても、納品書は入っている
      if (Object.keys(learn).length) await update(ref(db), learn).then(() => { Object.entries(learn).forEach(([p, v]) => { const [, , , sup, k] = p.split("/"); (alias[sup] = alias[sup] || {})[k] = v; }); }, ex => toast("書き方を覚えられませんでした（" + errorText(ex) + "）"));
      // 取りこみの記録（まとめて取り消すときに使う）
      if (items.length) {
        const files = [...used].map(c => {
          const f = { name: c.name.slice(0, 200), kind: c.hand ? "paste" : c.table ? (c.name === "はりつけた表" ? "paste" : "table") : "scan" };   // 手で入れた納品書は、はりつけた表と同じ（スキャンなし）
          if (c.scanPath) f.scan = c.scanPath;
          return f;
        });
        await set(ref(db, `zairyo/imports/${imp}`), {
          at: serverTimestamp(), by: me.name, byUid: auth.currentUser.uid, count: items.length, files, items,
        }).catch(ex => toast("取りこみの記録をのこせませんでした（" + errorText(ex) + "）"));
      }
      render();
      toast(items.length || moved ? [items.length ? `納品書を ${items.length}件 入れました` : "", moved ? `${moved}件 移しました` : ""].filter(Boolean).join("・") : "入れられませんでした");
    }

    /** スキャンを Storage に保存して、置き場所を返す（1枚につき1回。表のときは保存しない） */
    async function scanOf(c) {
      if (!c || c.table || !c.full) return "";
      if (c.scanPath) return c.scanPath;
      const path = `zairyo/scans/${auth.currentUser.uid}/${push(ref(db, "zairyo/imports")).key.replace(/[^A-Za-z0-9]/g, "")}.jpg`;
      try {
        await uploadBytes(sref(storage, path), c.full, { contentType: "image/jpeg" });
        c.scanPath = path;
      } catch (ex) {
        toast("スキャンを保存できませんでした（納品書の金額は入れます）");
        return "";
      }
      return path;
    }

    /* ---------- 前の取りこみ・まとめて取り消す ---------- */
    let imports = null, askUndo = "";
    const hm = ts => { const d = new Date(ts); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
    const stopLog = onValue(query(ref(db, "zairyo/imports"), limitToLast(10)), snap => { imports = snap.val() || {}; drawLog(); }, () => { g("#impLogList").innerHTML = '<p class="warn">記録を読めませんでした</p>'; });
    function drawLog() {
      const list = Object.entries(imports || {}).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0));
      g("#impLogList").innerHTML = !list.length ? '<p class="muted">まだ取りこみはありません。</p>' : list.map(([id, r]) => `
        <div class="imp-log">
          <div><b>${r.at ? `${md(r.at)} ${hm(r.at)}` : ""}</b>　${esc(r.by || "")}・${r.count || 0}件
            <span class="muted">（${Object.values(r.files || {}).map(f => esc(f.name)).join("・")}）</span></div>
          ${r.undone ? `<p class="muted">取り消しました（${r.undoneAt ? `${md(r.undoneAt)} ${hm(r.undoneAt)}・` : ""}${esc(r.undoneBy || "")}）</p>`
            : askUndo === id ? `<div class="confirm"><p class="confirm-q">この取りこみで入れた納品書の金額を消して、「届いた」にした注文はもどし、新しく作った注文は取り消します。よいですか？</p>
              <div class="confirm-btns"><button type="button" class="btn danger" data-undoyes="${esc(id)}">取り消す</button><button type="button" class="btn" data-undono>やめる</button></div></div>`
            : `<button type="button" class="btn" data-undo="${esc(id)}">まとめて取り消す</button>`}
        </div>`).join("");
    }
    g("#impLogList").addEventListener("click", e => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.undo) { askUndo = t.dataset.undo; drawLog(); }
      else if ("undono" in t.dataset) { askUndo = ""; drawLog(); }
      else if (t.dataset.undoyes) {
        t.disabled = true;
        undoImport(t.dataset.undoyes).then(msg => { askUndo = ""; toast(msg); }, ex => { t.disabled = false; toast(errorText(ex)); });
      }
    });
    async function undoImport(id) {
      const rec = imports[id], skipped = [];
      if (!rec || rec.undone) return "もう取り消してあります";
      for (const it of Object.values(rec.items || {})) {
        const o = (getOrders() || []).find(x => x.id === it.orderId);
        if (!o) continue;
        if (o.status === "billed" || ((o.slips || {})[it.slipId] || {}).inv) { skipped.push(o.chuban); continue; }   // 請求ずみの注文・請求ずみの納品書（11/19）はさわらない
        const base = `zairyo/orders/${o.id}`, upd = {};
        if (it.cont) {   // 2枚つづきのつづきとして足した分（11/4）：足した行と金額だけ消す（前の紙は、そのまま）
          const s = (o.slips || {})[it.slipId];
          if (s) {
            Object.values(it.rowKeys || {}).forEach(k => { upd[`${base}/slips/${it.slipId}/rows/${k}`] = null; });
            upd[`${base}/slips/${it.slipId}/amount`] = Math.max(0, (Number(s.amount) || 0) - (Number(it.amount) || 0));
            upd[`${base}/nouhin`] = Math.max(0, slipsOf(o).reduce((t, [, x]) => t + (Number(x.amount) || 0), 0) - (Number(it.amount) || 0));
            // つづきの紙のスキャンは消える（2枚目 scan2・3枚目から scans/○。11/10）。のこりが1枚なら「何枚中」も消す
            const mineScan = sc => Object.values(rec.files || {}).some(f => f.scan === sc);
            let left = slipScans(s).length;
            if (s.scan2 && mineScan(s.scan2)) { upd[`${base}/slips/${it.slipId}/scan2`] = null; left--; }
            Object.entries(s.scans || {}).forEach(([k, sc]) => { if (mineScan(sc)) { upd[`${base}/slips/${it.slipId}/scans/${k}`] = null; left--; } });
            if (left < 2 && left < slipScans(s).length) upd[`${base}/slips/${it.slipId}/pages`] = null;   // 「何枚中」は紙の印なので、2枚以上のこれば、そのまま
          }
          Object.values(it.priceIds || {}).forEach(p => { upd[`zairyo/prices/${p}`] = null; });
          if (Object.keys(upd).length) await update(ref(db), upd);
          continue;
        }
        const rest = slipsOf(o).filter(([sid]) => sid !== it.slipId);
        if (it.slipId && (o.slips || {})[it.slipId]) {
          upd[`${base}/slips/${it.slipId}`] = null;
          upd[`${base}/nouhin`] = rest.length ? rest.reduce((s, [, x]) => s + (Number(x.amount) || 0), 0) : null;
        }
        Object.values(it.priceIds || {}).forEach(p => { upd[`zairyo/prices/${p}`] = null; });
        // この納品書にまとめた、ほかの注文（11/25）：まとめるのをやめて、「待ち」だった注文は「待ち」にもどす（請求ずみの注文はさわらない）
        for (const w of Object.values(it.with || {})) {
          const c = (getOrders() || []).find(x => x.id === w.o);
          if (!c || c.status === "billed" || c.withSlip !== `${o.id}/${it.slipId}`) continue;
          const cb = `zairyo/orders/${c.id}`;
          upd[`${cb}/withSlip`] = null;
          upd[`${cb}/withAt`] = null;
          upd[`${cb}/nouhin`] = null;
          if (w.was === "wait") { upd[`${cb}/status`] = "wait"; upd[`${cb}/arrivedAt`] = null; upd[`${cb}/arrivedBy`] = null; }
        }
        if (it.npId) upd[`${base}/npSlips/${it.npId}`] = null;   // 金額のない紙（11/4）
        const npRest = npSlipsOf(o).filter(([pid]) => pid !== it.npId);
        // この紙で品物ごとに「届いた」にした記録（12/11）も消す
        const gotRest = { ...(o.got || {}) }, gotSids = [it.slipId, it.npId].filter(Boolean);
        let byPaper = false;
        for (const [gid, g] of Object.entries(o.got || {})) {
          if (g && g.sid && gotSids.includes(g.sid)) { upd[`${base}/got/${gid}`] = null; delete gotRest[gid]; byPaper = true; }
          else if (g && g.ps && gotSids.includes(g.ps)) upd[`${base}/got/${gid}/ps`] = null;   // 「届いた」を押してあった品物に、あとからつけた紙（12/12）：つけたのだけ外す
        }
        // この取りこみで取り消した品物（12/12）は、もどす（まだ同じわけで取り消しのままの品物だけ）
        const back = it.created ? [] : uncancelUpd(upd, o, it.cx, me, "取りこみを取り消した");
        const linesRest = back.length ? Object.fromEntries(Object.entries(o.lines || {}).map(([k, l]) => [k, back.includes(k) ? { ...l, cx: null } : l])) : o.lines;
        if (it.created) {
          upd[`${base}/status`] = "cancelled";
          upd[`${base}/cancelledAt`] = serverTimestamp();
          upd[`${base}/cancelledBy`] = me.name;
        } else if (o.status === "arrived" && (it.arrived && (!rest.length && !npRest.length || isKakou(o) && !partOf({ ...o, slips: Object.fromEntries(rest), npSlips: Object.fromEntries(npRest) }).done)
          || (byPaper || back.length) && !partOf({ ...o, got: gotRest, lines: linesRest }).done)) {   // 加工品は、のこりの紙でそろわなければ「まだ」に（11/19）・品物ごとに「届いた」にした注文も（12/11）・取り消しをもどした注文も（12/12）
          upd[`${base}/status`] = "wait";
          upd[`${base}/arrivedAt`] = null;
          upd[`${base}/arrivedBy`] = null;
        }
        if (Object.keys(upd).length) await update(ref(db), upd);
      }
      Object.values(rec.files || {}).forEach(f => { if (f.scan) deleteObject(sref(storage, f.scan)).catch(() => { }); });
      await update(ref(db, `zairyo/imports/${id}`), { undone: true, undoneAt: serverTimestamp(), undoneBy: me.name });
      return skipped.length ? `取り消しました（${skipped.join("・")} は請求ずみなので、そのままにしました）` : "取りこみを取り消しました";
    }
    closeLog = stopLog;

    /** 納品書から新しい注文を作る（まだ届いていない注文として作ってから、納品書を入れる） */
    async function newOrder(gr) {
      const sup = sups[gr.supId];
      // 件名・担当は日報から。日報の一覧をまだ読めていなければ、この注番だけ読む（11/4 ②。読めなくても注文は作る）
      const job = jobs ? jobs.all.get(gr.chuban) : await getJob(gr.chuban).catch(() => null);
      const lines = {};
      gr.rows.forEach((r, i) => {
        lines["l" + String(i + 1).padStart(2, "0")] = { spec: r.spec || "（品名なし）", qty: r.qty > 0 ? r.qty : 1, unit: r.unit || "式" };
      });
      const order = {
        supplier: gr.supId, supplierName: sup.name, to: sup.to || "御中",
        chuban: gr.chuban, kenmei: (job && job.kenmei) || "（納品書から入れた注文）", tantou: (job && job.tantou) || "", chumonsha: "",
        kibou: "最短", basho: "", bashoText: "", contacted: false,
        memo: `納品書から入れた注文${gr.no ? `（納品書番号 ${gr.no}）` : ""}`.slice(0, 500),
        kind: "nouhin",   // 納品書から作った注文の印（アプリで注文していない。10/30 ⑤）
        status: "wait", lines,
        orderedAt: serverTimestamp(), orderedBy: me.name, orderedByUid: auth.currentUser.uid,
      };
      const r = push(ref(db, "zairyo/orders"));
      await set(r, order);
      return { ...order, id: r.key, orderedAt: Date.now() };
    }

    function zoom(src) {
      const d = document.createElement("div");
      d.className = "lightbox";
      d.innerHTML = `<img alt="" src="${src}"><button type="button" class="x" aria-label="閉じる">×</button>`;
      const close = () => { d.remove(); document.removeEventListener("keydown", onKey, true); };
      const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } };
      d.addEventListener("click", close);
      document.addEventListener("keydown", onKey, true);
      document.body.appendChild(d);
    }
    render();
    if (hand) addHand();
  }, {
    side: true, onClose: () => { if (stopJobs) stopJobs(); if (closeLog) closeLog(); },
    // まだ入れていない納品書（読んでいるもの・「入れない」でない読んだもの）や、はりつけた表があれば、閉じる前に聞く（11/2）
    guard: () => cards.some(c => c.status === "reading" || c.groups.some(gr => !gr.saved && gr.dest !== "skip" && !blankHand(gr))) || !!(document.querySelector("#impPaste") || {}).value,
    guardText: "まだ入れていない納品書があります。閉じると、読みとったもの・手で書いたものが消えます。閉じますか？",
  });
}
