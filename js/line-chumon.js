// 事務所：LINE・電話で来た注文を入れる（11章 7-1。試作の「LINE・電話の注文を入れる」と同じ欄の並び）
// - 移行のあいだ用。現場の依頼はなく、そのまま注文になる（/zairyo/orders に reqId なしで入る。来たところは「LINE・電話」）
// - 品名・数量は1行に1つ。行のおわりの「20本」「3kg」のような所を数と単位にする。数が読めない行は、入れる前に直してもらう
// - 注番は日報の注番から件名・担当を入れる（日報は読むだけ）。日報にない・終わった注番は「たしかめて」と出す
// - 写真は1つめの品物につける（注文の写真・リンクの欄に出る）。入れずに閉じたら、つけた写真は置き場から消す
// - 7-2：LINE の書き込みをはりつけると、欄に入る（js/line-parse.js）。注文先の名前は登録の名前にそろえる。
//   知らない名前は勝手に足さない（「○○ にする」＝その材料屋の読みかえに足して次から自動でそろう／「新しい材料屋として足す」）。
//   はりつけた元の文は、電話番号を消してから注文の src にのこす（注文の中身の「LINE の元の文」）
// - 7-4：品名を品物一覧に当てる（AI・覚えた当て方）は js/line-match.js。はりつけたら自動で当てる。当てた行で入れて、当て方を覚える
import { ref, get, push, set, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth } from "./firebase.js";
import { esc, zenkana, toast, openSheet, closeSheet } from "./common.js";
import { fmtQty, ymd, kibouText } from "./tanomu.js";
import { normalizeChuban } from "./kouji.js";
import { watchJobs, CHUBAN_RE } from "./nippo.js";
import { photoPicker, deletePhoto } from "./shashin.js";
import { errorText } from "./touroku.js";
import { parseLineText, parseKibou, findPlace, cleanMemo, matchSupplier, aliasToLearn, maskTel, headsOf, supKey } from "./line-parse.js";
import { createMatcher } from "./line-match.js";
import { zkMatches, zkPlaceName, stockOut, stockBack, zkNear, zkNearText, zkForOrder } from "./zaiko.js";
import { isAppSup, FREE_PLACE } from "./chumon.js";
import { placePickHTML, pickPlace, onFreeInput, setFree, placeOf, wirePlaceHint } from "./basho.js";

const SRC_MAX = 5000;   // はりつけた元の文は、ここまでのこす

const byOrder = ([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999);

/* ---------- 品名・数量の行を読む（試作の splitQty と同じ考え方） ---------- */
const UNIT_RE = "本|枚|個|組|箱|缶|巻|式|セット|丁|ケ|コ|ヶ|袋|台|対|足|束|ロール|kg|L";
const QTY_RE = new RegExp(`(?<![0-9.])([0-9]+(?:\\.[0-9]+)?)\\s*(${UNIT_RE})$`);
// カンマのある数（12/23）：「ボルト M16 1,500本」が 品名「ボルト M16 1」・500本 になっていた。
//   1,000〜9,999 で、前が空白・日本語・かっこ・「 ×」のときだけ、数として読む。
//   「M12×50,200本」（50,200本か、M12×50 の200本か）・「φ16,200本」・1万以上のように、数かサイズか分からないときは、数を入れずに聞く
const COMMA_RE = new RegExp(`(?<![0-9.])([0-9]{1,3}(?:,[0-9]{3})+(?:\\.[0-9]+)?)\\s*(${UNIT_RE})$`);
const JA_END = /[ぁ-んァ-ヴー一-龯々)\]」】:、]$/;
const commaClear = (before, num) => {
  if (!/^[1-9],[0-9]{3}(?:\.[0-9]+)?$/.test(num)) return false;
  const x = before.match(/(?<![A-Za-z])[×xX*](\s*)$/);   // 数の前の × ・ x
  if (!x) return !before || /\s$/.test(before) || JA_END.test(before);
  const pre = before.slice(0, x.index);
  return !pre.trim() || JA_END.test(pre.trim()) || (/\s$/.test(pre) && !x[1]);   // 「M16×55 ×1,500本」は数。「50 × 6,200枚」は分からない
};
/** 「キリ φ5.0　×2本」→ { spec: "キリ φ5.0", qty: 2, unit: "本" }。数が読めなければ qty: null。comma＝おわりがカンマのある数の行 */
export function splitLine(raw) {
  const s = String(raw ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  const c = s.match(COMMA_RE), m = c || s.match(QTY_RE);
  if (!m || (c && !commaClear(s.slice(0, c.index), c[1]))) return { spec: s, qty: null, unit: "", ...(c ? { comma: true } : {}) };
  // 数の前の「×」「:」などはとる（英字の x は、英字のうしろでなければとる。「BOX」の X はとらない。
  //   11/6：「ｽｰﾊﾟｰｶｯﾄ（切断刃）ｘ10枚」の ｘ が、かっこのうしろなので品名に残っていた）
  // 11/6：数（数字＋単位）のすぐ前の x・×（ｘ は NFKC で x）は、前が英字でも数のしるしとしてとる（「25Ax3個」「10kx100Ax6枚」「定尺4mx2本」。
  //   事務員さんは × のかわりにキーボードの x を使う）。ただし英字が2つ以上つづいたうしろの x（BOX など）は名前の字かもしれないので残す。
  //   数字のすぐあとの mm・cm・kg のうしろの x はとる（「キャスター 100mmx4個」「塗料 16kgx1缶」）。
  //   うしろに単位がないサイズの x（M12x50・6x50・5kx100A・3x285x495）は、数の前ではないので、もともとさわらない
  const spec = s.slice(0, m.index).replace(/(?:×|\*|(?<![A-Za-z]{2})[xX]|(?<=[0-9](?:[mMcC][mM]|[kK][gG]))[xX])\s*$/, "").replace(/(?:[\s×*:、,・]|(?<![A-Za-z])[xX])+$/, "").trim();
  return { spec, qty: Number(m[1].replace(/,/g, "")), unit: m[2], ...(c ? { comma: true } : {}) };
}
/** 品名・数量の行（品名の行のあとにサイズ・数だけの行がつづくときは、その行の数だけ品物に分ける。AI を使わないときも同じ。11/5） */
const itemLines = text => {
  const ps = String(text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(splitLine), head = headsOf(ps), heads = new Set(Object.values(head));
  return ps.flatMap((p, i) => (heads.has(i) ? [] : head[i] != null ? [{ ...p, spec: `${ps[head[i]].spec} ${p.spec}` }] : [p]));
};

/** LINE・電話の注文を入れる画面を開く
 *  opts = { sups: 材料屋 {id: {...}}, places: 届け先 {id: {...}}, catalog: 品物一覧（normCatalog）, me: {name}, onPlaced(注文の番号) } */
/** zaiko＝{ getZ()（工場の在庫のデータ）, place, pname }（12/4：工場の在庫から出す。ないときは出さない） */
export function openLineOrder({ sups, places, catalog, me, onPlaced, zaiko, info }) {
  // この画面で足した材料屋・読みかえも入れるので、写しを持つ
  const supMap = Object.fromEntries(Object.entries(sups || {}).map(([id, s]) => [id, { ...s }]));
  const supList = Object.entries(supMap).filter(([, s]) => !s.hidden).sort(byOrder);
  const placeList = Object.entries(places || {}).filter(([, p]) => !p.hidden).sort(byOrder);
  const f = { basho: placeList.length ? placeList[0][0] : "", kibou: "最短", src: "", supRaw: "" };
  const photos = [];
  let jobs = null, stopJobs = null, staff = [], saved = false, autoKenmei = "", autoTantou = "", picker = null;

  const html = `
    <div class="pw" id="lineWrap">
      <div class="panel-head"><div><span class="eyebrow">移行のあいだ用</span><h2 id="panelTitle">LINE・電話の注文を入れる</h2></div>
        <button type="button" class="x" data-close aria-label="閉じる">×</button></div>
      <p class="hint">LINE や電話で来た注文を、そのまま注文として入れます（「材料がまだ届いていない」に入ります）。</p>
      <div class="field paste"><label for="pasteBox">LINE の書き込みをはりつける</label>
        <textarea id="pasteBox" class="inp ta" rows="5" placeholder="グループ LINE の注文の書き込みをコピーして、ここにはりつけてください。下の欄に自動で入ります。" data-autofocus></textarea>
        <div class="row"><button type="button" class="btn" id="doParse">読み取る</button>
          <span class="hint" id="parseHint">電話の注文や、手で入れるときは、そのまま下の欄へ。</span></div></div>
      <form id="lineForm" class="stack" novalidate>
        <div class="field"><label for="fSup">注文先<span class="req">必ず</span></label>
          <select id="fSup" class="inp">
            <option value="">えらんでください</option>
            ${supList.map(([id, s]) => `<option value="${esc(id)}">${esc(s.name)}</option>`).join("")}
          </select>
          <span class="hint" id="hSup">一覧にない材料屋は、⚙ 設定 →「材料屋」で足してください。</span>
          <div class="row" id="supPick" hidden></div><p class="err" id="eSup"></p></div>
        <div class="two">
          <div class="field"><label for="fChuban">注文番号（注番）<span class="req">必ず</span></label>
            <input id="fChuban" class="inp" list="jobList" placeholder="例 AB26123" autocomplete="off" autocapitalize="characters" maxlength="12">
            <datalist id="jobList"></datalist><span class="hint" id="hChuban"></span></div>
          <div class="field"><label for="fKenmei">工事件名<span class="req">必ず</span></label>
            <input id="fKenmei" class="inp" maxlength="100" autocomplete="off"><p class="err" id="eKenmei"></p></div>
        </div>
        <div class="field"><label for="fItems">品名・数量<span class="req">必ず</span></label>
          <textarea id="fItems" class="inp ta" rows="5" placeholder="1行に1つ。行のおわりに数を書きます&#10;例　SUS304 六角ボルト M12×40　20本&#10;例　シールテープ　2箱"></textarea>
          <ul class="li-prev" id="iPrev" hidden></ul>
          <div class="mt-go" id="mtGoRow" hidden><button type="button" class="btn" id="mtGo">品物一覧に当てる（AI）</button>
            <span class="hint">AI が品名を読んで、品物一覧の書き方にそろえます。前にえらんだ書き方は、AI なしで当てます。</span></div>
          <div class="mt" id="mtBox" hidden></div>
          <div class="zk-line" id="zkLine" hidden></div>
          <p class="err" id="eItems"></p></div>
        <div class="field"><span class="lab">写真・スクショ（LINE で送られてきた写真など）</span><div class="photos" id="fPhotos"></div>
          <span class="hint">パソコンなら、写真をここにドラッグしてもつけられます。</span></div>
        <div class="field"><span class="lab">納入希望日</span>
          <div class="pick" id="kPick">
            <button type="button" data-kibou="最短" aria-pressed="true">最短</button>
            <button type="button" data-kibou="__date" aria-pressed="false">日付をえらぶ</button>
          </div>
          <input id="fDate" class="inp" type="date" aria-label="納入希望日" hidden></div>
        <div class="field"><span class="lab">届け先</span>
          ${placePickHTML(placeList, f.basho, { attr: "basho", id: "pPick" })}<p class="err" id="eBasho"></p><div data-phbox="basho"></div></div>
        <div class="two">
          <div class="field"><label for="fChu">注文者（材料をたのんだ人）</label>
            <input id="fChu" class="inp" list="staffList" maxlength="20" autocomplete="off"><datalist id="staffList"></datalist></div>
          <div class="field"><label for="fTan">担当者（工事の担当）</label>
            <input id="fTan" class="inp" maxlength="20" autocomplete="off"></div>
        </div>
        <div class="field"><label for="fMemo">メモ</label><textarea id="fMemo" class="inp ta" rows="2" maxlength="500"></textarea></div>
        <p class="err" id="eAll"></p>
        <div class="row"><button type="submit" class="btn primary big" id="lineGo">注文を入れる</button>
          <button type="button" class="btn" data-close>やめる</button></div>
      </form>
    </div>`;

  openSheet(html, panel => {
    // 動きは、毎回新しく作る中身（#lineWrap）につける。下から出る画面の入れ物（#panel）は使いまわしなので、
    // そこにつけると、開くたびに動きが積み重なる（2回目に開くと、材料屋が2つ足されていた）
    const p = panel.querySelector("#lineWrap");
    const g = s => p.querySelector(s);

    /* 日報の注番：件名・担当を入れる。えらべる注番を一覧に出す */
    const checkChuban = () => {
      const el = g("#fChuban"), h = g("#hChuban");
      const v = normalizeChuban(el.value);
      if (el.value && el.value !== v) el.value = v;
      h.className = "hint";
      h.textContent = "";
      if (!v) return;
      if (!CHUBAN_RE.test(v)) { h.textContent = "形がちがうかも（例 AB26123）"; h.classList.add("bad"); return; }
      if (!jobs) { h.textContent = "日報を読んでいます…"; return; }
      const j = jobs.all.get(v);
      if (!j) { h.textContent = "日報にない注番です。たしかめてください"; h.classList.add("warn"); return; }
      h.textContent = j.closed ? "日報では終わった工事です。たしかめてください" : "日報の工事です";
      h.classList.add(j.closed ? "warn" : "ok");
      // 件名・担当は、空か、前に自動で入れたままのときだけ入れる（手で直した字はこわさない）
      const k = g("#fKenmei"), t = g("#fTan");
      if (!k.value.trim() || k.value === autoKenmei) { k.value = autoKenmei = zenkana(j.kenmei); g("#eKenmei").textContent = ""; }
      if (!t.value.trim() || t.value === autoTantou) t.value = autoTantou = j.tantou || "";
    };
    stopJobs = watchJobs(d => {
      jobs = d;
      g("#jobList").innerHTML = [...d.open, ...d.fixed].map(j => `<option value="${esc(j.chuban)}">${esc(zenkana(j.kenmei))}</option>`).join("");
      checkChuban();
    }, () => { g("#hChuban").textContent = "日報を読めませんでした。件名は手で書いてください"; });
    get(ref(db, "zairyo/master/staff")).then(s => {
      const v = s.val() || {};
      staff = Object.keys(v).filter(n => !(v[n] && v[n].hidden)).sort((a, b) => a.localeCompare(b, "ja"));
      g("#staffList").innerHTML = staff.map(n => `<option value="${esc(n)}"></option>`).join("");
    }, () => { });

    /* 品名・数量：こう入る、を下に出す。数が読めない行はオレンジ。
       品物一覧に当てているとき・当てたあとは、当てた行（#mtBox）を出すので、こちらはかくす */
    const preview = () => {
      const text = g("#fItems").value, ls = itemLines(text), ul = g("#iPrev");
      const mst = matcher ? matcher.state(text) : "none";
      ul.hidden = !ls.length || mst === "busy" || mst === "done";
      ul.innerHTML = ls.length ? `<li class="lab">こう入ります${matcher ? "（品物一覧に当てないとき）" : ""}</li>` + ls.map(l => l.qty
        ? `<li><span>${esc(l.spec)}</span><span class="num">×${esc(fmtQty(l.qty))}${esc(l.unit)}</span></li>`
        : `<li class="ask"><span>${esc(l.spec)}</span><span>${l.comma ? "カンマのところが、数かサイズか分かりません。「1500本」のように、カンマなしで書いてください" : "数が書いてありません。行のおわりに「20本」のように書いてください（品物でない行は、メモへ）"}</span></li>`).join("") : "";
      g("#mtGoRow").hidden = !matcher || !ls.length || mst !== "none";
      if (!ls.some(l => !l.qty) || mst === "done") g("#eItems").textContent = "";
      zkDraw();
    };
    /* ---------- 工場の在庫から出す（12/4 持ち主：ボルトの注文の3分の2は LINE・電話） ----------
       品物の行のうち、工場の在庫と同じ品物に「工場に在庫あり（残り○組）」と「在庫から出す」。出した分は材料屋に注文しない（のこりだけ注文）。
       全部在庫から出すときは、注文先はえらばなくてよい（材料屋への注文は作らない） */
    const zkPick = new Map();
    const zkKey = (l, iid) => `${l.spec}|${l.unit}|${iid}`;
    /** 注文の品物と同じ在庫の品物で、残りのあるもの → [{ l, m: [番号, 品物] }]。同じ品物が両方の工場にあれば、工場ごとに1つ（12/25） */
    const zkRows = (z, ls) => ls.flatMap(l => zkMatches(z, l).filter(([, x]) => Number(x.qty) > 0).map(m => ({ l, m })));
    /** ほかの工場から出すとえらんだ数をひいた、注文の行 */
    const zkRestLine = (l, iid) => ({ ...l, qty: Number(l.qty) - zkMatches(zkForOrder(zaiko.getZ()), l).reduce((t, [i]) => t + (i === iid ? 0 : zkPick.get(zkKey(l, i)) || 0), 0) });
    const zkRowOf = k => zkRows(zkForOrder(zaiko.getZ()), curLines()).find(({ l, m }) => zkKey(l, m[0]) === k) || {};
    const curLines = () => {
      const text = g("#fItems").value, mst = matcher ? matcher.state(text) : "none";
      if (mst === "busy") return [];
      return mst === "done" ? matcher.lines() : itemLines(text).filter(l => l.qty && l.spec).map(l => ({ spec: l.spec.slice(0, 300), qty: l.qty, unit: l.unit }));
    };
    const zkRest = (l, q, left) => (!(q > 0) ? "数を入れてください" : q > left ? `在庫の残り（${fmtQty(left)}${l.unit}）より多いです`
      : q > Number(l.qty) ? `注文の数（${fmtQty(l.qty)}${l.unit}）より多いです` : q < Number(l.qty) ? `のこり ${fmtQty(Number(l.qty) - q)}${l.unit} は材料屋に注文` : "（全部 在庫から。材料屋には注文しません）");
    function zkDraw() {
      const box = g("#zkLine");
      if (!box) return;
      const z = zaiko && zaiko.getZ ? zkForOrder(zaiko.getZ()) : null;   // 「事務員さんに見せない」品物ははずす（12/10）
      const rows = z ? zkRows(z, curLines()) : [];
      // 同じ品物はないけれど、同じサイズのボルトがある品物（12/4 野村さん：札だけ）
      const near = z ? curLines().map(l => ({ l, nr: zkNear(z, l) })).filter(x => x.nr) : [];
      box.hidden = !rows.length && !near.length;
      if (!rows.length && !near.length) { box.innerHTML = ""; return; }
      box.innerHTML = `<span class="lab">工場の在庫</span><ul class="zk-ll">${rows.map(({ l, m }) => {
        const k = zkKey(l, m[0]), q = zkPick.get(k), on = q != null, left = Number(m[1].qty);
        return `<li><span>${esc(l.spec)} ×${esc(fmtQty(l.qty))}${esc(l.unit)}</span>
          <div class="azrow"><span class="tag zk-tag">${esc(zkPlaceName(m[1]))}に在庫あり（残り ${esc(fmtQty(left))}${esc(m[1].unit)}）</span>
            <button type="button" class="btn zk-want" data-zklw="${esc(k)}" aria-pressed="${on}">${on ? "✓ 在庫から出す" : "在庫から出す"}</button>
            ${on ? `<input class="inp az-q" data-zklq="${esc(k)}" inputmode="decimal" value="${esc(fmtQty(q))}" aria-label="在庫から出す数"><span>${esc(l.unit)}</span>
              <span class="hint" data-zklrest="${esc(k)}">${esc(zkRest(zkRestLine(l, m[0]), q, left))}</span>` : ""}</div></li>`;
      }).join("")}${near.map(({ l, nr }) => `<li><span>${esc(l.spec)} ×${esc(fmtQty(l.qty))}${esc(l.unit)}</span><div class="azrow"><span class="tag zk-tag zk-near">${esc(zkNearText(nr[1], l))}</span></div></li>`).join("")}</ul><p class="hint">在庫から出した分は、材料屋には注文しません。材料費は「単価×数」でこの注番に入ります。現場は、その工場に取りに来ます。</p>`;
    }
    g("#zkLine").addEventListener("click", e => {
      const b = e.target.closest("[data-zklw]");
      if (!b) return;
      const k = b.dataset.zklw, { l, m } = zkRowOf(k);
      if (zkPick.has(k)) zkPick.delete(k);
      else if (l && m) zkPick.set(k, Math.max(0, Math.min(zkRestLine(l, m[0]).qty, Number(m[1].qty))));   // もう1つの工場から出す分をひいた、のこり（12/25）
      zkDraw();
    });
    g("#zkLine").addEventListener("input", e => {
      const inp = e.target.closest("[data-zklq]");
      if (!inp) return;
      const k = inp.dataset.zklq, { l, m } = zkRowOf(k);
      const q = parseFloat(String(inp.value).normalize("NFKC").replace(/[,\s]/g, ""));
      zkPick.set(k, Number.isFinite(q) ? q : 0);
      const h = g(`[data-zklrest="${CSS.escape(k)}"]`);
      if (h && l && m) h.textContent = zkRest(zkRestLine(l, m[0]), Number.isFinite(q) ? q : 0, Number(m[1].qty));
    });
    // 品物一覧に当てる（7-4）。品物一覧がまだ読めていないときは出さない
    const matcher = catalog && catalog.item && catalog.item.size
      ? createMatcher({ box: g("#mtBox"), catalog, splitLine, onState: () => preview() }) : null;

    picker = photoPicker(g("#fPhotos"), photos);

    /* ---------- 7-2：LINE の書き込みを読む・注文先をそろえる ---------- */
    const supHint = (msg, cls = "") => { const h = g("#hSup"); h.textContent = msg; h.className = "hint" + (cls ? " " + cls : ""); };
    const setKibou = v => {
      const date = v !== "最短";
      p.querySelectorAll("[data-kibou]").forEach(x => x.setAttribute("aria-pressed", (x.dataset.kibou === "__date") === date));
      g("#fDate").hidden = !date;
      g("#fDate").value = date ? v : "";
      f.kibou = v;
    };
    const setPlace = id => {
      f.basho = id;
      pickPlace(p, "basho", id, { focus: false });
    };
    /** 知らない注文先のとき：近い材料屋の「○○ にする」と「新しい材料屋として足す」 */
    const showSupPick = m => {
      const pk = g("#supPick");
      f.supRaw = m ? m.raw : "";
      pk.hidden = !m;
      // 材料屋の表が空（まだ読みこめていない）ときは「足す」を出さない（12/10 豫洲短板産業・小野建が2つできた。12/14 野村さん）
      if (m && !Object.keys(supMap).length) { pk.innerHTML = `<p class="hint bad">材料屋の表を読みこめていません。この画面を閉じて、少し待ってから開きなおしてください。</p>`; return; }
      pk.innerHTML = m ? m.near.map(id => `<button type="button" class="btn" data-supset="${esc(id)}">${esc(supMap[id].name)} にする</button>`).join("") +
        `<button type="button" class="linkbtn" data-supnew="${esc(m.clean)}">「${esc(m.clean)}」を新しい材料屋として足す</button>` : "";
    };
    /** えらんだ材料屋の読みかえに、LINE の書き方を足す（次から自動でそろう） */
    const learn = async id => {
      const raw = f.supRaw, s = supMap[id];
      showSupPick(null);
      g("#fSup").value = id;
      const k = aliasToLearn(raw, s, Object.entries(supMap));
      if (!k) { supHint(""); return; }
      const list = [...(Array.isArray(s.alias) ? s.alias : Object.values(s.alias || {})), k];
      await set(ref(db, `zairyo/master/suppliers/${id}/alias`), list);
      s.alias = list;
      supHint(`「${raw}」は、次から「${s.name}」にそろえます`, "ok");
    };
    const addSup = async name => {
      const n = name.trim().slice(0, 40);
      if (!n || !Object.keys(supMap).length) return;
      // 同じ名前の材料屋がもうあれば、足さずにその材料屋にする（「株式会社」「御中」などのちがいは見ない。12/14）
      const same = Object.entries(supMap).find(([, x]) => supKey(x.name).replace(/\s/g, "") === supKey(n).replace(/\s/g, ""));
      if (same && same[1].hidden) { showSupPick(null); supHint(`「${same[1].name}」は、かくしている材料屋にあります。⚙ 設定 →「材料屋」で「出す」にしてから、えらんでください`, "bad"); return; }
      if (same) { await learn(same[0]); return; }
      const order = Math.max(-1, ...Object.values(supMap).map(x => x.order ?? -1)) + 1;
      const r = push(ref(db, "zairyo/master/suppliers"));
      const s = { name: n, to: "御中", app: false, azukari: false, alias: [n], order };
      await set(r, s);
      supMap[r.key] = s;
      const opt = document.createElement("option");
      opt.value = r.key;
      opt.textContent = n;
      g("#fSup").append(opt);
      g("#fSup").value = r.key;
      showSupPick(null);
      supHint(`「${n}」を新しい材料屋として足しました（宛名・読みかえは ⚙ 設定 →「材料屋」で直せます）`, "ok");
    };

    const doParse = () => {
      const text = g("#pasteBox").value, hint = g("#parseHint");
      if (!text.trim()) { hint.textContent = "先に LINE の書き込みをはりつけてください。"; hint.className = "hint bad"; return; }
      const r = parseLineText(text);
      f.src = maskTel(text.trim()).slice(0, SRC_MAX);   // 電話番号は消してからのこす（持ち主 10/13）
      const notes = [];
      // 注文先
      showSupPick(null);
      g("#eSup").textContent = "";
      const m = matchSupplier(r.supplier, Object.entries(supMap));
      if (m.id) {
        g("#fSup").value = m.id;
        supHint(m.how === "fixed" ? `LINE の「${m.raw}」を「${supMap[m.id].name}」にそろえました` : "", m.how === "fixed" ? "ok" : "");
      } else if (m.how === "omakase") {
        g("#fSup").value = "";
        supHint(`LINE に「${m.raw}」とあります。注文先をえらんでください`, "bad");
      } else if (m.how === "unknown") {
        g("#fSup").value = "";
        supHint(Object.keys(supMap).length ? `LINE の「${m.raw}」は、登録にない材料屋です。下のボタンか、上の一覧でえらんでください` : "", "bad");
        showSupPick(m);
      }
      // 注番・件名（日報にある注番なら、日報の件名に入れかわる）・担当（LINE に書いてあれば LINE の名前）
      if (r.chuban) g("#fChuban").value = normalizeChuban(r.chuban);
      if (r.kenmei) g("#fKenmei").value = autoKenmei = r.kenmei;
      checkChuban();
      if (r.tantou) g("#fTan").value = r.tantou.slice(0, 20);
      if (r.chumonsha) g("#fChu").value = r.chumonsha.slice(0, 20);
      // 品名・数量
      if (r.items) {
        g("#fItems").value = r.items;
        if (matcher) matcher.run(g("#fItems").value); else preview();   // はりつけたら、品物一覧に当てる（AI）
      }
      // 納入希望日
      const k = parseKibou(r.kibou);
      if (k) setKibou(k);
      else if (r.kibou) { setKibou(""); notes.push(`納入希望日「${r.kibou}」を読めませんでした。日付をえらんでください`); }
      // 届け先（書いていなければ、いちばん上の届け先のまま）
      const pl = findPlace([r.basho, r.kibou, r.memo, r.items], placeList);
      if (pl) setPlace(pl);
      else if (r.basho) { setPlace(FREE_PLACE); setFree(p, "basho", r.basho); notes.push(`届け先「${r.basho}」は届け先の一覧にないので、「ほか（手で書く）」に入れました。たしかめてください`); }   // 11/27
      // メモ：注文の文にもう入っている行（事務所の決まり文句・えらんだ届け先の文・まわりの「＝＝＝」）は入れない（12/16 野村さん：2回出ていた）
      const cm = cleanMemo(r.memo, { phrases: (info || {}).phrases, placeText: f.basho && f.basho !== FREE_PLACE ? ((places || {})[f.basho] || {}).text : "" });
      g("#fMemo").value = cm.memo;
      const dropped = [cm.phrases ? `決まり文句 ${cm.phrases}行` : "", cm.place ? "届け先の行" : ""].filter(Boolean);
      ph.paint();   // メモに、ほかの届け先の名前があれば知らせる（12/16）
      const got = [g("#fSup").value, r.chuban, r.items].filter(Boolean).length;
      hint.innerHTML = esc(got === 3 ? "読み取りました。下の欄をたしかめてください。" : "一部だけ読み取れました。足りない欄を入れてください。") +
        (k && k !== "最短" ? esc(`（希望日 ${kibouText(k)}）`) : "") + notes.map(n => `<br>${esc(n)}`).join("") +
        (dropped.length ? `<br><span class="muted">${esc(`メモから ${dropped.join("・")}を外しました（注文の文に、もう入っているので）`)}</span>` : "");
      hint.className = "hint " + (got === 3 && !notes.length ? "ok" : "warn");
    };
    g("#doParse").addEventListener("click", doParse);
    g("#pasteBox").addEventListener("paste", () => setTimeout(doParse, 0));

    p.addEventListener("click", e => {
      const k = e.target.closest("[data-kibou]"), b = e.target.closest("[data-basho]");
      const ss = e.target.closest("[data-supset]"), sn = e.target.closest("[data-supnew]");
      if (ss || sn) {
        e.preventDefault();
        (ss ? learn(ss.dataset.supset) : addSup(sn.dataset.supnew)).catch(ex => toast(errorText(ex)));
        g("#eSup").textContent = "";
      } else if (k) {
        const date = k.dataset.kibou === "__date";
        p.querySelectorAll("[data-kibou]").forEach(x => x.setAttribute("aria-pressed", x === k));
        g("#fDate").hidden = !date;
        if (date) { g("#fDate").min = ymd(0); g("#fDate").focus(); }
        f.kibou = date ? "" : "最短";
      } else if (b) {
        f.basho = b.dataset.basho;
        pickPlace(p, "basho", f.basho);
        g("#eBasho").textContent = "";
      }
    });
    p.addEventListener("input", e => { if (onFreeInput(e)) g("#eBasho").textContent = ""; });   // 届け先を手で書く欄（11/27）：見本をかきなおす
    // メモに「東方工場」など、ほかの届け先の名前があって、届け先がいちばん上のままなら知らせる（12/16 野村さん 案A。勝手には切りかえない）
    const ph = wirePlaceHint(p, { attr: "basho", list: () => placeList, cur: () => f.basho, texts: () => [["メモ", g("#fMemo").value]], inputs: "#fMemo" });
    g("#fChuban").addEventListener("change", checkChuban);
    g("#fChuban").addEventListener("input", () => { if (CHUBAN_RE.test(normalizeChuban(g("#fChuban").value))) checkChuban(); });
    g("#fItems").addEventListener("input", () => {
      // 品名を書きかえたら、当てたものはすてる（もう一度「品物一覧に当てる」を押す）
      if (matcher && matcher.active() && matcher.state(g("#fItems").value) === "none") matcher.clear(); else preview();
    });
    g("#mtGo").addEventListener("click", () => { if (matcher) matcher.run(g("#fItems").value); });
    g("#fSup").addEventListener("change", () => {
      g("#eSup").textContent = "";
      // LINE の知らない名前のあとで、一覧からえらんだときも、その材料屋の読みかえに足す
      if (f.supRaw && g("#fSup").value) learn(g("#fSup").value).catch(ex => toast(errorText(ex)));
    });
    g("#fKenmei").addEventListener("input", () => { g("#eKenmei").textContent = ""; });
    g("#fDate").addEventListener("change", e => { f.kibou = e.target.value; });

    g("#lineForm").addEventListener("submit", async e => {
      e.preventDefault();
      const go = g("#lineGo");
      if (go.disabled) return;
      const errs = [];
      const bad = (sel, msg, focus) => { if (sel) g(sel).textContent = msg; errs.push(focus); };
      const supId = g("#fSup").value, sup = supMap[supId];
      const chuban = normalizeChuban(g("#fChuban").value), kenmei = g("#fKenmei").value.trim();
      const itemsText = g("#fItems").value, ls = itemLines(itemsText);
      const mst = matcher ? matcher.state(itemsText) : "none";
      const useRows = mst === "done";   // 品物一覧に当てた行で入れる（当てていない・当てられなかったときは、文の行のまま）
      // 工場の在庫から出す分（12/4）：その数をひいた行だけ材料屋に注文する。全部出すなら、注文先はえらばなくてよい
      const lines0 = ls.length && mst !== "busy" ? (useRows ? matcher.lines() : ls.map(l => ({ spec: l.spec.slice(0, 300), qty: l.qty, unit: l.unit }))) : [];
      const z = zaiko && zaiko.getZ ? zaiko.getZ() : null, outs = [], used = {};
      let zkErr = "";
      const restLines = lines0.map(l => {
        const ms = z ? zkMatches(zkForOrder(z), l).map(m => ({ m, q: zkPick.get(zkKey(l, m[0])) || 0 })).filter(x => x.q > 0) : [];   // 工場ごと（12/25）
        if (!ms.length) return l;
        const sum = ms.reduce((t, x) => t + x.q, 0);
        if (sum > Number(l.qty)) { zkErr = `${l.spec}：在庫から出す数が、注文の数より多いです`; return l; }
        for (const { m, q } of ms) {
          const left = Number(m[1].qty) - (used[m[0]] || 0);
          if (q > left) { zkErr = `${l.spec}：${zkPlaceName(m[1])}の在庫の残り（${fmtQty(left)}${l.unit}）より多いです`; return l; }
          used[m[0]] = (used[m[0]] || 0) + q;
          outs.push({ iid: m[0], q, spec: l.spec, unit: l.unit });
        }
        return { ...l, qty: Number(l.qty) - sum };
      }).filter(l => Number(l.qty) > 0);
      const supNeeded = !lines0.length || restLines.length > 0;
      if (!sup && supNeeded) bad("#eSup", "注文先をえらんでください", "#fSup");
      if (zkErr) bad("#eItems", zkErr, "#zkLine");
      if (!CHUBAN_RE.test(chuban)) { const h = g("#hChuban"); h.textContent = chuban ? "形がちがいます（例 AB26123）" : "注番を入れてください"; h.className = "hint bad"; errs.push("#fChuban"); }
      if (!kenmei) bad("#eKenmei", "工事件名を入れてください", "#fKenmei");
      if (!ls.length) bad("#eItems", "品名・数量を入れてください", "#fItems");
      else if (mst === "busy") bad("#eItems", "AI が品物一覧に当てているところです。少し待ってください", "#mtBox");
      else if (useRows) { const pr = matcher.problem(); if (pr) bad("#eItems", pr, "#mtBox"); }
      else if (ls.some(l => !l.qty)) bad("#eItems", `数が書いてない行が ${ls.filter(l => !l.qty).length}行 あります（オレンジの行）`, "#fItems");
      else if (ls.some(l => !l.spec)) bad("#eItems", "品名のない行があります", "#fItems");
      if (!f.kibou) errs.push("#fDate");
      const place = placeOf(places, f.basho, p, "basho");   // 届け先（手で書いた所も。11/27）
      if (!place) bad("#eBasho", "届け先を書いてください", "[data-freeplace=\"basho\"]");
      if (picker.isBusy()) bad("#eAll", "写真を上げています。少し待ってください", "");
      if (errs.length) {
        const first = errs.find(Boolean);
        if (first) { const el = g(first); el.focus({ preventScroll: true }); el.scrollIntoView({ block: "center" }); }
        if (!f.kibou) toast("納入希望日の日付をえらんでください");
        return;
      }
      g("#eAll").textContent = "";

      const lines = {};
      restLines.forEach((l, i) => {
        lines["l" + String(i + 1).padStart(2, "0")] = l;
      });
      if (photos.length && lines.l01) lines.l01.photos = [...photos];
      // 品物ではない行（当てたときにメモに分けた行）は、メモに足す
      let memo = g("#fMemo").value.trim();
      if (useRows) {
        const add = matcher.noteTexts().filter(t => !memo.includes(t));
        if (add.length) memo = [memo, ...add].filter(Boolean).join("\n");
      }
      const order = !restLines.length ? null : {
        supplier: supId, supplierName: sup.name, to: sup.to || "御中",
        chuban, kenmei, tantou: g("#fTan").value.trim(), chumonsha: g("#fChu").value.trim(),
        kibou: f.kibou, basho: place.basho, bashoText: place.bashoText,
        contacted: false, memo: memo.slice(0, 500),
        status: "wait", lines,
        orderedAt: serverTimestamp(), orderedBy: me.name, orderedByUid: auth.currentUser.uid,
      };
      if (order && f.src) order.src = f.src;   // はりつけた LINE の元の文
      // 材料屋のアプリで受ける材料屋（2回目・2-2）：もう LINE・電話で受けているので、アプリでは「② 届ける」から（持ち主 5A）
      if (order && isAppSup(sup)) Object.assign(order, { supState: "accepted", supVia: "line", supSentAt: serverTimestamp(), supSentBy: me.name, supAcceptedAt: serverTimestamp() });
      go.disabled = true;
      go.textContent = "入れています…";
      // 先に在庫から出す（足りないなどで出せなければ、注文も入れない。出した分はもどす）
      const outIds = [];
      const undoOuts = async () => { for (const id of outIds) await stockBack({ place: zaiko.place, logId: id, z: zaiko.getZ(), me }).catch(() => { }); };
      try {
        for (const o of outs) outIds.push((await stockOut({ place: zaiko.place, iid: o.iid, q: o.q, to: { chuban, kenmei }, me, z, who: g("#fChu").value.trim() })).logId);
      } catch (ex) {
        await undoOuts();
        go.disabled = false;
        go.textContent = "注文を入れる";
        g("#eAll").textContent = `工場の在庫から出せませんでした（${errorText(ex)}）。注文は入れていません`;
        return;
      }
      try {
        const r = order ? push(ref(db, "zairyo/orders")) : null;
        if (r) await set(r, order);
        saved = true;
        // たしかめて入れた当て方を覚える（次から同じ書き方は AI なしで当たる）。覚えられなくても注文は入っている
        if (useRows) await matcher.remember().catch(() => { });
        closeSheet();
        const zkMsg = outs.length ? `工場の在庫から ${outs.length}品 出しました` : "";
        toast(r ? `${sup.name} への注文を入れました（「材料がまだ届いていない」に入ります）${zkMsg ? "。" + zkMsg : ""}` : `${zkMsg}（材料屋への注文はありません）`);
        if (r && onPlaced) onPlaced(r.key);
      } catch (ex) {
        await undoOuts();
        go.disabled = false;
        go.textContent = "注文を入れる";
        throw ex;
      }
    });
    preview();
  }, {
    side: true,
    guard: true,   // 書いたあとに閉じるときは「閉じますか？」（11/2）
    onClose: () => {
      if (stopJobs) stopJobs();
      if (!saved) photos.forEach(deletePhoto);   // 入れずに閉じたら、つけた写真は消す
    },
  });
}
