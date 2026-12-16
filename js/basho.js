// 届け先のボタン（⚙ 設定の届け先の一覧）＋「ほか（手で書く）」（11/27 事務員さん：たまに他社など）
// - 事務所の画面で使う（依頼から注文する・LINE・電話の注文・加工品・見積から注文する）。現場のスマホの届け先のボタンは今のまま（下の「届け先の知らせ」だけ、現場のスマホでも使う。12/16）
// - 手で書いた字は、届け先の名前（basho）になり、注文の文の納入場所は「○○まで納入お願いいたします」（chumon.js freePlace）
import { esc } from "./common.js";
import { FREE_PLACE, PLACE_MAX, freePlace, listPlace } from "./chumon.js";
import { PLACE_DOC_LINE } from "./line-parse.js";

const prevText = v => {
  const p = freePlace(v);
  return p ? `注文の文には「納入場所　${esc(p.bashoText)}」と出ます` : `届け先を書いてください（${PLACE_MAX}字まで。住所も書けます）`;
};

/** ボタンの並び＋書く欄。attr＝ボタンの data の名前（例 "basho" → data-basho）、cur＝えらんでいる届け先の番号（手で書く は FREE_PLACE）、free＝書いた字 */
export function placePickHTML(placeList, cur, { attr = "basho", free = "", id = "" } = {}) {
  return `<div class="pick"${id ? ` id="${id}"` : ""}>${placeList.map(([pid, p]) => `<button type="button" data-${attr}="${esc(pid)}" aria-pressed="${pid === cur}">${esc(p.name)}</button>`).join("")}<button type="button" data-${attr}="${FREE_PLACE}" aria-pressed="${cur === FREE_PLACE}">ほか（手で書く）</button></div>
    <div class="free-place" data-freebox="${attr}"${cur === FREE_PLACE ? "" : " hidden"}>
      <input class="inp" data-freeplace="${attr}" maxlength="${PLACE_MAX}" value="${esc(free)}" placeholder="例 ○○株式会社 △△工場" aria-label="届け先を書く" autocomplete="off">
      <p class="hint" data-freeprev="${attr}">${prevText(free)}</p>
    </div>`;
}
/** ボタンを押したとき：えらんだ印をつけかえて、書く欄を出す・かくす */
export function pickPlace(root, attr, val, { focus = true } = {}) {
  root.querySelectorAll(`[data-${attr}]`).forEach(x => x.setAttribute("aria-pressed", x.dataset[attr] === val));
  const box = root.querySelector(`[data-freebox="${attr}"]`);
  if (!box) return;
  box.hidden = val !== FREE_PLACE;
  if (!box.hidden && focus) box.querySelector("input").focus();
}
/** 書く欄に書いたとき（input のできごと）：見本をかきなおす。書く欄でなければ false */
export function onFreeInput(e) {
  const t = e.target && e.target.closest ? e.target.closest("[data-freeplace]") : null;
  if (!t) return false;
  const pv = t.parentElement.querySelector("[data-freeprev]");
  if (pv) pv.innerHTML = prevText(t.value);
  return true;
}
/** 書く欄に字を入れる（LINE の届け先が一覧になかったとき など） */
export function setFree(root, attr, text) {
  const inp = root.querySelector(`[data-freeplace="${attr}"]`);
  if (!inp) return;
  inp.value = String(text || "").slice(0, PLACE_MAX);
  onFreeInput({ target: inp });
}
/** えらんだ届け先 → { basho, bashoText }。手で書く で空なら null */
export function placeOf(places, val, root, attr) {
  if (val === FREE_PLACE) {
    const inp = root.querySelector(`[data-freeplace="${attr}"]`);
    return freePlace(inp ? inp.value : "");
  }
  return listPlace((places || {})[val]);
}

/* ---------- 届け先の知らせ（12/16 野村さん 案A・YY23018 東方工場） ----------
   メモなどに、ほかの届け先の名前（「東方工場」「東方」など）があって、届け先がいちばん上（松前工場）のままなら、
   「メモに「東方工場」とあります。届け先を東方工場にしますか？［東方工場にする］［このまま］」と知らせる。勝手には切りかえない。
   書類の送り先の行（「納品書類は松前工場事務所2Fまで」など）は見ない。届け先の名前はコードに書かない（⚙ 設定の届け先の一覧から） */
const nfkc = s => String(s ?? "").normalize("NFKC");
/** さがす言葉：届け先の名前と、「工場・現場・事務所・倉庫」をとった名前（2字から。「東方工場」→「東方工場」「東方」） */
const hintWords = name => { const n = nfkc(name).trim(), s = n.replace(/(工場|現場|事務所|倉庫)$/, ""); return n ? (s !== n && s.length >= 2 ? [n, s] : [n]) : []; };
/** 知らせる届け先 → { id, name, label, word } か null。
 *  list＝[[id, p]]（並び順・かくしたのはのぞく）、cur＝えらんでいる届け先、texts＝[[ラベル（例 "メモ"）, 文]]、skip＝「このまま」にした届け先の番号 */
export function placeHintOf(list, cur, texts, skip = []) {
  if (!list || list.length < 2 || cur !== list[0][0]) return null;
  for (const [label, t] of texts || []) {
    for (const line of nfkc(t).split(/\r?\n/)) {
      if (!line.trim() || PLACE_DOC_LINE.test(line)) continue;
      let best = null;   // 行の中で、いちばん前に出てくる届け先
      for (const [id, p] of list.slice(1)) {
        if (skip.includes(id)) continue;
        for (const w of hintWords(p.name)) { const i = line.indexOf(w); if (i >= 0 && (!best || i < best.i)) best = { i, id, name: p.name, label, word: w }; }
      }
      if (best) return { id: best.id, name: best.name, label: best.label, word: best.word };
    }
  }
  return null;
}
/** 知らせの HTML（なければ ""）。attr＝届け先のボタンの data の名前 */
export function placeHintHTML(h, attr) {
  if (!h) return "";
  return `<div class="place-hint" role="status"><p class="hint warn">${esc(h.label)}に「${esc(h.word)}」とあります。届け先を${esc(h.name)}にしますか？</p>
    <div class="row"><button type="button" class="btn" data-phyes="${esc(attr)}" data-pid="${esc(h.id)}">${esc(h.name)}にする</button><button type="button" class="btn" data-phno="${esc(attr)}" data-pid="${esc(h.id)}">このまま</button></div></div>`;
}
/** 知らせをつなぐ（画面に1つの届け先のとき）。知らせは root の中の [data-phbox="attr"] に出す。
 *  list()・cur()・texts() は今の届け先の一覧・えらんでいる届け先・見る文。inputs＝書いたら知らせをかきなおす欄（CSS の書き方）。
 *  choose(id)＝「○○にする」で届け先を変える（なければ、その届け先のボタン .pick [data-attr] を押す＝今までのボタンの動きのまま）。
 *  返り値 { paint（かきなおす）, html（今の知らせの HTML） } */
export function wirePlaceHint(root, { attr, list, cur, texts, inputs = "", choose = null }) {
  const skip = [];
  const html = () => placeHintHTML(placeHintOf(list(), cur(), texts(), skip), attr);
  const paint = () => { const box = root.querySelector(`[data-phbox="${attr}"]`); if (box) box.innerHTML = html(); };
  root.addEventListener("click", e => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    const y = t.closest(`[data-phyes="${attr}"]`), n = t.closest(`[data-phno="${attr}"]`);
    if (y) {
      if (choose) choose(y.dataset.pid);
      else { const b = root.querySelector(`.pick [data-${attr}="${CSS.escape(y.dataset.pid)}"]`); if (b) b.click(); }
    } else if (n) skip.push(n.dataset.pid);
    if (y || n || t.closest(`.pick [data-${attr}]`)) setTimeout(paint, 0);   // ボタンの動き（届け先を変える）がすんでから
  });
  if (inputs) for (const ev of ["input", "change"]) root.addEventListener(ev, e => { if (e.target && e.target.closest && e.target.closest(inputs)) paint(); });
  return { paint, html };
}
