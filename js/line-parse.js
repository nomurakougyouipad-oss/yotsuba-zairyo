// LINE の注文の書き込みを読む（11章 7-2。試作の parseLine・matchSup と同じ考え方）
// - 「注文先」「注番」「品名」「納入希望日」「納品場所」「注文者」「担当者」などの見出しで分ける。見出しのない行はメモ
// - 12/21（野村さん・YY26097）：「工事番号　YY26097」も注番の見出しとして読む（前は見出しにならず、メモに入っていた）
// - 注文先の名前は、登録の材料屋の名前と読みかえ（設定の材料屋 → 読みかえ）でそろえる。知らない名前は勝手に足さない
// - 届け先・材料屋の名前はコードに書かない（データベースの表から読む）
// - 12/23（野村さん・事務員さん）：見積依頼・加工品の「文を貼ってまとめて入れる」（parseItemsText）。AI は使わず、書いたままの字で品物の行に分ける
// - このファイルは画面を持たない（js/line-chumon.js・js/kakou.js から使う）

const nfkc = s => String(s ?? "").normalize("NFKC");
const clean = s => nfkc(s).replace(/[\t　]/g, " ").replace(/\s+/g, " ").trim();

/** 「佐藤（090-1234-5678）」→ 名前だけ。電話番号は名前に入れない（元の文には残る） */
const nameOnly = v => v.replace(/[(（]\s*[0-9\-－ー‐ ]{6,}\s*[)）]/g, " ").replace(/\b0[0-9]{1,4}-?[0-9]{1,4}-?[0-9]{3,4}\b/g, " ").replace(/\s+/g, " ").trim();

/* ---------- 電話番号を消す（のこす「LINE の元の文」から。持ち主 10/13） ----------
   0 ではじまる10〜11けた（+81 ではじまるものも）。区切りの「-」「ー」・空白・かっこ、全角の数字も見る。
   日付（2026-10-13）や注番（AB26123）、寸法などは 0 ではじまらないか、けたが合わないので消さない */
const TEL_CAND = /[+＋]?[(（]?[0-9０-９][0-9０-９\s\-－ー‐―−()（）]{7,20}[0-9０-９]/g;
export function maskTel(text) {
  return String(text ?? "").replace(TEL_CAND, m => {
    const d = m.normalize("NFKC").replace(/[^0-9+]/g, "");
    const n = d.startsWith("+81") ? "0" + d.slice(3) : d;
    if (!/^0[0-9]{9,10}$/.test(n)) return m;
    // 「佐藤（090-…）」のかっこは、閉じかっこが番号のうしろに残るので、開きかっこも残す。「(089)123-…」は番号の中で閉じる
    const lead = /^[(（]/.test(m) ? m[0] : "";
    return lead && !/[)）]/.test(m.slice(1)) ? lead + "電話番号" : "（電話番号）";
  });
}

// どの欄にも入れない、あいさつだけの行
const GREET = /^(お疲れ様です|おつかれさまです|お世話になっております|お世話になります|よろしくお願いします|宜しくお願いします|よろしくお願いいたします|宜しくお願い致します|お願いします|以上です?)[。.!！ ]*$/;

const LABELS = [
  ["supplier", /^(注文先|発注先)/], ["kenmei", /^(工事件名|工事名|件名)/], ["chuban", /^(注文番号|注番|工事番号)/],
  ["items", /^(品名|品目)/], ["kibou", /^(納入希望日|希望納期|納入希望|納期|希望日)/],
  ["basho", /^(納品場所|納入場所|納品先|納入先|届け先)/], ["chumonsha", /^注文者/], ["tantou", /^担当者?/],
];

/** 文を1行ずつ、見出しで分ける（LINE の注文と、見積依頼・加工品の「文を貼ってまとめて入れる」で同じ分け方。12/23）
 *  → [{ key（欄。見出しがなければ "memo"）, head（見出しの字）, line（字をそろえた行）, raw（書いたままの行） }]。空の行は { gap: true } */
function splitLabels(text) {
  const out = [], n = {};   // n＝欄ごとの行の数
  let cur = null, head = "";
  const add = (key, line, raw) => { n[key] = (n[key] || 0) + 1; out.push({ key, head: key === "memo" ? "" : head, line, raw }); };
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = clean(raw);
    if (!line) { if (cur && n[cur]) cur = null; out.push({ gap: true }); continue; }
    if (/^(午前|午後)?\s*\d{1,2}:\d{2}$/.test(line)) continue;   // LINE の時刻だけの行
    if (GREET.test(line)) continue;                               // あいさつだけの行は、どの欄にも入れない
    const hit = LABELS.find(([, re]) => re.test(line));
    if (hit) {
      cur = hit[0];
      head = line.match(hit[1])[0];
      const cut = s => s.replace(hit[1], "").replace(/^[\s:：・]+/, "").trim();
      if (cut(line)) add(cur, cut(line), cut(raw.trim()));
      continue;
    }
    // 品名は何行でも。ほかの欄は1行だけ（見出しの次の行に書く人もいるので、1行目はその欄。2行目からはメモ）
    if (cur && cur !== "items" && n[cur]) cur = null;
    add(cur || "memo", line, raw.trim());
  }
  return out;
}

/** LINE の書き込み → { supplier, kenmei, chuban, items, kibou, basho, chumonsha, tantou, memo }（どれも文字） */
export function parseLineText(text) {
  const f = { supplier: [], kenmei: [], chuban: [], items: [], kibou: [], basho: [], chumonsha: [], tantou: [], memo: [] };
  for (const x of splitLabels(text)) if (!x.gap) f[x.key].push(x.line);
  const chubanText = f.chuban.join(" ").toUpperCase();
  return {
    supplier: f.supplier.join(" ").replace(/\s*(御中|様)\s*$/, "").trim(),
    kenmei: f.kenmei.join(" "),
    chuban: (chubanText.match(/[A-Z]{2}\s*[0-9OIL]{5}/) || [chubanText])[0].replace(/\s/g, ""),
    items: f.items.join("\n"),
    kibou: f.kibou.join(" "),
    basho: f.basho.join(" "),
    chumonsha: nameOnly(f.chumonsha.join(" ")),
    tantou: nameOnly(f.tantou.join(" ")),
    memo: f.memo.join("\n"),
  };
}

/* ---------- 納入希望日 ---------- */
const pad = n => String(n).padStart(2, "0");
const ymdOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** 「最短」「至急」→ "最短"、「10月8日」「10/8」「明日」→ "YYYY-MM-DD"、読めなければ null。today は Date */
export function parseKibou(text, today = new Date()) {
  const s = clean(text);
  if (!s) return null;
  if (/最短|至急|急ぎ|早急|早め|なるべく早く|できるだけ早く|ASAP/i.test(s)) return "最短";
  const plus = n => { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n); return ymdOf(d); };
  if (/明後日|あさって/.test(s)) return plus(2);
  if (/明日|あした|あす/.test(s)) return plus(1);
  if (/今日|本日|きょう/.test(s)) return plus(0);
  const m = s.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})/);
  if (!m) return null;
  const mo = Number(m[1]), da = Number(m[2]);
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  // 年は書かれないので、今日から見て近いほう（2か月より前なら来年）
  let d = new Date(today.getFullYear(), mo - 1, da);
  if (d.getMonth() !== mo - 1) return null;
  if (d < new Date(today.getFullYear(), today.getMonth() - 2, today.getDate())) d = new Date(today.getFullYear() + 1, mo - 1, da);
  return ymdOf(d);
}

/* ---------- 届け先 ---------- */
/** 届け先の名前から、さがす言葉（「○○工場」→「○○工場」「○○」、「取りに行く」→「取りに行く」「取り」） */
const placeWords = name => {
  const n = clean(name), w = [n];
  const short = n.replace(/(工場|現場|事務所|に行く|へ行く|行く)$/, "");
  if (short && short !== n && short.length >= 2) w.push(short);
  return w;
};
/** 品物の届け先ではない行（書類・請求書などの送り先。「納品書類は松前工場事務所2Fまでお届けください」など）。
 *  12/16 YY23018：東方工場の注文で、この行の「松前工場」を届け先にした（js/basho.js の知らせでも見ない） */
export const PLACE_DOC_LINE = /書類|請求|伝票|納品書|領収|見積書/;
/** 文の中から届け先をさがす。places = [[id, {name}]]（並び順）。見つからなければ ""。書類の送り先の行（PLACE_DOC_LINE）は見ない */
export function findPlace(texts, places) {
  for (const t of texts.map(x => String(x ?? "").split(/\r?\n/).filter(l => !PLACE_DOC_LINE.test(nfkc(l))).map(clean).join(" ").trim()).filter(Boolean)) {
    const hit = places.find(([, p]) => placeWords(p.name).some(w => t.includes(w)));
    if (hit) return hit[0];
  }
  return "";
}

/** メモから、注文の文にもう入っている行を外す（12/16 野村さん：LINE の注文で、決まり文句3行と東方工場の行が、注文の文に2回出ていた）。
 *  外すのは：事務所の決まり文句（⚙ 設定 officeInfo.phrases）と同じ行・届け先の文（placeText）と同じになる行（2行に分かれていても、つなげて同じなら）・
 *  そのすぐ上下の「＝＝＝」だけの行。くらべるときは空白を見ない。→ { memo, phrases（外した決まり文句の行の数）, place（届け先の行を外したか） } */
export function cleanMemo(memo, { phrases = "", placeText = "" } = {}) {
  const K = s => nfkc(s).replace(/\s+/g, "");
  const SEP = /^[=\-ー─━_*~〜・]{3,}$/;
  const lines = String(memo ?? "").split(/\r?\n/), ks = lines.map(K), drop = lines.map(() => false);
  const ph = new Set(String(phrases || "").split(/\r?\n/).map(K).filter(Boolean));
  let nPh = 0, place = false;
  ks.forEach((k, i) => { if (k && ph.has(k)) { drop[i] = true; nPh++; } });
  const pt = K(placeText);
  for (let i = 0; pt && !place && i < ks.length; i++) {
    if (!ks[i] || drop[i]) continue;
    let acc = "";
    for (let j = i; j < ks.length; j++) {
      acc += ks[j];
      if (acc === pt) { for (let x = i; x <= j; x++) drop[x] = true; place = true; break; }
      if (!pt.startsWith(acc)) break;
    }
  }
  const near = (i, d) => { for (let j = i + d; j >= 0 && j < ks.length; j += d) if (ks[j]) return j; return -1; };
  const sep = ks.map(k => SEP.test(k));
  sep.forEach((s, i) => { if (s && [near(i, -1), near(i, 1)].some(j => j >= 0 && drop[j] && !sep[j])) drop[i] = true; });
  const kept = lines.filter((l, i) => !drop[i]).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { memo: nPh || place ? kept : String(memo ?? ""), phrases: nPh, place };
}

/* ---------- 注文先の名前をそろえる ---------- */
/** 比べる形：会社の種類・御中・様・さんをとる */
export const supKey = s => nfkc(s).replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)|㈱|㈲|御中|様|さん/g, " ").replace(/\s+/g, " ").trim();
const bigrams = s => { const a = []; for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2)); return a.length ? a : [s]; };
const sim = (a, b) => { const A = bigrams(a), B = new Set(bigrams(b)); return A.filter(x => B.has(x)).length / Math.max(A.length, B.size); };
const aliasList = s => (Array.isArray(s.alias) ? s.alias : Object.values(s.alias || {})).map(a => supKey(a).replace(/\s/g, "")).filter(Boolean);

/** LINE の注文先 → { id, how, raw, clean, near: [id] }
 *  how: "same"（そのまま）・"fixed"（そろえた）・"omakase"（任せます）・"unknown"（知らない）・"empty"
 *  sups = [[id, {name, alias, hidden}]]。かくした材料屋には当てない */
export function matchSupplier(raw, sups) {
  const orig = clean(raw);
  const s = supKey(orig);
  if (!s) return { id: "", how: "empty", raw: orig };
  if (/任せ|まかせ|おまかせ|どこでも/.test(s)) return { id: "", how: "omakase", raw: orig };
  const words = s.split(" "), flat = s.replace(/\s/g, "");
  const live = sups.filter(([, x]) => !x.hidden);
  const byName = n => live.find(([, x]) => supKey(x.name).replace(/\s/g, "") === n);
  for (const t of [flat, words[0]]) {
    const hit = byName(t);
    if (hit) return { id: hit[0], how: clean(hit[1].name) === orig ? "same" : "fixed", raw: orig };
  }
  const al = live.find(([, x]) => aliasList(x).some(a => a.length >= 2 && flat.includes(a)));
  if (al) return { id: al[0], how: "fixed", raw: orig };
  const part = live.filter(([, x]) => { const n = supKey(x.name).replace(/\s/g, ""); return flat.includes(n) || (words[0].length >= 2 && n.startsWith(words[0])); });
  if (part.length === 1) return { id: part[0][0], how: "fixed", raw: orig };
  const near = live.map(([id, x]) => [id, sim(words[0], supKey(x.name).replace(/\s/g, ""))]).filter(x => x[1] >= 0.25)
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
  return { id: "", how: "unknown", raw: orig, clean: words[0], near };
}

/** えらんだ材料屋の読みかえに足す言葉（足さなくてよいときは ""） */
export function aliasToLearn(raw, sup, sups) {
  const k = supKey(raw).replace(/\s/g, "");
  if (!k || k.length < 2 || k === supKey(sup.name).replace(/\s/g, "")) return "";
  if (sups.some(([, x]) => aliasList(x).includes(k))) return "";   // もうどこかの読みかえにある
  return k;
}

/* ---------- 品名の行と、サイズ・数だけの行（11/5） ----------
   「テフロンサンド リングパッキン T/#9010-A-5-S T2.8」「5k×100A ×1枚」「10k×100A ×6枚」のように、品名の行（数なし）のあとに
   サイズ・数だけの行がつづくときは、その行の数だけ品物に分ける（どの品物でも） */
/** サイズ・数だけの行か（splitLine の形 {spec, qty}。数があって、品名の字（ひらがな・カタカナ・漢字）がない） */
export const isSizeOnly = p => !!p && p.qty != null && !!p.spec && !/[ぁ-んァ-ヴー一-龯々]/.test(p.spec);
/** 行の並び（splitLine の形）→ 品名の行がかかるサイズの行の { サイズの行の番号: 品名の行の番号 } */
export function headsOf(parts) {
  const head = {};
  for (let i = 0; i + 1 < parts.length; i++) {
    if (parts[i].qty != null || parts[i].comma || !parts[i].spec || !isSizeOnly(parts[i + 1])) continue;   // comma＝数は書いてある（カンマで読めない。12/23）
    let j = i + 1;
    for (; j < parts.length && isSizeOnly(parts[j]); j++) head[j] = i;
    i = j - 1;
  }
  return head;
}

/* ---------- 文を貼ってまとめて入れる（見積依頼・加工品。12/23 野村さん） ----------
   事務員さん：見積依頼の品物を1行ずつ入れるのが大変。AI は使わず、書いたままの字を、材質・品名・数・単位に分けるだけ */
/** 頭の材質（字をそろえた行でくらべる）。うしろが空白・日本語・行のおわりのときだけ（「STK-φ27.2」「SUS304FB-6」のように、つづいている字は分けない） */
const MAT_RE = new RegExp("^(?:SUS\\d{3}[A-Z0-9]*(?:-D)?|SUS \\d{3}L?|SUS|SS\\d{3}|SPHC|SPCC|SECC|SGCC|SGHC|S\\d{2}C|SCM\\d{3}|SKD?\\d{1,2}|SM\\d{3}[A-C]?|SN\\d{3}[A-C]?" +
  "|STKR?\\d{3}|STKM\\d{2}[A-C]?|STP[GTY]\\d{0,3}|F?SGP|SNB-?\\d{1,2}|FCMB|FCD?\\d{3}|A(?:1050|1100|2017|5052|5056|5083|6061|6063|7075)P?|C(?:1020|1100|2680|2801|3604)[A-Z]{0,2}|ユニクロ(?= |$))" +
  "(?:\\([白黒]\\)|[白黒](?= |$))?(?=[ ぁ-んァ-ヴ一-龯]|$)", "i");
/** 字をそろえた行の頭の字（want）が、書いたままの行（raw）の何文字めまでかを見て、書いたままの字で切る（全角・（）・㎜ などを変えない） */
const rawHead = (raw, want) => { for (let i = 0; i <= raw.length; i++) if (clean(raw.slice(0, i)) === want) return i; return -1; };
const SEP_LINE = /^[=\-ー─━―—_*~〜・]{3,}$/;                                         // 「-----」だけの行
const COL_HEAD = /^(?:材質|品名|品目|数量|数|単位|寸法|サイズ|規格|加工|備考|[ ・、,/|()])+$/;   // 「材質 品名 数量」など、表の見出しだけの行
const NOTE_LINE = /^[※【(]/;                                                          // 「※別紙図面参照」など（数がないとき）
/** 数はあるのに読めない行（「…(3'x6'版)x1」「…x2本(預かり分より)」）は、下のサイズの行の品名にしない */
const HAS_COUNT = /[x×*✖]\s*\d+\s*(?:本|枚|個|組|箱|式|セット)?\s*(?:\(.*)?$/i;

/** 図面の番号だけの行（6134-03-01・HD26893-01-01）。大きさではないので、上の品名とつなげない */
const DRAW_NO = /^[A-Z]{0,3}\d{3,}(?:[-_][0-9A-Z]+){2,}$/i;

/** 貼った文 → { chuban, kenmei, rows: [{ mat, spec, qty, unit }], rest: [品物にしなかった行], heads: { 材質: 行の数 } }
 *  splitLine … LINE の注文と同じ、行のおわりの数と単位を読むプログラム（js/line-chumon.js）
 *  - 品名の見出しの中の行（見出しがどこにもない文は、全部の行）を品物にする。ほかの所の行は、数が書いてあるか、品物の頭になる行だけ
 *  - 「SUS304」だけの行は、その下の行の材質（自分の材質がある行・つぎの材質の行まで）。heads に、入れた行の数
 *  - 品名だけの行のあとに、サイズ・数だけの行がつづくときは「品名 サイズ」にする（headsOf。LINE の注文と同じ）
 *  - 「2個」だけの行は、上の行の数。数が読めない行は qty: null（画面で入れてもらう） */
export function parseItemsText(text, splitLine) {
  const { chuban, kenmei } = parseLineText(text);
  const all = splitLabels(text), plain = !all.some(x => x.key && x.key !== "memo"), rest = [];
  const ls = all.map(x => {
    if (x.gap || !(x.key === "items" || x.key === "memo")) return x;
    let p = splitLine(x.raw);
    if (p.qty != null && !(p.qty > 0)) p = { spec: x.line, qty: null, unit: "" };
    const m = p.spec.match(MAT_RE), mat = m ? m[0].trim() : "";
    return { ...x, p, mat, only: !!mat && p.qty == null && p.spec === mat };   // only＝材質だけの行
  });
  const rows = [];
  let head = "", under = 0;   // head＝材質だけの行の材質（書いたままの字）・under＝その下に入れた行の数
  ls.forEach((x, i) => {
    if (x.gap) { if (under) head = ""; return; }
    if (!x.p) { if (x.key !== "chuban" && x.key !== "kenmei") rest.push(`${x.head}　${x.raw}`); return; }
    if (SEP_LINE.test(x.line) || COL_HEAD.test(x.line)) return;
    const { p } = x, last = rows[rows.length - 1], next = ls[i + 1];
    if (p.qty != null && !p.spec) {   // 「2個」「x1枚」だけの行
      if (last && last.qty == null && !last.p.comma) Object.assign(last, { qty: p.qty, unit: p.unit }); else rest.push(x.raw);
      return;
    }
    if (x.only) { head = x.raw; under = 0; return; }
    const lead = next && next.p && next.p.qty != null && (!next.p.spec || isSizeOnly(next.p));   // つぎの行がサイズ・数だけ＝品名の行
    if ((p.qty == null && (NOTE_LINE.test(x.line) || maskTel(x.raw) !== x.raw)) || !(x.key === "items" || plain || p.qty != null || lead)) { rest.push(x.raw); return; }
    // 書いたままの字で切る：うしろの数をとって、頭の材質を分ける
    const end = rawHead(x.raw, p.spec), spec = end < 0 ? p.spec : x.raw.slice(0, end).trim();
    const at = x.mat ? rawHead(spec, x.mat) : -1, own = at > 0 && spec.slice(at).trim() ? spec.slice(0, at).trim() : "";
    if (own) head = "";
    else if (head) under++;
    rows.push({ mat: own || head, own: !!own, by: own ? "" : head, spec: own ? spec.slice(at).trim() : spec, qty: p.qty, unit: p.unit, p });
  });
  // 品名の行（数なし）＋サイズ・数だけの行 → 「品名 サイズ」（自分の材質がある行・数が書いてある行・図面の番号の行はつなげない）
  const on = headsOf(rows.map(r => ({ spec: r.p.spec, qty: r.qty, comma: r.p.comma }))), used = new Set();
  const out = rows.map((r, i) => {
    const h = rows[on[i]];
    if (!h || r.own || HAS_COUNT.test(h.p.spec) || DRAW_NO.test(r.p.spec)) return r;
    used.add(on[i]);
    return { ...r, mat: h.mat || r.mat, by: h.by, spec: `${h.spec} ${r.spec}` };
  }).filter((r, i) => !used.has(i));
  const heads = {};
  out.forEach(r => { if (r.by) heads[r.by] = (heads[r.by] || 0) + 1; });
  return { chuban, kenmei, rows: out.map(({ mat, spec, qty, unit }) => ({ mat, spec, qty, unit })), rest, heads };
}

/* ---------- 覚えた当て方（7-4） ----------
   一度たしかめて入れた品名の書き方は /zairyo/master/itemMemo に覚えて、次から AI なしで当てる。
   くらべる形は、全角半角・大文字小文字・空白・「×」「x」「*」のちがいをそろえたもの */
export const memoKey = s => nfkc(s).toUpperCase().replace(/\s+/g, "").replace(/[×X*]/g, "x");
/** データベースのキーに使える形（. # $ [ ] / を使わない） */
export const memoDbKey = s => encodeURIComponent(memoKey(s)).replace(/\./g, "%2E").slice(0, 300);
