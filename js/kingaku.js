// 納品書の金額を入れる欄（事務所の注文の画面と、材料屋のアプリで同じもの。2-4・10/16）
// - 品物ごとに Kg・¥/kg（書かなくてもよい。入れると金額と単価が自動で出る。見積の返事と同じ）・単価（入れると金額＝単価×数）
// - 合計（税抜）は、手で入れていなければ品物の金額の合計。納品書の番号（あれば）・日付
// - はじめに入れておく値：直すときは前の納品書の値。新しく入れるときは見積の単価（qprice）
// - 11/4（OS26315：取りこんだ納品書の5行を、手でもう一度入れて2回数えた）：もう納品書で入っている品物（done）は、
//   「納品書で入っています」と出して、金額の計算と明細に入れない（「それでも入れる」で入れられる）。
//   合計を手で入れて、その品物の分までふくめていたら止める
// - 12/12（③ 野村さん・事務員さん「丸棒・平板は来たのにメッシュはまだ」）：事務所が品物2つ以上の「まだ」の注文に新しい納品書を入れるとき（pick）は、
//   品物ごとに「この納品書にのっている」チェックと「届いた数」。チェックした品物だけ「届いた」（数が足りなければ一部届いた）。
//   のっていない品物は「まだ」のまま。その場で「取り消す」もできる（入れるときにいっしょに書く）。材料屋のアプリ・直すときは今までどおり
// - 1/2（野村さん）：材料屋のアプリは sup:true。¥/kg の上で「¥/kg」か「¥/個」をえらべる（¥/個＝1個・1本・1枚あたり。金額＝¥/個×数）・重さの計算の字・メモ（memo:true）。
//   単価を手で入れたら、¥/kg は消して単価のほうを使う（あとから入れたほうが勝つ）。事務所の画面は今までどおり
import { esc } from "./common.js";
import { lineText, ymd, fmtQty } from "./tanomu.js";
import { toPrice, yen, azkText, lineStates, CX_WHY } from "./chumon.js";

const comma = n => (n == null || n === "" ? "" : Number(n).toLocaleString("ja-JP", { maximumFractionDigits: 2 }));
const round2 = n => Math.round(n * 100) / 100;

/** 欄。o＝注文、slip＝前の納品書（直すとき）、date＝はじめの日付（なければ今日）
 *  done＝もう納品書で入っている品物 {品物id: {text: どの納品書か, amount: その金額}}（事務所の新しい納品書のときだけ） */
export function slipFormHTML(o, { slip = null, date = "", done = {}, pick = false, sup = false, memo = null, kgText = {} } = {}) {
  // 取り消した品物（12/11）は出さない。ただし少しでも届いていた品物と、前の納品書に入っている品物は出す
  const lines = Object.entries(o.lines || {}).filter(([lid, l]) => !l.cx || (slip && slip.rows && slip.rows[lid]) || Object.values(o.got || {}).some(g => g && g.line === lid));
  const rows = (slip && slip.rows) || {};
  // pick（12/12）：はじめのチェック。「届いた」を押した品物があれば、その品物（納品書がまだの分）。なければ、まだの品物全部（ほかの納品書で入っている品物はのぞく）
  const ls = pick ? Object.fromEntries(lineStates(o).map(x => [x.lid, x])) : {};
  // 一部だけ届いた品物は、のこりの分がこれから納品書で来るので「もう納品書で入っている」にしない
  if (pick) done = Object.fromEntries(Object.entries(done).filter(([lid]) => !(ls[lid] && ls[lid].st === "p")));
  const open = pick ? lines.filter(([lid]) => !done[lid] && ls[lid]).map(([lid]) => lid) : [];
  const byBtn = lid => Object.values(o.got || {}).some(g => g && g.line === lid && !g.sid && !g.ps);
  let on = new Set(open.filter(lid => ls[lid].st !== "w" && byBtn(lid)));
  if (!on.size) on = new Set(open.filter(lid => ls[lid].st === "w" || ls[lid].st === "p"));
  if (!on.size) on = new Set(open);
  const restOf = x => (x.st === "p" ? Math.max(0, x.want - x.got) : x.want);
  const qp = !slip && lines.some(([, l]) => l.qprice != null);
  // 直すとき：合計が品物の金額の合計とちがえば、手で入れた合計のまま
  const sum = Object.values(rows).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const manual = slip && slip.amount != null && slip.amount !== sum;
  return `
    <div class="slipform stack${sup ? " supform" : ""}" data-slipform>
      ${qp ? '<p class="hint">見積の単価を入れてあります。納品書とちがえば直してください。</p>' : ""}
      ${Object.keys(done).length ? `<p class="warn">同じ品物が、もう納品書で入っています（${Object.keys(done).length}品）。2回数えないように、その品物は入れません。</p>` : ""}
      <div class="arows">
        <div class="arow head" aria-hidden="true"><span>品物</span><span>Kg</span><span>${sup ? "¥/kg・¥/個" : "¥/kg"}</span><span>単価</span><span>金額</span></div>
        ${lines.map(([lid, l]) => { const r = rows[lid] || {}, pr = slip ? r.price : l.qprice, dn = done[lid], x = ls[lid], pk = !!(pick && x), off = pk && !dn && !on.has(lid), dis = dn || off ? " disabled" : "";
          const u = esc(l.unit || ""), rest = pk ? restOf(x) : 0, wt = pk && (x.st === "w" || x.st === "p");
          // pick：チェック（この納品書にのっている）・届いた数・のっていないときの「取り消す」「品名・数を直す」（12/12）
          const pkHTML = !pk ? "" : `<label class="a-ck"><input type="checkbox" data-s="on"${!dn && on.has(lid) ? " checked" : ""}${dn ? " disabled" : ""} aria-label="${esc(l.spec)} はこの納品書にのっている"><span>${esc(lineText(l) + azkText(l))}</span></label>
            <span class="a-qty"><span>届いた数</span><input class="inp num sm" data-s="qty" inputmode="decimal" value="${esc(fmtQty(rest))}" aria-label="${esc(l.spec)} の届いた数"${dis}><span>${u}</span>${x.st === "p" ? `<span class="hint">（前に ${esc(fmtQty(x.got))}${u} 届いている）</span>` : x.st === "a" ? '<span class="hint">（もう「届いた」）</span>' : ""}</span>
            ${wt ? `<span class="a-offnote">この納品書にない → まだのまま<button type="button" class="linkbtn" data-acx>${x.st === "p" ? "のこりを取り消す" : "取り消す"}</button><button type="button" class="linkbtn" data-oedit>品名・数を直す</button></span>
            <span class="a-cxbox">${x.st === "p" ? "のこりを取り消す" : "取り消す"}：<select class="inp sm" data-s="cxwhy" aria-label="取り消すわけ">${Object.entries(CX_WHY).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select><button type="button" class="linkbtn muted" data-acxno>やめる</button></span>` : ""}`;
          return `<div class="arow${dn ? " done" : ""}${pk ? " pk" : ""}${off ? " off" : ""}" data-lid="${esc(lid)}" data-qty="${esc(String(l.qty))}"${dn ? ` data-done="1" data-doneamt="${esc(String(dn.amount ?? 0))}"` : ""}${pk ? ` data-pick="1" data-st="${x.st}" data-rest="${esc(String(rest))}"` : ""}>
          <span class="a-spec">${pk ? pkHTML : esc(lineText(l) + azkText(l))}${l.azkQty > 0 ? '<span class="hint a-az">預かりの分は、いつもの納品書と同じ書き方で入れてください（0円なら 0）</span>' : ""}
            ${dn ? `<span class="hint warn a-done">納品書で入っています（${esc(dn.text)}）<button type="button" class="linkbtn" data-undone>それでも入れる</button></span>` : ""}${kgText[lid] ? `<span class="hint a-omosa">${esc(kgText[lid])}</span>` : ""}</span>
          <label class="a-cell"><span class="a-lab">Kg</span><input class="inp num" data-s="kg" inputmode="decimal" placeholder="Kg" aria-label="${esc(l.spec)} の重さ（Kg）" value="${esc(r.kg == null ? "" : String(r.kg))}"${dis}></label>
          ${sup ? `<div class="a-cell a-per"><select class="inp" data-s="per" aria-label="${esc(l.spec)} の値段のつけ方"><option value="kg">¥/kg</option><option value="ko">¥/個</option></select>` : '<label class="a-cell"><span class="a-lab">¥/kg</span>'}<input class="inp num" data-s="perKg" inputmode="decimal" placeholder="¥/kg" aria-label="${esc(l.spec)} の kg あたりの値段" value="${esc(comma(r.perKg))}"${dis}>${sup ? "</div>" : "</label>"}
          <label class="a-cell"><span class="a-lab">単価</span><input class="inp num" data-s="price" inputmode="decimal" placeholder="単価" aria-label="${esc(l.spec)} の単価" value="${esc(dn ? "" : comma(pr))}"${dis}></label>
          <span class="num a-amt" data-s="amount"></span></div>`; }).join("")}
      </div>
      <span class="hint">Kg と ¥/kg は、書かなくてもかまいません。入れると、金額と単価が自動で出ます。単価を入れると、金額（単価×数）が出ます。合計だけでもかまいません。</span>
      <div class="atotal"><label>合計（税抜）<span class="req">必ず</span></label>
        <div class="yen-in"><input class="inp num" data-s="total" inputmode="numeric" placeholder="0" aria-label="合計（税抜）" value="${manual ? esc(yen(slip.amount)) : ""}"${manual ? ' data-manual="1"' : ""}><span>円</span></div></div>
      <div class="two">
        <div class="field"><label>納品書の番号（あれば）</label><input class="inp" data-s="no" maxlength="40" autocomplete="off" value="${esc((slip && slip.no) || "")}"></div>
        <div class="field"><label>日付</label><input class="inp" type="date" data-s="date" value="${esc((slip && slip.date) || date || ymd(0))}"></div>
      </div>${memo != null ? `
      <div class="field"><label>メモ（任意）</label><textarea class="inp" data-s="memo" rows="2" maxlength="200" placeholder="よつば建設工業に伝えたいこと">${esc(memo)}</textarea></div>` : ""}
      <p class="err" data-s="err" role="alert"></p>
    </div>`;
}

/** 1行：Kg と ¥/kg があれば 金額＝Kg×¥/kg・単価＝金額÷数。なければ 金額＝単価×数。合計は、手で入れていなければ金額の合計 */
export function calcSlipForm(box, changed) {
  let sum = 0, any = false;
  box.querySelectorAll(".arow[data-lid]").forEach(r => {
    const g = a => r.querySelector(`[data-s="${a}"]`), qi = g("qty"), q = qi ? toPrice(qi.value) || 0 : Number(r.dataset.qty) || 0;   // 数は「届いた数」の欄（12/12。あれば）
    if (r.dataset.done || r.classList.contains("off")) { g("amount").textContent = ""; return; }   // もう納品書で入っている品物（11/4）・この納品書にない品物（12/12）
    const per = g("per");   // 材料屋のアプリだけ（1/2）
    if (per) {
      // あとから入れたほうを使う：単価を手で入れたら ¥/kg（¥/個）は消す。自動で出した単価は、もとの数がなくなったら消す
      if (changed === g("price")) { delete changed.dataset.drv; if (g("perKg").value.trim()) { g("perKg").value = ""; g("kg").dataset.auto = "1"; } }
      const ko = per.value === "ko";
      r.classList.toggle("ko", ko);
      g("perKg").placeholder = ko ? "¥/個" : "¥/kg";
      const base = toPrice(g("perKg").value), w = toPrice(g("kg").value), ok = base != null && base >= 0 && (ko || w != null);
      if (!ok && g("price").dataset.drv) { g("price").value = ""; delete g("price").dataset.drv; }
      if (ok && ko) { g("price").value = comma(base); g("price").dataset.drv = "1"; }
      else if (ok && q) { g("price").value = comma(round2(Math.round(w * base) / q)); g("price").dataset.drv = "1"; }
    }
    const kg = per && per.value === "ko" ? null : toPrice(g("kg").value), pk = toPrice(g("perKg").value);
    let amount = null;
    if (kg != null && pk != null) {
      amount = Math.round(kg * pk);
      if (changed && r.contains(changed) && (changed.dataset.s === "kg" || changed.dataset.s === "perKg") && q) g("price").value = comma(round2(amount / q));
    } else {
      const pr = toPrice(g("price").value);
      if (pr != null) amount = Math.round(pr * q);
    }
    g("amount").textContent = amount != null ? yen(amount) + "円" : "";
    if (amount != null) { sum += amount; any = true; }
  });
  const t = box.querySelector('[data-s="total"]');
  if (changed === t) { if (t.value.trim()) t.dataset.manual = "1"; else delete t.dataset.manual; }
  if (!t.dataset.manual) t.value = any ? yen(sum) : "";
}

/** 入れたら計算する（はじめにも1回。見積の単価・前の納品書の値で金額を出しておく） */
export function wireSlipForm(box, onInput) {
  calcSlipForm(box);
  const setOn = (r, on) => {   // チェック（この納品書にのっている）を入れる・外す（12/12）
    r.classList.toggle("off", !on);
    r.querySelectorAll('input:not([data-s="on"])').forEach(i => { i.disabled = !on; });
    if (on) { delete r.dataset.cx; r.classList.remove("cxp"); }
  };
  box.addEventListener("change", e => {
    const ck = e.target.closest('[data-s="on"]');
    if (!ck) return;
    setOn(ck.closest(".arow"), ck.checked);
    calcSlipForm(box);
    if (onInput) onInput();
  });
  box.addEventListener("click", e => {
    const cx = e.target.closest("[data-acx],[data-acxno]");   // のっていない品物を、その場で取り消す・やめる（12/12。入れるときにいっしょに書く）
    if (cx) {
      const r = cx.closest(".arow");
      if ("acx" in cx.dataset) { r.dataset.cx = "1"; r.classList.add("cxp"); } else { delete r.dataset.cx; r.classList.remove("cxp"); }
      if (onInput) onInput();
      return;
    }
    // 「それでも入れる」：もう納品書で入っている品物も入れる（べつに届いた分など。11/4）
    const b = e.target.closest("[data-undone]");
    if (!b) return;
    const r = b.closest(".arow");
    delete r.dataset.done;
    r.classList.remove("done");
    r.querySelectorAll("input").forEach(i => { i.disabled = false; });
    const ck = r.querySelector('[data-s="on"]');
    if (ck) { ck.checked = true; setOn(r, true); }
    b.closest(".a-done").remove();
    calcSlipForm(box);
    if (onInput) onInput();
  });
  box.addEventListener("input", e => {
    if (!e.target.matches("[data-s]")) return;
    calcSlipForm(box, e.target);
    box.querySelector('[data-s="err"]').textContent = "";
    if (onInput) onInput();
  });
}

/** 欄から納品書を読む → { slip: {no, date, amount, rows} } か { err, focus }
 *  pick の欄（12/12）は、{ slip, lines: { 品物id: 届いた数 }（チェックした品物）, cancel: { 品物id: 取り消すわけ } } */
export function readSlipForm(box, o) {
  const rows = {}, pick = !!box.querySelector(".arow[data-pick]"), lines = {}, cancel = {};
  let doneAmt = 0, picks = 0;
  for (const r of box.querySelectorAll(".arow[data-lid]")) {
    const l = (o.lines || {})[r.dataset.lid];
    if (!l) continue;
    if (r.dataset.done) { doneAmt += Number(r.dataset.doneamt) || 0; continue; }   // もう納品書で入っている品物（11/4）
    const g = a => r.querySelector(`[data-s="${a}"]`), x = {};
    let q = Number(l.qty);
    if (r.dataset.pick) {   // この納品書にのっている品物と、届いた数（12/12）
      picks++;
      if (r.classList.contains("off")) { if (r.dataset.cx) cancel[r.dataset.lid] = g("cxwhy").value; continue; }
      q = toPrice(g("qty").value);
      if (q == null || !(q > 0)) return { err: "届いた数を入れてください（0より大きい数）", focus: g("qty") };
      lines[r.dataset.lid] = q;
    }
    const ko = g("per") && g("per").value === "ko";   // ¥/個（材料屋のアプリ。1/2）：単価だけを入れる（kg・perKg は入れない）
    if (ko && g("perKg").value.trim() && !(toPrice(g("perKg").value) >= 0)) return { err: "数でない所があります（¥/個）", focus: g("perKg") };
    for (const k of ko ? ["price"] : ["kg", "perKg", "price"]) {
      const s = g(k).value.trim();
      if (!s) continue;
      const n = toPrice(s);
      if (n == null || n < 0) return { err: "数でない所があります（Kg・¥/kg・単価）", focus: g(k) };
      x[k] = n;
    }
    const at = g("amount").textContent.trim();
    if (!at) continue;   // 金額が出ていない品物は、明細に入れない（Kg だけ、など）
    rows[r.dataset.lid] = { spec: l.spec + (l.note ? " " + l.note : ""), qty: q, unit: l.unit, ...x, amount: toPrice(at) };
  }
  if (pick && picks && !Object.keys(lines).length) return { err: "この納品書にのっている品物にチェックしてください（のっていない品物は、チェックを外すと「まだ」のまま）", focus: box.querySelector('.arow[data-pick] [data-s="on"]:not(:disabled)') || box.querySelector('[data-s="total"]') };
  const tEl = box.querySelector('[data-s="total"]'), total = toPrice(tEl.value);
  if (total == null) return { err: "合計（税抜）を入れてください（品物ごとの単価を入れると、自動で出ます）", focus: tEl };
  const sum = Object.values(rows).reduce((t, x) => t + (Number(x.amount) || 0), 0);
  if (doneAmt > 0 && tEl.dataset.manual) {   // 2回数えない（11/4）
    if (Math.abs(total - (sum + doneAmt)) <= 1) return { err: `合計に、もう納品書で入っている品物の分（${yen(doneAmt)}円）が入っているようです。のこりの品物の分（${yen(sum)}円）にしてください`, focus: tEl };
    if (!Object.keys(rows).length) return { err: "もう納品書で入っている品物があるので、合計だけでは入れられません。入れる品物の単価を入れてください（のこりの品物だけの合計になります）", focus: tEl };
  }
  const date = box.querySelector('[data-s="date"]').value;
  const slip = { no: box.querySelector('[data-s="no"]').value.trim().slice(0, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : ymd(0), amount: Math.round(total), rows };
  return pick ? { slip, lines, cancel } : { slip };
}

/** pick の欄の、ボタンに出す短い字（「2品が届いた・1品はまだ」「全部届いた（3品）」。pick でなければ ""）（12/12） */
export function pickText(box) {
  const rs = [...box.querySelectorAll(".arow[data-pick]")].filter(r => !r.dataset.done);
  const on = rs.filter(r => !r.classList.contains("off"));
  if (!on.length) return "";
  const wait = r => r.dataset.st === "w" || r.dataset.st === "p";
  const cx = rs.filter(r => r.classList.contains("off") && r.dataset.cx).length;
  const off = rs.filter(r => r.classList.contains("off") && !r.dataset.cx && wait(r)).length;
  const part = on.filter(r => { const q = toPrice(r.querySelector('[data-s="qty"]').value); return wait(r) && q != null && q < Number(r.dataset.rest); }).length;
  if (!off && !cx && !part) return `${rs.some(r => r.dataset.st === "a" || r.dataset.st === "p") ? "のこりが全部届いた" : "全部届いた"}（${on.length}品）`;
  return `${on.length}品が届いた${part ? `（うち${part}品は一部）` : ""}${off ? `・${off}品はまだ` : ""}${cx ? `・${cx}品は取り消し` : ""}`;
}

/** 明細の1行の文（見せるとき）：「SS400 …　×4枚　120kg × 100円/kg　@3,000　12,000円」 */
export const slipRowText = r => `${r.spec}${r.qty != null ? "　×" + comma(r.qty) + (r.unit || "") : ""}${r.kg != null && r.perKg != null ? `　${comma(r.kg)}kg × ${comma(r.perKg)}円/kg` : ""}${r.price != null ? "　@" + comma(r.price) : ""}　${yen(r.amount)}円`;
