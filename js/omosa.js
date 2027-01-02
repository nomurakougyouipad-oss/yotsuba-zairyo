// 品物の重さ（Kg）を、品名から自動で出す（1/2 野村さん「キロは勝手に計算できるように」。材料屋のアプリの金額の欄で使う）
// - AI は使わない。JIS の「1m の重さ」の表と計算式なので、同じ品名ならいつも同じ答え。例：SGP 100A×定尺5.5m ×6本 → 12.2kg/m × 5.5m × 6本 ＝ 402.6kg
// - 分かる物：SGP・STPG／STPT／STS（スケジュール）・TP-A（スケジュール・3mm）・丸パイプ（STK。外径×厚さ）・
//   アングル・平鋼（FB）・丸棒・角棒・角パイプ・チャンネル・C形鋼・H形鋼・鋼板（PL）・縞板（CPL）
// - 品名だけでは決められない物（長さがない・厚さがない・継手・ボルト・加工品 など）は null（欄は空のまま。まちがった重さは入れない）
// - 亜鉛メッキの分の重さは入れない（JIS の重さは、めっきをしていない重さ）
// - 数字のもと：JIS G3452・G3454・G3459（管）、G3192（形鋼）、G3350（C形鋼）、G3466（角パイプ）、G3193（鋼板。縞板は ＋1.67kg/m²）

/* ---------- 表 ---------- */
const OD = { 6: 10.5, 8: 13.8, 10: 17.3, 15: 21.7, 20: 27.2, 25: 34, 32: 42.7, 40: 48.6, 50: 60.5, 65: 76.3, 80: 89.1, 90: 101.6, 100: 114.3, 125: 139.8, 150: 165.2, 175: 190.7, 200: 216.3, 225: 241.8, 250: 267.4, 300: 318.5, 350: 355.6, 400: 406.4, 450: 457.2, 500: 508 };
/** SGP の 1m の重さ（ソケットなし） */
const SGP = { 6: .419, 8: .652, 10: .851, 15: 1.31, 20: 1.68, 25: 2.43, 32: 3.38, 40: 3.89, 50: 5.31, 65: 7.47, 80: 8.79, 90: 10.1, 100: 12.2, 125: 15, 150: 19.8, 175: 24.2, 200: 30.1, 225: 36, 250: 42.4, 300: 53, 350: 67.7, 400: 77.6, 450: 87.5, 500: 97.4 };
const SIZES = [6, 8, 10, 15, 20, 25, 32, 40, 50, 65, 80, 90, 100, 125, 150, 200, 250, 300];
const th = list => Object.fromEntries(SIZES.map((a, i) => [a, list[i]]).filter(([, t]) => t));
/** 厚さ（mm）。5S・10S・20S はステンレスだけ、160 は鋼管だけ */
const SCH = {
  "5S": th([1, 1.2, 1.2, 1.65, 1.65, 1.65, 1.65, 1.65, 1.65, 2.1, 2.1, 2.1, 2.1, 2.8, 2.8, 2.8, 3.4, 4]),
  "10S": th([1.2, 1.65, 1.65, 2.1, 2.1, 2.8, 2.8, 2.8, 2.8, 3, 3, 3, 3, 3.4, 3.4, 4, 4, 4.5]),
  "20S": th([1.5, 2, 2, 2.5, 2.5, 3, 3, 3, 3.5, 3.5, 4, 4, 4, 5, 5, 6.5, 6.5, 6.5]),
  40: th([1.7, 2.2, 2.3, 2.8, 2.9, 3.4, 3.6, 3.7, 3.9, 5.2, 5.5, 5.7, 6, 6.6, 7.1, 8.2, 9.3, 10.3]),
  80: th([2.4, 3, 3.2, 3.7, 3.9, 4.5, 4.9, 5.1, 5.5, 7, 7.6, 8.1, 8.6, 9.5, 11, 12.7, 15.1, 17.4]),
  160: th([0, 0, 0, 4.7, 5.5, 6.4, 6.4, 7.1, 8.7, 9.5, 11.1, 12.7, 13.5, 15.9, 18.2, 23, 28.6, 33.3]),
};
/** 等辺アングル「厚さ×幅」 */
const L = { "3x20": .885, "3x25": 1.12, "3x30": 1.36, "5x30": 2.16, "3x40": 1.83, "5x40": 2.95, "4x45": 2.74, "5x45": 3.38, "4x50": 3.06, "5x50": 3.77, "6x50": 4.43, "4x60": 3.68, "5x60": 4.55, "5x65": 5, "6x65": 5.91, "8x65": 7.66, "5x70": 5.37, "6x70": 6.38, "5x75": 5.76, "6x75": 6.85, "9x75": 9.96, "12x75": 13, "6x80": 7.32, "6x90": 8.28, "7x90": 9.59, "8x90": 11, "10x90": 13.3, "13x90": 17, "6x100": 9.22, "7x100": 10.7, "8x100": 12.2, "10x100": 14.9, "13x100": 19.1, "8x120": 14.7, "9x130": 17.9, "10x130": 19.7, "12x130": 23.4, "15x130": 28.8, "10x150": 22.9, "12x150": 27.3, "15x150": 33.6, "19x150": 41.9 };
/** チャンネル「高さ×幅×厚さ」 */
const CH = { "75x40x5": 6.92, "100x50x5": 9.36, "125x65x6": 13.4, "150x75x6.5": 18.6, "150x75x9": 24, "180x75x7": 21.4, "200x80x7.5": 24.6, "200x90x8": 30.3, "250x90x9": 34.6, "250x90x11": 40.2, "300x90x9": 38.1, "300x90x10": 43.8, "300x90x12": 48.6, "380x100x10.5": 54.5, "380x100x13": 67.3 };
/** C形鋼「高さ×幅×リップ×厚さ」 */
const LC = { "60x30x10x1.6": 1.63, "60x30x10x2.3": 2.25, "75x45x15x1.6": 2.32, "75x45x15x2.3": 3.25, "100x50x20x1.6": 2.88, "100x50x20x2.3": 4.06, "100x50x20x3.2": 5.5, "120x60x20x2.3": 4.78, "120x60x20x3.2": 6.51, "125x50x20x2.3": 4.51, "125x50x20x3.2": 6.13, "150x50x20x2.3": 4.96, "150x50x20x3.2": 6.76, "150x65x20x2.3": 5.5, "150x65x20x3.2": 7.51, "150x75x20x3.2": 8.01, "200x75x20x3.2": 9.27 };
/** H形鋼「高さ×幅×厚さ×厚さ」 */
const H = { "100x100x6x8": 16.9, "125x125x6.5x9": 23.6, "148x100x6x9": 20.7, "150x75x5x7": 14, "150x150x7x10": 31.1, "175x90x5x8": 18, "175x175x7.5x11": 40.4, "194x150x6x9": 29.9, "198x99x4.5x7": 17.8, "200x100x5.5x8": 20.9, "200x200x8x12": 49.9, "244x175x7x11": 43.6, "248x124x5x8": 25.1, "250x125x6x9": 29, "250x250x9x14": 71.8, "294x200x8x12": 55.8, "298x149x5.5x8": 32, "300x150x6.5x9": 36.7, "300x300x10x15": 93, "340x250x9x14": 78.1, "346x174x6x9": 41.2, "350x175x7x11": 49.4, "396x199x7x11": 56.1, "400x200x8x13": 65.4, "446x199x8x12": 65.1, "450x200x9x14": 74.9, "496x199x9x14": 77.9, "500x200x10x16": 88.2 };

/* ---------- 読む ---------- */
/** 継手・ボルト・加工品など、材料そのものではない物・JIS の表では決められない物 */
const NG = /フランジ|エルボ|チーズ|ソケット|ニップル|キャップ|レジューサ|ユニオン|ブッシング|プラグ|カップリング|ボルト|ナット|ワッシャ|座金|ビス|ネジ|バンド|サポート|クランプ|パッキン|ガスケット|バルブ|型切|切板|レーザ|加工|穴|曲|開先|溶断|図面|図示|別紙|一式|パンチング|エキスパンド|グレーチング|ライニング|銅管|塩ビ|VP|角切/;
/** 比重（kg を mm・m で出すための数）。SUS の種類が分からない材質（アルミ など）は null */
function gravity(t) {
  if (/SUS ?(316|317)/.test(t)) return 7.98;
  if (/SUS ?(430|410|409|436|444)/.test(t)) return 7.7;
  if (/SUS ?(30\d|321|310)|ステンレス|TP-?A/.test(t)) return 7.93;
  if (/SUS|アルミ|A5052|A6063|真鍮|黄銅|C3604|銅|チタン|樹脂|MC|PVC/.test(t)) return null;
  return 7.85;
}
/** JIS と同じ、有効数字3けた（1000 以上は整数） */
const sig3 = n => (n >= 1000 ? Math.round(n) : Number((n * (1 + 1e-9)).toPrecision(3)))   /* 2.355 → 2.36 */;
const nums = s => (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);

/** 長さ（mm）を取り出す → { mm, rest（長さをのぞいた字） }。なければ mm は 0 */
function cutLen(t) {
  const ms = [/定尺 ?(\d+(?:\.\d+)?) ?M?(?![\d.])/, /L ?= ?(\d+(?:\.\d+)?) ?(MM|M)?/, /(?<![\d.])(\d{1,2}(?:\.\d+)?) ?M(?![M\w])/, /(?<![\d.])(\d{2,5}(?:\.\d+)?) ?(?:MM|L)(?![A-Z])/];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i].exec(t);
    if (!m) continue;
    const n = Number(m[1]), mm = i === 0 ? (n < 100 ? n * 1000 : n) : i === 1 ? (m[2] === "M" ? n * 1000 : n) : i === 2 ? n * 1000 : n;
    return { mm, rest: t.slice(0, m.index) + " " + t.slice(m.index + m[0].length) };
  }
  return { mm: 0, rest: t };
}
/** 記号（L・FB・C など）のうしろの寸法の数。長さの字がなければ、want こより多い最後の数を長さにする（L65x65x6x6000） */
function dims(body, len, want) {
  const a = nums(body);
  let mm = len;
  if (!mm && a.length > want && a[a.length - 1] >= 100) mm = a.pop();
  return { a, mm };
}

/** 1m の重さが分かる長い物 → { per, mm } か null */
function longItem(t) {
  const g = gravity(t), { mm: len, rest } = cutLen(t);
  if (g == null) return null;
  const steel = g === 7.85, k = g / 7.85;   // 形鋼の表は鉄の重さ。ステンレスは比重の比でなおす
  const after = re => { const m = re.exec(rest); return m ? rest.slice(m.index + m[0].length) : null; };
  let b;
  // 管（呼び径 A）
  const isPipe = /SGP|STPG|STPT|STS ?\d|STPY|TP-?[AS](?![A-Z])/.test(t);
  if (isPipe) {
    const m = /(?<![\d.])(\d{1,3}) ?A(?=S\d|(?![A-WYZ]))/.exec(rest), od = m ? OD[+m[1]] : 0;
    const d = /φ ?(\d+(?:\.\d+)?) ?X ?T? ?(\d+(?:\.\d+)?)/.exec(rest);   // φ21.7×2.0
    if (!od && d) return len ? { per: sig3(Math.PI * g / 1000 * d[2] * (d[1] - d[2])), mm: len } : null;
    if (!od) return null;
    const tail = rest.slice(m.index + m[0].length);
    let mm = len;
    if (!mm) { const x = nums(tail).pop(); if (x >= 300) mm = x; }   // 15A×s10×4000
    if (!mm) return null;
    if (/SGP/.test(t)) return SGP[+m[1]] ? { per: SGP[+m[1]], mm } : null;
    const s = /(?:SCH[. ]?|(?<![A-WYZ])S)(\d{1,3})(?!\d)/.exec(tail) || /(?<![\d.])(\d{1,3}) ?S(?![A-WYZ\d])/.exec(tail);
    const mmT = /(?<![A-WYZ])T ?(\d+(?:\.\d+)?)|(?<![\d.])([1-9](?:\.\d+)?|[12]\d(?:\.\d+)?) ?(?:MM|ミリ)/.exec(tail);
    if (s && mmT) return null;   // 「10s（3ミリ管）」：どちらか分からない
    let w = 0;
    if (s) { const n = +s[1]; w = (SCH[steel ? n : n <= 20 ? n + "S" : n] || {})[+m[1]] || 0; }
    else if (mmT) w = Number(mmT[1] || mmT[2]);
    if (!w || w * 2 >= od) return null;
    return { per: sig3(Math.PI * g / 1000 * w * (od - w)), mm };
  }
  // 角パイプ・丸パイプ（外径・厚さが分かるとき）
  if (/角パイプ|角管|角鋼管|STKR|□/.test(t)) {
    b = after(/□/) ?? after(/STKR ?(?:400|490)?(?![\d.])|STKR/) ?? after(/角パイプ|角鋼管|角管/);
    const { a, mm } = dims(b, len, 3), v = [...a].sort((x, y) => x - y);
    if (a.length === 2) v.push(v[1]);   // □50×2.3
    if (v.length !== 3 || !mm || v[0] * 4 > v[1]) return null;
    return { per: sig3(0.0157 * k * v[0] * (v[1] + v[2] - 3.287 * v[0])), mm };
  }
  if (/丸パイプ|STK(?!R)/.test(t)) {
    b = after(/φ/) ?? after(/STK ?(?:290|400|490|500|540)(?![\d.])|STK/) ?? after(/丸パイプ/);
    const { a, mm } = dims(b, len, 2);
    if (a.length !== 2 || !mm) return null;
    const D = Math.max(...a), w = Math.min(...a);
    return w * 4 > D ? null : { per: sig3(Math.PI * g / 1000 * w * (D - w)), mm };
  }
  // 形鋼・棒
  if (/アングル|山形鋼/.test(t) || /(?<![A-Z\d])L ?-? ?\d+(?:\.\d+)? ?X/.test(t)) {
    b = after(/(?<![A-Z\d])L ?-? ?(?=\d)/) ?? after(/アングル|山形鋼/);
    let { a, mm } = dims(b, len, 3);
    if (!mm && a.length === 3 && a[2] >= 300) mm = a.pop();   // L-6×50×1000
    if (!mm) return null;
    const v = [...a].sort((x, y) => x - y);
    if (v.length === 3 && v[1] !== v[2]) return null;   // 不等辺は表がない
    if (v.length < 2 || v.length > 3 || v[0] * 2 > v[1]) return null;
    const [w, A] = v, per = L[`${w}x${A}`] || w * (2 * A - w) * 0.00785;
    return { per: sig3(per * k), mm };
  }
  if (/平鋼|フラットバー|(?<![A-Z])FB(?![A-Z])/.test(t)) {
    b = after(/(?<![A-Z])FB(?![A-Z])/) ?? after(/平鋼|フラットバー/);
    const { a, mm } = dims(b, len, 2);
    return a.length === 2 && mm ? { per: sig3(a[0] * a[1] * g / 1000), mm } : null;
  }
  if (/丸棒|丸鋼|(?<![A-Z])RB(?![A-Z])/.test(t)) {
    b = after(/φ/) ?? after(/丸棒|丸鋼|RB/);
    if (!/φ/.test(rest) || nums(b).length < 1) b = rest.slice(rest.search(/丸棒|丸鋼|(?<![A-Z])RB(?![A-Z])/));   // 「13φ」「RB-13」
    const { a, mm } = dims(b, len, 1);
    return a.length === 1 && mm ? { per: sig3(a[0] * a[0] * Math.PI / 4 * g / 1000), mm } : null;
  }
  if (/角棒|角鋼/.test(t)) {
    b = after(/角棒|角鋼/);
    const { a, mm } = dims(b, len, a2(b));
    return (a.length === 1 || (a.length === 2 && a[0] === a[1])) && mm ? { per: sig3(a[0] * a[0] * g / 1000), mm } : null;
  }
  if (/チャンネル|溝形鋼|C形鋼|Cチャン|(?<![A-Z\d])C ?-? ?\d+ ?X/.test(t)) {
    b = after(/(?<![A-Z\d])C ?-? ?(?=\d)/) ?? after(/チャンネル|溝形鋼|C形鋼|Cチャン/);
    const { a, mm } = dims(b, len, 4);
    if (!mm) return null;
    const key = a.join("x");
    let per = LC[key] || CH[key] || (a.length === 4 ? CH[a.slice(0, 3).join("x")] : 0) || CH[[...a].sort((x, y) => y - x).join("x")];   // 5×50×100 の順でも
    if (!per && a.length === 2) { const c = Object.keys(CH).filter(x => x.startsWith(key + "x")); if (c.length === 1) per = CH[c[0]]; }   // C-100×50：厚さが1つしかないサイズだけ
    return per && steel ? { per, mm } : null;   // ステンレスのチャンネルは形がちがうので出さない
  }
  if (/H形鋼|H鋼|(?<![A-Z\d])H ?-? ?\d+ ?X/.test(t)) {
    b = after(/(?<![A-Z\d])H ?-? ?(?=\d)/);
    if (b == null) return null;
    const { a, mm } = dims(b, len, 4), key = a.join("x");
    let per = H[key];
    if (!per && a.length === 2) { const c = Object.keys(H).filter(x => x.startsWith(key + "x")); if (c.length === 1) per = H[c[0]]; }
    return per && mm && steel ? { per, mm } : null;
  }
  return null;
}
const a2 = b => (nums(b)[0] === nums(b)[1] ? 2 : 1);

/** 鋼板・縞板 → 1枚の重さ（kg）と、計算の字 */
const FEET = { "3x6": [914, 1829], "4x8": [1219, 2438], "5x10": [1524, 3048], "5x20": [1524, 6096] };
function plate(t) {
  const shima = /CPL|縞|シマ|チェッカー/.test(t);
  if (!shima && !/(?<![A-Z])PL(?![A-Z])|鋼板|平板/.test(t)) return null;
  const g = gravity(t);
  if (g == null || (shima && g !== 7.85)) return null;   // ステンレスの縞板は、メーカーで重さがちがう
  const s = t.replace(/\([^)]*\)/g, " "), m = /(?<![A-Z])C?PL ?-? ?T? ?(?=\d)/.exec(s) || /(?:鋼板|平板|縞板|シマ板)[^\dT]*T? ?(?=\d)/.exec(s);
  if (!m) return null;
  let a = nums(s.slice(m.index + m[0].length));
  if (a.length === 3 && FEET[`${a[1]}x${a[2]}`]) a = [a[0], ...FEET[`${a[1]}x${a[2]}`]];
  if (a.length !== 3 || a[0] > 100 || a[1] < 20 || a[2] < 20) return null;
  const per = a[0] * g + (shima ? 1.67 : 0);   // 1m² の重さ
  return { one: per * a[1] * a[2] / 1e6, text: `${fmt(Number(per.toPrecision(4)))}kg/m² × ${fmt(a[1] / 1000, 4)}m × ${fmt(a[2] / 1000, 4)}m` };
}

const fmt = (n, d = 3) => Number(n).toLocaleString("ja-JP", { maximumFractionDigits: d });
const round1 = n => (n < 10 ? Math.round(n * 100) / 100 : Math.round(n * 10) / 10);

/** 注文の品物1行の重さ → { kg, text: "12.2kg/m × 5.5m × 6本" } か null（品名だけでは分からない） */
export function omosa(l) {
  if (!l || !(Number(l.qty) > 0)) return null;
  const q = Number(l.qty), u = String(l.unit || "").normalize("NFKC").trim();
  const t = (String(l.spec || "")).normalize("NFKC").toUpperCase().replace(/[×✕✖*]/g, "X").replace(/(?<=[\d)A-Z])\s*X\s*(?=[\dTSΦφ定L□])/g, "X").replace(/(?<=\d),(?=\d{3})/g, "").replace(/[ΦØ⌀]/g, "φ").replace(/[‐‑–—−ー](?=\d)/g, "-").replace(/\s+/g, " ").trim();
  if (!t || NG.test(t)) return null;
  const p = plate(t);
  if (p) return /^(枚|個|ケ|コ|丁|本)$/.test(u) ? { kg: round1(p.one * q), text: `${p.text} × ${fmt(q)}${u}` } : null;
  if (/^(M|m|メートル)$/.test(u)) {   // 数が m のとき
    const x = longItem(cutLen(t).mm ? t : t + " 定尺1M");
    return x ? { kg: round1(x.per * q), text: `${fmt(x.per)}kg/m × ${fmt(q)}m` } : null;
  }
  if (!/^(本|個|ケ|コ|丁|枚)$/.test(u)) return null;
  const x = longItem(t);
  if (!x || !(x.mm >= 20 && x.mm <= 30000)) return null;
  return { kg: round1(x.per * x.mm / 1000 * q), text: `${fmt(x.per)}kg/m × ${fmt(x.mm / 1000)}m × ${fmt(q)}${u}` };
}
