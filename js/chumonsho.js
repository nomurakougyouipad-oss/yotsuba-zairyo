// 材料屋のアプリの「注文書を見る」（12/24 野村さん）
// - 事務所がメールにつけている注文書の PDF（js/fax.js の faxHTML）と同じ紙を、その場で出す。注文が届いた時点で見られる（事務所は何もしなくてよい）
// - 注文のデータから毎回作るので、事務所が注文を直したら、紙も直したあとの中身になる。日付は、アプリに送った日
// - 会社の名前・決まり文句は ⚙ 設定（/zairyo/officeInfo）を読む。材料屋が読めるルールがまだのときは、下の控えを使う
// - 加工品・めっきは、事務所が自分で作った注文書をつけているので出さない（chumon.js の orderPdf。メールと同じ）
import { ref, get } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db } from "./firebase.js";
import { esc, toast } from "./common.js";
import { orderPdf } from "./chumon.js";
import { faxHTML, printHTML } from "./fax.js";
import { htmlToPdf, pdfName, downloadBlob, loadPdfLibs } from "./pdf.js";

const HIKAE = {
  company: { name: "株式会社よつば建設工業", zip: "791-3131", addr: "愛媛県伊予郡松前町大字北川原1142-1", tel: "089-994-5162", fax: "089-994-5163", url: "https://yotsuba-official.com/" },
  phrases: "現品に注番・件名のラベリングをお願いいたします\n金額・納品日を早めにお知らせください\n納品書類は松前工場事務所2Fまでお届けください",
};
let infoP = null;
/** 会社の名前・決まり文句（1回だけ読む。読めない・4秒返事がないときは控え） */
function officeInfo() {
  if (!infoP) {
    const one = k => Promise.race([
      get(ref(db, `zairyo/officeInfo/${k}`)).then(s => s.val(), () => null),
      new Promise(r => setTimeout(() => r(null), 4000)),
    ]);
    infoP = Promise.all([one("company"), one("phrases")]).then(([c, p]) => ({ company: c || HIKAE.company, phrases: p ?? HIKAE.phrases }));
  }
  return infoP;
}

/** 注文書を出せる注文か（取り消し・加工品・めっきは出さない） */
export const hasPaper = o => orderPdf(o) && o.status !== "cancelled";

/** 注文書を、画面いっぱいに出す */
export async function openPaper(o) {
  const day = new Date(o.supSentAt || o.orderedAt || Date.now());
  const html = faxHTML(o, null, await officeInfo(), { mail: true, day });
  const back = document.activeElement;
  const d = document.createElement("div");
  d.className = "paperbox";
  d.setAttribute("role", "dialog");
  d.setAttribute("aria-modal", "true");
  d.setAttribute("aria-label", "注文書");
  d.innerHTML = `<div class="paper-bar"><b>注文書　${esc(o.chuban || "")}</b>
      <span class="row"><button type="button" class="btn primary" data-pdf>PDF を保存</button><button type="button" class="btn" data-print>印刷</button><button type="button" class="x" data-x aria-label="閉じる">×</button></span></div>
    <div class="paper-area"><div class="paper-fit"><iframe title="注文書 ${esc(o.chuban || "")}" tabindex="-1"></iframe></div></div>`;
  const f = d.querySelector("iframe"), fit = d.querySelector(".paper-fit"), area = d.querySelector(".paper-area");
  const W = 794;   // A4 の横（96dpi）。画面がせまければ、紙ごと小さくする
  const size = () => {
    const doc = f.contentDocument, h = Math.max(1123, doc && doc.documentElement ? doc.documentElement.scrollHeight : 0);
    const k = Math.min(1, (area.clientWidth - 24) / W);
    f.style.height = h + "px";
    f.style.transform = `scale(${k})`;
    fit.style.width = W * k + "px";
    fit.style.height = h * k + "px";
  };
  const close = () => {
    d.remove();
    removeEventListener("resize", size);
    document.removeEventListener("keydown", onKey, true);
    if (back && document.contains(back)) back.focus({ preventScroll: true });
  };
  const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } };
  d.addEventListener("click", async e => {
    if (e.target.closest("[data-x]") || e.target === area) { close(); return; }
    if (e.target.closest("[data-print]")) { printHTML(html); return; }
    const b = e.target.closest("[data-pdf]");
    if (!b || b.disabled) return;
    b.disabled = true; b.textContent = "作っています…";
    try { downloadBlob(await htmlToPdf(html, { label: `注文書　${o.chuban || ""}` }), pdfName("注文書", o.chuban, o.supplierName, day)); }
    catch (ex) { toast("PDF を作れませんでした。もう一度押すか、「印刷」から保存してください"); }
    b.disabled = false; b.textContent = "PDF を保存";
  });
  document.addEventListener("keydown", onKey, true);
  addEventListener("resize", size);
  f.onload = size;
  f.srcdoc = html;
  document.body.append(d);
  size();
  d.querySelector("[data-x]").focus();
  loadPdfLibs().catch(() => { });   // 「PDF を保存」がすぐできるように、先に読んでおく
}
