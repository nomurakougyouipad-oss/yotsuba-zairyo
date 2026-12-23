// LINE の品名を品物一覧に当てる（11章 7-4。試作の「品物一覧に当てる」と同じ動き）
// - 1行ずつ「数」を分けて、覚えた当て方（/zairyo/master/itemMemo）→ なければ AI（サーバーの zairyoAi task "match"）で当てる
// - 書いていない値（材質など）はオレンジの行で「どれですか？」と出し、えらぶまで入れられない。ちがう行は「なおす」
// - 品物ではない行（ミルシートお願いします など）はメモへ。「品物にする」でもどせる
// - 入れたときに、たしかめた当て方を覚える（次から同じ書き方は AI なしで当たる。2行までの品物）
// - AI が使えないときは、品名は文のまま入る（7-1 の形）
// - 11/5（事務員さん）：品名は、出さない行（FSGP のときの厚さ など）の値を入れずに作る（前は覚えた当て方・AI の s40 が FSGP に付いた）。
//   溶接継手（エルボ・チーズ・レジューサ）で SS400 と来たら、オレンジで「FSGP か PT370 か、えらんでください」。
//   品名の行のあとに、サイズ・数だけの行がつづくときは、その行の数だけ品物に分ける。LINE の型番（T/#9010-A-5-S T2.8 など）は品名に残す
// - 11/6（事務員さん）：溶接継手の FSGP は「FSGP（黒）」（SGP・FSGP と書いてあれば FSGP（黒））。「白」と書いてあれば黒にしないで、文のまま
// - 11/9（事務員さん・持ち主）：「なおす」は、行ごとにボタンでえらびなおせる（前は字の欄だけで、書いてある字に合う候補しか出なかった）。
//   どの行にも入らない言葉（SOH・ハブ付・WN など。AI が extra で返す）は、品名のおわりに残す（前は消えて、まちがった注文になった）。
//   溶接フランジは、LINE に書いていない「種類・形・規格」を、はじめからえらんでおくボタン（SOP・FF・10K）で入れて聞かない（材質はいつも聞く）
// - 11/19（事務員さん）：「キャッチクリップTL-11F（栃木屋）」が「タキゲン キャッチクリップ TL-11F(栃木屋)」になった（AI が書いていないメーカーを入れた）。
//   「えらばなくてもよい」行（メーカー・異径の枝・FB の種類）は、AI が「書いていない」と言った値を入れない（空のまま）。メーカーは、LINE の文にその名前がなければ入れない。
//   メーカーが空で、LINE にメーカーのボタンの名前が書いてあれば、それを入れる。メーカーに入れた名前は、品名のおわりに足す字からのぞく
// - 11/24（事務員さん・大岡産業の表）：ねじ込み継手の材質は SUS304・FCMB（黒）・FCMB（白）・S25C（高圧）。「316」「316L」「PT370」は書いてあるまま。
//   「高圧」「S25C」は S25C（高圧）（高圧がない品物ならオレンジ）。S25C（高圧）のときは厚さ（高圧）（Sch80・Sch160）も（fixNeji）
// - 12/2（事務員さん・ND26118）：「SUS304 平板 PL-3×1219×2438」が 厚さ t3.2 になって送られた。寸法の値の数が LINE にないときは、入れずにオレンジで聞く。
//   書いてある数（t3）を「LINE のまま」としておすすめにする。ボタンにない数は、オレンジの行の欄に書いて「これにする」（fixNums）
// - 12/12（野村さん・OS26313 ヒロセキ）：「パッキン」「ブチルゴムt3ｘ400ｘ400(8-φ15)ｘ2枚」の見出し「パッキン」が、下の行と同じ品物の
//   もう1行（ゴムシート t3 400x400 ×2枚）になって、要らない行が注文に入った。見出しの行（数字も数もない）が、すぐ下の数字のある行と
//   同じ品物になったら、1つの品物にまとめる。見出しだけを覚えた当て方・AI で当てない（mergeHeads）
// - 12/21（野村さん・YY26097 川島五郎 東温店）：「SS400 亜鉛ﾒｯｷ CPL-t4.5×914×1829」が、AI の当てで「SS400 PL-t4.5×914×1829 亜鉛メッキ」
//   （縞板が鋼板）になって、止まらずに入った（覚えた当て方にも鋼板で入った）。品物の種類の言葉（CPL・縞板・平鋼・丸棒 など）と、
//   メッキの言葉（亜鉛メッキ・ドブ・ユニクロ など）が、LINE のその行とちがえばオレンジで止めて聞く。AI がどの行にも入らない言葉（extra）に
//   入れた言葉が、その行の LINE（と上の見出しの行）にないときは、品名に入れずに聞く（ほかの行の言葉が入らないように。checkRow）
// - 12/23（野村さん）：AI の数が、LINE の行に書いてある数とちがえば、オレンジで止めて聞く（前は「×2本」を AI が1本と答えると、そのまま1本で入った。checkQty）
import { ref, get, update } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, call } from "./firebase.js";
import { esc } from "./common.js";
import { buildSpec, fmtQty, rowShown, rowDef, dropHidden, chipHint } from "./tanomu.js";
import { errorText } from "./touroku.js";
import { memoDbKey, headsOf } from "./line-parse.js";

/** box … 表示する入れ物、catalog … normCatalog の品物一覧、splitLine … 1行を {spec, qty, unit} にする、onState() … ようすが変わったとき */
export function createMatcher({ box, catalog, splitLine, onState }) {
  let memo = {}, match = null, seq = 0;
  const memoReady = get(ref(db, "zairyo/master/itemMemo")).then(s => { memo = s.val() || {}; }, () => { });
  const ITEM = catalog.item;
  const units = catalog.units || [];

  /** 出さない行（「この行を出すとき」に合わない行）の値をのぞいた値（品名・注文の行・覚える当て方に使う。11/5） */
  const shownVals = (it, vals) => { const v = { ...(vals || {}) }; dropHidden(it, v); return v; };
  /** 品名に残す型番（11/5）：「#」と英字が入った言葉（T/#9010-A-5-S など）か No.○○ と、すぐあとの厚さ（T2.8 など）。#240 のような数だけのものは残さない */
  const modelOf = s => {
    const m = String(s || "").match(/(?:^|\s)((?:\S*[A-Za-z]\S*#\S*|\S*#\S*[A-Za-z]\S*|No\.\s?\S+)(?:\s+[Tt]\d+(?:\.\d+)?)?)/);
    return m ? m[1].trim() : "";
  };
  /** どの行にも入らない言葉を、覚えた当て方にしまう名前（vals の中。11/9） */
  const EXTRA = "書いたまま";
  /** LINE とちがっても聞かないしるしを、覚えた当て方にしまう名前（vals の中。「種類」「メッキなし」を空白で区切る。12/21） */
  const OKS = "LINEとちがう";
  /** LINE に書いていなければ、はじめからえらんでおくボタンで入れて聞かない行（11/9 持ち主：溶接フランジの種類・形・規格だけ。材質はいつも聞く） */
  const LINE_DEF = { "tsugite:flange": ["種類", "形", "規格"] };
  const normU = s => String(s || "").normalize("NFKC").toUpperCase().replace(/\s+/g, "");
  /** 品名：品物一覧のひな形 ＋ 型番 ＋ どの行にも入らない言葉（もう品名に入っていれば足さない） */
  const rowSpec = r => {
    if (!r.key) return r.body;
    let s = buildSpec(ITEM.get(r.key), shownVals(ITEM.get(r.key), r.vals));
    for (const add of [r.model, r.extra]) if (add && !normU(s).includes(normU(add))) s = `${s} ${add}`;
    return s;
  };
  const rowUnit = r => r.unit || (r.key ? ITEM.get(r.key).unit : "") || "個";
  /** 突き合わせ溶接の継手（11/5 事務員さん）：SS400 と来たら、FSGP（黒）（SGP の管）か PT370（STPG・STPT の管）かをえらんでもらう */
  const WELD = new Set(["tsugite:elbow", "tsugite:tee", "tsugite:reducer"]);
  /** FSGP のボタンは「FSGP（黒）」だけ（11/6 事務員さん：小野建に色を言うため。白はあまり頼まない） */
  const FSGP = "FSGP（黒）";
  const WELD_ASK = `SS400 と書いてあります。${FSGP} か PT370 か、えらんでください`;
  /** FSGP・SGP・FSGP黒・FSGP(黒) など → FSGP（黒）にそろえる材質か（白は入れない） */
  const isFsgp = v => /^F?SGP\s*[(（]?\s*黒?\s*[)）]?$/i.test(String(v || "").normalize("NFKC").trim());
  /** 厚さ（スケジュール）が書いてあるか：s40・S40・Sch40・SCH.80・40S・10s・25A10s など。90ES 80A・SS400・SUS304 は厚さではない */
  const hasThick = s => {
    const t = String(s || "").normalize("NFKC");
    return /(?<![A-Z])S(?:CH)?\.?\s?(?:5|10|20|40|80|160)(?![\d.A-Z])/i.test(t) || /(?<![\d.])(?:5|10|20|40|80|160)\s?S(?![A-Z])/i.test(t);
  };
  /** extra … どの行にも入らない言葉（AI の答え。覚えた当て方では vals の「書いたまま」） */
  const mkRow = (ls, key, vals0, guess, qty, unit, how, extra) => {
    const body = ls.map(i => match.parts[i].spec).filter(Boolean).join(" ");
    const vals = { ...(vals0 || {}) };
    const ex = String(extra || vals[EXTRA] || "").trim().slice(0, 200);
    const marks = new Set(String(vals[OKS] || "").split(/\s+/).filter(Boolean));   // LINE とちがっても聞かないしるし（12/21）
    delete vals[EXTRA];
    delete vals[OKS];
    // 溶接継手で LINE に「白」と書いてあるときは、FSGP（黒）にしないで、書いたまま（文のまま）入れる（11/6 事務員さん）。
    // SUS304・PT370 など、ほかの材質がはっきりしているときは今まで通り
    const white = WELD.has(key) && /白/.test(body) && (!vals["材質"] || isFsgp(vals["材質"]) || vals["材質"] === "SS400");
    const it = key && !white && ITEM.get(key) && !ITEM.get(key).free ? ITEM.get(key) : null;
    const r = {
      lines: ls, raw: ls.map(i => match.raws[i]).join(" ／ "), body, orig: body,   // orig＝覚えるときの元の書き方（なおしても変えない）
      key: it ? key : null, vals: { ...vals }, qty: qty == null ? null : qty, unit: unit || (it ? it.unit : ""), how,
      ask: [...(guess || [])].filter(k => it && it.opts.some(o => o[0] === k && !o[2]) && rowShown(it, k, vals)),   // 「えらばなくてもよい」行・出さない行（10/21）は聞かない
      askNote: {}, model: it ? modelOf(body) : "", white, extra: it ? ex : "", marks,
    };
    if (it) moveRows(r, it, guess);
    if (it) fixOptional(r, it, body, guess);
    // 溶接フランジの種類・形・規格は、LINE に書いていなければ（AI が guess にした・値がない）はじめからえらんでおくボタンで入れて聞かない（11/9 持ち主）
    const quiet = it ? (LINE_DEF[r.key] || []).filter(k => rowDef(it, k)) : [];
    quiet.forEach(k => { if (!r.vals[k] || (guess || []).includes(k)) r.vals[k] = rowDef(it, k); });
    r.ask = r.ask.filter(k => !quiet.includes(k));
    // 溶接継手の材質のよび方をそろえる：管の名前（STPT・STPG → PT370、SGP・FSGP → FSGP（黒）。事務員さんの見分け方 11/5・11/6）
    if (it && WELD.has(r.key) && /^(STPT|STPG)/i.test(r.vals["材質"] || "")) r.vals["材質"] = "PT370";
    if (it && WELD.has(r.key) && isFsgp(r.vals["材質"])) r.vals["材質"] = FSGP;
    if (it && WELD.has(r.key) && r.vals["材質"] === "SS400") {
      delete r.vals["材質"];
      if (!r.ask.includes("材質")) r.ask.unshift("材質");
      r.askNote["材質"] = WELD_ASK;
    }
    // 溶接継手の厚さは、LINE に書いてあるときだけ入れる。書いていなければ AI・覚えた当て方の厚さは使わずに聞く（11/5 持ち主）
    if (it && WELD.has(r.key) && !hasThick(body)) Object.keys(r.vals).filter(k => /^厚さ/.test(k)).forEach(k => delete r.vals[k]);
    if (it && WELD.has(r.key) && r.vals["材質"]) askMore(r);
    if (it && r.key === NEJI) fixNeji(r, body, guess);
    if (it) fixNums(r, it, body, guess);
    if (r.qty == null) r.ask.push("数");
    r.mk = { key, vals0, guess, qty, unit, how, extra };   // 見出しの行とまとめるときに、作りなおす元（12/12 mergeHeads）
    return r;
  };
  /* ---------- 見出しの行だけが、別の品物になった（12/12 野村さん・OS26313 ヒロセキ） ----------
     「パッキン」「ブチルゴムt3ｘ400ｘ400(8-φ15)ｘ2枚」の「パッキン」（見出し）が、AI の答えで、下の行と同じ品物・同じ数の
     もう1つの品物（ゴムシート t3 400x400 ×2枚）になって、注文に要らない行が入った。そのとき覚えた当て方（「パッキン」だけ）で、次も同じになる。
     見出しの行＝数字も数もない行。そのすぐ下に数字のある行があって、同じ品物（key）なら、下の行の品物にまとめる（見出しは品名の元の文に残る） */
  const headOnly = i => match.parts[i].qty == null && !/[0-9０-９]/.test(match.raws[i]);
  const sized = i => match.parts[i].qty != null || /[0-9０-９]/.test(match.raws[i]);
  const mergeHeads = () => {
    const rows = match.rows.sort((a, b) => a.lines[0] - b.lines[0]);
    for (let k = 0; k + 1 < rows.length; k++) {
      const a = rows[k], b = rows[k + 1];
      if (!a.key || a.key !== b.key || !a.lines.every(headOnly) || !b.lines.some(sized)) continue;
      if (Math.max(...a.lines) + 1 !== Math.min(...b.lines)) continue;
      const m = b.mk;
      rows.splice(k, 2, mkRow([...a.lines, ...b.lines].sort((x, y) => x - y), m.key, m.vals0, m.guess, m.qty, m.unit, m.how, m.extra));
      k--;
    }
  };
  /** 書いてある数を、近いボタンの数に変えない（12/2 事務員さん：「SUS304 平板 PL-3×1219×2438(4'×8'版)」が 厚さ t3.2 になって、そのまま送られた）。
   *  寸法の行（材質・メーカー・種類・規格などのぞく）の値の数が LINE の文に見つからないときは、入れずにオレンジで聞く。
   *  LINE の数のうち、ほかの行に使っていない数が1つだけあり、値が「t3.2」「φ16」のような1つの数なら、その数にした値（t3）を「LINE のまま」としておすすめにする。
   *  かっこの中の書き方（1219×2438（4×8）の 4×8）・定尺6m の 6000 も、書いてあるにする */
  /** 材質で分けた行（12/2 持ち主 案ア：鋼板の「厚さ（SS400）」「厚さ（SUS）」）。出ていない行や、品物にない前の行（「厚さ」）に入った値を、
   *  同じ名前の出ている行にうつす（同じ数のボタンがあれば、そのボタン。なければ書いてあるまま。数が LINE とちがえば fixNums が聞く）。
   *  うつしても空の行は聞く。溶接継手（fixThick）・ねじ込み継手（fixNeji）は、それぞれのやり方のまま */
  const baseOf = k => String(k).replace(/（[^）]*）$/, "");
  function moveRows(r, it, guess) {
    if (WELD.has(r.key) || r.key === NEJI) return;
    const split = it.opts.filter(([s]) => it.opts.some(([o]) => o !== s && baseOf(o) === baseOf(s))).map(([s]) => s);
    if (!split.length) return;
    for (const k of Object.keys(r.vals)) {
      if (k === EXTRA || !r.vals[k] || (it.opts.some(o => o[0] === k) && rowShown(it, k, r.vals))) continue;
      const to = it.opts.find(([s]) => s !== k && split.includes(s) && baseOf(s) === baseOf(k) && rowShown(it, s, r.vals) && !r.vals[s]);
      if (!to) continue;
      const n = numsOf(r.vals[k]).join("×");
      r.vals[to[0]] = (n && to[1].find(b => numsOf(b).join("×") === n)) || r.vals[k];
      delete r.vals[k];
      if ((guess || []).includes(k) && !r.ask.includes(to[0])) r.ask.push(to[0]);   // AI が「書いていない」と言った値は聞く
    }
    split.filter(s => rowShown(it, s, r.vals) && !r.vals[s] && !r.ask.includes(s)).forEach(s => r.ask.push(s));
  }
  const NUM_SKIP = /^(材質|メーカー|種類|形|規格|色|品名|セット)/;
  const NUM_REC = /^(厚さ|板厚|径|直径|幅|長さ)/;
  const numsOf = s => (String(s || "").normalize("NFKC").match(/\d+(?:\.\d+)?/g) || []).map(Number);
  const altsOf = v => {
    const t = String(v || "").normalize("NFKC");
    const alts = [t.replace(/[(（][^)）]*[)）]/g, " "), ...[...t.matchAll(/[(（]([^)）]*)[)）]/g)].map(m => m[1])].map(numsOf).filter(a => a.length);
    const m = t.match(/定尺\s*(\d+(?:\.\d+)?)\s*m/i);
    if (m) alts.push([Number(m[1]) * 1000]);
    return alts;
  };
  function fixNums(r, it, body, guess) {
    const have = numsOf(body);
    // 「1m」「4ｍ」は 1000・4000 とも書いてあるにする（寸切りボルト M20x1m → 長さ 1000）。mm はそのまま
    for (const m of String(body || "").normalize("NFKC").matchAll(/(\d+(?:\.\d+)?)\s*[mM](?![mM])/g)) have.push(Number(m[1]) * 1000);
    const inText = a => a.every(n => have.includes(n));
    const bad = it.opts.map(o => o[0]).filter(k => !NUM_SKIP.test(k) && r.vals[k] && rowShown(it, k, r.vals) && !(guess || []).includes(k) && !r.ask.includes(k))
      .filter(k => { const a = altsOf(r.vals[k]); return a.length && !a.some(inText); });
    if (!bad.length) return;
    // ほかの行（材質の SUS304 の 304 などもふくむ）・型番・品名に残す字で使っている数をのぞいた、LINE の数
    const used = new Set();
    it.opts.forEach(([k]) => { if (!bad.includes(k) && r.vals[k]) altsOf(r.vals[k]).filter(inText).flat().forEach(n => used.add(n)); });
    numsOf(`${r.model || ""} ${r.extra || ""}`).forEach(n => used.add(n));
    const left = [...new Set(have.filter(n => !used.has(n)))];
    for (const k of bad) {
      const v = r.vals[k], t = String(v).normalize("NFKC").trim();
      // 書いてある数と同じ数のボタンがあれば、そのボタン（SUS の t3.0 など）。なければ値の書き方で数だけかえる（t3.2 → t3）
      const btn = left.length === 1 ? ((it.opts.find(o => o[0] === k) || [k, []])[1]).find(b => { const bn = numsOf(b); return bn.length === 1 && bn[0] === left[0]; }) : "";
      const rec = left.length === 1 && bad.length === 1 && NUM_REC.test(k) && /^[tTφΦ]?\d+(?:\.\d+)?(?:mm)?$/.test(t) ? (btn || t.replace(/\d+(?:\.\d+)?/, String(left[0]))) : "";
      r.numAsk = { ...(r.numAsk || {}), [k]: { was: v, rec } };
      if (rec) r.vals[k] = rec;
      r.ask.unshift(k);
      r.askNote[k] = rec && btn ? `LINE には「${left[0]}」と書いてあります（${r.how === "memo" ? "前にえらんだ値" : "AI の当て"}は ${v}）。同じ数のボタン ${btn} をおすすめにしました。どれですか？`
        : rec ? `LINE には「${left[0]}」と書いてあります。${k}のボタンに同じ数がないので、書いてあるままをおすすめにしました。どれですか？`
        : `「${v}」の数が LINE に見つかりません（${r.how === "memo" ? "前にえらんだ値" : "AI の当て"}）。${k}はどれですか？ ボタンにない数は、下の欄に書いてください`;
    }
  }
  /** くらべるための書き方のゆれをそろえる（11/19 持ち主：半角カナ・英字の大文字小文字・ひらがなとカタカナ・かっこ・「磨き」と「ミガキ」など）。品名には使わない */
  const SAME_WORDS = [["磨き", "ミガキ"], ["磨", "ミガキ"], ["黒皮", "クロカワ"]];
  const fold = s => {
    let t = String(s || "").normalize("NFKC").toUpperCase().replace(/[\s()（）「」［］[\]・]/g, "");
    t = t.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));   // ひらがな → カタカナ
    for (const [a, b] of SAME_WORDS) t = t.split(a).join(b);
    return t;
  };
  /** LINE の文に、その値が書いてあるか（書き方がちがうだけも、書いてあるにする。「ホット材」は「ホット」でもよい） */
  const written = (body, v) => {
    const b = fold(body), x = fold(v);
    return !!x && (b.includes(x) || (x.length > 2 && x.endsWith("材") && b.includes(x.slice(0, -1))));
  };
  /** 「えらばなくてもよい」行は、LINE に書いてあるときだけ入れる（11/19 事務員さん：キャッチクリップ TL-11F（栃木屋）が「タキゲン」になった）。
   *  AI の当てで、その行に値が入っているとき：
   *  - LINE の文に書いてある（書き方がちがうだけも）→ そのまま
   *  - メーカーで、AI のとちがうボタンの名前が書いてある → そのボタン
   *  - AI も「書いていない」と言い（guess）、文にもない → 入れない（空のまま）
   *  - AI は「書いてある」と言うのに、文に見つからない → 消さずに、オレンジで聞く（11/19 持ち主「あやしいときは聞く」）
   *  メーカーが空で、LINE にメーカーのボタンの名前が書いてあれば入れる（2つ書いてあればオレンジで聞く）。
   *  覚えた当て方は、事務員さんがえらんだ値なので、そのまま。メーカーに入れた名前は、品名のおわりに足す字からのぞく */
  const MAKER = "メーカー";
  function fixOptional(r, it, body, guess) {
    const ask = (k, note) => { if (!r.ask.includes(k)) r.ask.push(k); r.askNote[k] = note; r.optAsk = { ...(r.optAsk || {}), [k]: true }; };
    if (r.how === "ai") {
      it.opts.filter(o => o[2] && r.vals[o[0]]).forEach(([k, ch]) => {
        const v = r.vals[k];
        if (written(body, v)) return;
        const other = k === MAKER ? ch.filter(c => c && c !== v && written(body, c)) : [];
        if (other.length === 1) { r.vals[k] = other[0]; return; }
        if (!other.length && (guess || []).includes(k)) { delete r.vals[k]; return; }
        ask(k, `「${v}」が LINE に見つかりません。${k}はどれですか？（えらばなくてもよい）`);
      });
    }
    const mk = it.opts.find(o => o[0] === MAKER);
    if (!mk) return;
    if (r.how === "ai" && !r.vals[MAKER]) {
      const hits = mk[1].filter(v => v && written(body, v));
      if (hits.length === 1) r.vals[MAKER] = hits[0];
      else if (hits.length > 1) ask(MAKER, `メーカーが ${hits.join("・")} と2つ以上書いてあります。どれですか？（えらばなくてもよい）`);
    }
    const v = String(r.vals[MAKER] || "").trim();
    if (v && r.extra) {
      const e = v.normalize("NFKC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), x = r.extra.normalize("NFKC");
      const y = x.replace(new RegExp(`\\(\\s*${e}\\s*\\)|${e}`, "g"), " ").replace(/\s+/g, " ").trim();
      if (y !== x.replace(/\s+/g, " ").trim()) r.extra = y;
    }
  }
  /** ねじ込み継手の材質（11/19 事務員さん）：SUS304・SUS316L・FCMB（黒）・FCMB（白）・PT370。ソケットだけ SS400 も（「材質（ソケット）」の行）。
   *  「白」「黒」は FCMB（白）・FCMB（黒）。ソケット以外で SS400 なら、オレンジで「FCMB（黒）・FCMB（白）・PT370 のどれか」を聞く（黒・白が書いてあれば、それをおすすめに）。
   *  ソケットで LINE に SS400 と書いてあれば SS400。覚えた当て方は、その値（SS400黒 などの前の値もそろえる） */
  // 11/24（事務員さん・大岡産業の表）：材質は SUS304・FCMB（黒）・FCMB（白）・S25C（高圧）。SUS316L・PT370 はボタンから外した（PT370 はねじ込みにない）。
  //   S25C（高圧）は、高圧がある品物（エルボ・45°エルボ・チーズ・ソケット・六角ニップル・プラグ）の「材質」「材質（ソケット）」の行だけ。
  //   ほかの品物（ユニオン・ニップル・キャップ・ブッシング）は「材質（高圧なし）」の行。どの行を出すかは品物一覧の「この行を出すとき」で決める。
  //   S25C（高圧）のときだけ「厚さ（高圧）」（Sch80・Sch160）。LINE の「316」「316L」「PT370」は、ほかの材質にしないで書いてあるまま。
  //   「高圧」「S25C」は S25C（高圧）。高圧がない品物で「高圧」と書いてあれば、オレンジで聞く
  const NEJI = "tsugite:neji", NEJI_SOCK = "材質（ソケット）", NEJI_LOW = "材質（高圧なし）", NEJI_ROWS = ["材質", NEJI_LOW, NEJI_SOCK];
  const HIGH = "S25C（高圧）", NEJI_THICK = "厚さ（高圧）";
  /** LINE に書いてある、ボタンにない材質（316・316L・PT370）を、書いてあるまま */
  const nejiWritten = t => { const m = t.match(/SUS\s*316L?|(?<![\dA-Z])316L?(?![\d])|PT\s*370/i); return m ? m[0].toUpperCase().replace(/\s+/g, "") : ""; };
  const nejiMat = v => {
    const m = String(v || "").normalize("NFKC").trim();
    if (/316/.test(m) || /PT\s*370/i.test(m)) return m;   // 書いてあるまま（11/24）
    if (/S\s*25\s*C|高圧/i.test(m)) return HIGH;
    if (/SUS/i.test(m)) return "SUS304";
    if (/白/.test(m)) return "FCMB（白）";
    if (/黒/.test(m)) return "FCMB（黒）";
    if (/FCMB/i.test(m)) return "FCMB（黒）";
    if (/SS\s*400/i.test(m)) return "SS400";
    return m;
  };
  function fixNeji(r, body, guess) {
    const it = ITEM.get(r.key), name = r.vals["品名"];
    if (!name || !it.opts.some(o => o[0] === NEJI_SOCK)) return;   // 品名がまだ・前の品物一覧（行が1つ）のときは、そのまま
    const has = k => it.opts.some(o => o[0] === k);
    // この品名で出る材質の行（品物一覧の「この行を出すとき」）。前の品物一覧（高圧なしの行がない）は 材質／材質（ソケット）
    const row = NEJI_ROWS.find(k => has(k) && rowShown(it, k, { 品名: name })) || (name === "ソケット" ? NEJI_SOCK : "材質");
    const btns = (it.opts.find(o => o[0] === row) || [row, []])[1];
    const t = String(body || "").normalize("NFKC"), memo = r.how === "memo";
    let v = nejiMat(NEJI_ROWS.map(k => r.vals[k]).find(Boolean));
    NEJI_ROWS.forEach(k => { if (k !== row) delete r.vals[k]; });
    const asked = (guess || []).some(k => NEJI_ROWS.includes(k));
    r.ask = r.ask.filter(k => !NEJI_ROWS.includes(k));
    if (!memo) {   // LINE に書いてある材質を先に（覚えた当て方は、事務員さんがえらんだ値のまま）
      // SUS304 と「高圧」が両方書いてあるときは、S25C（高圧）にしないで書いてあるまま（11/24 持ち主：大岡さんの表には SUS304 の高圧もある。316 と同じあつかい）
      const w = nejiWritten(t) || (/SUS\s*304/i.test(t) && /高圧/.test(t) ? "SUS304" : "");
      if (w) v = /高圧/.test(t) ? withHigh(t, w) : w;
      else if (/高圧|S\s*25\s*C/i.test(t)) v = HIGH;
      else if (/SS\s*400/i.test(t)) v = "SS400";   // ソケットは SS400 のまま・ほかは下で聞く
    }
    const ask = note => { r.ask.unshift(row); r.askNote[row] = note; };
    const pick = btns.filter(b => /FCMB|S25C/.test(b)).join("・");
    if (row !== NEJI_SOCK && v === "SS400") {   // ソケット以外の SS400 は聞く
      const rec = /白/.test(t) ? "FCMB（白）" : /黒/.test(t) ? "FCMB（黒）" : "";
      if (rec) r.vals[row] = rec; else delete r.vals[row];
      ask(memo && !/SS\s*400/i.test(t) ? `前は「SS400」で覚えていました。${pick} のどれですか？` : `SS400 と書いてあります。${pick} のどれですか？`);
      return;
    }
    if (v === HIGH && !btns.includes(HIGH)) {   // 高圧がない品物（ユニオン・キャップ など）
      delete r.vals[row];
      ask(`「高圧」と書いてありますが、高圧の${name}はボタンにありません。どれですか？（ほかの材質なら「なおす」で書けます）`);
      return;
    }
    if (v) r.vals[row] = v; else delete r.vals[row];
    if (asked && !memo && !/SUS|316|PT\s*370|高圧|S\s*25\s*C|白|黒|FCMB|SS\s*400/i.test(t)) r.ask.unshift(row);   // 材質が書いていなければ聞く
    // 厚さ（高圧）：LINE の Sch80・S80・80S などを Sch80・Sch160 に。書いていなければ、えらぶまで入れられない（askMore）
    const m = t.match(/S(?:CH)?\.?\s?(80|160)(?![\d])|(?<![\d])(80|160)\s?S(?![A-Z])/i);
    if (has(NEJI_THICK) && rowShown(it, NEJI_THICK, r.vals)) {
      const hit = m ? `Sch${m[1] || m[2]}` : nejiThick(r.vals[NEJI_THICK]);
      if (hit) r.vals[NEJI_THICK] = hit; else delete r.vals[NEJI_THICK];
    } else {
      delete r.vals[NEJI_THICK];
      // 厚さの行が出ない材質（SUS304 高圧・316 など書いたままの材質）で厚さが書いてあれば、品名のおわりに残す（消えないように）
      if (m && !normU(`${r.extra || ""}`).includes(normU(m[0]))) r.extra = `${r.extra || ""} ${m[0]}`.trim();
    }
    askMore(r);
  }
  /** 書いたままの材質に「高圧」をつける：LINE の「SUS304高圧」「高圧 SUS304」などはその字のまま、はなれていれば「SUS304 高圧」 */
  const withHigh = (t, w) => {
    const core = w.replace(/^SUS/i, "").replace(/L$/i, "");
    const re = new RegExp(`(?:SUS\\s*)?${core}L?\\s*[（(]?\\s*高圧\\s*[)）]?|高圧\\s*(?:SUS\\s*)?${core}L?`, "i");
    const hit = t.match(re);
    return hit ? hit[0].replace(/\s+/g, " ").trim() : `${w} 高圧`;
  };
  const nejiThick = v => { const n = (String(v || "").match(/80|160/) || [])[0]; return n ? `Sch${n}` : ""; };
  /** 溶接継手の厚さ：書いてある厚さ（s40・40S・Sch40 など）を、いまの材質で出ている厚さの行にうつす。
   *  PT370 は「厚さ（PT370）」の s40・s80 だけ、SUS304 は今まで通りの行（11/5）。合うボタンがないときは聞く */
  const fixThick = r => {
    const it = r.key && WELD.has(r.key) ? ITEM.get(r.key) : null;
    if (!it || !r.vals["材質"]) return;
    const shown = it.opts.find(([k]) => /^厚さ/.test(k) && rowShown(it, k, r.vals));
    if (!shown || r.vals[shown[0]]) return;
    const was = Object.keys(r.vals).filter(k => /^厚さ/.test(k) && k !== shown[0] && r.vals[k]).map(k => r.vals[k])[0];
    if (!was) return;
    const num = s => (String(s).match(/\d+/) || [])[0];
    const hit = shown[1].find(b => num(b) === num(was));
    if (hit) r.vals[shown[0]] = hit;
    else r.askNote[shown[0]] = `${was} と書いてあります。${r.vals["材質"]} は ${shown[1].join("・")} です。どれですか？`;
  };
  /** えらんだら出てくる行（PT370 にしたら厚さ など）で、まだ値がない行も聞く（11/5） */
  const askMore = r => {
    const it = r.key ? ITEM.get(r.key) : null;
    if (!it) return;
    fixThick(r);
    it.opts.forEach(([k, , opt]) => { if (!opt && !r.vals[k] && !r.ask.includes(k) && rowShown(it, k, r.vals)) r.ask.splice(r.ask.includes("数") ? r.ask.indexOf("数") : r.ask.length, 0, k); });
    r.ask = r.ask.filter(k => k === "数" || rowShown(it, k, r.vals));   // えらんで出なくなった行は聞かない
  };

  /* ---------- LINE とちがう言葉（12/21 野村さん・YY26097 川島五郎 東温店 縞板修理） ----------
     「SS400 亜鉛ﾒｯｷ CPL-t4.5×914×1829」を AI が鋼板（PL）に当てて、止まらずに入った（CPL＝縞板）。
     1. 品物の種類の言葉が LINE のその行にあって、当てた品物とちがえば聞く（「縞板にする」「鋼板のまま」）。覚えた当て方の行も見る
     2. AI がどの行にも入らない言葉（extra）に入れた言葉が、その行の LINE（と上の見出しの行）になければ、品名に入れずに聞く
     3. メッキの言葉が LINE にあるのに品名にない（足す・なくてよい）。AI の値（材質のユニクロ など）が、LINE にないメッキなら聞く
     「〜のまま」「なくてよい」は、覚えた当て方の vals の「LINEとちがう」にしるしをつけて、次から同じ書き方は聞かない */
  const KIND = "@種類", EXW = "@言葉", PADD = "@メッキ", QTYD = "@数";   // @数＝AI の数が LINE の行の数とちがう（12/23）
  const SPECIAL = new Set([KIND, EXW, PADD, QTYD]);
  /** 品物の種類の言葉（くらべる形 fold にしてから見る。CPL の中の PL は鋼板にしない。L-5×40・C-100 のような記号も） */
  const KINDS = [
    ["kouzai:shima", /CPL|縞鋼板|縞板|縞|シマ鋼板|シマ板|シマPL|チェッカープレート|チェッカー/],
    ["kouzai:pl", /(?<![A-Z])PL(?![A-Z])|鋼板|平板/],
    ["kouzai:angle", /アングル|山形鋼|(?<![A-Z0-9])L-?\d+(?:\.\d+)?[X×*]\d/],
    ["kouzai:fb", /(?<![A-Z])FB(?![A-Z])|平鋼|フラットバー/],
    ["kouzai:round", /(?<![A-Z])RB(?![A-Z])|丸棒|丸鋼(?!管)/],
    ["kouzai:kaku", /角パイプ|角管|角鋼管|STKR/],
    ["kouzai:kakubo", /角棒|角鋼(?!管)/],
    ["kouzai:channel", /チャンネル|溝形鋼|(?<![A-Z0-9])C-\d/],
    ["pipe:stk", /丸パイプ|(?<![A-Z])STK(?!R)/],
  ];
  const KIND_KEYS = new Set(KINDS.map(([k]) => k));
  const liveItem = k => ITEM.has(k) && !ITEM.get(k).hidden && !ITEM.get(k).free;
  /** 文に書いてある種類（品物のキー）と、その言葉（NFKC の字のまま） */
  const kindHits = s => {
    const t = String(s || "").normalize("NFKC"), f = fold(t);
    let hits = KINDS.filter(([k, re]) => liveItem(k) && re.test(f)).map(([k, re]) => ({ key: k, word: f.match(re)[0] }));
    if (hits.some(h => h.key === "kouzai:shima")) hits = hits.filter(h => h.key !== "kouzai:pl");   // 縞鋼板・CPL・チェッカープレート
    if (hits.some(h => h.key === "kouzai:kaku")) hits = hits.filter(h => h.key !== "kouzai:kakubo");   // 角鋼管
    return hits;
  };
  /** メッキの言葉（NFKC の字で見る。「ﾒｯｷ」は「メッキ」になる） */
  const PLATE_RE = /(?:溶融)?亜鉛\s*(?:メッキ|めっき|鍍金)|(?:ドブ|どぶ)\s*(?:漬け?|づけ)?\s*(?:メッキ|めっき)?|溶融亜鉛|電気亜鉛|ユニクロ|クロメート|三価(?:クロメート|クロム)?|HDZ\s*\d*|メッキ|めっき|鍍金/gi;
  /** メッキの種類：「メッキ」だけは「*」（どれにも合う） */
  const famOf = w => (/ユニクロ/.test(w) ? "ユニクロ" : /クロメート|三価/.test(w) ? "クロメート" : /^(メッキ|めっき|鍍金)$/.test(w) ? "*" : "亜鉛");
  const platesOf = s => {
    const t = String(s || "").normalize("NFKC");
    return [...t.matchAll(PLATE_RE)]
      .filter(m => !/(無|ノン)\s*$/.test(t.slice(0, m.index)) && !/^\s*(なし|無し|ナシ|不要)/.test(t.slice(m.index + m[0].length)))   // 「メッキなし」「無メッキ」はメッキではない
      .map(m => ({ word: m[0].replace(/\s+/g, ""), fam: famOf(m[0].replace(/\s+/g, "")) }));
  };
  const famOk = (a, b) => a === b || a === "*" || b === "*";
  const MAT_RE = /SUS|SS\s*\d|S45C|SCM|SNB|STK|ステン|FCMB|SGP|PT\s*370/i;
  /** その行の上の見出しの行（品物の行ではなく、数もない行）。品物の行はとばして、いちばん近い1行 */
  const headText = r => {
    const last = new Set(match.rows.filter(x => x !== r).map(x => Math.max(...x.lines)));
    for (let j = Math.min(...r.lines) - 1; j >= 0; j--) {
      if (last.has(j) || match.parts[j].qty != null) continue;
      return match.parts[j].spec || match.raws[j];
    }
    return "";
  };
  /** extra の言葉が、LINE に書いてあるか（書き方がちがうだけ・おわりの1字（付き/付）・同じ種類のメッキも、書いてあるにする） */
  const inLine = (ctx, t) => {
    const c = fold(ctx), x = fold(t);
    if (!x || c.includes(x) || (x.length >= 3 && c.includes(x.slice(0, -1)))) return true;
    const pw = platesOf(t);
    return !!pw.length && pw.every(p => platesOf(ctx).some(q => famOk(p.fam, q.fam)));
  };
  /** その品物の行（数のある、いちばん下の行）の文と、見出しの文（いっしょに当てた上の行＋上の見出しの行） */
  const ownText = r => match.parts[Math.max(...r.lines)].spec || "";
  const headPart = (r, head) => [...r.lines.slice().sort((a, b) => a - b).slice(0, -1).map(j => match.parts[j].spec), head].filter(Boolean).join(" ");
  /** 種類がちがうか：LINE のその行（なければ見出しの行）の種類の言葉に、当てた品物がない → その言葉（なければ null） */
  const kindDiff = (r, head) => {
    if (!r.key || !KIND_KEYS.has(r.key)) return null;
    let hits = kindHits(ownText(r));
    if (!hits.length) hits = kindHits(headPart(r, head));
    return hits.length && !hits.some(h => h.key === r.key) ? hits : null;
  };
  /** LINE にあるのに品名にないメッキ（見出しの行のメッキは、その行に材質もメッキも書いていないときだけ） */
  const plateMissing = (r, head) => {
    const own = ownText(r);
    let line = platesOf(own);
    if (!line.length && !MAT_RE.test(own.normalize("NFKC"))) line = platesOf(headPart(r, head));
    const name = platesOf(rowSpec(r));
    const miss = [];
    line.forEach(p => { if (!name.some(q => famOk(p.fam, q.fam)) && !miss.some(m => m.fam === p.fam)) miss.push(p); });
    return miss;
  };
  /** AI の数が、LINE の行（数のある、いちばん下の行）の数とちがえば聞く（12/23）。えらぶまでは LINE の数にしておく。
   *  LINE の数が読めない行は、くらべるものがないので見ない。覚えた当て方・文のままの行は LINE の数なので、ちがわない */
  function checkQty(r) {
    const j = r.lines.slice().sort((a, b) => b - a).find(i => match.parts[i].qty != null), p = match.parts[j];
    if (!p || r.qty == null || r.qty === p.qty) return;
    r.qtyAsk = { line: { qty: p.qty, unit: p.unit }, ai: { qty: r.qty, unit: rowUnit(r) } };
    Object.assign(r, r.qtyAsk.line);
    r.ask.push(QTYD);
  }
  function checkRow(r) {
    if (r.wc || !r.key || !ITEM.get(r.key)) return;
    r.wc = true;
    const it = ITEM.get(r.key), head = headText(r), ctx = `${r.body} ${head}`, ai = r.how === "ai";
    r.hi = [];
    // 1. 種類
    const kd = r.kindOk || r.marks.has("種類") ? null : kindDiff(r, head);
    if (kd) {
      r.kindAsk = kd;
      r.hi.push(...kd.map(h => h.word));
      r.ask.unshift(KIND);
    }
    // 2. AI の extra の言葉が、その行の LINE にあるか
    if (ai && r.extra) {
      const toks = r.extra.split(/\s+/).filter(Boolean), out = toks.filter(t => !inLine(ctx, t));
      if (out.length) {
        r.extra = toks.filter(t => !out.includes(t)).join(" ");
        r.exAsk = out;
        r.ask.push(EXW);
      }
    }
    // 3. メッキ：AI の値（えらんだ行の値）が LINE にないメッキ → その行を聞く
    if (ai) {
      const guess = (r.mk && r.mk.guess) || [];
      it.opts.forEach(([k]) => {
        const v = r.vals[k];
        if (!v || guess.includes(k) || r.ask.includes(k) || !platesOf(v).length || inLine(ctx, v)) return;
        r.ask.unshift(k);
        r.askNote[k] = `「${v}」が LINE のこの行に見つかりません（AI の当て）。${k}はどれですか？`;
        r.wordAsk = { ...(r.wordAsk || {}), [k]: true };
      });
    }
    // 3. メッキ：LINE にあるのに品名にない
    const miss = r.marks.has("メッキなし") ? [] : plateMissing(r, head);
    if (miss.length) {
      // その言葉のボタンがある行（ボルトの材質のユニクロ など）は、そのボタンにする。その行を聞いているときは、そこでえらぶので聞かない
      const btn = miss.length === 1 ? it.opts.filter(([k]) => rowShown(it, k, r.vals)).map(([k, ch]) => [k, ch.find(c => platesOf(c).some(p => famOk(p.fam, miss[0].fam)) && fold(c).includes(fold(miss[0].word)))]).find(([, c]) => c) : null;
      if (!(btn && r.ask.includes(btn[0]))) {
        r.plAsk = { words: miss.map(m => m.word), btn: btn || null };
        r.hi.push(...miss.map(m => m.word));
        r.ask.push(PADD);
      }
    }
    // 品名にあるメッキの言葉にも色をつける（LINE のどの字とくらべたかが分かるように）
    if (r.ask.some(k => SPECIAL.has(k))) platesOf(r.body).forEach(p => r.hi.push(p.word));
  }
  /** 種類をかえる（「縞板にする」）：同じ名前の行（厚さ（SS400）→ 厚さ）の値を、同じ字か同じ数のボタンにうつす。うつせない行は聞く */
  function changeKind(r, key) {
    const it = ITEM.get(key), old = r.vals, oldAsk = new Set([...((r.mk && r.mk.guess) || []), ...r.ask]), vals = {}, guess = [];
    for (const [k, ch, opt] of it.opts) {
      const src = old[k] ? k : Object.keys(old).find(o => old[o] && baseOf(o) === baseOf(k));
      if (!src) { if (!opt) guess.push(k); continue; }
      const v = old[src], n = numsOf(v).join("×");
      vals[k] = ch.find(b => fold(b) === fold(v)) || (n && ch.find(b => numsOf(b).join("×") === n)) || v;
      if (oldAsk.has(src)) guess.push(k);
    }
    // 品名に残す字から、新しい品物の種類の言葉をのぞく（縞板にしたのに「CPL」が残らないように）
    const ex0 = String((r.mk && (r.mk.extra || (r.mk.vals0 || {})[EXTRA])) || "");
    const extra = ex0.split(/\s+/).filter(t => t && !kindHits(t).some(h => h.key === key)).join(" ");
    const nr = mkRow(r.lines, key, { ...vals, ...(r.marks.size ? { [OKS]: [...r.marks].join(" ") } : {}) }, guess, r.qty, r.unit, r.how, extra);
    nr.kindOk = true;
    nr.kindFrom = r.key;
    if (r.ask.includes(QTYD)) { nr.qtyAsk = r.qtyAsk; nr.ask.push(QTYD); }   // 数も聞いていれば、種類をえらんだあとで聞く（12/23）
    checkRow(nr);
    return nr;
  }
  /** 「なおす」で入れたとき：そのときの形が LINE とちがえば、しるしをつける（事務員さんがえらんだので、次から聞かない） */
  function markAfterEdit(r) {
    r.marks = new Set();
    if (!r.key || !ITEM.get(r.key)) return;
    const head = headText(r);
    if (kindDiff(r, head)) r.marks.add("種類");
    if (plateMissing(r, head).length) r.marks.add("メッキなし");
  }

  /* ---------- 当てる ---------- */
  async function run(text) {
    const raws = String(text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const my = ++seq;
    if (!raws.length) { match = null; render(); return; }
    await memoReady;
    if (my !== seq) return;
    match = { src: text, raws, parts: raws.map(splitLine), rows: [], notes: [], busy: false, err: "" };
    const { parts } = match, todo = [];
    // 品名の行（数なし）のあとに、サイズ・数だけの行がつづくときは、その行の数だけ品物に分ける（11/5。line-parse.js headsOf）。
    // 例「テフロンサンド リングパッキン T/#9010-A-5-S T2.8」「5k×100A ×1枚」「10k×100A ×6枚」→ 2つ（どちらも品名の行つき）
    const head = headsOf(parts), heads = new Set(Object.values(head));   // head[サイズの行] ＝ その上の品名の行
    const specOf = i => (head[i] != null ? `${parts[head[i]].spec} ${parts[i].spec}` : parts[i].spec);
    const linesOf = i => (head[i] != null ? [head[i], i] : [i]);
    for (let i = 0; i < parts.length; i++) {
      if (heads.has(i)) continue;   // 品名の行は、下のサイズの行といっしょに当てる
      const m = memo[memoDbKey(specOf(i))];
      const m2 = !m && head[i] == null && i + 1 < parts.length && head[i + 1] == null ? memo[memoDbKey(parts[i].spec + " " + parts[i + 1].spec)] : null;   // 見出し＋サイズの2行
      // 見出しの行（数字も数もない）のすぐ下が数字のある行（12/12 mergeHeads）：見出しだけを当てない。
      // 見出しを覚えていなければ、2行とも AI に（見出しだけを AI にきかない）。下の行を同じ品物で覚えていれば、2行で1つの品物
      if (!m2 && !(m && (m.note || m.free)) && head[i] == null && i + 1 < parts.length && head[i + 1] == null && !heads.has(i + 1) && headOnly(i) && sized(i + 1)) {
        const mn = memo[memoDbKey(parts[i + 1].spec)];
        if (!m) { todo.push(i, i + 1); i++; continue; }
        if (mn && !mn.note && !mn.free && mn.key === m.key) { match.rows.push(mkRow([i, i + 1], mn.key, mn.vals, [], parts[i + 1].qty, parts[i + 1].unit, "memo")); i++; continue; }
      }
      if (m && m.note) match.notes.push(...linesOf(i));
      else if (m) match.rows.push(mkRow(linesOf(i), m.free ? null : m.key, m.free ? {} : m.vals, [], parts[i].qty, parts[i].unit, "memo"));
      else if (m2 && !m2.note) { match.rows.push(mkRow([i, i + 1], m2.free ? null : m2.key, m2.free ? {} : m2.vals, [], parts[i + 1].qty, parts[i + 1].unit, "memo")); i++; }
      else todo.push(i);
    }
    match.notes = [...new Set(match.notes)];
    mergeHeads();
    match.busy = todo.length > 0;
    if (!todo.length) match.rows.forEach(checkRow);   // LINE とちがう言葉（12/21）。AI を待つときは、全部の品物がそろってから見る（上の見出しの行を見分けるため）
    render();
    if (!todo.length) return;
    try {
      // 品名の行につづくサイズの行は、品名の行をつけた文で当てる（番号はサイズの行）
      const r = (await call("zairyoAi", { timeout: 180000 })({ task: "match", lines: todo.map(i => ({ i, text: head[i] != null ? `${raws[head[i]]} ${raws[i]}` : raws[i] })) })).data;
      if (my !== seq) return;
      const covered = new Set(r.notes);
      r.notes.forEach(i => match.notes.push(i));
      r.rows.forEach(x => {
        x.lines.forEach(i => covered.add(i));
        const last = parts[x.lines[x.lines.length - 1]];
        const ls = [...new Set(x.lines.flatMap(linesOf))].sort((a, b) => a - b);
        // カンマのある数（1,500本）は、AI の数より行の読み方を使う。読めないとき（数かサイズか分からない）は聞く（12/23）
        match.rows.push(mkRow(ls, x.key, x.vals, x.guess, x.qty != null && !last.comma ? x.qty : last.qty, x.unit || last.unit, x.key ? "ai" : "free", x.extra));
      });
      // AI がどこにも入れなかった行は、文のままの品物にする
      todo.filter(i => !covered.has(i)).forEach(i => match.rows.push(mkRow(linesOf(i), null, {}, [], parts[i].qty, parts[i].unit, "free")));
      mergeHeads();   // ならべて、見出しの行だけの品物を下の行の品物にまとめる（12/12）
      match.rows.forEach(r => { checkQty(r); checkRow(r); });   // LINE とちがう数（12/23）・言葉（12/21）
      match.busy = false;
    } catch (ex) {
      if (my !== seq) return;
      match = { src: text, raws, parts, rows: [], notes: [], busy: false, err: errorText(ex) };
    }
    render();
  }

  /* ---------- 表示 ---------- */
  const optsOf = r => (r.key ? ITEM.get(r.key).opts : []);
  /** LINE とちがう言葉を聞く（12/21）：種類・品名に入れていない言葉・品名にないメッキ・数（12/23） */
  function specialHTML(r, i, k, it) {
    const who = r.how === "memo" ? "前にえらんだ品物" : "AI の当て";
    const nm = key => (ITEM.get(key) || {}).name || key;
    const btn = (mw, label, small, rec) => `<button type="button" data-mw="${esc(mw)}" data-r="${i}"${rec ? ' class="rec"' : ""}>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</button>`;
    const box = (note, btns) => `<div class="mtr-ask"><span>${esc(note)}</span><div class="pick sm">${btns}</div></div>`;
    if (k === KIND) {
      const ks = r.kindAsk || [], one = ks.length === 1;
      return box(`LINE には「${ks.map(h => h.word).join("」「")}」（${ks.map(h => nm(h.key)).join("・")}）と書いてあります。今は「${it.name}」に当てています（${who}）。どれですか？`,
        ks.map(h => btn(`kind:${h.key}`, `${nm(h.key)}にする`, one ? "おすすめ" : "", one)).join("") + btn("kind:", `${it.name}のまま`, who));
    }
    if (k === EXW) return box(`「${(r.exAsk || []).join(" ")}」は、LINE のこの行に見つかりません（AI の当て）。ほかの行の言葉かもしれないので、品名に入れていません。入れますか？`,
      btn("ex:no", "入れない", "おすすめ", true) + btn("ex:yes", "品名に入れる", ""));
    if (k === QTYD) {
      const { line, ai } = r.qtyAsk, q = x => `${fmtQty(x.qty)}${x.unit}`;
      return box(`LINE には「${q(line)}」と書いてありますが、AI は「${q(ai)}」と読みました。数はどちらですか？（ほかの数は「なおす」で）`,
        btn("qty:line", q(line), "LINE のまま", true) + btn("qty:ai", q(ai), "AI の当て"));
    }
    const p = r.plAsk || { words: [] };
    return box(`LINE には「${p.words.join("・")}」と書いてありますが、品名に入っていません。`,
      btn("pl:add", p.btn ? `${p.btn[0]}を ${p.btn[1]} にする` : "品名に足す", "おすすめ", true) + btn("pl:no", "なくてよい", "このまま"));
  }
  /** 「LINE：…」の字。聞いている言葉に色をつける（12/21。くらべた字が分かるように、全角半角をそろえた字で出す） */
  function srcHTML(r) {
    const asking = r.ask.some(k => SPECIAL.has(k) || (r.wordAsk && r.wordAsk[k]));
    const ws = asking ? [...new Set((r.hi || []).filter(Boolean).map(w => w.normalize("NFKC")))].sort((a, b) => b.length - a.length) : [];
    if (!ws.length) return esc(r.raw);
    const t = r.raw.normalize("NFKC"), re = new RegExp(ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi");
    let out = "", at = 0;
    for (const m of t.matchAll(re)) { out += esc(t.slice(at, m.index)) + `<mark>${esc(m[0])}</mark>`; at = m.index + m[0].length; }
    return out + esc(t.slice(at));
  }
  function rowHTML(r, i) {
    const it = r.key ? ITEM.get(r.key) : null;
    // 種類を聞いているときは、それだけ出す（ほかは、品物をえらんでから聞く。品物をかえると聞くことがかわるので）
    const asks = r.ask.includes(KIND) ? [KIND] : r.ask;
    const askHTML = asks.map(k => {
      if (SPECIAL.has(k)) return specialHTML(r, i, k, it);
      if (k === "数") return `<div class="mtr-ask"><span>${match.parts[Math.max(...r.lines)].comma ? "カンマのところが、数かサイズか分かりません" : "数が書いてありません"}。「なおす」で入れてください</span></div>`;
      const ch = (optsOf(r).find(o => o[0] === k) || [k, []])[1];
      const g0 = r.vals[k] || "";
      // ボタンの下の小さい字（⚙ 設定の「ボタンの下の字」。FSGP「SGP の管用・スケジュールなし」など。11/5）
      // 「えらばなくてもよい」行で聞くとき（11/19）：AI の値は「おすすめ」にしないで「AI の当て」。「書かない（空のまま）」もえらべる
      const opt = !!(r.optAsk && r.optAsk[k]), wa = !!(r.wordAsk && r.wordAsk[k]);   // wa＝LINE にないメッキの値（12/21）も「AI の当て」
      // 書いてある数とちがう値（12/2）：書いてあるまま（LINE のまま）をおすすめに。なければ AI の当て（前にえらんだ値）は、おすすめにしない
      const na = r.numAsk && r.numAsk[k], naWho = r.how === "memo" ? "前にえらんだ値" : "AI の当て";
      const sub = v => (na ? (na.rec && v === na.rec ? "LINE のまま" : v === na.was ? naWho : chipHint(it, k, v)) : v === g0 ? (opt || wa ? "AI の当て" : "おすすめ") : chipHint(it, k, v));
      const isRec = v => (na ? !!na.rec && v === na.rec : v === g0 && !opt && !wa);
      return `<div class="mtr-ask"><span>${esc(r.askNote[k] || `${k}が書いてありません。どれですか？`)}</span><div class="pick sm">` +
        [...new Set([g0, na ? na.was : "", ...ch])].filter(Boolean).map(v => `<button type="button" data-mask="${esc(k)}" data-r="${i}" data-v="${esc(v)}"${isRec(v) ? ' class="rec"' : ""}>${esc(v)}${sub(v) ? `<small>${esc(sub(v))}</small>` : ""}</button>`).join("") +
        (opt ? `<button type="button" data-mask="${esc(k)}" data-r="${i}" data-v="">書かない<small>空のまま</small></button>` : "") +
        "</div>" +
        (na ? `<div class="mtr-oth"><input class="inp" data-maskin="${esc(k)}" data-r="${i}" placeholder="ボタンにない数を書く（例 ${esc(na.rec || na.was)}）" aria-label="${esc(k)}を書く" autocomplete="off">` +
          `<button type="button" class="btn" data-maskoth="${esc(k)}" data-r="${i}">これにする</button></div>` : "") +
        "</div>";
    }).join("") + (asks.length < r.ask.length ? '<div class="mtr-ask"><span class="muted">ほかのところは、品物をえらんでから聞きます</span></div>' : "");
    return `
      <li class="mtr${r.ask.length ? " ask" : it ? "" : " free"}" data-r="${i}">
        <div class="mtr-main"><span class="mtr-spec">${esc(rowSpec(r))}</span><span class="mtr-qty num">${r.qty != null ? `×${esc(fmtQty(r.qty))}<small>${esc(rowUnit(r))}</small>` : ""}</span></div>
        ${r.white && !it ? `<span class="tag">文のまま（「白」なので ${FSGP} にしていません）</span>` : r.how === "memo" ? '<span class="tag">前にえらんだ品物</span>' : !it ? '<span class="tag">一覧にない品物（文のまま）</span>' : ""}
        ${it && r.extra ? `<span class="tag">「${esc(r.extra)}」は、どの行にも入らないので品名に残しました</span>` : ""}
        <div class="mtr-foot"><span class="mtr-src">LINE：${srcHTML(r)}</span>${r.editing ? "" : `<button type="button" class="linkbtn muted" data-medit="${i}">なおす</button>`}</div>
        ${askHTML}
        ${r.editing ? editorHTML(r, i) : ""}
      </li>`;
  }
  function editorHTML(r, i) {
    const e = r.ed, it = e.key ? ITEM.get(e.key) : null;
    const kind = `<select class="inp" data-mek="${i}" aria-label="品物"><option value="">一覧にない品物（文のまま）</option>` +
      catalog.cats.map(c => `<optgroup label="${esc(c.name)}">` + c.items.filter(x => !x.free && !x.calc).map(x => {   // 表からえらぶ品物（フランジ用ボルト。12/5）は出さない（六角ボルトをえらぶ）
        const k = `${c.id}:${x.id}`;
        return `<option value="${esc(k)}"${e.key === k ? " selected" : ""}>${esc(x.name)}</option>`;
      }).join("") + "</optgroup>").join("") + "</select>";
    // 行ごとに、スマホと同じボタン（えらんでいるものは色つき。もう一度押すとやめる）と、ボタンにない値を書く欄（11/9）。
    // 前は字の欄（候補つき）だけで、字が入っている行は、その字に合う候補しか出なかった（呼び径しかえらべないように見えた）
    const fields = it
      ? it.opts.filter(([k]) => rowShown(it, k, e.vals)).map(([k, ch, opt]) => {
        const v = e.vals[k] || "", other = !!v && !ch.includes(v);
        return `<div class="mte-f wide"><span>${esc(k)}${opt ? "（えらばなくてもよい）" : ""}</span><div class="pick sm">` +
          ch.map(c => { const h = chipHint(it, k, c); return `<button type="button" data-mepick="${esc(k)}" data-r="${i}" data-v="${esc(c)}" aria-pressed="${v === c}">${esc(c)}${h ? `<small>${esc(h)}</small>` : ""}</button>`; }).join("") +
          `<button type="button" class="oth" data-meoth aria-pressed="${other}">ほか…</button>` +
          `</div><input class="inp" data-mev="${esc(k)}" value="${other ? esc(v) : ""}" placeholder="${esc(k)}を書く" aria-label="${esc(k)}を書く" autocomplete="off"${other ? "" : " hidden"}></div>`;
      }).join("") + `<label class="mte-f wide"><span>品名のおわりに足す字（どの行にも入らない言葉。なければ空）</span><input class="inp" data-meextra value="${esc(e.extra || "")}" autocomplete="off"></label>`
      : `<label class="mte-f wide"><span>品名（文のまま）</span><input class="inp" data-mefree value="${esc(e.body)}"></label>`;
    const u0 = e.unit || (it ? it.unit : "個");
    return `<div class="mte"><label class="mte-f wide"><span>品物</span>${kind}</label><div class="mte-grid">${fields}
        <label class="mte-f"><span>数</span><input class="inp" data-meq inputmode="decimal" value="${e.qtyText != null ? esc(e.qtyText) : e.qty == null ? "" : esc(fmtQty(e.qty))}"></label>
        <label class="mte-f"><span>単位</span><select class="inp" data-meu>${[...new Set([u0, ...units])].map(u => `<option${u === u0 ? " selected" : ""}>${esc(u)}</option>`).join("")}</select></label></div>
      <p class="err" data-meerr></p>
      <div class="row"><button type="button" class="btn primary" data-mok="${i}">これでよい</button><button type="button" class="linkbtn muted" data-mcancel="${i}">やめる</button></div></div>`;
  }
  function render() {
    box.hidden = !match;
    if (!match) { box.innerHTML = ""; onState(); return; }
    let st, cls = "";
    if (match.err) { st = `AI で当てられませんでした（${match.err}）。品名は文のまま入ります`; cls = "bad"; }
    else if (match.busy) st = "AI が品物一覧に当てています…（10秒ほど）";
    else {
      const n = match.rows.filter(r => r.ask.length || r.editing).length;
      st = n ? `当てました。オレンジの ${n} 行をたしかめてください` : "当てました。ちがう行は「なおす」で直せます";
      cls = n ? "warn" : "ok";
    }
    box.innerHTML = `
      <div class="mt-head"><span class="lab">品物一覧に当てる</span><span class="hint ${cls}">${esc(st)}</span>
        ${match.err ? '<button type="button" class="linkbtn" data-mretry>もう一度当てる</button>' : ""}</div>
      <ul class="mtl">${match.err ? "" : match.rows.map(rowHTML).join("")}</ul>
      ${!match.err && match.notes.length ? `<div class="mtn"><span class="lab">品物ではない行（メモに入れます）</span>` +
        match.notes.map(i => `<span class="mtn-r"><span>${esc(match.raws[i])}</span><button type="button" class="linkbtn muted" data-mnote="${i}">品物にする</button></span>`).join("") + "</div>" : ""}`;
    onState();
  }

  /* ---------- 押したとき・書いたとき ---------- */
  const rowAt = el => match && match.rows[Number(el.dataset.r ?? el.closest("[data-r]").dataset.r)];
  box.addEventListener("click", e => {
    const t = e.target.closest("button");
    if (!t || !match) return;
    const d = t.dataset;
    if (d.mask) {
      const r = match.rows[Number(d.r)];
      if (d.v) r.vals[d.mask] = d.v; else delete r.vals[d.mask];   // 「書かない（空のまま）」（11/19）
      r.ask = r.ask.filter(k => k !== d.mask);
      if (r.numAsk) delete r.numAsk[d.mask];
      if (r.wordAsk) delete r.wordAsk[d.mask];
      askMore(r);   // えらんだら出てくる行も聞く（PT370 にしたら厚さ。11/5）
      render();
    } else if (d.mw) {
      // LINE とちがう言葉（12/21）：kind:キー（その品物にする）・kind:（今の品物のまま）・ex:no / ex:yes（品名に入れない／入れる）・pl:add / pl:no（メッキを足す／なくてよい）・qty:line / qty:ai（LINE の数／AI の数）
      const n = Number(d.r), r = match.rows[n], at = d.mw.indexOf(":"), what = d.mw.slice(0, at), v = d.mw.slice(at + 1);
      const drop = k => { r.ask = r.ask.filter(x => x !== k); };
      if (what === "kind" && v && ITEM.get(v)) match.rows[n] = changeKind(r, v);
      else if (what === "kind") { r.marks.add("種類"); drop(KIND); }
      else if (what === "ex") {
        if (v === "yes") r.extra = [r.extra, ...(r.exAsk || [])].filter(Boolean).join(" ");
        drop(EXW);
        delete r.exAsk;
      } else if (what === "qty") {
        Object.assign(r, r.qtyAsk[v]);
        drop(QTYD);
        delete r.qtyAsk;
      } else if (what === "pl") {
        const p = r.plAsk || { words: [] };
        if (v === "add" && p.btn) { r.vals[p.btn[0]] = p.btn[1]; askMore(r); }
        else if (v === "add") r.extra = [r.extra, ...p.words.filter(w => !normU(rowSpec(r)).includes(normU(w)))].filter(Boolean).join(" ");
        else r.marks.add("メッキなし");
        drop(PADD);
        delete r.plAsk;
      }
      render();
    } else if (d.maskoth) {
      // ボタンにない数を書いて「これにする」（12/2）：書いた字のまま、その行に入れる（「なおす」の「ほか…」と同じ）
      const r = match.rows[Number(d.r)], inp = t.closest(".mtr-oth").querySelector("[data-maskin]"), v = String(inp.value || "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 100);
      if (!v) { inp.focus(); return; }
      r.vals[d.maskoth] = v;
      r.ask = r.ask.filter(k => k !== d.maskoth);
      if (r.numAsk) delete r.numAsk[d.maskoth];
      askMore(r);
      render();
    } else if (d.medit) {
      const r = match.rows[Number(d.medit)];
      r.editing = true;
      r.ed = { key: r.key, vals: { ...r.vals }, body: r.body, qty: r.qty, unit: rowUnit(r), extra: r.extra || "" };
      render();
      const sel = box.querySelector(`[data-mek="${d.medit}"]`);
      if (sel) sel.focus();
    } else if (d.mepick) {
      // 「なおす」の行のボタン（11/9）：押したボタンにする。もう一度押すと、えらぶのをやめる
      const r = match.rows[Number(d.r)], v = r.ed.vals;
      if (v[d.mepick] === d.v) delete v[d.mepick]; else v[d.mepick] = d.v;
      render();
    } else if ("meoth" in d) {
      // 「ほか…」：ボタンにない値を書く欄を出す（スマホと同じ）
      const inp = t.closest(".mte-f").querySelector("[data-mev]");
      inp.hidden = false;
      t.setAttribute("aria-pressed", "true");
      inp.focus();
    } else if (d.mcancel) {
      match.rows[Number(d.mcancel)].editing = false;
      render();
    } else if (d.mok) {
      const r = match.rows[Number(d.mok)], e2 = r.ed, li = t.closest("li"), err = li.querySelector("[data-meerr]");
      const q = parseFloat(String(li.querySelector("[data-meq]").value).normalize("NFKC"));
      e2.unit = li.querySelector("[data-meu]").value;
      if (!(q > 0 && q < 100000)) { err.textContent = "数を入れてください"; return; }
      const spec = e2.key ? buildSpec(ITEM.get(e2.key), shownVals(ITEM.get(e2.key), e2.vals)) : String(e2.body || "").trim();
      if (!spec) { err.textContent = e2.key ? "値を1つ以上入れてください" : "品名を入れてください"; return; }
      Object.assign(r, { key: e2.key, vals: e2.key ? e2.vals : {}, body: e2.key ? r.body : spec, qty: q, unit: e2.unit, ask: [], editing: false, how: "edit",
        extra: e2.key ? String(e2.extra || "").trim().slice(0, 200) : "" });
      markAfterEdit(r);   // 事務員さんがえらんだ形が LINE とちがえば、しるしをつけて次から聞かない（12/21）
      render();
    } else if (d.mnote) {
      const i = Number(d.mnote), p = match.parts[i];
      match.notes = match.notes.filter(x => x !== i);
      match.rows.push(mkRow([i], null, {}, [], p.qty, p.unit, "free"));
      match.rows.sort((a, b) => a.lines[0] - b.lines[0]);
      render();
    } else if ("mretry" in d) {
      run(match.src);
    }
  });
  box.addEventListener("input", e => {
    const t = e.target, r = t.closest("[data-r]") && rowAt(t);
    if (!r || !r.ed) return;
    if (t.dataset.mev) {
      const v = t.value.trim();
      if (v) r.ed.vals[t.dataset.mev] = v; else delete r.ed.vals[t.dataset.mev];
      // ボタンにない値を書いたら、その行のボタンの色を消す（書いた値が品名に入る）
      if (v) t.closest(".mte-f").querySelectorAll("[data-mepick]").forEach(b => b.setAttribute("aria-pressed", "false"));
    }
    if ("mefree" in t.dataset) r.ed.body = t.value;
    if ("meextra" in t.dataset) r.ed.extra = t.value;
    if ("meq" in t.dataset) r.ed.qtyText = t.value;   // ボタンを押して書きなおしても、書いた数がのこるように（11/9）
  });
  box.addEventListener("change", e => {
    const t = e.target;
    if ("meu" in t.dataset) { const r = rowAt(t); if (r && r.ed) r.ed.unit = t.value; return; }
    if (!t.dataset.mek) return;
    const r = match.rows[Number(t.dataset.mek)], old = r.ed.key ? ITEM.get(r.ed.key) : null, it = t.value ? ITEM.get(t.value) : null;
    if (!r.ed.unit || (old && r.ed.unit === old.unit)) r.ed.unit = it ? it.unit : r.ed.unit;
    r.ed.key = t.value || null;
    if (it) { const keep = {}; it.opts.forEach(([k]) => { if (r.ed.vals[k]) keep[k] = r.ed.vals[k]; }); r.ed.vals = keep; }
    // 品物をかえたら、聞かずに入れる行（溶接フランジの種類・形・規格）は、はじめからえらんでおくボタンにしておく（11/9）
    if (it) (LINE_DEF[t.value] || []).forEach(k => { if (!r.ed.vals[k] && rowDef(it, k)) r.ed.vals[k] = rowDef(it, k); });
    render();
    const sel = box.querySelector(`[data-mek="${t.dataset.mek}"]`);
    if (sel) sel.focus();
  });

  return {
    run,
    clear() { seq++; match = null; render(); },
    /** いまの品名の文に当てたものか（品名を書きかえたら、当てたものは使わない） */
    isFor: text => !!(match && !match.err && match.src === text),
    active: () => !!match,
    /** その品名の文のようす："none"（まだ）・"busy"（AI が当てている）・"done"（当てた）・"err"（当てられなかった） */
    state: text => (!match || match.src !== text ? "none" : match.err ? "err" : match.busy ? "busy" : "done"),
    /** 入れられないわけ（なければ ""） */
    problem() {
      if (match.busy) return "AI が品物一覧に当てているところです。少し待ってください";
      const n = match.rows.filter(r => r.ask.length || r.editing).length;
      if (n) return `たしかめていない品物が ${n}行 あります（オレンジの行）`;
      if (!match.rows.length) return "品物がありません。品名・数量を入れてください";
      return "";
    },
    /** 注文の品物の行 */
    lines: () => match.rows.map(r => {
      const it = r.key ? ITEM.get(r.key) : null;
      const l = { spec: rowSpec(r).slice(0, 300), qty: r.qty, unit: rowUnit(r) };
      if (it) Object.assign(l, { key: r.key, cat: it.cat, name: it.name, vals: shownVals(it, r.vals) });
      return l;
    }),
    /** 品物ではない行の文（メモに足す） */
    noteTexts: () => match.notes.map(i => match.raws[i]),
    /** たしかめて入れた当て方を覚える（2行までの品物と、品物ではない行） */
    async remember() {
      const upd = {}, at = Date.now();
      match.rows.filter(r => r.lines.length <= 2 && r.orig).forEach(r => {
        // 出さない行の値は覚えない（11/5）。どの行にも入らない言葉は「書いたまま」で覚える（次も品名に残す。11/9）
        // LINE とちがっても聞かないしるし（「種類」「メッキなし」）も、vals の中に覚える（12/21。データベースのルールはそのまま）
        const ok = r.marks && r.marks.size ? { [OKS]: [...r.marks].join(" ") } : {};
        upd[memoDbKey(r.orig)] = r.key ? { key: r.key, vals: { ...shownVals(ITEM.get(r.key), r.vals), ...(r.extra ? { [EXTRA]: r.extra } : {}), ...ok }, at } : { free: true, at };
      });
      match.notes.forEach(i => { const k = memoDbKey(match.parts[i].spec); if (k) upd[k] = { note: true, at }; });
      if (Object.keys(upd).length) await update(ref(db, "zairyo/master/itemMemo"), upd);
    },
  };
}
