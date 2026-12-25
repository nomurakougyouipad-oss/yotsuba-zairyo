// 工場の在庫（12/4 持ち主）── 伊予工場にまとめて買って置くボルトなど（12/4 持ち主：松前工場ではなく伊予工場）。預かり（js/azukari.js）と同じ台帳の形に、単価（買ったときの納品書の単価）を足した
// データ：/zairyo/zaiko/{届け先の番号 p2＝伊予工場}
//   kotei（在庫用の固定の注番。"ZI000"「伊予工場在庫」→ ZI26000）・tanaAt（さいごに棚卸しをした時）
//   items/{番号} = { spec, key?, vals?, unit, qty（残り）, min（知らせる数）, at, by, lots/{番号} = 買った分ごと（ロット）}
//     lots/{番号} = { qty（残り）, qty0（買った数）, price?（納品書の単価。まだなら無い）, chuban（買った注番。手で足した分は ""）, date, orderId?, line?, slipNo?, how, at, by }
//   log/{番号}  = 出し入れの記録（入った・出した・もどした・数を直した・棚卸し・手で足した）。消さない
// 決めたこと（12/4 持ち主）：
// - 在庫から出すと、材料屋には注文しない。在庫の数をへらす（事務所が決める）
// - 出した分の材料費は「単価×数」。単価が2つあるときは、先に買った分から（ロットの古い順）
// - 材料費は「注文の形」（kind "zaiko"・請求ずみ）で残す：使った工事の注番に ＋、買ったときの在庫用の注番に −（台帳アプリは注文を注番ごとに足すだけなので、直さなくてよい）
//   在庫用の注番には「まだ使っていない在庫の金額」が残る。手で足した分（買った注番がない）は − をつけない
// - 在庫用の注文（在庫用の注番）が届いたら、自動で数をふやす（事務所のパソコンが見張る。2台で見ても1回だけ）。単価は、その注文の納品書の単価
// - 単価がまだのうちに出した分は「金額まだ」。納品書が入って単価が分かったら、金額を入れる
// - 少ないときの知らせは、事務所の最初の画面の箱だけ。知らせる数は台帳で変えられる。月1回の棚卸し（理由を残す）
// 12/5 野村さん：
// - 在庫をさわれる（品物を足す・足す・出す・数を直す・知らせる数・棚を変える・棚卸し）のは「在庫の係」の端末だけ。ほかの端末は見るだけ
//   在庫の係になるには「在庫の合言葉」（野村さんだけが知っている）を入れる（サーバーの係 zairyoZaikoKeeper がたしかめて watch に足す。ルールで、端末からは足せない）
//   事務員さんの「依頼から注文する」「LINE・電話の注文」の「在庫から出す」は、今までどおり（出したら係の端末に通知）
// - スマホで1つずつ入れる：品物を足す＝種類（現場と同じボタン。ないものは手で書く）→ 数 → 単位（組・本・個・枚・箱・袋）→ 置き場所（棚）→ 工事の余りか
//   items/{番号}/loc＝置き場所（棚の名前）。一覧は「品物順」と「棚ごと」。さがす（例 M16）
// 12/17 野村さん：品物を足す＝品物をえらぶ画面（現場と同じボタン）の数・単位のまま、「在庫に入れる」ですぐ入れる（あとの数の画面・棚の画面はなし。
//   まちがえたら品物を開いて「数を直す」）。工事の余り・事務員さんに見せないは、今までのはじめの形のまま（在庫のアプリ：工事の余り・見せない／事務所：余りでない・見せない）。
//   棚は、品物を開いて「棚を書く」（はずすこともできる）。棚のある品物が1つもなければ「品物順／棚ごと」は出さない（現場の見るだけの画面も）
// 12/17 野村さん 案A：パソコンの広い画面（はば 1000px より広い）だけ、台帳をカード式にする（在庫のアプリ・事務所の工場の在庫。スマホは今のまま）。
//   上にまとめのカード・まとめた行をカードにして横に3〜4列・押すとその段の下に中身（cardListHTML）
//   札は「事務員さんに見せる」品物にだけ出す（見せない品物のほうが多いので。スマホもそろえる。開いた品物の文とボタンは今までどおり）
// - 工事の余り：ロットの how "amari"・price 0・amari＝どの工事の余りか（注番。分かれば）。出すと「余りから ○本（0円）」（材料費 0円）。在庫用の注番からは引かない
// - 出す：数 → どの工事（日報の工事からえらぶ。件名は自動）→ だれの分か
// - この端末では、アプリを開いたらすぐ工場の在庫を出す（localStorage。端末ごと）
// 12/5 野村さん 案A：在庫だけの単体アプリ（zaiko.html・js/zaiko-app.js）でも、この台帳を使う（setZaikoApp(true)・opts.root に出す）
// - 在庫のアプリでは、注文・お金の所（在庫用に注文する・前と同じに注文・棚卸し・単価・金額・在庫の金額）を出さない。記録の role は "zaiko"
// - 「注文中」は、サーバーが書く zaiko/{場所}/onOrder/{品物} = 注文中の数 を出す（在庫のアプリは注文を読めないため。案）
// 12/25 野村さん：松前工場（p1）を足す・鋼材／パイプ／パッキンを増やす
// - 在庫は1つ（同じ会社なので、工場ごとに分けない。みな /zairyo/zaiko/p2 に入れる）。品物ごとに items/{番号}/place＝置き場の工場（p2＝伊予工場・p1＝松前工場。ない品物は伊予工場。zkPlaceOf）。
//   品物に「伊予工場」「松前工場」の札。上の「全部／伊予工場／松前工場」で切りかえて見る（ui.pl。端末ごとに覚える）。同じ品物でも工場がちがえば、べつの品物（数・棚がべつなので）
// - 品物を足すとき、置き場をえらぶ（ui.addPl。はじめは、この端末で前に入れた置き場。1回も入れていない端末は、えらぶまで入れられない）。まちがえたら、品物を開いて「置き場を変える」
//   「伊予工場」「松前工場」をえらんだ画面から足すと、その工場に入れる（えらばなくてよい）。えらぶのは「全部」から足すときだけ（12/25 野村さん）
// - 種類のタブは、品物が0この種類も出す（先に種類をえらんで足せるように）。0この画面は「まだ品物がありません。下の「品物を足す」から入れてください」と、その下にボタン（noItems。12/25 野村さん）
// - 在庫のアプリの端末（zr_role zaiko）は、だれでも両方の工場の品物を入れる・出す・数を直すができる（canEdit。ルールも同じ）。だれがしたかは記録（log）に残る（ルールで、消せない・名前を変えられない）
//   在庫の係（watch）だけのこと：在庫の通知（両方の工場の分）・職人さんに見せる・事務員さんに見せる・合言葉を変える・棚卸しと在庫用の注文（事務所）
// - 鋼材・パイプ（単位が本で「長さ」の行がある品物）は、1本の長さ（mm）と本数で入れる。vals の 長さ＝mm の数（"1200"）・品名は「SS400 アングル L-6×50 1,200mm」。
//   定尺も長さ（定尺5.5m → 5500。札「定尺」）。長さだけちがう品物は、ボルトと同じように1行にまとめて、開くと長さごと（js/tanomu.js lenItem・lenMm）
import { ref, push, update, onValue, serverTimestamp, runTransaction, get } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth, call } from "./firebase.js";
import { esc, toast, openSheet } from "./common.js";
import { openItem, fmtQty, buildSpec, lenItem, lenMm, mmText, LEN_ROW } from "./tanomu.js";
import { FB_CALC, fbRows, fbPresses, fbSizes, fbRow, fbMats, fbHexKey, fbBolt } from "./flange.js";
import { jobPicker } from "./kouji.js";
import { watchJobs } from "./nippo.js";

export const ZK_PLACE = "p2";   // 工場の在庫を入れてある場所の番号（1つだけ。置き場が松前工場の品物もここに入れる。12/25）
export const PLACE_NAME = { p1: "松前工場", p2: "伊予工場", p3: "東方工場" };
export const ZK_FACTORIES = ["p2", "p1"];   // 品物の置き場の工場（ボタンの順。12/25）
/** 品物（記録）の置き場の工場の番号。place がない前からの品物は伊予工場（12/25） */
export const zkPlaceOf = x => (x && ZK_FACTORIES.includes(x.place) ? x.place : ZK_PLACE);
export const zkPlaceName = x => PLACE_NAME[zkPlaceOf(x)];
/** 置き場の札（「伊予工場」「松前工場」。まとめた行には、中の品物の工場をみな出す） */
const plTag = p => `<span class="zk-t pl ${p}">${esc(PLACE_NAME[p] || p)}</span>`;
const plTags = items => { const ps = new Set(items.map(([, x]) => zkPlaceOf(x))); return ZK_FACTORIES.filter(p => ps.has(p)).map(plTag).join(""); };
/** 品物の種類の数（同じ品物が両方の工場にあっても1つ） */
const kindN = items => new Set(items.map(([, x]) => `${x.spec}|${x.unit}`)).size;
export const zkPath = (place = ZK_PLACE) => `zairyo/zaiko/${place}`;
export const zkSup = (place = ZK_PLACE) => `zaiko-${place}`;
export const zkSupName = (place = ZK_PLACE) => `工場の在庫（${PLACE_NAME[place] || place}）`;
const DEFAULT_KOTEI = "ZI000";   // 在庫用の固定の注番（⚙ 設定の「固定の注番」。松前工場の品物もこの注番。12/25）

const pad = n => String(n).padStart(2, "0");
const md = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
const hm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const ymdOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const num = v => { const n = parseFloat(String(v ?? "").normalize("NFKC").replace(/[,，\s円]/g, "")); return Number.isFinite(n) ? n : null; };
const yen = n => (n == null ? "" : Math.round(Number(n)).toLocaleString("ja-JP"));

// 注番の年（⚙ 設定の「注番の年」）と固定の注番の名前
let YEAR = String(new Date().getFullYear()).slice(2), KOTEI = {}, KAISHA = {};
onValue(ref(db, "common/chubanYear"), s => { if (s.val()) YEAR = String(s.val()); }, () => { });
onValue(ref(db, "common/kotei"), s => { KOTEI = s.val() || {}; }, () => { });
onValue(ref(db, "common/kaisha"), s => { KAISHA = s.val() || {}; }, () => { });   // 出すときの「どの工事？」の会社名（12/5）

/* ---------- 12/5：単位・置き場所・余り・この端末の設定 ---------- */
export const UNITS = ["組", "本", "個", "枚", "箱", "袋"];
const PL_KEY = "yotsuba-zairyo-zkpl", ADDPL_KEY = "yotsuba-zairyo-zkaddpl";   // さいごに見ていた工場（全部なら空）・さいごに品物を入れた置き場（この端末だけ。12/25）
const OPEN_KEY = "yotsuba-zairyo-zkopen", VIEW_KEY = "yotsuba-zairyo-zkview", TAB_KEY = "yotsuba-zairyo-zktab";
const lsGet = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
const lsSet = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } };
/** この端末では、アプリを開いたらすぐ工場の在庫を出す */
export const zkAutoOpen = () => lsGet(OPEN_KEY) === "1";
const plGet = k => { const p = lsGet(k); return ZK_FACTORIES.includes(p) ? p : ""; };
const myUid = () => (auth.currentUser ? auth.currentUser.uid : "");
const isAmari = l => !!l && l.how === "amari";
const locOf = x => String((x && x.loc) || "").trim();
const locSort = (a, b) => a.localeCompare(b, "ja", { numeric: true });
/** 前に入れた置き場所（棚）の名前。pl＝その工場の棚だけ（12/25） */
export const zkLocs = (z, pl = "") => [...new Set(zkItems(z).filter(([, x]) => !pl || zkPlaceOf(x) === pl).map(([, x]) => locOf(x)).filter(Boolean))].sort(locSort);
const normCh = s => String(s || "").normalize("NFKC").toUpperCase().replace(/[\s\-ー－]/g, "");
/** 在庫用の注番（例 ZM26000）と名前 */
export const stockChuban = z => { const k = (z && z.kotei) || DEFAULT_KOTEI; return k.slice(0, 2) + YEAR + k.slice(2); };
const stockName = z => ((KOTEI[(z && z.kotei) || DEFAULT_KOTEI] || {}).name) || "工場の在庫";

/* 在庫のアプリ（zaiko.html。12/5 案A）か。role＝この端末の種類（"zaiko"＝在庫の端末・"office"＝事務所の端末） */
let APP = false, APP_ROLE = "";
export function setZaikoApp(on, role = "") { APP = !!on; APP_ROLE = role; }
const ZK_ROLE = () => (APP ? "zaiko" : "office");   // 出し入れの記録の role
/** この端末で、品物を入れる・出す・数を直すができるか：在庫の係の端末と、在庫のアプリの端末（だれでも。12/25 野村さん） */
const canEdit = z => isWatcher(z, myUid()) || (APP && APP_ROLE === "zaiko");
const whoLabel = x => (x.role === "auto" ? "自動（届いた）" : x.role === "zaiko" ? `在庫のアプリ（${x.by || ""}）` : `事務所（${x.by || ""}）`);

/* サーバーとつながっているか（預かりと同じ。つながっていない間に押すと、この端末の画面にだけ出るので） */
let online = true;
onValue(ref(db, ".info/connected"), s => { online = s.val() === true; });
const OFFLINE = "サーバーとつながっていません。電波やネットをたしかめて、もう一度押してください";

/* ---------- 品物・数・単価 ---------- */
export const zkItems = z => Object.entries((z && z.items) || {}).filter(([, x]) => x && x.spec).sort(([, a], [, b]) => a.spec.localeCompare(b.spec, "ja"));
export const lineSpec = l => (l.spec + (l.note ? " " + l.note : "")).trim();
const valsKey = v => Object.entries(v || {}).filter(([k, x]) => x && k !== "書いたまま").map(([k, x]) => `${k}=${String(x).normalize("NFKC").trim()}`).sort().join("|");
const specKey = s => String(s || "").normalize("NFKC").replace(/\s+/g, "").replace(/(\d),(?=\d{3})/g, "$1").replace(/[xX*]/g, "×").toUpperCase();   // 「1,200mm」は「1200」でもさがせる（12/25）
/* 鋼材・パイプの1本の長さ（12/25） */
const LEN_KEY = /^(kouzai|pipe):/;
/** 長さごとに持つ品物（鋼材・パイプ）の、1本の長さ（mm）。ほかの品物は null */
const lenOf = x => (x && x.unit === "本" && LEN_KEY.test(x.key || "") ? lenMm((x.vals || {})[LEN_ROW]) : null);
/** 定尺の長さか（品物一覧の「定尺5.5m」などのボタンと同じ長さ） */
const isStd = (catalog, x) => { const mm = lenOf(x), it = mm && catalog && catalog.item ? catalog.item.get(x.key) : null, r = it && (it.opts || []).find(o => o[0] === LEN_ROW); return !!r && r[1].some(c => /定尺/.test(c) && lenMm(c) === mm); };
/* ---------- 鋼材・パイプ・パッキンのくらべ方（12/25 野村さん：事務員さんの注文の画面に出す） ----------
   同じ（same）＝品物・えらんだボタン・長さ（mm にそろえる。注文の「定尺5.5m」「5500L」＝在庫の 5500）・品名のあとの言葉（書きそえ）が、みな同じ → 「在庫あり」と「在庫から出す」
   近い（near）＝サイズは同じで、長さか、品名のあとの言葉（「ミガキ」「M10タップ」など）だけがちがう → 札だけ（zkNearMsg）
   鋼板の「切板」は、大きさが品名のあとに書いてある（切板 300×400）ので、それを大きさとしてくらべる。大きさがちがえば、べつの品物。大きさのない切板は、何とも同じにしない */
const MAT_KEY = /^(kouzai|pipe|packing):/, KIRI = "切板";
const flat = s => String(s || "").normalize("NFKC").replace(/(\d),(?=\d{3})/g, "$1").replace(/[xX*]/g, "×").replace(/\s*×\s*/g, "×").replace(/\s+/g, " ").trim();
const upKey = s => flat(s).replace(/\s+/g, "").toUpperCase();
/** 品物の行を、くらべる形に分ける → { size（長さのほかのボタン）, mm, len, extra（品名のあとの言葉）, base（長さの前までの品名）, ng（大きさのない切板） } */
function matOf(l) {
  const v = Object.fromEntries(Object.entries(l.vals || {}).filter(([k, x]) => x && k !== "書いたまま").map(([k, x]) => [k, flat(x)]));
  const t = flat(lineSpec(l)), T = t.toUpperCase(), long = LEN_KEY.test(l.key || "") ? v[LEN_ROW] || "" : "";
  if (long) delete v[LEN_ROW];
  const end = Math.max(0, ...Object.values(v).map(x => { const i = T.indexOf(x.toUpperCase()); return i < 0 ? 0 : i + x.length; }));
  let extra = t.slice(end).replace(/^[\s×]+/, ""), ng = false;
  if (long && extra.toUpperCase().startsWith(long.toUpperCase())) extra = extra.slice(long.length).replace(/^mm(?![a-z])/i, "").trim();
  for (const k of Object.keys(v)) if (v[k] === KIRI) {
    const m = /^(\d+(?:\.\d+)?(?:×\d+(?:\.\d+)?)+)(?=$|[\s(])\s*(.*)$/.exec(extra);
    if (m) { v[k] = m[1]; extra = m[2]; } else ng = true;
  }
  const mm = long ? lenMm(long) : null;
  return { size: valsKey(v).toUpperCase(), mm, len: mm != null ? String(mm) : long.toUpperCase(), extra, base: t.slice(0, end), ng };
}
/** 品物一覧に当てていない注文（LINE の文のまま）を、長さごとの在庫の品物（a＝matOf）と品名の字でくらべる → { mm, extra } か null（ちがう品物） */
function matText(a, l) {
  const t = flat(lineSpec(l)), re = [...a.base.replace(/\s/g, "")].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*");
  const m = a.base && new RegExp(`^${re}(?=$|[\\s×(]|定尺)`, "i").exec(t);
  if (!m) return null;
  const rest = t.slice(m[0].length).replace(/^[\s×]+/, ""), r = /^(?:定尺|L=?)?\d+(?:\.\d+)?(?:mm|m|L)?(?=$|[\s(])/i.exec(rest);
  return { mm: r ? lenMm(r[0]) : null, extra: r ? rest.slice(r[0].length).trim() : rest };
}
/** 在庫の品物 x（鋼材・パイプ・パッキン）と、依頼・注文の品物 l → "same"・"near"・"" */
function matCmp(x, l) {
  if (l.key && l.key !== x.key) return "";
  const a = matOf(x);
  if (a.ng) return "";
  let len, ex;
  if (l.key) {
    const b = matOf(l);
    if (b.ng || a.size !== b.size) return "";
    len = a.len === b.len; ex = upKey(a.extra) === upKey(b.extra);
  } else if (a.mm == null) return x.unit === l.unit && specKey(x.spec) === specKey(lineSpec(l)) ? "same" : "";
  else {
    const b = matText(a, l);
    if (!b) return "";
    len = a.mm === b.mm; ex = upKey(a.extra) === upKey(b.extra);
  }
  return len && ex && x.unit === l.unit ? "same" : len || a.mm != null ? "near" : "";
}
const sameItem = (x, l) => (MAT_KEY.test(x.key || "") ? matCmp(x, l) === "same" : x.unit === l.unit && (x.key && l.key ? x.key === l.key && valsKey(x.vals) === valsKey(l.vals) : specKey(x.spec) === specKey(lineSpec(l))));
/** 依頼・注文の品物と同じ在庫の品物 → [番号, 品物] か null。品物一覧の品物とえらんだボタンが同じ（(B,N) と (B,N,SW,FW) はべつ）。一覧にない品物は品名と単位。鋼材・パイプ・パッキンは matCmp */
export function zkMatch(z, l, pl = "") {   // pl＝その工場に置いてある品物だけ（12/25）。書かなければ、残りのある工場（伊予工場が先）
  const m = zkMatches(z, l, pl);
  return m.find(([, x]) => Number(x.qty) > 0) || m[0] || null;
}
/** 同じ品物を、置き場の工場ごとに（伊予工場・松前工場の順。12/25：同じ品物が両方の工場にあることもある） */
export function zkMatches(z, l, pl = "") {
  if (!l) return [];
  return zkItems(z).filter(([, x]) => (!pl || zkPlaceOf(x) === pl) && sameItem(x, l))
    .sort(([, a], [, b]) => ZK_FACTORIES.indexOf(zkPlaceOf(a)) - ZK_FACTORIES.indexOf(zkPlaceOf(b)));
}
/** 事務員さんの注文の画面（依頼から注文・LINE・電話の注文）でくらべる在庫：「事務員さんに見せない」品物（hideOrder: true）をはずす（12/10 野村さん）。
 *  工事の余りなど、種類も本数もバラバラの在庫は、在庫のアプリには入れても、事務員さんには「工場に在庫あり」「同じサイズのボルト」の札を出さない。
 *  在庫のアプリ・事務所の「工場の在庫」・品物を足すときの「もうある」のたしかめは、今までどおり全部の品物を見る */
export const zkForOrder = z => (z && z.items ? { ...z, items: Object.fromEntries(Object.entries(z.items).filter(([, x]) => !(x && x.hideOrder === true))) } : z);
/** 残っているロット（古い順＝先に買った分から） */
export const lotsOf = x => Object.entries((x && x.lots) || {}).filter(([, l]) => l && Number(l.qty) > 0).sort(([, a], [, b]) => (a.at || 0) - (b.at || 0));
/** 工事の余り（0円）の残り（12/5） */
export const amariQty = x => lotsOf(x).filter(([, l]) => isAmari(l)).reduce((t, [, l]) => t + Number(l.qty), 0);
/** つぎに出す分の単価（いちばん古いロット）。まだなら null */
export const nextPrice = x => { const l = lotsOf(x)[0]; return l && l[1].price != null ? Number(l[1].price) : null; };
/** 残りが知らせる数より少ない */
export const isLow = x => x && x.min != null && Number(x.qty) < Number(x.min);
/** 1回でも在庫が入った品物か（ロットがある。12/4 持ち主：ボルトが届くまでは、最初の画面に知らせを出さない） */
const everIn = x => Object.keys((x && x.lots) || {}).length > 0;
export const zkStarted = z => zkItems(z).some(([, x]) => everIn(x));
/** 最初の画面に出す「少ない」品物：1回でも在庫が入っていて、在庫用に注文して届くのを待っていない（注文中でない）もの */
/** 在庫のアプリで「少ない」に数える品物（12/5 野村さん：事務所の最初の画面の箱と同じ決まり。1回でも在庫が入っていて、注文中でない）。事務所の台帳は今までどおり */
const lowOf = (z, iid, x) => (APP ? isLow(x) && everIn(x) && !(Number(((z && z.onOrder) || {})[iid]) > 0) : isLow(x));
export const lowItems = (z, orders, place = ZK_PLACE) => zkItems(z).filter(([iid, x]) => isLow(x) && everIn(x) && !(orders && onOrder(orders, place, iid) > 0));
/** 今月の棚卸しがまだ（1回でも在庫が入っていて、今月1日より前にしかしていない） */
export function tanaDue(z) {
  if (!zkStarted(z)) return false;
  const d = new Date(), first = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  // はじめて在庫が入った月は、まだ聞かない（入った日を、さいごに数えた日とする）
  const firstIn = Math.min(...zkItems(z).flatMap(([, x]) => Object.values(x.lots || {}).map(l => Number(l && l.at) || Infinity)));
  return !(Math.max(Number(z.tanaAt) || 0, Number.isFinite(firstIn) ? firstIn : 0) >= first);
}
/* ---------- 在庫の係（12/4 野村さん） ----------
   台帳の「このパソコンを在庫の係にする」でオン。係のパソコンだけ：最初の画面の「少ない」「棚卸し」の箱・在庫の通知（少なくなった・在庫から出した）。
   係のパソコンは何台でもよい。noIrai＝このパソコンには依頼の通知を送らない（サーバーの係 functions/notify.js が見る）
   /zairyo/zaiko/{場所}/watch/{パソコンの番号 uid} = { name（パソコンの名前）, at, noIrai } */
export const watchersOf = z => Object.entries((z && z.watch) || {}).filter(([, w]) => w && w.name);
export const isWatcher = (z, uid) => !!(uid && z && z.watch && z.watch[uid]);
/** その品物の、いちばん新しい在庫用の注文 → { sid, supName, qty } か null（「前と同じに注文」） */
export function lastStockOrder(orders, place, iid) {
  let best = null;
  for (const o of orders || []) {
    if (o.status === "cancelled") continue;
    const l = Object.values(o.lines || {}).find(x => x && x.zk === `${place}/${iid}`);
    if (l && (!best || (o.orderedAt || 0) > (best.at || 0))) best = { sid: o.supplier, supName: o.supplierName, qty: Number(l.qty), at: o.orderedAt || 0 };
  }
  return best;
}
/** 同じ品物はないけれど、同じサイズのボルトがある（品物一覧の品物・材質・サイズ・長さが同じで、つける物（セット）か単位だけがちがう）→ [番号, 品物] か null。
 *  12/4 野村さん：在庫は (B,N)、依頼が (B,N,SW,FW) や「本」のときに「同じサイズのボルトが在庫にあります（座金はべつ）」と札だけ出す（在庫から出すボタンは出さない） */
function zkNear(z, l) {
  if (!l || !l.key || MAT_KEY.test(l.key) || zkMatch(z, l)) return null;   // ボルトだけ（鋼材・パイプ・パッキンは zkNearMsg の下の分。12/25）
  const strip = v => Object.fromEntries(Object.entries(v || {}).filter(([k, x]) => x && k !== "セット" && k !== "書いたまま"));
  const lk = valsKey(strip(l.vals));
  if (!lk) return null;
  return zkItems(z).find(([, x]) => x.key === l.key && valsKey(strip(x.vals)) === lk && Number(x.qty) > 0) || null;
}
/** 同じサイズの札の字（ボルト） */
function zkNearText(x, l) {
  const set = (x.vals && x.vals["セット"]) || "", wset = (l.vals && l.vals["セット"]) || "";
  const why = l.unit !== x.unit ? `在庫は${x.unit}（ナットつき）` : /W/.test(wset) && !/W/.test(set) ? "座金はべつ" : "つける物がちがいます";
  return `同じサイズのボルト（${set || x.spec}）が${zkPlaceName(x)}の在庫にあります（残り ${fmtQty(x.qty)}${x.unit}・${why}）`;
}
/** ぴったり同じ品物はないけれど、同じサイズの物があるときの札の字（なければ ""）。事務員さんの注文の画面で、札だけ出す（在庫から出すボタンは出さない）
 *  ボルト：つける物・単位だけがちがう（zkNear）。鋼材・パイプ・パッキン（12/25 野村さん）：「同じサイズの在庫あり（伊予工場 1,200mm ×2本）」。長い順に、工場ごとに出す */
export function zkNearMsg(z, l) {
  if (!l) return "";
  const b = zkNear(z, l);
  if (b) return zkNearText(b[1], l);
  const cmp = zkItems(z).filter(([, x]) => Number(x.qty) > 0 && MAT_KEY.test(x.key || "")).map(([, x]) => ({ x, c: matCmp(x, l) }));
  if (cmp.some(o => o.c === "same")) return "";
  const near = cmp.filter(o => o.c === "near").map(({ x }) => ({ x, a: matOf(x) })).sort((p, q) => (q.a.mm || 0) - (p.a.mm || 0));
  if (!near.length) return "";
  const one = ({ x, a }) => `${a.mm != null ? mmText(a.mm) + " " : ""}${a.extra ? `「${a.extra}」` : ""}×${fmtQty(x.qty)}${x.unit}`;
  const at = ZK_FACTORIES.map(p => ({ p, ls: near.filter(o => zkPlaceOf(o.x) === p) })).filter(o => o.ls.length);
  const why = l.key ? matOf(l).extra : (matText(near[0].a, l) || {}).extra || "";   // 注文の品名のあとの言葉（在庫のどれにもないとき、たしかめてもらう）
  return `同じサイズの在庫あり（${at.map(o => `${PLACE_NAME[o.p]} ${o.ls.map(one).join("・")}`).join("、")}）${why && !near.some(o => upKey(o.a.extra) === upKey(why)) ? `。注文の「${why}」は、在庫の品名にありません` : ""}`;
}
/** まだ届いていない在庫用の注文の数（その品物ぶん） */
export const onOrder = (orders, place, iid) => (orders || []).filter(o => o.status === "wait")
  .reduce((t, o) => t + Object.entries(o.lines || {}).filter(([, l]) => l && l.zk === `${place}/${iid}` && !l.zkDone && !l.cx)   // 取り消した品物はのぞく・一部届いたら、のこりの数（12/11）
    .reduce((u, [lid, l]) => u + Math.max(0, Number(l.qty || 0) - gotOf(o, lid)), 0), 0);
/** 品物ごとの「届いた」の数（got。js/chumon.js。12/11） */
const gotOf = (o, lid) => Object.values((o && o.got) || {}).filter(g => g && g.line === lid).reduce((t, g) => t + (Number(g.qty) || 0), 0);

/** 先に買った分から q だけ出す（ロットの残りをへらす）→ { lots（あたらしい形）, alloc: [{lot, q, price, chuban}] }。ロットが足りない分（数を直してふえた分など）は lot "" */
function takeFifo(x, q) {
  const lots = JSON.parse(JSON.stringify(x.lots || {})), alloc = [];
  let left = q;
  for (const [lid] of lotsOf(x)) {
    if (left <= 0) break;
    const l = lots[lid], t = Math.min(left, Number(l.qty));
    alloc.push({ lot: lid, q: t, price: l.price != null ? Number(l.price) : null, chuban: l.chuban || "", amari: isAmari(l) });
    l.qty = Number(l.qty) - t;
    left -= t;
  }
  if (left > 0) alloc.push({ lot: "", q: left, price: nextPriceOf(x), chuban: "" });
  return { lots, alloc };
}
// 工事の余り（0円）は単価に使わない。余りしかない品物は 0（12/5）
const nextPriceOf = x => {
  const ls = Object.values(x.lots || {}).filter(l => l), all = ls.filter(l => l.price != null && !isAmari(l)).sort((a, b) => (b.at || 0) - (a.at || 0));
  return all.length ? Number(all[0].price) : ls.length && ls.every(isAmari) ? 0 : null;
};
const allocAmount = alloc => (alloc.every(a => a.price != null) ? Math.round(alloc.reduce((t, a) => t + a.q * a.price, 0)) : null);

/* ---------- 在庫から出す・もどす ---------- */
/** 在庫から出す。to = { chuban, kenmei, reqId?, lid? }、extra＝いっしょに書くもの（依頼の「済み」など）→ { logId, amount（単価まだなら null） } */
export async function stockOut({ place = ZK_PLACE, iid, q, to, me, extra = {}, z, who = "" }) {   // who＝だれの依頼か（現場の注文者・LINE の注文者。通知に出す）
  if (!online) throw new Error(OFFLINE);
  if (!(q > 0)) throw new Error("出す数を入れてください");
  const base = zkPath(place), by = String((me && me.name) || "事務所").slice(0, 60);
  let res = null, short = false;
  const tr = await runTransaction(ref(db, `${base}/items/${iid}`), x => {
    if (!x) return x;
    if (!(Number(x.qty) >= q)) { short = true; return; }
    short = false;
    const { lots, alloc } = takeFifo(x, q);
    res = { alloc, from: Number(x.qty), to: Number(x.qty) - q, item: { spec: x.spec, unit: x.unit, key: x.key || "", vals: x.vals || null, pl: zkPlaceOf(x) } };
    return { ...x, qty: Number(x.qty) - q, lots, at: Date.now(), by };
  });
  if (short) throw new Error("在庫が足りません（ほかのパソコンで出したかもしれません）。画面を見なおしてください");
  if (!tr.committed || !res) throw new Error("在庫を出せませんでした");
  const { alloc, item } = res, amount = allocAmount(alloc);
  const logId = push(ref(db, `${base}/log`)).key, useId = push(ref(db, "zairyo/orders")).key;
  const line = q2 => ({ spec: item.spec.slice(0, 300), qty: q2, unit: item.unit, ...(item.key ? { key: item.key } : {}), ...(item.vals && Object.keys(item.vals).length ? { vals: item.vals } : {}) });
  const ord = (chuban, kenmei, q2, nouhin, side) => ({
    kind: "zaiko", supplier: zkSup(item.pl), supplierName: zkSupName(item.pl), to: "", chuban, kenmei: String(kenmei || "").slice(0, 100) || "（工場の在庫）",
    status: "billed", lines: { l01: line(q2) }, orderedAt: serverTimestamp(), orderedBy: by, billedAt: serverTimestamp(), billedBy: by,
    zaiko: { place, iid, log: logId, side }, ...(nouhin != null ? { nouhin } : {}),
  });
  const upd = { ...(typeof extra === "function" ? extra(logId) : extra) };   // extra(出した記録の番号) でもよい（依頼の品物に記録の番号を入れる）
  upd[`zairyo/orders/${useId}`] = ord(to.chuban, to.kenmei, q, amount, "use");
  // 買ったときの在庫用の注番から、同じ金額をひく（注番ごと）
  const stockIds = {}, byCh = {};
  alloc.filter(a => a.chuban).forEach(a => { const g = byCh[a.chuban] || (byCh[a.chuban] = { q: 0, part: [] }); g.q += a.q; g.part.push(a); });
  for (const [ch, g] of Object.entries(byCh)) {
    const id = push(ref(db, "zairyo/orders")).key, amt = allocAmount(g.part);
    stockIds[ch] = id;
    upd[`zairyo/orders/${id}`] = ord(ch, `在庫から出した分（${to.chuban}）`, g.q, amt == null ? null : -amt, "stock");
  }
  upd[`${base}/log/${logId}`] = {
    at: serverTimestamp(), by, role: ZK_ROLE(), kind: "out", iid, place: item.pl, spec: item.spec.slice(0, 300), unit: item.unit, from: res.from, to: res.to,
    chuban: to.chuban, kenmei: String(to.kenmei || "").slice(0, 100), ...(to.reqId ? { reqId: to.reqId, lid: to.lid } : {}),
    ...(who ? { who: String(who).slice(0, 40) } : {}), ...(auth.currentUser ? { byUid: auth.currentUser.uid } : {}), ...(amount != null ? { amount } : {}),
    alloc: Object.fromEntries(alloc.map((a, i) => [a.lot || `_${i}`, { q: a.q, ...(a.price != null ? { price: a.price } : {}), ...(a.chuban ? { chuban: a.chuban } : {}), ...(a.amari ? { amari: true } : {}) }])),
    orders: { use: useId, ...(Object.keys(stockIds).length ? { stock: stockIds } : {}) },
  };
  try {
    await update(ref(db), upd);
  } catch (ex) {   // 書けなかったら、へらした数をもどす
    await runTransaction(ref(db, `${base}/items/${iid}`), x => {
      if (!x) return x;
      const lots = JSON.parse(JSON.stringify(x.lots || {}));
      alloc.forEach(a => { if (a.lot && lots[a.lot]) lots[a.lot].qty = Number(lots[a.lot].qty) + a.q; });
      return { ...x, qty: Number(x.qty) + q, lots };
    }).catch(() => { });
    throw ex;
  }
  return { logId, amount, amari: alloc.filter(a => a.amari).reduce((t, a) => t + a.q, 0) };   // amari＝工事の余り（0円）から出した数（12/5）
}
/** 出したあとの知らせの字（余りから ○本（0円）・金額） */
export function outMoneyText(r, q, unit) {
  const money = r.amount != null ? `${yen(r.amount)}円` : "金額まだ";
  if (!r.amari) return money;
  return `余りから ${fmtQty(r.amari)}${unit}（0円）${r.amari < q ? `・あわせて ${money}` : ""}`;
}

/** 在庫から出したのをもどす（数を、出したロットにもどす。材料費の注文は「取り消した」にする）。extra＝いっしょに書くもの（依頼の在庫の印を消すなど） */
export async function stockBack({ place = ZK_PLACE, logId, z, me, extra = {} }) {
  if (!online) throw new Error(OFFLINE);
  const base = zkPath(place), x0 = ((z && z.log) || {})[logId], by = String((me && me.name) || "事務所").slice(0, 60);
  if (!x0 || x0.kind !== "out") throw new Error("出した記録が見つかりません");
  if (x0.back) throw new Error("もう、もどしてあります");
  const q = Object.values(x0.alloc || {}).reduce((t, a) => t + Number(a.q || 0), 0);
  let from = 0, toQ = 0, pl = ZK_PLACE;
  const tr = await runTransaction(ref(db, `${base}/items/${x0.iid}`), x => {
    if (!x) return x;
    pl = zkPlaceOf(x);
    const lots = JSON.parse(JSON.stringify(x.lots || {}));
    for (const [lid, a] of Object.entries(x0.alloc || {})) if (lots[lid]) lots[lid].qty = Number(lots[lid].qty) + Number(a.q);
    from = Number(x.qty); toQ = from + q;
    return { ...x, qty: toQ, lots, at: Date.now(), by };
  });
  if (!tr.committed) throw new Error("在庫にもどせませんでした（在庫の品物が見つかりません）");
  const bid = push(ref(db, `${base}/log`)).key, upd = { ...extra };
  const ids = [x0.orders && x0.orders.use, ...Object.values((x0.orders && x0.orders.stock) || {})].filter(Boolean);
  ids.forEach(id => Object.assign(upd, { [`zairyo/orders/${id}/status`]: "cancelled", [`zairyo/orders/${id}/cancelledAt`]: serverTimestamp(), [`zairyo/orders/${id}/cancelledBy`]: by }));
  upd[`${base}/log/${logId}/back`] = bid;
  upd[`${base}/log/${bid}`] = { at: serverTimestamp(), by, role: ZK_ROLE(), kind: "back", iid: x0.iid, place: pl, spec: x0.spec, unit: x0.unit, from, to: toQ, chuban: x0.chuban || "", kenmei: x0.kenmei || "", back: logId };
  await update(ref(db), upd);
}

/* ---------- 在庫用の注文が届いたら、ふやす（事務所のパソコンが見張る） ---------- */
const sizeNums = t => (String(t || "").normalize("NFKC").replace(/SUS[-\s]?3\d\dL?|SS\s?400|SNB\s?7|S\s?45\s?C/gi, " ").match(/\d+(?:\.\d+)?/g) || []).map(Number);
/** 注文の品物の行の、納品書の単価（納品書の行と寸法の数・数で合わせる）→ { price, slipNo, date } か null */
export function slipPriceOf(o, lid) {
  const l = (o.lines || {})[lid];
  if (!l) return null;
  const many = Object.keys(o.lines || {}).length > 1;
  let best = null, bs = -1;
  for (const s of Object.values(o.slips || {})) {
    for (const r of Object.values(s.rows || {})) {
      if (!r || r.price == null) continue;
      const pool = sizeNums(l.spec); let hit = 0;
      sizeNums(r.spec).forEach(n => { const k = pool.indexOf(n); if (k >= 0) { hit++; pool.splice(k, 1); } });
      const sc = hit * 2 + (Number(r.qty) === Number(l.qty) ? 1 : 0);
      if (sc > bs) { bs = sc; best = { price: Number(r.price), slipNo: s.no || "", date: s.date || "" }; }
    }
  }
  return best && (!many || bs > 0) ? best : null;
}
let watching = false;
/** 届いた在庫用の注文を在庫にふやす・単価がまだのロットに単価を入れる・金額まだの「出した分」に金額を入れる */
export async function zkWatch(orders, all, me) {
  if (watching || !online || !orders || !all) return;
  watching = true;
  try {
    const by = "自動（届いた）";
    for (const o of orders) {
      const whole = o.status === "arrived" || o.status === "billed";
      if (!whole && o.status !== "wait") continue;
      for (const [lid, l] of Object.entries(o.lines || {})) {
        if (!l || !l.zk || l.zkDone || l.cx) continue;   // 取り消した品物（12/11）はふやさない
        if (!whole && !(gotOf(o, lid) >= Number(l.qty))) continue;   // まだの注文でも、品物ごとに「届いた」なら、ふやす（12/11）
        const [place, iid] = String(l.zk).split("/");
        if (!all[place] || !((all[place].items || {})[iid])) continue;
        // 先に「ふやした」の印を立てる（もう立っていたら、ほかのパソコンがふやした）
        const claim = await runTransaction(ref(db, `zairyo/orders/${o.id}/lines/${lid}/zkDone`), v => (v ? undefined : true));
        if (!claim.committed) continue;
        const sp = slipPriceOf(o, lid), lotId = push(ref(db, `${zkPath(place)}/items/${iid}/lots`)).key, q = Number(l.qty);
        let from = 0, toQ = 0, spec = l.spec, unit = l.unit, pl = ZK_PLACE;
        await runTransaction(ref(db, `${zkPath(place)}/items/${iid}`), x => {
          if (!x) return x;
          from = Number(x.qty) || 0; toQ = from + q; spec = x.spec; unit = x.unit; pl = zkPlaceOf(x);
          const lots = { ...(x.lots || {}) };
          lots[lotId] = { qty: q, qty0: q, ...(sp ? { price: sp.price, slipNo: sp.slipNo } : {}), chuban: o.chuban || "", date: (sp && sp.date) || ymdOf(new Date(o.arrivedAt || Date.now())), orderId: o.id, line: lid, how: "order", at: Date.now(), by };
          return { ...x, qty: toQ, lots, at: Date.now(), by };
        });
        const gid = push(ref(db, `${zkPath(place)}/log`)).key;
        await update(ref(db, `${zkPath(place)}/log/${gid}`), { at: serverTimestamp(), by, role: "auto", kind: "in", iid, place: pl, spec, unit, from, to: toQ, chuban: o.chuban || "", orderId: o.id, ...(sp ? { amount: Math.round(sp.price * q) } : {}) });
      }
    }
    // 単価がまだのロット：その注文に納品書が入っていたら、単価を入れる。その分を出した記録の金額も入れる
    for (const [place, z] of Object.entries(all)) {
      for (const [iid, x] of zkItems(z)) {
        for (const [lotId, lot] of Object.entries(x.lots || {})) {
          if (!lot || lot.price != null || !lot.orderId) continue;
          const o = orders.find(y => y.id === lot.orderId), sp = o && slipPriceOf(o, lot.line);
          if (!sp) continue;
          const upd = { [`${zkPath(place)}/items/${iid}/lots/${lotId}/price`]: sp.price, [`${zkPath(place)}/items/${iid}/lots/${lotId}/slipNo`]: sp.slipNo };
          const prices = { [lotId]: sp.price };
          for (const [gid, g] of Object.entries(z.log || {})) {
            if (!g || g.kind !== "out" || g.back || g.amount != null || !(g.alloc || {})[lotId]) continue;
            const parts = Object.entries(g.alloc).map(([k, a]) => ({ q: Number(a.q), price: a.price != null ? Number(a.price) : prices[k] ?? ((x.lots || {})[k] || {}).price ?? null, chuban: a.chuban || "" }));
            upd[`${zkPath(place)}/log/${gid}/alloc/${lotId}/price`] = sp.price;
            const amt = allocAmount(parts);
            if (amt == null) continue;
            upd[`${zkPath(place)}/log/${gid}/amount`] = amt;
            if (g.orders && g.orders.use) upd[`zairyo/orders/${g.orders.use}/nouhin`] = amt;
            for (const [ch, id] of Object.entries((g.orders && g.orders.stock) || {})) {
              const a2 = allocAmount(parts.filter(p => p.chuban === ch));
              if (a2 != null) upd[`zairyo/orders/${id}/nouhin`] = -a2;
            }
          }
          await update(ref(db), upd);
        }
      }
    }
  } finally { watching = false; }
}

/* ---------- 台帳の画面 ---------- */
const KIND = { in: "入った", out: "出した", back: "出したのをもどした", fix: "数を直した", tana: "棚卸し", add: "手で足した", min: "知らせる数", move: "置き場を変えた" };
// 書いている・えらんでいる途中の画面（データが変わっても、かきなおさない）
const FORM_MODES = ["fix", "min", "add", "out", "loc", "plc", "item", "tana", "order", "backask"];
/** パソコンの広い画面（はば 1000px より広い）：台帳をカード式にする（12/17 野村さん 案A。スマホ・せまい画面は今のまま） */
const WIDE_MQ = typeof matchMedia === "function" ? matchMedia("(min-width: 1000px)") : null;
const isWide = () => !!(WIDE_MQ && WIDE_MQ.matches);
/** 台帳を開く。opts = { place, me, catalog, sups（在庫用に注文する材料屋）, places, getOrders(), getReqs(), onOrder(注文の番号)（注文の画面を開く）, root（在庫のアプリ：この中に出す） }
 *  ui＝はじめの状態（品物をえらぶ画面からもどったときなど） */
export function openZaiko(opts, ui = {}) {
  const place = opts.place || ZK_PLACE;
  const st = {
    ui: { mode: "", iid: "", cat: "", line: null, manual: false, q: "", view: lsGet(VIEW_KEY) === "loc" ? "loc" : "name", tab: lsGet(TAB_KEY), grp: "", log: "", pre: null, done: "", lastLoc: "", who: "", job: null, meOpen: false, logOpen: null, pl: plGet(PL_KEY), addPl: plGet(ADDPL_KEY), ...ui },   // pl＝見ている工場（""＝全部）・addPl＝品物を足す置き場（12/25）
    staff: [], jobs: null, picker: null,
  };
  let off = () => { }, offJobs = null;
  const setup = p => {
    const w = p.querySelector("#zkWrap");
    // 出す：どの工事？（現場の画面と同じ。日報の工事からえらぶ・件名は自動。12/5）
    const mount = () => {
      st.picker = null;
      const el = w.querySelector("#zkJob");
      if (!el) return;
      if (!offJobs) offJobs = watchJobs(d => { st.jobs = d; if (st.picker) st.picker.setJobs(d); }, () => {
        const n = w.querySelector("#kjNote"); if (n) n.textContent = "日報を読めませんでした。下の「一覧にない工事」に注番と工事件名を書いてください";
      });
      st.picker = jobPicker(el, { me: (opts.me && opts.me.name) || "", kaishaName: ch => (KAISHA[String(ch).slice(0, 2)] || {}).name || "", recent: () => recentJobs(st.z), value: st.ui.job || undefined, onChange: v => { st.ui.job = v; } });
      if (st.jobs) st.picker.setJobs(st.jobs);
    };
    const draw = (force = false) => {
      if (!force && (w.dataset.dirty || FORM_MODES.includes(st.ui.mode))) return;
      delete w.dataset.dirty;
      w.classList.toggle("zk-wide", isWide());
      w.innerHTML = ledgerHTML(opts, place, st);
      mount();
      if (opts.afterDraw) opts.afterDraw(w, st.ui);   // 在庫のアプリ：設定の通知の欄・⚙ のようす（12/5）
    };
    opts.redraw = () => { if (st.z) draw(); };
    // 在庫のアプリの ⚙ 設定を開く・閉じる（on を書かなければ、かわりばんこ。書いている途中の画面はやめる。12/5）
    opts.toggleSet = on => {
      Object.assign(st.ui, { set: on == null ? !st.ui.set : !!on, mode: "", line: null, manual: false, pre: null, done: "", job: null, who: "", log: "", fb: null });
      st.picker = null; delete w.dataset.dirty;
      if (st.z) draw(true);
      if (typeof scrollTo === "function") scrollTo(0, 0);
      return st.ui.set;
    };   // 品物一覧を読んだら、かきなおす（在庫のアプリの種類のタブ。12/5）
    off = onValue(ref(db, zkPath(place)), s => {
      const first = !st.z; st.z = s.val() || {}; draw(first);
      if (first && st.ui.addLine) { const l = st.ui.addLine; st.ui.addLine = null; addPicked(w, opts, place, st, draw, l); }   // 品物をえらぶ画面の「在庫に入れる」（12/17）
    }, ex => { w.innerHTML = `<p class="err">在庫を読めませんでした（${esc(ex.message || ex)}）</p>`; });
    if (WIDE_MQ) {   // パソコンの画面のはばが変わったら（広い ↔ せまい）、かきなおす（12/17）
      const onWide = () => { if (st.z) draw(); }, off0 = off;
      WIDE_MQ.addEventListener("change", onWide);
      off = () => { off0(); WIDE_MQ.removeEventListener("change", onWide); };
    }
    get(ref(db, "zairyo/master/staff")).then(s => {   // だれの分？（注文する人の一覧。かくした人は出さない）
      const v = s.val() || {};
      st.staff = Object.keys(v).filter(n => !(v[n] && v[n].hidden)).sort((a, b) => a.localeCompare(b, "ja"));
      const el = w.querySelector(".zk-who"); if (el) el.innerHTML = whoBtns(st);
    }, () => { });
    w.addEventListener("input", e => {
      if (e.target.id === "zkQ") {   // さがす：一覧だけかきなおす（品物の「出す」などを開いていたら、閉じる）
        st.ui.q = e.target.value;
        if (["fix", "min", "add", "out", "loc", "plc"].includes(st.ui.mode)) { st.ui.mode = ""; st.picker = null; delete w.dataset.dirty; }
        const L = w.querySelector("#zkList"); if (L) L.innerHTML = listHTML(opts, place, st);
        const M = appModelOf(opts, st), T = w.querySelector("#zkTabs"), no = noItems(st, M); if (T) T.innerHTML = tabsHTML(M, st.ui);   // さがす間は、タブをうすく
        w.querySelectorAll("[data-addat]").forEach(b => { b.hidden = (b.dataset.addat === "low") !== no; });   // 品物が0この画面だけ、「品物を足す」は案内の下（12/25）
        return;
      }
      if (e.target.id === "zkLoc") { w.querySelectorAll('[data-zk="locpick"]').forEach(b => b.setAttribute("aria-pressed", "false")); const s = w.querySelector("#zkLocSel"); if (s) s.value = ""; }
      if (e.target.id === "zkWho") { st.ui.who = ""; w.querySelectorAll('[data-zk="who"]').forEach(b => b.setAttribute("aria-pressed", "false")); }
      if (e.target.closest("input, textarea, select")) w.dataset.dirty = "1";
    });
    // 「在庫の係・この端末の設定」「出し入れの記録」を開いたままにする（かきなおしても）
    w.addEventListener("toggle", e => { if (e.target.matches(".zk-me")) st.ui.meOpen = e.target.open; if (e.target.matches(".zk-logbox")) st.ui.logOpen = e.target.open; }, true);
    w.addEventListener("click", e => onClick(e, w, opts, place, st, draw).catch(ex => {
      const er = w.querySelector(".zk-err");
      if (er) er.textContent = `うまくいきませんでした（${ex.message || ex}）`; else toast(`うまくいきませんでした（${ex.message || ex}）`);
    }));
  };
  const html = `<div class="pw zk-pw${opts.root ? " zk-app" : ""}" id="zkWrap"><p class="muted">読んでいます…</p></div>`;
  if (opts.root) { opts.root.innerHTML = html; setup(opts.root); return () => { off(); if (offJobs) offJobs(); }; }
  openSheet(html, setup, { side: true, onClose: () => { off(); if (offJobs) offJobs(); } });
}

/** 前に在庫から出した工事を上に（どの工事？の並び） */
function recentJobs(z) {
  const r = {};
  for (const g of Object.values((z && z.log) || {})) {
    if (!g || g.kind !== "out" || !g.chuban || typeof g.at !== "number") continue;
    const t = new Date(g.at).toISOString(), e = r[g.chuban] || (r[g.chuban] = { mine: "", any: "" });
    if (t > e.any) e.any = t;
  }
  return r;
}
const whoBtns = st => st.staff.map(n => `<button type="button" data-zk="who" data-v="${esc(n)}" aria-pressed="${st.ui.who === n}">${esc(n)}</button>`).join("");
const amariSum = g => Object.values((g && g.alloc) || {}).filter(a => a && a.amari).reduce((t, a) => t + Number(a.q || 0), 0);

function logLi(x, gid, ask, keeper) {
  const d = Number(x.to) - Number(x.from), u = esc(x.unit || "");
  const amt = x.kind === "fix" || x.kind === "tana" || x.kind === "min" ? `${fmtQty(x.from)}→${fmtQty(x.to)}${u}` : x.kind === "move" ? `${fmtQty(x.to)}${u}` : `${d >= 0 ? "＋" : "−"}${fmtQty(Math.abs(d))}${u}`;
  const am = x.kind === "out" ? amariSum(x) : 0;
  const money = APP ? (am ? `・工事の余りから ${fmtQty(am)}${u}` : "") : x.kind === "out"
    ? (am ? `・余りから ${fmtQty(am)}${u}（0円）${am < Math.abs(d) ? (x.amount != null ? `・あわせて ${yen(x.amount)}円` : "・のこりは金額まだ") : ""}` : x.amount != null ? `・${yen(x.amount)}円` : "・金額まだ（単価が入ったら入ります）")
    : x.kind === "in" && x.amount != null ? `・${yen(x.amount)}円` : "";
  const label = x.kind === "add" && x.amari ? "工事の余りを足した" : KIND[x.kind] || x.kind;
  const where = x.kind === "add" && x.amari ? (x.chuban ? `（${esc(x.chuban)} の余り）` : "") : x.chuban ? `（${esc(x.chuban)}${x.kenmei ? " " + esc(x.kenmei) : ""}）` : "";
  return `<li><span class="d">${md(x.at)}</span>
    <span>${label}：${esc(x.spec)}${where}${x.back ? " <small>もどしました</small>" : ""}${money}
      ${x.reason ? `<br><span class="why">${x.kind === "move" ? "" : "理由："}${esc(x.reason)}</span>` : ""}<br>${plTag(zkPlaceOf(x))} <span class="who">${esc(whoLabel(x))}${x.who ? `・${esc(x.who)}さんの分` : ""}・${hm(x.at)}</span></span>
    <span class="n">${amt}${keeper && x.kind === "out" && !x.back && gid && !ask && !(APP && x.reqId) ? `<br><button type="button" class="linkbtn muted" data-zk="backask" data-log="${esc(gid)}">もどす</button>` : ""}</span>
    ${ask ? `<div class="zk-backask"><span>在庫にもどして、材料費の記録も取り消しますか？</span><button type="button" class="btn" data-zk="back" data-log="${esc(gid)}">もどす</button><button type="button" class="linkbtn muted" data-zk="cancel">やめる</button><p class="err zk-err" role="alert"></p></div>` : ""}</li>`;
}

/** 品物を足す：置き場（どちらの工場に入れるか。12/25 野村さん）。工場をえらんだ画面（ui.pl）から足すときは、その工場に決まり。「全部」から足すときだけえらぶ。はじめは、この端末で前に入れた置き場。1回も入れていなければ、どちらもえらんでいない */
const plPickHTML = ui => ui.pl ? `<div class="zk-plfix"><p>置き場：${plTag(ui.pl)}に入れます</p>
    <p class="hint">ちがう工場に入れるときは、一覧にもどって、上で工場をえらびなおしてください。</p></div>`
  : `<div class="field zk-addpl"><span class="lab">置き場（どちらの工場に入れる？）</span>
    <div class="seg" role="radiogroup" aria-label="置き場">${ZK_FACTORIES.map(p => `<button type="button" role="radio" data-zk="addpl" data-v="${p}" aria-checked="${p === ui.addPl}">${esc(PLACE_NAME[p])}</button>`).join("")}</div>
    ${ui.addPl ? "" : '<p class="hint zk-plneed">先に、伊予工場か松前工場をえらんでください（つぎからは、前に入れた置き場をはじめからえらんでおきます）。</p>'}</div>`;
const PL_NEED = "先に置き場（伊予工場か松前工場）をえらんでください";
const addBtnText = ui => `${ui.addPl ? PLACE_NAME[ui.addPl] + "の" : ""}在庫に入れる`;
/** 置き場所（棚）：前に入れた棚のボタン（その工場の棚）＋新しい棚の名前 */
function locPickHTML(z, cur, pl) {
  const locs = zkLocs(z, pl);
  return `<div class="field"><span class="lab">置き場所（棚）</span>
    ${locs.length ? `<div class="pick zk-locs">${locs.map(l => `<button type="button" data-zk="locpick" data-v="${esc(l)}" aria-pressed="${l === cur}">${esc(l)}</button>`).join("")}</div>` : ""}
    <input id="zkLoc" class="inp" maxlength="30" autocomplete="off" placeholder="${locs.length ? "新しい棚（名前を書く）" : "棚の名前（例 A-1・入口の右の棚）"}">
    <input type="hidden" id="zkLocSel" value="${esc(locs.includes(cur) ? cur : "")}"></div>`;
}
/** 品物を足す：事務員さんに見せるか（12/10 野村さん：新しく足す品物は、はじめは「見せない」。あとから品物を開いて変えられる） */
const jimuPickHTML = boss => !boss ? '<input type="hidden" id="zkJimu" value="f">' : `<div class="field zk-jimu"><span class="lab">事務員さんに</span>
    <div class="pick"><button type="button" data-zk="jimupick" data-v="f" aria-pressed="true">見せない</button><button type="button" data-zk="jimupick" data-v="t" aria-pressed="false">見せる</button></div>
    <input type="hidden" id="zkJimu" value="f">
    <p class="hint">「見せる」にすると、事務員さんが同じ品物を注文するときに「工場に在庫あり」と出ます（まとめ買いのボルトなど）。</p></div>`;
/** 工事の余り（0円）か。pre＝前に入れたもの { amari, amCh, price }
 *  在庫のアプリ（12/5 野村さん）：単価の欄は出さない。「工事の余り」をはじめからえらんでおく（「金額まだ」が残らないように）。
 *  はずしたときは、単価は事務所のアプリで入れる（在庫用に買う分は、事務所から注文して、届いたら納品書の単価で入る） */
function amariHTML(pre, unit) {
  const p = pre || {}, on = APP && p.amari === undefined ? true : !!p.amari;
  return `<label class="zk-chk"><input type="checkbox" id="zkAmari" data-zk="amari"${on ? " checked" : ""}> 工事の余り（出すときの材料費は 0円）</label>
    <div class="field" id="zkAmBox"${on ? "" : " hidden"}><span class="lab">どの工事の余り？（注番。分からなければ空）</span>
      <input id="zkAmCh" class="inp zk-ch" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="例 OS26320" value="${esc(p.amCh || "")}"></div>
    ${APP ? `<p class="hint" id="zkPrBox"${on ? " hidden" : ""}>余りでないときは、単価を事務所のアプリで入れてもらってください（それまで「金額まだ」になります）。</p>`
    : `<div class="field" id="zkPrBox"${on ? " hidden" : ""}><span class="lab">単価（1<span class="zk-u">${esc(unit)}</span>。分からなければ空）</span>
      <span class="zk-qrow"><input id="zkPrice" class="inp zk-q" inputmode="decimal" value="${esc(p.price || "")}"> 円</span></div>`}`;
}

function itemHTML(opts, place, st, iid, x, keeper, o = {}) {   // o.label＝まとめた行の中の短い名前・o.noLoc＝棚はまとめた行に出した（在庫のアプリ。12/5）・o.card＝パソコンのカード（12/17）
  const ui = st.ui, open = ui.iid === iid, orders = opts.getOrders ? opts.getOrders() : [], u = esc(x.unit);
  const price = nextPrice(x), ord = APP ? Number(((st.z || {}).onOrder || {})[iid]) || 0 : onOrder(orders, place, iid), low = lowOf(st.z, iid, x), am = amariQty(x), loc = locOf(x);
  const fl = APP && x.key ? flangeOf(opts.catalog) : null, pRows = fl ? pipeRows(fl, x) : [], auto = pRows.some(r => r.p === PIPE_P), pipe = isPipe(fl, x), use = pipeUse(fl, pRows, qPress(fl, specKey(ui.q || "")));   // 配管用ボルト・ナット（在庫のアプリ。12/8）
  const pl = zkPlaceOf(x), boss = isWatcher(st.z, myUid());
  const tags = [
    plTag(pl),
    ui.view !== "loc" && loc && !o.noLoc ? `<span class="zk-t">棚：${esc(loc)}</span>` : "",
    isStd(opts.catalog, x) ? '<span class="zk-t">定尺</span>' : "",
    pipe ? `<span class="zk-t pipe">${use ? esc(use.short) : "配管用（手で入れた）"}</span>` : "",
    am && (!o.card || open) ? `<span class="zk-t am">余り ${esc(fmtQty(am))}${u}${APP ? "" : "（0円）"}</span>` : "",
    ord ? `<span class="zk-t">注文中 ${esc(fmtQty(ord))}${u}</span>` : "",
    low ? `<span class="zk-t low">少ない</span>` : "",
    x.hideOrder !== true ? `<span class="zk-t jimu">事務員さんに見せる</span>` : "",   // 12/10。札は見せる品物にだけ（見せない品物のほうが多いので。スマホもパソコンも。12/17）
  ].join("");
  const head = `<button type="button" class="zk-row" data-zk="open" data-iid="${esc(iid)}" aria-expanded="${open}">
      <span class="az-name">${esc(o.label || x.spec)}</span><span class="az-num">${esc(fmtQty(x.qty))}<small>${u}</small></span>
      ${tags ? `<span class="zk-tags">${tags}</span>` : ""}</button>`;
  if (!open) return `<li class="${low ? "zk-low" : ""}">${head}</li>`;
  const lots = lotsOf(x);
  const lp = l => (isAmari(l) ? "余り0円" : l.price != null ? yen(l.price) + "円" : "単価まだ");
  const priceTxt = lots.length > 1 && lots.some(([, l]) => lp(l) !== lp(lots[0][1]))
    ? lots.map(([, l]) => `${lp(l)}×${fmtQty(l.qty)}`).join("・") + "（先に入った分から）"
    : lots.length && isAmari(lots[0][1]) ? "工事の余り（0円）" : price != null ? `${yen(price)}円` : lots.length ? "単価まだ（納品書が入ったら入ります）" : "—";
  const amFrom = [...new Set(lots.filter(([, l]) => isAmari(l) && l.amari).map(([, l]) => l.amari))];
  let edit = "";
  const btns = (yes, label) => `<p class="err zk-err" role="alert"></p><div class="row"><button type="button" class="btn primary" data-zk="${yes}">${label}</button><button type="button" class="btn" data-zk="cancel">やめる</button></div>`;
  if (keeper && ui.mode === "fix") edit = `<div class="zk-edit"><h4>数を直す</h4>
      <label class="zk-qrow">数えた数 <input id="zkVal" class="inp zk-q zk-qbig" inputmode="decimal" value="${esc(fmtQty(x.qty))}"> ${u}</label>
      <label class="field"><span class="lab">理由（残ります）</span><input id="zkWhy" class="inp" maxlength="100" placeholder="例 数を合わせた・こわれていた"></label>${btns("fixyes", "この数にする")}</div>`;
  else if (keeper && ui.mode === "min") edit = `<div class="zk-edit"><h4>知らせる数</h4>
      <label class="zk-qrow">残りがこの数より少なくなったら知らせる <input id="zkMin" class="inp zk-q zk-qbig" inputmode="decimal" value="${esc(x.min != null ? fmtQty(x.min) : "")}"> ${u}</label>
      <p class="hint">空にすると、知らせません。</p>${btns("minyes", "この数にする")}</div>`;
  else if (keeper && ui.mode === "add") { const p = ui.pre || {}; edit = `<div class="zk-edit"><h4>足す</h4>${p.note ? `<p class="zk-pre">${esc(p.note)}</p>` : ""}
      <label class="zk-qrow">足す数 <input id="zkQty" class="inp zk-q zk-qbig" inputmode="decimal" value="${esc(p.qty || "")}"> ${u}</label>
      ${amariHTML(p, x.unit)}
      <label class="field"><span class="lab">理由・メモ（なくてもよい）</span><input id="zkWhy" class="inp" maxlength="100" placeholder="例 棚を整理して見つけた"></label>
      <p class="hint">在庫用の注文で買った分は、届いたら自動で足されます（ここで足さなくてよい）。</p>${btns("addyes", "在庫に足す")}</div>`; }
  else if (keeper && ui.mode === "out") edit = `<div class="zk-edit zk-out"><h4>出す（残り ${esc(fmtQty(x.qty))}${u}）</h4>
      <label class="zk-qrow">出す数 <input id="zkQty" class="inp zk-q zk-qbig" inputmode="decimal"> ${u}</label>
      ${am ? `<p class="hint">工事の余り${APP ? "" : "（0円）"}が ${esc(fmtQty(am))}${u} あります。先に入った分から出します。</p>` : ""}
      <div id="zkJob"></div>
      <section class="ph-sec"><h3>だれの分？<span class="zk-opt">なくてもよい</span></h3>
        <div class="pick zk-who">${whoBtns(st)}</div>
        <input id="zkWho" class="inp" maxlength="40" autocomplete="off" placeholder="ほかの人（名前を書く）"></section>
      <p class="hint">${APP ? "材料費は、えらんだ工事の注番に入ります（金額は事務所のアプリで見られます）。" : "材料費は「単価×数」で、えらんだ工事の注番に入ります（工事の余りの分は 0円）。"}在庫の係のほかの端末に通知が行きます（同じ名前の端末には行きません）。</p>${btns("outyes", "在庫から出す")}</div>`;
  else if (keeper && ui.mode === "loc") edit = `<div class="zk-edit"><h4>${loc ? "棚を変える" : "棚を書く"}</h4>${locPickHTML(st.z, loc, pl)}${loc ? `<div class="row"><button type="button" class="linkbtn" data-zk="locdel">棚をはずす（棚なしにする）</button></div>` : ""}${btns("locyes", "この棚にする")}</div>`;
  else if (keeper && ui.mode === "plc") { const to = ZK_FACTORIES.find(p => p !== pl); edit = `<div class="zk-edit"><h4>置き場を変える</h4>
      <p>いまの置き場は <b>${esc(PLACE_NAME[pl])}</b> です。残り ${esc(fmtQty(x.qty))}${u} をぜんぶ <b>${esc(PLACE_NAME[to])}</b> に変えます。</p>
      <p class="hint">${loc ? "棚は、はずします（変えたあとで書きなおせます）。" : ""}一部だけ ${esc(PLACE_NAME[to])} に移したときは、「数を直す」でこちらをへらして、「＋ 品物を足す」で ${esc(PLACE_NAME[to])} に足してください。</p>${btns("plcyes", `${esc(PLACE_NAME[to])}にする`)}</div>`; }
  // 配管用に入れる・はずす（六角ボルトだけ。t＝入れる・f＝はずす（表にある）・n＝手で決めたのをやめる）
  const pipeBtn = keeper && fl && x.key === fbHexKey(fl)
    ? (([v, label]) => `<button type="button" class="linkbtn" data-zk="pipe" data-iid="${esc(iid)}" data-v="${v}">${label}</button>`)(pipe ? [auto ? "f" : "n", "配管用からはずす"] : auto ? ["n", "配管用にもどす"] : ["t", "配管用に入れる"]) : "";
  // 事務員さんに見せる・見せない（12/10。事務員さんの注文の画面に「工場に在庫あり」などを出すか。係だけ変えられる。ルールでも止める）
  const hid = x.hideOrder === true;
  const jimuBtn = boss ? `<button type="button" class="linkbtn" data-zk="jimu" data-iid="${esc(iid)}" data-v="${hid ? "f" : "t"}">${hid ? "事務員さんに見せる" : "事務員さんに見せない"}</button>` : "";
  const acts = keeper ? `<div class="zk-acts"><button type="button" class="btn primary" data-zk="out" data-iid="${esc(iid)}">出す</button><button type="button" class="btn" data-zk="add" data-iid="${esc(iid)}">足す</button><button type="button" class="btn" data-zk="fix" data-iid="${esc(iid)}">数を直す</button></div>
      <div class="row"><button type="button" class="linkbtn" data-zk="min" data-iid="${esc(iid)}">知らせる数を変える</button><button type="button" class="linkbtn" data-zk="loc" data-iid="${esc(iid)}">${loc ? "棚を変える" : "棚を書く"}</button><button type="button" class="linkbtn" data-zk="plc" data-iid="${esc(iid)}">置き場を変える</button>${pipeBtn}</div>
      ${jimuBtn ? `<div class="row">${jimuBtn}</div>` : ""}` : "";
  const jimuNote = hid ? `<p class="hint">事務員さんの注文の画面（依頼から注文・LINE・電話の注文）には「工場に在庫あり」を出しません。${boss ? "" : "変えられるのは在庫の係の端末だけです。"}</p>` : "";
  return `<li class="open${low ? " zk-low" : ""}">${head}
    <div class="zk-body">
      <div class="zk-meta"><span>置き場 ${esc(PLACE_NAME[pl])}</span>${APP ? "" : `<span>単価 ${priceTxt}</span>`}<span>知らせる数 ${x.min != null ? esc(fmtQty(x.min)) + u : "なし"}</span>${loc ? `<span>棚 ${esc(loc)}</span>` : ""}${amFrom.length ? `<span>余りの工事 ${amFrom.map(esc).join("・")}</span>` : ""}${pipe ? `<span>配管用：${use ? esc(use.full) : "表にないボルト（手で入れた）"}</span>` : auto ? `<span>配管用からはずした（表では ${esc(use.full)}）</span>` : use ? `<span>フランジ用の表：${esc(use.full)}（${PIPE_P} の表にないので、配管用には手で入れます）</span>` : ""}</div>
      ${low ? `<p class="zk-lowmsg">残りが知らせる数（${esc(fmtQty(x.min))}${u}）より少なくなりました${ord ? "（注文中の分があります）" : APP ? "。事務所に注文をたのんでください" : "。在庫用に注文してください"}</p>` : ""}
      ${low && !ord && !edit && !APP ? (p => p ? `<div class="row"><button type="button" class="btn" data-zk="again" data-iid="${esc(iid)}">前と同じに注文（${esc(p.supName)}・${esc(fmtQty(p.qty))}${u}）</button></div>` : "")(lastStockOrder(orders, place, iid)) : ""}
      ${edit ? "" : jimuNote}
      ${edit || acts}
    </div></li>`;
}

/** 見ている工場の品物（ui.pl。""＝全部。12/25） */
const viewItems = st => zkItems(st.z).filter(([, x]) => !st.ui.pl || zkPlaceOf(x) === st.ui.pl);
/** 品物が0この画面か（見ている工場に1つもない・えらんだ種類のタブに1つもない。12/25 野村さん）。model＝appModelOf */
const noItems = (st, model) => !viewItems(st).length || (!!model && !specKey(st.ui.q || "") && !((model.find(t => t.id === st.ui.tab) || {}).groups || []).length);
/** 0この画面の案内。ほかの種類に品物があれば、どのタブにあるかも書く */
function noItemsHTML(st, model, keeper) {
  const at = (model || []).filter(t => t.groups.length).map(t => `「${esc(t.name)}」`).join("");
  return `<p class="empty zk-none">まだ品物がありません。${keeper ? "下の「品物を足す」から入れてください" : ""}${at ? `<small>${st.ui.pl ? esc(PLACE_NAME[st.ui.pl]) + "の" : "今ある"}品物は、${at}のタブにあります</small>` : ""}</p>`;
}
/** 品物の一覧（さがす字でしぼる。品物順＝少ない品物が上・棚ごと） */
function listHTML(opts, place, st) {
  const z = st.z || {}, ui = st.ui, keeper = canEdit(z), all = viewItems(st), model = appModelOf(opts, st);
  if (noItems(st, model)) return noItemsHTML(st, model, keeper);
  const q = specKey(ui.q || "");
  const fl = APP ? flangeOf(opts.catalog) : null;
  const items = q ? all.filter(([, x]) => specKey(`${x.spec} ${locOf(x)}`).includes(q) || pipeHit(fl, x, q)) : all;
  if (!items.length) return `<p class="empty">「${esc(ui.q)}」にあう品物はありません。</p>`;
  const li = ([iid, x], o) => itemHTML(opts, place, st, iid, x, keeper, o);
  if (model) return isWide() ? cardListHTML(st, model, li, fl, opts.catalog) : appListHTML(st, model, li, fl);   // 在庫のアプリ：種類のタブ・まとめた行（12/5）。パソコンの広い画面はカード（12/17）
  if (ui.view === "loc") return byLocHTML(items, li);
  return `<ul class="azl zkl">${items.slice().sort(([ia, a], [ib, b]) => (lowOf(z, ib, b) ? 1 : 0) - (lowOf(z, ia, a) ? 1 : 0)).map(i => li(i)).join("")}</ul>`;
}
/** 棚ごとに分ける（伊予工場 → 松前工場、その中は棚の名前の順。棚が決まっていない品物はさいご）→ [{ head（見出し）, items }]。同じ名前の棚でも、工場がちがえばべつ（12/25） */
function byLoc(items) {
  const g = new Map(), two = new Set(items.map(([, x]) => zkPlaceOf(x))).size > 1;
  for (const it of items) { const loc = locOf(it[1]), pl = zkPlaceOf(it[1]), k = loc ? `${pl}|${loc}` : ""; if (!g.has(k)) g.set(k, { pl, loc, items: [] }); g.get(k).items.push(it); }
  return [...g.values()].sort((a, b) => (a.loc ? 0 : 1) - (b.loc ? 0 : 1) || ZK_FACTORIES.indexOf(a.pl) - ZK_FACTORIES.indexOf(b.pl) || locSort(a.loc, b.loc))
    .map(s => ({ items: s.items, head: `<h3 class="zk-loc">${s.loc ? `棚：${esc(s.loc)}${two ? `（${esc(PLACE_NAME[s.pl])}）` : ""}` : "棚が決まっていない品物"}<span class="n">${s.items.length}</span></h3>` }));
}
const byLocHTML = (items, li) => byLoc(items).map(s => `${s.head}<ul class="azl zkl">${s.items.map(i => li(i)).join("")}</ul>`).join("");

/* ---------- 在庫のアプリの一覧：種類のタブ → まとめた行 → 開くと1つずつ（12/5 野村さん） ----------
   事務所のアプリの「工場の在庫」は今までどおり（ここは在庫のアプリだけ）。品物一覧（opts.catalog）を読むまでは、今までの一覧
   - タブ＝品物一覧の種類（現場のスマホと同じ分け方）。品物一覧にない品物（手で書いた品物）は「その他」。少ない品物があるタブにオレンジの点
   - まとめ方＝品物一覧の品物ごとに「この行が同じなら1行にまとめる」（ZK_GROUP）。書いていない品物は、品物ごとに1行
     （パッキンは材質＋規格でまとめて、開くと呼び径・厚さごと。12/5 野村さん 写真④）
   - ならべる順：どのタブも SUS304 → ユニクロ・黒など → そのほか（12/5 野村さん）。同じ材質の中は品物一覧の順
     継手・フランジは、品物をこえて「材質・呼び径」でまとめる（開くと エルボ・フランジ・バルブ…）。まとめて1つだけなら、そのまま出す
   - さがす：タブをこえて、全部の種類から。棚ごと：今のタブの品物を棚ごとに */
const ZK_GROUP = {
  "bolt:hex": ["材質", "サイズ"], "bolt:ubolt": ["材質", "サイズ"], "bolt:anchor": ["種類", "材質", "サイズ"], "bolt:sara": ["種類", "材質", "サイズ"],
  "bolt:zen": ["材質"], "bolt:nut": ["種類", "材質"], "bolt:washer": ["種類", "材質"],
  "packing:ring": ["材質", "規格"], "packing:zenmen": ["材質", "規格"], "packing:vortex": ["規格", "呼び径"], "packing:sheet": ["材質"],
  kouzai: ["材質"], pipe: ["材質", "種類"],
};
const ZK_ACROSS = ["tsugite"], OTHER_TAB = "other";
const natSort = (a, b) => String(a).localeCompare(String(b), "ja", { numeric: true });
/** 材質の順：0＝SUS304・1＝ユニクロ・黒（FSGP（黒）など）・2＝そのほか（材質がない品物も） */
const matRank = m => (/SUS304/.test(m) ? 0 : /ユニクロ|黒/.test(m) ? 1 : 2);
/** 材質（「材質（ソケット）」なども）・呼び径（レジューサは サイズ の前の方：50A×25A → 50A） */
function gval(v, k) {
  if (v[k]) return String(v[k]);
  if (k === "材質") { const n = Object.keys(v).find(n2 => n2.startsWith("材質") && v[n2]); return n ? String(v[n]) : ""; }
  if (k === "呼び径") { const m = /^(\d+A)×/.exec(String(v["サイズ"] || "")); return m ? m[1] : ""; }
  return "";
}
/** 品名から、まとめた行の名前にある言葉をのぞく（「SUS304 六角ボルト M16×55(B,N)」－「SUS304 六角ボルト M16」→「M16×55(B,N)」） */
function shortName(spec, title) {
  const rm = String(title || "").split(/\s+/).filter(Boolean), out = [];
  for (const t of String(spec || "").split(/\s+/).filter(Boolean)) { const i = rm.indexOf(t); if (i >= 0) rm.splice(i, 1); else out.push(t); }
  return out.join(" ") || spec;
}
/* ---------- ボルト・ナットのタブの見出し・配管用ボルト・ナット（フランジ用）（12/8 野村さん） ----------
   - ボルト・ナットのタブは、品物の種類ごとの見出しに分ける（品物一覧の順＝注文のアプリと同じ：六角ボルト／配管用ボルト・ナット／Uボルト／…）。
     見出しの中は今までどおり（SUS304 → ユニクロ・黒など → そのほか。サイズでまとめて、開くと長さごと）
   - 六角ボルトのうち、品物一覧のフランジ用の表の 10K の行にあるボルト（例 M16×55(B,N)。材質は見ない）は、自動で「配管用ボルト・ナット」の見出しに出す（六角ボルトの見出しには出さない）
   - 品物は1つのまま（六角ボルトの品物。注文の「在庫あり」も今までどおり合う）。見せる場所だけ変える
   - 10K の表にないボルト（5K・20K だけで使うボルトも）は、品物を開いて「配管用に入れる」（品物の pipe: true）。10K の表にあるボルトを「配管用からはずす」と pipe: false
   - 何A用か：札は「10K 25A〜50A用」、開くと 5K・20K の分も（「10K 25A〜50A／5K 80A・100A／20K 25A用」）。さがすで「50A」「5K 50A」「配管」「フランジ」と打っても出る */
const ZK_SECT = ["bolt", "kouzai", "pipe"];   // 鋼材・パイプも、品物ごとの見出し（アングル・フラットバー…）に分ける（12/25）
const flCache = new WeakMap();
/** 品物一覧のフランジ用の品物（表があって、かくしていないもの）か null */
function flangeOf(catalog) {
  if (!catalog || !catalog.cats) return null;
  if (flCache.has(catalog)) return flCache.get(catalog);
  let fl = null;
  for (const c of catalog.cats) { const it = c.items.find(i => i.calc === FB_CALC && fbRows(i).length); if (it) { fl = catalog.item.get(`${c.id}:${it.id}`) || null; break; } }
  flCache.set(catalog, fl);
  return fl;
}
const fbSet = fl => String((fl && fl.set) || "").trim() || "(B,N)";
const PIPE_P = "10K";   // 自動で配管用に入れるのは、この圧力の表のボルトだけ（12/8 野村さん。5K・20K だけで使うボルトは手で入れる）
/** 表のどの行のボルトか（六角ボルトで、サイズ・長さ・セットが表と同じ。材質は見ない）→ 表の行 [{ p, a, … }] */
function pipeRows(fl, x) {
  const v = (x && x.vals) || {};
  if (!fl || !x || x.key !== fbHexKey(fl) || String(v["セット"] || "") !== fbSet(fl)) return [];
  const d = String(v["サイズ"] || ""), len = String(v["長さ"] || "").normalize("NFKC").trim();
  return fbRows(fl).filter(r => r.d === d && String(r.len) === len);
}
/** 10K の表にあるか（自動で配管用に入れるボルト） */
const pipeAuto = (fl, x) => pipeRows(fl, x).some(r => r.p === PIPE_P);
/** 配管用の見出しに出すか（pipe: true＝手で入れた・false＝手ではずした・ないとき＝10K の表にあれば） */
const isPipe = (fl, x) => !!fl && !!x && x.key === fbHexKey(fl) && (x.pipe === true || (x.pipe !== false && pipeAuto(fl, x)));
/** 配管の太さを、表の順に「25A〜50A」「65A・80A・100A」（表で3つ以上つづくときは〜） */
function sizeRuns(fl, p, mine) {
  const out = [];
  let run = [];
  const flush = () => { if (run.length >= 3) out.push(`${run[0]}〜${run[run.length - 1]}`); else out.push(...run); run = []; };
  for (const a of fbSizes(fl, p).map(r => r.a)) { if (mine.includes(a)) run.push(a); else flush(); }
  flush();
  return out.join("・");
}
/** 何A用か → { short: "10K 25A〜50A用"（10K。10K にないボルトは表の順のはじめの圧力）, full: "10K 25A〜50A／5K 80A・100A用"（全部） }。表にないときは null */
function pipeUse(fl, rows, pref = "") {   // pref＝先に出す圧力（さがす字に「5K」があるとき）
  if (!fl || !rows.length) return null;
  const ps = fbPresses(fl).filter(p => rows.some(r => r.p === p)), def = ps.includes(pref) ? pref : PIPE_P;
  if (ps.includes(def)) ps.unshift(...ps.splice(ps.indexOf(def), 1));
  const txt = p => `${p} ${sizeRuns(fl, p, rows.filter(r => r.p === p).map(r => r.a))}`;
  return { short: `${txt(ps[0])}用`, full: `${ps.map(txt).join("／")}用` };
}
/** さがす字の圧力（「5K50A」→ 5K。ないときは ""） */
const qPress = (fl, q) => (fl && q && fbPresses(fl).find(p => q.startsWith(specKey(p)) && q.length > specKey(p).length)) || "";
/** さがす字が、配管用のボルトにあうか（「50A」＝10K の表の配管の太さ・「5K 50A」＝その圧力・「配管」「フランジ」＝見出しの名前。150A に 50A はあわない） */
function pipeHit(fl, x, q) {
  if (!q || !isPipe(fl, x)) return false;
  if (/配管|フランジ/.test(q) && specKey(fl.name).includes(q)) return true;
  return pipeRows(fl, x).some(r => q === specKey(r.p + r.a) || (r.p === PIPE_P && q === specKey(r.a)));
}
/** 品物を足す：配管用ボルト・ナットでえらんだもの → ふつうの六角ボルトの行（注文のアプリの fbLine と同じ品物・ボタン）か null */
function fbStockLine(fl, hex, f) {
  const r = fl && f && f.mat ? fbRow(fl, f.p, f.a) : null;
  if (!r || !hex) return null;
  const vals = { "材質": f.mat, "サイズ": r.d, "長さ": String(r.len), "セット": fbSet(fl) };
  return { key: hex.key, cat: hex.cat, name: hex.name, vals, spec: buildSpec(hex, vals), unit: hex.unit || "組" };
}
/** 品物の タブ・まとめた行 → { tab, gid, title, ord（ならべる順）, sect・sectName（見出し） } */
function groupOf(catalog, iid, x) {
  const it = x.key ? catalog.item.get(x.key) : null, cat = it && catalog.cats.find(c => c.id === it.cat);
  if (!cat) return { tab: OTHER_TAB, gid: "i:" + iid, title: x.spec, ord: [matRank(x.spec), 9999] };   // 手で書いた品物は、品名の字で材質を見る
  const idx = cat.all.findIndex(a => a.id === it.id), v = x.vals || {}, mr = matRank(gval(v, "材質"));
  const sect = ZK_SECT.includes(cat.id), sec = { sect: it.key, sectName: it.name };   // 見出しに分けるタブは、ならべる順を 品物（見出し）→ 材質 → …
  if (it.free) return { tab: cat.id, gid: "i:" + iid, title: x.spec, ord: sect ? [idx, matRank(x.spec)] : [matRank(x.spec), idx], ...sec };
  if (ZK_ACROSS.includes(cat.id)) {
    const m = gval(v, "材質"), d = gval(v, "呼び径");
    return { tab: cat.id, gid: `${cat.id}|${m}|${d}`, title: [m, d].filter(Boolean).join(" ") || it.name, ord: [mr, m, d] };
  }
  const optIdx = k => { const r = (it.opts || []).find(o => o[0] === k), i = r ? r[1].indexOf(v[k]) : -1; return i < 0 ? 999 : i; };
  const fl = sect ? flangeOf(catalog) : null;
  if (fl && fl.cat === cat.id && isPipe(fl, x)) {   // 配管用ボルト・ナットの見出し（材質・サイズでまとめる。品物は六角ボルトのまま）
    const by2 = ["材質", "サイズ"].filter(k => v[k]);
    return { tab: cat.id, gid: `${fl.key}|${by2.map(k => v[k]).join("|")}`, title: buildSpec(it, Object.fromEntries(by2.map(k => [k, v[k]]))) || it.name, ord: [cat.all.findIndex(a => a.id === fl.id), mr, ...by2.map(optIdx)], sect: fl.key, sectName: fl.name };
  }
  // 鋼材・パイプ（12/25）：長さのほかが同じなら1行にまとめる（開くと長さごと）
  const by = (lenOf(x) != null ? (it.opts || []).map(o => o[0]).filter(k => k !== LEN_ROW) : ZK_GROUP[it.key] || ZK_GROUP[cat.id] || []).filter(k => v[k]);
  return { tab: cat.id, gid: `${it.key}|${by.map(k => v[k]).join("|")}`, title: buildSpec(it, Object.fromEntries(by.map(k => [k, v[k]]))) || it.name, ord: sect ? [idx, mr, ...by.map(optIdx)] : [mr, idx, ...by.map(optIdx)], ...sec };
}
const ordCmp = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1, y = b[i] ?? -1;
    if (x !== y) return typeof x === "number" && typeof y === "number" ? x - y : natSort(x, y);
  }
  return 0;
};
/** まとめた行の中のならび：品物一覧の順（品物 → 行ごとのボタンの順。例 長さ 45・50・55 → セット (B,N)・(B,N,SW,2FW)）。一覧にない値は数字の小さい順 */
const childCmp = catalog => ([, a], [, b]) => {
  const ia = a.key && catalog.item.get(a.key), ib = b.key && catalog.item.get(b.key);
  if (!ia || !ib) return natSort(a.spec, b.spec);
  if (ia !== ib) { const c = ia.cat === ib.cat && catalog.cats.find(c2 => c2.id === ia.cat); return (c ? c.all.findIndex(x => x.id === ia.id) - c.all.findIndex(x => x.id === ib.id) : 0) || natSort(a.spec, b.spec); }
  for (const [k, list] of ia.opts || []) {
    const va = String((a.vals || {})[k] || ""), vb = String((b.vals || {})[k] || "");
    if (va === vb) continue;
    if (!va || !vb) return va ? 1 : -1;
    const pa = list.indexOf(va), pb = list.indexOf(vb);
    return pa >= 0 && pb >= 0 ? pa - pb : natSort(va, vb);
  }
  return natSort(a.spec, b.spec) || ZK_FACTORIES.indexOf(zkPlaceOf(a)) - ZK_FACTORIES.indexOf(zkPlaceOf(b));   // 同じ品物は 伊予工場 → 松前工場（12/25）
};
/** タブ → まとめた行 → 品物 [{ id, name, low, groups: [{ gid, title, items: [[番号, 品物]…], low }] }] */
function appModel(catalog, all, z) {
  const tabs = new Map();
  for (const [iid, x] of all) {
    const g = groupOf(catalog, iid, x);
    if (!tabs.has(g.tab)) tabs.set(g.tab, new Map());
    const gm = tabs.get(g.tab);
    if (!gm.has(g.gid)) gm.set(g.gid, { ...g, items: [] });
    gm.get(g.gid).items.push([iid, x]);
  }
  const order = [...catalog.cats.map(c => c.id).filter(id => id !== OTHER_TAB), OTHER_TAB];
  return order.filter(id => tabs.has(id)).map(id => {
    const groups = [...tabs.get(id).values()].sort((a, b) => ordCmp(a.ord, b.ord) || natSort(a.title, b.title));
    for (const g of groups) {
      g.items.sort(childCmp(catalog));
      g.low = g.items.filter(([iid, x]) => lowOf(z, iid, x)).length;
    }
    return { id, name: (catalog.cats.find(c => c.id === id) || {}).name || "その他", groups, low: groups.reduce((t, g) => t + g.low, 0) };
  });
}
/** 在庫のアプリ（事務所はパソコンの広い画面のとき）で、品物一覧を読んであれば、タブ・まとめた行（ほかは null＝今までの一覧）。開いている品物があれば、そのタブ・まとめた行を開く */
function appModelOf(opts, st) {
  if ((!APP && !isWide()) || !opts.catalog || !opts.catalog.cats || !opts.catalog.cats.length) return null;   // 事務所も、パソコンの広い画面ではタブ・まとめたカード（12/17）
  const have = appModel(opts.catalog, viewItems(st), st.z), ui = st.ui, none = c => ({ id: c.id, name: c.name, groups: [], low: 0 });
  // 種類のタブは、品物が0こでも出す（先に種類をえらんで足せるように。「品物を足す」の種類と同じ。12/25 野村さん）
  const model = opts.catalog.cats.map(c => have.find(t => t.id === c.id) || (c.items.length ? none(c) : null)).filter(Boolean);
  model.push(...have.filter(t => !model.includes(t)));
  if (ui.iid) for (const t of model) { const g = t.groups.find(g2 => g2.items.some(([i]) => i === ui.iid)); if (g) { ui.tab = t.id; if (g.items.length > 1) ui.grp = g.gid; break; } }
  if (!model.some(t => t.id === ui.tab)) ui.tab = (have[0] || model[0] || { id: "" }).id;   // はじめは、品物のある種類
  return model;
}
const tabsHTML = (model, ui) => model && model.length ? `<div class="cats zk-tabs${ui.q ? " zk-off" : ""}" role="tablist" aria-label="品物の種類">${model.map(t => `<button type="button" role="tab" data-zk="tab" data-tab="${esc(t.id)}" aria-selected="${!ui.q && t.id === ui.tab}">${esc(t.name).replace(/・/g, "・<wbr>")}${t.low ? '<span class="zk-dot" role="img" aria-label="（少ない品物あり）"></span>' : ""}</button>`).join("")}</div>` : "";
/** スマホの一覧（種類のタブ・まとめた行）。o.zv＝現場の見るだけの画面（職人さん。「事務員さんに見せる」の札は出さない。写しに入っていないので。12/17） */
function appListHTML(st, model, li, fl, o = {}) {
  const ui = st.ui, q = specKey(ui.q || "");
  if (q) {   // さがす：全部の種類から（品名は全部出す）
    const hits = model.map(t => ({ ...t, hit: t.groups.flatMap(g => g.items).filter(([, x]) => specKey(`${x.spec} ${locOf(x)}`).includes(q) || pipeHit(fl, x, q)) })).filter(t => t.hit.length);
    if (!hits.length) return `<p class="empty">「${esc(ui.q)}」にあう品物はありません。</p>`;
    return `<p class="hint zk-all">全部の種類からさがしています（タブを押すと、さがすのをやめます）。</p>` + hits.map(t => `<h3 class="zk-loc">${esc(t.name)}<span class="n">${t.hit.length}</span></h3><ul class="azl zkl">${t.hit.map(i => li(i)).join("")}</ul>`).join("");
  }
  const tab = model.find(t => t.id === ui.tab);
  if (!tab) return "";
  if (ui.view === "loc") return byLocHTML(tab.groups.flatMap(g => g.items), li);   // 棚の中は、まとめた行の順
  const grp = g => {
    if (g.items.length === 1) return li(g.items[0]);
    const open = ui.grp === g.gid, locs = [...new Set(g.items.map(([, x]) => locOf(x)))], loc = locs.length === 1 ? locs[0] : "";   // 棚がみな同じなら、まとめた行に1つだけ
    const rng = rangeText(g.items);   // 合計の数は出さない（長さのちがう品物をたした数なので）。「9種類（長さ 20〜60）」（12/17 野村さん）
    return `<li class="zk-grp${open ? " open" : ""}${g.low ? " zk-low" : ""}"><button type="button" class="zk-row zk-grow" data-zk="grp" data-g="${esc(g.gid)}" aria-expanded="${open}">
        <span class="az-name">${esc(g.title)}</span><span class="zk-chev" aria-hidden="true">${open ? "▲" : "▼"}</span>
        <span class="zk-tags">${plTags(g.items)}<span class="zk-gsum">${kindN(g.items)}種類${rng ? `（${esc(rng)}）` : ""}</span>${loc ? `<span class="zk-t">棚：${esc(loc)}</span>` : ""}${g.low ? `<span class="zk-t low">少ない${g.low > 1 ? ` ${g.low}つ` : ""}</span>` : ""}${o.zv ? "" : jimuTag(g.items)}</span></button>
      ${open ? `<ul class="azl zkl zk-sub">${g.items.map(i => li(i, { label: shortName(i[1].spec, g.title), noLoc: !!loc })).join("")}</ul>` : ""}</li>`;
  };
  if (ZK_SECT.includes(tab.id)) {   // 品物の種類ごとの見出し（品物一覧の順。12/8）
    const ss = [];
    for (const g of tab.groups) { const s0 = ss[ss.length - 1]; if (s0 && s0.id === g.sect) s0.groups.push(g); else ss.push({ id: g.sect, name: g.sectName, groups: [g] }); }
    return ss.map(s0 => `<h3 class="zk-loc zk-sect">${esc(s0.name)}<span class="n">${kindN(s0.groups.flatMap(g => g.items))}</span></h3><ul class="azl zkl">${s0.groups.map(grp).join("")}</ul>`).join("");
  }
  return `<ul class="azl zkl">${tab.groups.map(grp).join("")}</ul>`;
}

/* ---------- パソコンの広い画面：カード式（12/17 野村さん 案A） ----------
   在庫のアプリ・事務所の「工場の在庫」とも、はばが 1000px より広いときだけ（スマホ・せまい画面は今までの一覧のまま。isWide）
   - いちばん上に小さいまとめのカード（品物・残りが少ない品物・注文中・〔事務所〕在庫の金額・出し入れの記録）。記録のカードを押すと、記録が右に出る（もう一度押すとしまう）
   - 種類のタブ・さがすは今までどおり。「＋ 品物を足す」は、さがすの横
   - まとめた行を1まいのカードにして、横に3〜4列。カードには合計の数を出さない（長さのちがう品物をたした数なので。12/17 野村さん）。
     「9種類（長さ 20〜60）」を大きめに出す。1つだけの品物のカードは、その品物の数
   - ボルト・ナットのタブは、スマホと同じ見出し（配管用ボルト・ナット（フランジ用）・六角ボルト・Uボルト・ナット・ワッシャー）で区切って、その下にカード。
     配管用はいちばん上にして、カードの上の線を青に、何A用か（「10K 32A〜100A用」。中の品物ぜんぶの分）を大きめに出す。中の小さいカードの何A用も大きめ（12/17 野村さん）
   - カードを押すと、その段のすぐ下に、中の品物（長さごとなど）の小さいカードが横いっぱいに開く（ほかのカードの順は変わらない）。
     小さいカードを押すと、そのすぐ下に今までと同じ「出す・足す・数を直す」
   - 札：「事務員さんに見せる」品物にだけ札を出す（見せない品物のほうが多いので。スマホの一覧も同じ。開いた品物の画面の文とボタンは今までどおり）。
     小さいカードには余りの札を出さない（開くと出る） */
/** まとめた行の中で、ちがう所（「長さ 20〜60」「パイプ 10A〜80A」「サイズ M12〜M24」。ないときは ""） */
function rangeText(items) {
  const mm = items.map(([, x]) => lenOf(x));
  if (mm.length && mm.every(n => n != null)) {   // 鋼材・パイプ：「長さ 1,200〜5,500mm」（12/25）
    const a = Math.min(...mm), b = Math.max(...mm);
    return a < b ? `長さ ${a.toLocaleString("ja-JP")}〜${mmText(b)}` : "";
  }
  for (const k of ["長さ", "パイプ", "サイズ", "呼び径", "厚さ"]) {
    const vs = [...new Set(items.map(([, x]) => String((x.vals || {})[k] || "")).filter(Boolean))].sort(natSort);
    if (vs.length > 1) return `${k} ${vs[0]}〜${vs[vs.length - 1]}`;
  }
  return "";
}
/** 「事務員さんに見せる」の札（まとめた行・まとめたカード：見せる品物の数。みな見せないなら出さない） */
function jimuTag(items) {
  const n = items.filter(([, x]) => x.hideOrder !== true).length;
  return n ? `<span class="zk-t jimu">事務員さんに見せる${n < items.length ? ` ${n}つ` : ""}</span>` : "";
}
/** いちばん上のまとめのカード（台帳アプリの小さいカードと同じ形） */
function sumCardsHTML(opts, place, z, items, lows, model, value, ui) {
  const groups = model ? model.reduce((t, tb) => t + tb.groups.length, 0) : 0;
  const orders = opts.getOrders ? opts.getOrders() : [];
  const ordN = items.filter(([iid]) => (APP ? Number((z.onOrder || {})[iid]) > 0 : onOrder(orders, place, iid) > 0)).length;
  const lg = Object.values(z.log || {}).filter(x => x && x.at && (!ui.pl || zkPlaceOf(x) === ui.pl)).sort((a, b) => b.at - a.at), last = lg[0];
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const today = lg.filter(x => x.at >= d0.getTime()).length, minN = items.filter(([, x]) => x.min != null).length, lw = ui.logOpen === true;
  const card = (cls, lab, val, unit, sub) => `<div class="zk-sc${cls}"><span class="lab">${lab}</span><span class="val num">${val}<small>${unit}</small></span><span class="sub">${sub}</span></div>`;
  const lastTxt = last ? `さいご ${today ? "" : `${md(last.at)} `}${hm(last.at)} ${esc(last.kind === "add" && last.amari ? "工事の余りを足した" : KIND[last.kind] || last.kind)}：${esc(last.spec)}` : "まだありません";
  return `<div class="zk-sum">
    ${card("", "品物", kindN(items), "種類", groups ? `まとめると ${groups}まい` : "")}
    ${card(lows.length ? " warn" : " ok", "残りが少ない品物", lows.length, "つ", minN ? `知らせる数を入れた品物 ${minN}つ` : "知らせる数を入れた品物はまだありません")}
    ${card("", "注文中", ordN, "つ", APP ? "事務所が在庫用に注文した分" : "在庫用の注文で、まだ届いていない分")}
    ${APP ? "" : card("", "在庫の金額", yen(value), "円", "単価が分かっている分")}
    <button type="button" class="zk-sc log" data-zk="logw" aria-pressed="${lw}"><span class="lab">出し入れの記録 <span class="zk-sch">${lw ? "（押すと、しまいます）" : "（押すと右に出ます）"}</span></span><span class="val num"><small class="pre">今日</small>${today}<small>回</small></span><span class="sub">${lastTxt}</span></button>
  </div>`;
}
/** 一覧（パソコンの広い画面）。li＝品物の行（itemHTML）・fl＝さがすの配管用（在庫のアプリだけ）・catalog＝品物一覧（配管用の見出しと何A用） */
function cardListHTML(st, model, li, fl, catalog) {
  const ui = st.ui, q = specKey(ui.q || "");
  const tile = (i, label = "") => { const k = ui.iid; ui.iid = ""; try { return li(i, { card: true, label }); } finally { ui.iid = k; } };   // 小さいカード（閉じた形）
  const detail = i => li(i, { card: true }).replace('<li class="open', '<li class="open zk-span zk-kdetail');   // 開いた品物（出す・足す・数を直す）。段の下に横いっぱい
  const kid = (i, title) => {
    const t = tile(i, title ? shortName(i[1].spec, title) : "");
    return ui.iid === i[0] ? t.replace('<li class="', '<li class="zk-on ') + detail(i) : t;
  };
  if (q) {   // さがす：全部の種類から（品名は全部出す）
    const hits = model.map(t => ({ ...t, hit: t.groups.flatMap(g => g.items).filter(([, x]) => specKey(`${x.spec} ${locOf(x)}`).includes(q) || pipeHit(fl, x, q)) })).filter(t => t.hit.length);
    if (!hits.length) return `<p class="empty">「${esc(ui.q)}」にあう品物はありません。</p>`;
    return `<p class="hint zk-all">全部の種類からさがしています（タブを押すと、さがすのをやめます）。</p>` + hits.map(t => `<h3 class="zk-loc">${esc(t.name)}<span class="n">${t.hit.length}</span></h3><ul class="zk-kids zk-hits">${t.hit.map(i => kid(i, "")).join("")}</ul>`).join("");
  }
  const tab = model.find(t => t.id === ui.tab);
  if (!tab) return "";
  if (ui.view === "loc") {   // 棚ごと（棚の名前の順。棚が決まっていない品物はさいご）
    return byLoc(tab.groups.flatMap(g0 => g0.items)).map(s => `${s.head}<ul class="zk-kids zk-hits">${s.items.map(i => kid(i, "")).join("")}</ul>`).join("");
  }
  const pf = flangeOf(catalog), pKey = pf ? pf.key : "", isP = g => !!pKey && g.sect === pKey;   // 配管用ボルト・ナットの見出し（12/17）
  const kinds = g => { const rng = rangeText(g.items); return `${kindN(g.items)}種類${rng ? `（${esc(rng)}）` : ""}`; };   // 「9種類（長さ 20〜60）」
  const cardHTML = g => {
    const pc = isP(g) ? " zk-pcard" : "";
    if (g.items.length === 1) {   // 1つだけの品物は、そのままカードに（その品物の数）
      const i = g.items[0], on = ui.iid === i[0];
      const c = tile(i).replace('<li class="', `<li class="zk-card zk-one${pc}${on ? " zk-on" : ""} `);
      return on ? c + detail(i) : c;
    }
    const open = ui.grp === g.gid && (!ui.iid || g.items.some(([id]) => id === ui.iid));
    const use = pc ? pipeUse(pf, g.items.flatMap(([, x]) => pipeRows(pf, x))) : null;   // 何A用か（中の品物ぜんぶの分）
    const tags = [plTags(g.items), g.low ? `<span class="zk-t low">少ない${g.low > 1 ? ` ${g.low}つ` : ""}</span>` : "", jimuTag(g.items)].join("");
    const card = `<li class="zk-card zk-gcard${pc}${open ? " zk-on" : ""}${g.low ? " zk-low" : ""}"><button type="button" class="zk-row zk-cbtn" data-zk="grp" data-g="${esc(g.gid)}" aria-expanded="${open}">
        <span class="az-name">${esc(g.title)}</span>
        ${pc ? `<span class="zk-cuse">${use ? esc(use.short) : "配管用（手で入れた）"}</span>` : ""}
        <span class="zk-ckind">${kinds(g)}</span>
        ${tags ? `<span class="zk-tags">${tags}</span>` : ""}<span class="zk-chev" aria-hidden="true">${open ? "▲ とじる" : "▼ 中を見る"}</span></button></li>`;
    if (!open) return card;
    return card + `<li class="zk-panel zk-span${pc ? " zk-ppanel" : ""}"><div class="zk-ptitle"><b>${esc(g.title)}</b><span class="muted">${kinds(g)}</span><button type="button" class="linkbtn" data-zk="grp" data-g="${esc(g.gid)}">とじる</button></div>
      <ul class="zk-kids">${g.items.map(i => kid(i, g.title)).join("")}</ul></li>`;
  };
  if (ZK_SECT.includes(tab.id)) {   // 見出しで区切る（スマホと同じ分け方）。配管用ボルト・ナットはいちばん上（12/17）
    const ss = [];
    for (const g of tab.groups) { const s0 = ss[ss.length - 1]; if (s0 && s0.id === g.sect) s0.groups.push(g); else ss.push({ id: g.sect, name: g.sectName, groups: [g] }); }
    ss.sort((a, b) => (a.id === pKey ? 0 : 1) - (b.id === pKey ? 0 : 1));
    return ss.map(s0 => `<h3 class="zk-loc zk-sect zk-csect${pKey && s0.id === pKey ? " zk-psect" : ""}">${esc(s0.name || "")}<span class="n">${kindN(s0.groups.flatMap(g => g.items))}</span></h3><ul class="zk-cards">${s0.groups.map(cardHTML).join("")}</ul>`).join("");
  }
  return `<ul class="zk-cards">${tab.groups.map(cardHTML).join("")}</ul>`;
}

/* ---------- 現場のスマホ：工場の在庫を見るだけ（12/10 野村さん【2】②） ----------
   サーバーの写し /zairyo/export/zaiko/{工場}（functions/zaikomiru.js。品物・数・単位・棚・タブわけ・配管用だけ。数が 0 の品物は入っていない）を、
   在庫のアプリと同じ種類のタブ・まとめた行・さがす・品物順／棚ごとで出す。品物は開かない（出す・足す・数を直すのボタンはない）。
   少ない・注文中・余り・事務員さんに見せるの札は出さない（写しに入っていない）。ui＝{ pl, tab, grp, q, view }（genba-app.js が持つ） */
const zvAll = ex => zkItems({ items: (ex && ex.items) || {} }).filter(([, x]) => Number(x.qty) > 0);
/** 見ている工場の品物（ui.pl。""＝全部。12/25） */
const zvItems = (ex, ui) => zvAll(ex).filter(([, x]) => !ui.pl || zkPlaceOf(x) === ui.pl);
function zvModel(ex, catalog, ui) {
  if (!catalog || !catalog.cats || !catalog.cats.length) return null;
  const model = appModel(catalog, zvItems(ex, ui), {});
  if (!model.some(t => t.id === ui.tab)) ui.tab = model.length ? model[0].id : "";
  return model;
}
/** 品物の行（見るだけ。押しても開かない）。置き場の工場・棚・配管用の札だけ */
const zvLi = (fl, ui, catalog) => ([iid, x], o = {}) => {
  const loc = locOf(x), pipe = isPipe(fl, x), use = pipe ? pipeUse(fl, pipeRows(fl, x), qPress(fl, specKey(ui.q || ""))) : null;
  const tags = [plTag(zkPlaceOf(x)), ui.view !== "loc" && loc && !o.noLoc ? `<span class="zk-t">棚：${esc(loc)}</span>` : "", isStd(catalog, x) ? '<span class="zk-t">定尺</span>' : "", pipe ? `<span class="zk-t pipe">${use ? esc(use.short) : "配管用"}</span>` : ""].join("");
  return `<li><div class="zk-row ro" data-zvi="${esc(iid)}"><span class="az-name">${esc(o.label || x.spec)}</span><span class="az-num">${esc(fmtQty(x.qty))}<small>${esc(x.unit)}</small></span>${tags ? `<span class="zk-tags">${tags}</span>` : ""}</div></li>`;
};
/** 一覧（さがす字を打つたびに、ここだけかきなおす） */
export function zvListHTML(ex, catalog, ui) {
  const all = zvItems(ex, ui);
  if (!all.some(([, x]) => locOf(x))) ui.view = "name";   // 棚のある品物がない（12/17）
  if (!all.length) return `<p class="empty">${ui.pl ? `${esc(PLACE_NAME[ui.pl])}に、いま見られる品物はありません。` : "いま見られる品物はありません。"}</p>`;
  const fl = flangeOf(catalog), li = zvLi(fl, ui, catalog), model = zvModel(ex, catalog, ui);
  if (model) return appListHTML({ ui }, model, li, fl, { zv: true });
  const q = specKey(ui.q || "");   // 品物一覧をまだ読んでいないとき：タブなしの一覧
  const items = q ? all.filter(([, x]) => specKey(`${x.spec} ${locOf(x)}`).includes(q) || pipeHit(fl, x, q)) : all;
  if (!items.length) return `<p class="empty">「${esc(ui.q)}」にあう品物はありません。</p>`;
  if (ui.view === "loc") return byLocHTML(items, li);
  return `<ul class="azl zkl">${items.map(i => li(i)).join("")}</ul>`;
}
export const zvTabsHTML = (ex, catalog, ui) => { const m = zvModel(ex, catalog, ui); return m ? tabsHTML(m, ui) : ""; };
export const zvAtText = ex => `数は、在庫のアプリで変わるとすぐここにも出ます${ex && ex.at ? `（さいごに変わったのは ${md(ex.at)} ${hm(ex.at)}）` : ""}。`;
/** 「全部／伊予工場／松前工場」（12/25）。松前工場の品物がまだ1つもないときは出さない */
export const zvPlHTML = (ex, ui) => { const all = zvAll(ex); if (all.every(([, x]) => zkPlaceOf(x) === ZK_PLACE)) { ui.pl = ""; return ""; } return plSegHTML(all, ui); };
/** 見るだけの画面ぜんたい */
export function zvHTML(ex, catalog, ui) {
  const seg = zvPlHTML(ex, ui), useLoc = zvItems(ex, ui).some(([, x]) => locOf(x));   // 棚のある品物がなければ「品物順／棚ごと」は出さない（12/17）
  if (!useLoc) ui.view = "name";
  return `<div class="pw zk-pw zv">
    <div class="panel-head"><div><span class="eyebrow">見るだけ</span><h2 class="mt6">工場の在庫</h2></div></div>
    <div class="stack">
      <p class="gz-call">使いたいときは、<b>野村に連絡</b>してください。</p>
      <p class="gz-at" id="zvAt">${zvAtText(ex)}</p>
      <div id="zvPl">${seg}</div>
      <div id="zvTabs">${zvTabsHTML(ex, catalog, ui)}</div>
      <div class="zk-bar">
        <input id="zvQ" class="inp search zk-search" type="search" placeholder="さがす（例 M16${useLoc ? "・棚の名前" : ""}）" value="${esc(ui.q || "")}" autocomplete="off" aria-label="工場の在庫をさがす">
        ${useLoc ? segHTML(ui) : ""}</div>
      <div id="zvList">${zvListHTML(ex, catalog, ui)}</div>
      <p class="hint">単価・金額・買った注番・出し入れの記録は出しません。ここから数を変えたり、注文したりはできません。</p>
    </div></div>`;
}
/** どの工場の品物を見るか：「全部／伊予工場／松前工場」（12/25 野村さん）。items＝全部の品物・low(品物)＝少ない品物か（オレンジの点） */
function plSegHTML(items, ui, low = () => false) {
  return `<div class="seg zk-place" role="radiogroup" aria-label="どの工場の品物を見るか">${["", ...ZK_FACTORIES].map(p => { const its = items.filter(([, x]) => !p || zkPlaceOf(x) === p);
    return `<button type="button" role="radio" data-zk="pl" data-v="${p}" aria-checked="${p === (ui.pl || "")}">${p ? esc(PLACE_NAME[p]) : "全部"}${p && its.some(low) ? '<span class="zk-dot" role="img" aria-label="（少ない品物あり）"></span>' : ""}<small>${kindN(its)}種類</small></button>`; }).join("")}</div>`;
}
/** 品物順／棚ごと（棚のある品物があるときだけ出す。12/17） */
const segHTML = ui => `<div class="seg zk-seg" role="radiogroup" aria-label="ならべかた"><button type="button" role="radio" data-zk="view" data-v="name" aria-checked="${ui.view !== "loc"}">品物順</button><button type="button" role="radio" data-zk="view" data-v="loc" aria-checked="${ui.view === "loc"}">棚ごと</button></div>`;
/** 見るだけの画面で押したとき（種類のタブ・まとめた行・品物順／棚ごと）。ui を変えたら true */
export function zvClick(t, ui) {
  const a = t.dataset.zk;
  if (a === "tab") { Object.assign(ui, { tab: t.dataset.tab, grp: "", q: "" }); return true; }   // タブを押したら、さがすのをやめる（在庫のアプリと同じ）
  if (a === "pl") { Object.assign(ui, { pl: t.dataset.v, grp: "" }); return true; }   // 全部／伊予工場／松前工場（12/25）
  if (a === "grp") { ui.grp = ui.grp === t.dataset.g ? "" : t.dataset.g; return true; }
  if (a === "view") { ui.view = t.dataset.v === "loc" ? "loc" : "name"; return true; }
  return false;
}

/** 在庫の係・この端末の設定（事務所の台帳：下の「在庫の係・この端末の設定」） */
const meHTML = (z, uid, keeper, ui, opts) => `<details class="block zk-me"${ui.meOpen ? " open" : ""}><summary>在庫の係・この端末の設定</summary>${meBody(z, uid, keeper, opts)}</details>`;
/** 在庫の係の端末の一覧・合言葉を変える・係からはずす（在庫のアプリでは ⚙ 設定の中。12/5）。keeper＝在庫の係（watch）
 *  12/25：在庫のアプリの端末は、係でなくても入れる・出す・数を直すができる（係になる合言葉の欄は出さない） */
function meBody(z, uid, keeper, opts) {
  const ws = watchersOf(z);
  if (!keeper && APP && APP_ROLE === "zaiko") return `
    <p class="mt6">この端末（<b>${esc((opts.me && opts.me.name) || "")}</b>）で、伊予工場と松前工場のどちらの品物も、入れる・出す・数を直すができます。</p>
    <p class="hint">入れた・出した・数を直したときは、この端末の名前と時間が「出し入れの記録」に残ります。記録は消せません。</p>
    <p><b>在庫の係の端末：</b>${ws.length ? [...new Set(ws.map(([, w]) => esc(w.name)))].join("・") : "まだありません"}</p>`;
  return `
    <p class="mt6"><b>在庫の係の端末：</b>${ws.length ? "" : "まだありません"}</p>
    ${ws.length ? `<ul class="zk-ws">${ws.map(([u, w]) => `<li><span>${esc(w.name)}${w.kiki ? `（${esc(w.kiki)}）` : ""}${u === uid ? " <b>← この端末</b>" : ""}</span>${keeper && u !== uid ? `<button type="button" class="linkbtn muted" data-zk="kick" data-uid="${esc(u)}">はずす</button>` : ""}</li>`).join("")}</ul>` : ""}
    ${keeper ? `<p class="hint">${APP ? "この端末は在庫の係です。品物を足す・出す・数を直すができます。在庫の通知（少なくなった・在庫から出した）は、上の「在庫の通知」をオンにすると届きます。" : "この端末は在庫の係です。品物を足す・出す・数を直す・棚卸しができます。在庫の通知（少なくなった・在庫から出した）も届きます。"}</p>
      ${APP ? "" : `<label class="zk-noirai"><input type="checkbox" data-zk="noirai"${z.watch[uid].noIrai ? " checked" : ""}> この端末には依頼の通知を送らない（在庫の通知だけ届く）</label>`}
      <details class="zk-chg"><summary>在庫の合言葉を変える</summary>
        <div class="field"><span class="lab">今の合言葉</span><input id="zkOld" class="inp" type="password" autocomplete="off"></div>
        <div class="field"><span class="lab">新しい合言葉（6文字以上）</span><input id="zkNew" class="inp" type="password" autocomplete="new-password"></div>
        <div class="field"><span class="lab">新しい合言葉（たしかめのため、もう一度）</span><input id="zkNew2" class="inp" type="password" autocomplete="new-password"></div>
        <p class="hint">変えても、もう在庫の係の端末はそのままです。</p>
        <p class="err" data-zkerr2 role="alert"></p>
        <div class="row"><button type="button" class="btn" data-zk="chg">合言葉を変える</button></div></details>
      ${APP && APP_ROLE === "zaiko" ? "" : `<div class="row"><button type="button" class="linkbtn muted" data-zk="unwatch">この端末を在庫の係からはずす</button></div>`}`
    : `<p class="hint">この端末は見るだけです。在庫の係にするには、在庫の合言葉を入れてください（野村さんが知っています）。</p>
      <div class="field"><span class="lab">在庫の合言葉</span><input id="zkCode" class="inp" type="password" autocomplete="off"></div>
      <p class="err" data-zkerr2 role="alert"></p>
      <div class="row"><button type="button" class="btn" data-zk="join">この端末を在庫の係にする</button></div>`}
    ${APP ? "" : `<label class="zk-noirai"><input type="checkbox" data-zk="autoopen"${zkAutoOpen() ? " checked" : ""}> この端末では、アプリを開いたらすぐ工場の在庫を出す</label>`}
  `;
}
/** 職人さんに見せる（12/10 野村さん【2】）：オンにすると、サーバーが品物・数・棚だけの写しを作り、現場のスマホに「工場の在庫」のボタンが出る。はじめはオフ */
function shokuninHTML(z, keeper) {
  const s = z.shokunin || {}, on = s.on === true;
  const who = s.at ? `（${md(s.at)}${s.by ? ` ${esc(s.by)}` : ""}が${on ? "オン" : "オフ"}にしました）` : "";
  return `<section class="block zk-shoku"><h3>職人さんに見せる</h3>
    <p class="hint">オンにすると、現場のスマホに「🏭 工場の在庫」のボタンが出て、職人さんが伊予工場と松前工場の品物・数・棚を見られます（見るだけ。数が 0 の品物は出ません）。単価・金額・買った注番・記録・工事の余りの札は見せません。</p>
    ${keeper ? `<div class="pick" role="group" aria-label="職人さんに見せる"><button type="button" data-zk="shoku" data-v="t" aria-pressed="${on}">オン</button><button type="button" data-zk="shoku" data-v="f" aria-pressed="${!on}">オフ</button></div>` : ""}
    <p class="mt6"><b>今：${on ? "オン（職人さんに見せています）" : "オフ（職人さんには見せていません）"}</b>${who}</p>
    ${keeper ? "" : `<p class="hint">変えられるのは在庫の係の端末だけです。</p>`}</section>`;
}
/** 在庫のアプリの ⚙ 設定（12/5 野村さん）：在庫の通知（中は zaiko-app.js が #zkPush に書く）と、職人さんに見せる（12/10）と、この端末のこと */
const setHTML = (z, uid, keeper, opts) => `<div class="zk-set">
    <section class="block"><h3>在庫の通知</h3><div class="sup-push" id="zkPush"></div></section>
    ${shokuninHTML(z, keeper)}
    <section class="block zk-me"><h3>この端末・在庫の係</h3>${meBody(z, uid, keeper, opts)}</section>
    <button type="button" class="btn zk-big" data-zk="setclose">在庫の一覧にもどる</button></div>`;

function ledgerHTML(opts, place, st) {
  const z = st.z || {}, ui = st.ui, ch = stockChuban(z);
  const uid = myUid(), boss = isWatcher(z, uid), keeper = canEdit(z), ws = watchersOf(z);   // boss＝在庫の係・keeper＝入れる・出す・数を直すができる端末（12/25）
  if (APP && ui.set) return `<div class="panel-head"><div><span class="eyebrow">よつば資材便 在庫</span><h2 id="panelTitle" class="mt6">設定</h2></div></div>${setHTML(z, uid, boss, opts)}`;   // ⚙ 設定（12/5）
  const seg = ["tana", "order", "item"].includes(ui.mode) ? "" : plSegHTML(zkItems(z), ui, ([iid, x]) => lowOf(z, iid, x));   // 「全部／伊予工場／松前工場」（12/25）
  const items = viewItems(st), useLoc = items.some(([, x]) => locOf(x));   // 棚のある品物がなければ「品物順／棚ごと」は出さない（12/17）
  if (!useLoc) ui.view = "name";
  const logs = Object.entries(z.log || {}).filter(([, x]) => x && (!ui.pl || zkPlaceOf(x) === ui.pl)).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, 80);
  const lows = items.filter(([iid, x]) => lowOf(z, iid, x)), due = !APP && tanaDue(z);
  const value = items.reduce((t, [, x]) => t + lotsOf(x).reduce((u, [, l]) => u + (l.price != null ? Number(l.price) * Number(l.qty) : 0), 0), 0);
  const model = ["tana", "order", "item"].includes(ui.mode) ? null : appModelOf(opts, st);   // 在庫のアプリ：種類のタブ（12/5）
  const tabName = model && (model.find(t => t.id === ui.tab) || {}).name, wide = isWide(), no = noItems(st, model);
  const addBtn = (cls, at) => `<button type="button" class="btn primary ${cls}" data-zk="item" data-addat="${at}"${(at === "low") === no ? "" : " hidden"}>＋ 品物を足す${tabName ? `（${esc(tabName)}）` : ""}</button>`;   // 0この画面は案内の下（low）、ほかは一覧の上（top）
  let body;
  if (boss && ui.mode === "tana") body = tanaHTML(z, tanaSort(zkItems(z)));   // 棚卸し・在庫用の注文は、いつも両方の工場の品物（12/25）
  else if (ui.mode === "order") body = orderHTML(opts, z, zkItems(z), ui.pre || null, ui);
  else if (keeper && ui.mode === "item") body = addItemHTML(opts, st, boss);
  else body = `${model ? `<div id="zkTabs">${tabsHTML(model, ui)}</div>` : ""}<div class="zk-bar">
      <input id="zkQ" class="inp search zk-search" type="search" placeholder="さがす（例 M16${useLoc ? "・棚の名前" : ""}）" value="${esc(ui.q)}" autocomplete="off" aria-label="在庫をさがす">
      ${useLoc ? segHTML(ui) : ""}${wide && keeper ? addBtn("zk-addw", "top") : ""}</div>
    ${keeper && !wide ? addBtn("zk-big", "top") : ""}
    <div id="zkList">${listHTML(opts, place, st)}</div>
    ${keeper ? addBtn("zk-big", "low") : ""}
    ${APP ? "" : `<div class="row zk-foot"><button type="button" class="btn" data-zk="order">＋ 在庫用に注文する</button>${boss ? `<button type="button" class="btn" data-zk="tana">棚卸し（数を数えて直す）</button>` : ""}</div>
    <details class="zk-more"><summary>在庫用の注番と材料費のこと</summary><p class="hint">在庫用の注文は、在庫用の注番 <b>${esc(ch)}</b>（${esc(stockName(z))}）で入れます（伊予工場・松前工場とも）。届いたら、自動で在庫がふえます。在庫から出した分は、使った工事の注番に「単価×数」で入り、${esc(ch)} からは同じ金額をひきます（${esc(ch)} には、まだ使っていない在庫の金額が残ります）。工事の余りは 0円で、${esc(ch)} からはひきません。</p></details>`}`;
  const logOpen = ui.logOpen != null ? ui.logOpen : typeof matchMedia === "function" && matchMedia("(min-width: 761px)").matches;
  const head = `<div class="panel-head"><div><span class="eyebrow">${APP ? "よつば資材便 在庫" : `在庫用の注番 ${esc(ch)}`}</span><h2 id="panelTitle" class="mt6">工場の在庫</h2></div>
      ${APP ? "" : '<button type="button" class="x" data-close aria-label="閉じる">×</button>'}</div>${seg}`;
  const tanaMsg = due ? `<p>今月の棚卸しがまだです${z.tanaAt ? `（さいごは ${md(z.tanaAt)}）` : ""}。</p>` : "";
  const viewMsg = keeper ? "" : `<div class="zk-view"><span>見るだけです。品物を足す・出す・数を直すは、在庫の係の端末${ws.length ? `（${ws.map(([, w]) => esc(w.name)).filter((v, i, a) => a.indexOf(v) === i).join("・")}）` : ""}だけでできます。</span><button type="button" class="linkbtn" data-zk="seeme">在庫の係について</button></div>`;
  const logList = logs.length ? `<ul class="alog">${logs.map(([gid, x]) => logLi(x, gid, ui.mode === "backask" && ui.log === gid, keeper)).join("")}</ul>` : '<p class="hint">まだありません。</p>';
  if (wide) {   // パソコンの広い画面（12/17 案A）：まとめのカード → タブ・さがす → まとめたカード。出し入れの記録は、まとめのカードを押すと右に出る（はじめはしまっておく）
    const form = ["tana", "order", "item"].includes(ui.mode), lw = !form && ui.logOpen === true;
    return `
    ${head}
    ${tanaMsg ? `<div class="zk-alert">${tanaMsg}</div>` : ""}
    ${viewMsg}
    ${form ? "" : sumCardsHTML(opts, place, z, items, lows, model, value, ui)}
    <div class="zk-wcols${lw ? " with-log" : ""}${form ? " zk-form" : ""}">
      <div class="stack">${body}</div>
      ${lw ? `<section class="block zk-logw" aria-label="出し入れの記録"><div class="zk-ptitle"><b>出し入れの記録</b><button type="button" class="linkbtn" data-zk="logw">しまう</button></div>${logList}</section>` : ""}
    </div>
    ${APP || form ? "" : `<div class="zk-wfoot">${meHTML(z, uid, boss, ui, opts)}</div>`}`;
  }
  return `
    ${head}
    ${lows.length || due ? `<div class="zk-alert">${lows.length ? `<p>残りが少ない品物が ${lows.length}つ あります。</p>` : ""}${tanaMsg}</div>` : ""}
    ${viewMsg}
    <div class="az-cols">
      <div class="stack">${body}${APP ? "" : `<p class="zk-value hint">いまの在庫の金額（単価が分かっている分）：${yen(value)}円</p>`}</div>
      <div class="stack">
        <details class="block zk-logbox"${logOpen ? " open" : ""}><summary>出し入れの記録</summary>${logList}</details>
        ${APP ? "" : meHTML(z, uid, boss, ui, opts)}
      </div>
    </div>`;
}
/** 数えやすい順：伊予工場 → 松前工場・棚の名前・品名（12/25） */
const tanaSort = items => items.slice().sort(([, a], [, b]) => ZK_FACTORIES.indexOf(zkPlaceOf(a)) - ZK_FACTORIES.indexOf(zkPlaceOf(b)) || locSort(locOf(a) || "￿", locOf(b) || "￿") || a.spec.localeCompare(b.spec, "ja"));
function tanaHTML(z, items) {
  const d = new Date();
  return `<div class="block zk-tana"><h3>棚卸し（${d.getMonth() + 1}月）</h3>
    <p class="hint">工場で数えた数を入れてください。空のままの品物は、アプリの数のままにします。へった分（なくした・こわれた）は、どの工事の材料費にも入れません。</p>
    <ul class="zk-tl">${items.map(([iid, x]) => `<li><span class="az-name">${esc(x.spec)} ${plTag(zkPlaceOf(x))}${locOf(x) ? `<small class="zk-tlloc">棚：${esc(locOf(x))}</small>` : ""}</span><span>アプリ ${esc(fmtQty(x.qty))}${esc(x.unit)}</span>
      <label>数えた数 <input class="inp zk-q" inputmode="decimal" data-tana="${esc(iid)}" aria-label="${esc(x.spec)} の数えた数"> ${esc(x.unit)}</label></li>`).join("")}</ul>
    <label class="field"><span class="lab">理由（残ります）</span><input id="zkWhy" class="inp" maxlength="100" value="${d.getMonth() + 1}月の棚卸し"></label>
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="tanayes">棚卸しをおえる（ちがう所を直す）</button><button type="button" class="btn" data-zk="print">数える一覧を印刷</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
}
function orderHTML(opts, z, items, pre = null, ui = {}) {   // pre＝{ sid, qty: {品物: 数} }（前と同じに注文。12/4）
  const sups = Object.entries(opts.sups || {}).filter(([, s]) => s && !s.hidden && s.name).sort(([, a], [, b]) => (a.order ?? 999) - (b.order ?? 999));
  // 届け先がちがうので、注文は工場ごと（12/25）。両方の工場に品物があれば、上でどちらの工場の分かをえらぶ
  const has = ZK_FACTORIES.filter(p => items.some(([, x]) => zkPlaceOf(x) === p)), pi = pre && items.find(([iid]) => Number((pre.qty || {})[iid]) > 0);
  const low1 = has.find(p => items.some(([, x]) => zkPlaceOf(x) === p && isLow(x))), pl = pi ? zkPlaceOf(pi[1]) : has.includes(ui.pl) ? ui.pl : low1 || has[0] || ZK_PLACE;
  return `<div class="block zk-order"><h3>在庫用に注文する</h3>
    <p class="hint">注番は在庫用の ${esc(stockChuban(z))}、届け先は<b data-ordto>${esc(PLACE_NAME[pl])}</b>です。入れたら注文の画面が開くので、ふつうの注文と同じように材料屋に送ってください。</p>
    ${has.length > 1 ? `<div class="field"><span class="lab">どちらの工場の分？（届け先がちがうので、注文は工場ごとに分けます）</span><div class="seg" role="radiogroup" aria-label="どちらの工場の分か">${has.map(p => `<button type="button" role="radio" data-zk="ordpl" data-v="${p}" aria-checked="${p === pl}">${esc(PLACE_NAME[p])}</button>`).join("")}</div></div>` : ""}
    ${pre ? `<p class="zk-pre">前と同じ注文先・数を入れました。たしかめてから「注文を入れる」を押してください。</p>` : ""}
    <ul class="zk-tl">${items.map(([iid, x]) => { const want = pre ? Number((pre.qty || {})[iid]) || 0 : isLow(x) ? Math.max(0, Math.ceil((Number(x.min) * 3 - Number(x.qty)) / 10) * 10) : 0;
      return `<li class="${isLow(x) ? "zk-low" : ""}" data-pl="${zkPlaceOf(x)}"${zkPlaceOf(x) === pl ? "" : " hidden"}><span class="az-name">${esc(x.spec)} ${plTag(zkPlaceOf(x))}</span><span>残り ${esc(fmtQty(x.qty))}${esc(x.unit)}</span>
        <label>注文する数 <input class="inp zk-q" inputmode="decimal" data-zkord="${esc(iid)}" value="${want ? esc(String(want)) : ""}"> ${esc(x.unit)}</label></li>`; }).join("")}</ul>
    <label class="field"><span class="lab">材料屋</span><select id="zkSup" class="inp"><option value="">えらんでください</option>${sups.map(([id, s]) => `<option value="${esc(id)}"${pre && pre.sid === id ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="orderyes">注文を入れる</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
}
/** 品物を足す（12/5）：種類（現場と同じボタン。ないものは手で書く）→ 数 → 単位 → 工事の余りか
 *  12/17 野村さん：現場と同じボタンでえらんだら、その画面の数・単位のまま「在庫に入れる」ですぐ入れる（addPicked）。棚の欄はなし（品物を開いて書く）。
 *  あとの画面（数・単位・工事の余り）は、一覧にない品物（手で書く）と配管用ボルト・ナットのときだけ */
function addItemHTML(opts, st, boss) {
  const ui = st.ui, c = opts.catalog;
  const fl = APP && c ? flangeOf(c) : null, flHex = fl && c.item.get(fbHexKey(fl));   // 配管用ボルト・ナット（在庫のアプリ。12/8）
  if (!ui.line && !ui.manual && ui.fb && fl && flHex) return fbPickHTML(fl, flHex, ui.fb, ui);
  if (!ui.line && !ui.manual) {
    const cats = c ? c.cats.filter(x => x.items.length) : [];
    const cat = cats.find(x => x.id === ui.cat) || cats.find(x => x.id === "bolt") || cats[0];
    return `<div class="block az-add"><h3>品物を足す</h3>
      ${ui.done ? `<p class="zk-done" role="status">${esc(ui.done)}</p>` : ""}
      ${plPickHTML(ui)}
      <span class="lab">品物の種類</span>
      ${!c ? '<p class="muted">品物の一覧を読んでいます…</p>'
        : `<div class="pick az-cats">${cats.map(x => `<button type="button" data-zk="cat" data-cat="${esc(x.id)}" aria-pressed="${cat && x.id === cat.id}">${esc(x.name)}</button>`).join("")}</div>
          <div class="az-items">${cat ? cat.items.filter(it => !it.hidden && !it.free && (!it.calc || (flHex && `${cat.id}:${it.id}` === fl.key))).map(it => it.calc ? `<button type="button" class="btn" data-zk="pickfb">${esc(it.name)}</button>` : `<button type="button" class="btn" data-zk="pickitem" data-key="${esc(`${cat.id}:${it.id}`)}">${esc(it.name)}</button>`).join("") : ""}</div>`}
      <p class="hint">品物をえらんで数と単位を入れ、「在庫に入れる」を押すと、すぐ在庫に入ります（${APP ? "工事の余り（0円）" : "工事の余りでない・単価なし"}・事務員さんに見せない）。まちがえたら、品物を開いて「数を直す」で直せます。</p>
      ${cat && cat.items.some(it => lenItem(c.item.get(`${cat.id}:${it.id}`))) ? `<p class="hint">${esc(cat.name)}は、1本の長さ（mm）と本数を入れます（例 1200mm を 2本）。定尺も長さです。</p>` : ""}
      ${boss ? '<p class="hint">現場と同じボタンでえらぶと、現場の依頼の品物と合います（入れたあと「事務員さんに見せる」をオンにした品物だけ、事務所の画面に「工場に在庫あり」が出ます）。</p>' : ""}
      <div class="row"><button type="button" class="btn" data-zk="manual">一覧にない品物（手で書く）</button><button type="button" class="btn" data-zk="cancel">${ui.done ? "おわる（一覧にもどる）" : "やめる"}</button></div></div>`;
  }
  const u0 = ui.line && ui.line.unit ? ui.line.unit : "組", units = UNITS.includes(u0) ? UNITS : [u0, ...UNITS];
  return `<div class="block az-add zk-edit"><h3>品物を足す</h3>
    ${plPickHTML(ui)}
    ${ui.line ? `<p class="zk-picked"><b>${esc(lineSpec(ui.line))}</b> <button type="button" class="linkbtn" data-zk="rechoose">えらびなおす</button></p>${isPipe(fl, ui.line) ? `<p class="hint">在庫の一覧では「${esc(fl.name)}」の見出しに出ます（品物は六角ボルトです）。</p>` : pipeRows(fl, ui.line).length ? `<p class="hint">在庫の一覧では、六角ボルトの見出しに出ます（${PIPE_P} の表にないため）。配管用に出すときは、入れたあと品物を開いて「配管用に入れる」を押してください。</p>` : ""}`
      : `<label class="field"><span class="lab">品名・寸法</span><textarea id="zkSpec" class="inp ta" rows="2" maxlength="300" placeholder="例 SUS304 全ねじ W3/8×1m"></textarea></label>`}
    <label class="zk-qrow">数 <input id="zkQty" class="inp zk-q zk-qbig" inputmode="decimal" aria-label="数"> <span class="zk-u">${esc(u0)}</span></label>
    <div class="field"><span class="lab">単位</span><div class="pick zk-units">${units.map(u => `<button type="button" data-zk="unit" data-v="${esc(u)}" aria-pressed="${u === u0}">${esc(u)}</button>`).join("")}</div><input type="hidden" id="zkUnit" value="${esc(u0)}"></div>
    ${amariHTML(null, u0)}
    ${jimuPickHTML(boss)}
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="itemyes">${esc(addBtnText(ui))}</button><button type="button" class="btn" data-zk="cancel">やめる</button></div></div>`;
}

/** 品物を足す：配管用ボルト・ナット（注文のアプリと同じ 圧力 → 配管の太さ → 材質。12/8）。足すと、ふつうの六角ボルトの品物になる */
function fbPickHTML(fl, hex, f, ui) {
  const line = fbStockLine(fl, hex, f);
  const chip = (zk, v, on, hint = "") => `<button type="button" data-zk="${zk}" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}${hint ? `<small>${esc(hint)}</small>` : ""}</button>`;
  return `<div class="block az-add zk-fb"><h3>${ui.addPl ? esc(PLACE_NAME[ui.addPl]) + "に" : ""}品物を足す：${esc(fl.name)}</h3>
    <div class="field"><span class="lab">圧力</span><div class="pick">${fbPresses(fl).map(p => chip("fbp", p, p === f.p)).join("")}</div></div>
    <div class="field"><span class="lab">配管の太さ</span><div class="pick zk-fbsz">${f.p ? fbSizes(fl, f.p).map(r => chip("fba", r.a, r.a === f.a, fbBolt(r))).join("") : '<span class="muted">先に圧力をえらんでください</span>'}</div></div>
    <div class="field"><span class="lab">材質</span><div class="pick">${fbMats(fl).map(m => chip("fbm", m, m === f.mat)).join("")}</div></div>
    <p class="hint">${line ? `<b class="zk-fbspec">${esc(line.spec)}</b> として入ります（ふつうの六角ボルトの品物）。在庫の一覧では${isPipe(fl, line) ? `「${esc(fl.name)}」の見出しに出ます` : `、六角ボルトの見出しに出ます（${PIPE_P} の表にないため）。配管用に出すときは、入れたあと品物を開いて「配管用に入れる」を押してください`}。` : "えらぶと、表からボルトの太さ・長さが決まります。"}</p>
    <p class="err zk-err" role="alert"></p>
    <div class="row"><button type="button" class="btn primary" data-zk="fbyes">これにする</button><button type="button" class="btn" data-zk="fbback">もどる</button></div></div>`;
}

/** 数を直す・棚卸し：へらすときは先に入った分から（材料費には入れない）。ふやすときは、さいごの単価のロットを足す */
async function setCount(place, iid, to, kind, reason, by) {
  let from = 0, spec = "", unit = "", pl = ZK_PLACE;
  const tr = await runTransaction(ref(db, `${zkPath(place)}/items/${iid}`), x => {
    if (!x) return x;
    from = Number(x.qty); spec = x.spec; unit = x.unit; pl = zkPlaceOf(x);
    if (to === from) return;
    let lots;
    if (to < from) lots = takeFifo(x, from - to).lots;
    else {
      lots = { ...(x.lots || {}) };
      const p = nextPriceOf(x);
      lots[push(ref(db, `${zkPath(place)}/items/${iid}/lots`)).key] = { qty: to - from, qty0: to - from, ...(p != null ? { price: p } : {}), chuban: "", date: ymdOf(new Date()), how: kind, at: Date.now(), by };
    }
    return { ...x, qty: to, lots, at: Date.now(), by };
  });
  if (!tr.committed || to === from) return false;
  const gid = push(ref(db, `${zkPath(place)}/log`)).key;
  await update(ref(db, `${zkPath(place)}/log/${gid}`), { at: serverTimestamp(), by, role: ZK_ROLE(), kind, iid, place: pl, spec, unit, from, to, ...(reason ? { reason: reason.slice(0, 100) } : {}) });
  return true;
}

/** 足すときのロット（工事の余りは 0円・how "amari"。手で足した分は単価があれば） */
const newLot = (q, am, amCh, price, by) => ({
  qty: q, qty0: q, ...(am ? { price: 0, how: "amari", ...(amCh ? { amari: amCh } : {}) } : { ...(price != null ? { price } : {}), how: "hand" }),
  chuban: "", date: ymdOf(new Date()), at: Date.now(), by,
});
const amLog = (am, amCh, q, price) => (am ? { amari: true, amount: 0, ...(amCh ? { chuban: amCh } : {}) } : price != null ? { amount: Math.round(price * q) } : {});
// 品物を入れる・出す・数を直すができる端末だけ（canEdit。在庫の係と、在庫のアプリの端末。12/25）
const EDIT_ONLY = ["fix", "min", "add", "out", "loc", "plc", "item", "fixyes", "minyes", "addyes", "outyes", "locyes", "locdel", "plcyes", "itemyes",
  "back", "backask", "pickitem", "gotoadd", "manual", "pipe", "pickfb", "fbyes", "addpl"];
// 在庫の係の端末だけができること（12/5。ほかの端末にはボタンも出さない）
const KEEPER_ONLY = ["tana", "tanayes", "kick", "chg", "unwatch", "noirai", "jimu", "jimupick", "shoku"];

/** 新しい品物を入れるときに書く所 → { item, paths }（工場の在庫の中の場所）。pl＝置き場の工場（12/25） */
function newItemPaths(base, by, { spec, unit, q, line, am, amCh, price, jimu, pl }) {
  const iid = push(ref(db, `${base}/items`)).key, lotId = push(ref(db, `${base}/items/${iid}/lots`)).key, gid = push(ref(db, `${base}/log`)).key;
  const item = {
    spec: spec.slice(0, 300), unit, qty: q, place: pl, at: serverTimestamp(), by,
    ...(jimu ? {} : { hideOrder: true }),   // 事務員さんに見せない（はじめは見せない。12/10）
    ...(line && line.key ? { key: line.key } : {}), ...(line && line.vals && Object.keys(line.vals).length ? { vals: line.vals } : {}),
    ...(q > 0 ? { lots: { [lotId]: newLot(q, am, amCh, price, by) } } : {}),
  };
  return { item, paths: { [`items/${iid}`]: item,
    ...(q > 0 ? { [`log/${gid}`]: { at: serverTimestamp(), by, role: ZK_ROLE(), kind: "add", iid, place: pl, spec: item.spec, unit, from: 0, to: q, reason: "新しい品物", ...amLog(am, amCh, q, price) } } : {}) } };
}
/** もうある品物に足すときに書く所 */
function addPaths(base, by, iid, x, { q, am, amCh, price, why = "" }) {
  const lotId = push(ref(db, `${base}/items/${iid}/lots`)).key, gid = push(ref(db, `${base}/log`)).key, from = Number(x.qty);
  return {
    [`items/${iid}/qty`]: from + q, [`items/${iid}/at`]: serverTimestamp(), [`items/${iid}/by`]: by,
    [`items/${iid}/lots/${lotId}`]: newLot(q, am, amCh, price, by),
    [`log/${gid}`]: { at: serverTimestamp(), by, role: ZK_ROLE(), kind: "add", iid, place: zkPlaceOf(x), spec: x.spec, unit: x.unit, from, to: from + q, ...(why ? { reason: why.slice(0, 100) } : {}), ...amLog(am, amCh, q, price) },
  };
}
/** 在庫用の固定の注番がまだなければ、いっしょに入れる。書けるのは事務所の端末だけ（ルール）なので、在庫のアプリの端末では書かない */
const koteiPath = z => (z.kotei || APP_ROLE === "zaiko" ? {} : { kotei: DEFAULT_KOTEI });
/** 品物を入れたら：つぎの「置き場」のはじめにする・見ている工場がちがえば、入れた品物が見えるように「全部」にもどす（12/25） */
const seePl = (ui, pl) => { if (ui.pl && ui.pl !== pl) { ui.pl = ""; lsSet(PL_KEY, ""); } };
const usedPl = (ui, pl) => { lsSet(ADDPL_KEY, pl); seePl(ui, pl); };
/** 入れたあと：種類をえらぶ画面にもどって「入れました」 */
function afterNew(ui, opts, key, done) {
  Object.assign(ui, { mode: "item", iid: "", line: null, manual: false, pre: null, job: null, who: "", log: "", fb: null, done });
  if (APP && opts.catalog) { const c2 = key && opts.catalog.item.get(key); ui.tab = (c2 && c2.cat) || OTHER_TAB; ui.grp = ""; lsSet(TAB_KEY, ui.tab); }   // 一覧にもどったら、入れた品物のタブ（12/5）
}
const FIX_NOTE = "つづけて足せます。まちがえたら、品物を開いて「数を直す」で直せます。";
/** 品物を足す：新しい品物を在庫に入れて、種類をえらぶ画面にもどる（つづけて足せる）。棚は書かない（12/17 野村さん：棚は品物を開いて書く） */
async function writeNewItem(opts, place, st, o) {
  const z = st.z || {}, base = zkPath(place), by = String((opts.me && opts.me.name) || "事務所").slice(0, 60);
  const { item, paths } = newItemPaths(base, by, o);
  await update(ref(db, base), { ...paths, ...koteiPath(z) });
  usedPl(st.ui, o.pl);
  afterNew(st.ui, opts, item.key, `${PLACE_NAME[o.pl]}に入れました：${item.spec} ${fmtQty(o.q)}${o.unit}${o.am ? "（工事の余り）" : ""}。${FIX_NOTE}`);
}
/** 鋼材・パイプ（12/25）：長さごとの品物にして、1回で入れる（全部入るか、1つも入らないか）。もうある長さは、その品物に足す
 *  （えらぶ画面で「いま在庫に ○本 → ○本になります」を見せてあるので、もう一度は聞かない） */
async function writeLens(opts, place, st, line, pl) {
  const z = st.z || {}, base = zkPath(place), by = String((opts.me && opts.me.name) || "事務所").slice(0, 60), am = APP;
  const paths = {}, said = [];
  for (const { mm, qty } of line.lens) {
    const l = lenLine(line, mm), same = zkMatch(z, l, pl);
    if (same) {
      Object.assign(paths, addPaths(base, by, same[0], same[1], { q: qty, am, amCh: "", price: null }));
      said.push(`${mmText(mm)} ${qty}本（もうあったので足しました：${fmtQty(same[1].qty)}→${fmtQty(Number(same[1].qty) + qty)}本）`);
    } else {
      Object.assign(paths, newItemPaths(base, by, { spec: lineSpec(l), unit: l.unit, q: qty, line: l, am, amCh: "", price: null, jimu: false, pl }).paths);
      said.push(`${mmText(mm)} ${qty}本`);
    }
  }
  await update(ref(db, base), { ...paths, ...koteiPath(z) });
  usedPl(st.ui, pl);
  afterNew(st.ui, opts, line.key, `${PLACE_NAME[pl]}に入れました：${lineSpec(line)} ${said.join("・")}${am ? "（工事の余り）" : ""}。${FIX_NOTE}`);
}
/** えらんだ品物（長さなし）＋ 1本の長さ → 在庫の品物の行 */
const lenLine = (line, mm) => ({ key: line.key, cat: line.cat, name: line.name, note: line.note || "", unit: "本", vals: { ...line.vals, [LEN_ROW]: String(mm) }, spec: `${line.spec} ${mmText(mm)}` });
/** 品物をえらぶ画面（現場と同じ）の「在庫に入れる」：その数・単位で、すぐ在庫に入れる（12/17 野村さん：あとの数の画面・棚の画面はなし）。
 *  工事の余り・事務員さんに見せないは、今までのはじめの形（在庫のアプリ：工事の余り／事務所：余りでない・単価なし。どちらも見せない）。
 *  もう在庫にある品物なら、その品物の「足す」へ（数を入れておく。押すまで入れない） */
function addPicked(w, opts, place, st, draw, line) {
  const ui = st.ui, z = st.z || {}, q = Number(line.qty), unit = String(line.unit || "組"), spec = lineSpec(line), pl = ui.addPl;
  const fail = msg => { ui.done = ""; draw(true); toast(msg); };
  if (!canEdit(z)) return fail("在庫の係の端末だけができます");
  if (!pl) return fail(PL_NEED);
  if (!(q > 0 && q < 100000)) return fail("数を入れてください（0 より大きく、100000 より少なく）");
  if (!online) return fail(OFFLINE);
  if (line.lens) {   // 鋼材・パイプ：1本の長さと本数（12/25）
    ui.done = `入れています：${spec}…`; draw(true);
    writeLens(opts, place, st, line, pl).then(() => { draw(true); const p0 = w.closest(".panel"); if (p0) p0.scrollTop = 0; }, ex => fail(`うまくいきませんでした（${ex.message || ex}）`));
    return;
  }
  const same = zkMatch(z, { ...line, unit }, pl);
  if (same) {
    seePl(ui, pl);
    Object.assign(ui, { mode: "add", iid: same[0], view: "name", q: "", line: null, manual: false, fb: null, done: "",
      pre: { qty: fmtQty(q), note: `「${same[1].spec}」は、もう${PLACE_NAME[pl]}の在庫にあります。ここで足してください（数は入れてあります）。` } });
    draw(true);
    const f = w.querySelector(".zk-edit"); if (f) f.scrollIntoView({ block: "center" });
    return;
  }
  ui.done = `入れています：${spec} ${fmtQty(q)}${unit}…`; draw(true);
  writeNewItem(opts, place, st, { spec, unit, q, line, am: APP, amCh: "", price: null, jimu: false, pl })
    .then(() => { draw(true); const p0 = w.closest(".panel"); if (p0) p0.scrollTop = 0; }, ex => fail(`うまくいきませんでした（${ex.message || ex}）`));
}

async function onClick(e, w, opts, place, st, draw) {
  const t = e.target.closest("[data-zk]");
  if (!t || t.disabled) return;
  const a = t.dataset.zk, ui = st.ui, z = st.z || {}, base = zkPath(place), by = String((opts.me && opts.me.name) || "事務所").slice(0, 60);
  const uid = myUid(), boss = isWatcher(z, uid);   // boss＝在庫の係
  const err = msg => { const er = w.querySelector(".zk-err"); if (er) { er.textContent = msg; er.scrollIntoView({ block: "nearest" }); } };
  const er2 = msg => { const er = w.querySelector("[data-zkerr2]"); if (er) er.textContent = msg; };
  const val = sel => num((w.querySelector(sel) || {}).value);
  const txt = sel => String((w.querySelector(sel) || {}).value || "").trim();
  const busy = async (label, fn) => {
    if (!online) throw new Error(OFFLINE);
    const old = t.textContent; t.disabled = true; t.textContent = label;
    try { await fn(); } catch (ex) { t.disabled = false; t.textContent = old; throw ex; }
  };
  const reset = (more = {}) => Object.assign(ui, { mode: "", line: null, manual: false, pre: null, done: "", job: null, who: "", log: "", fb: null, ...more });
  if ((KEEPER_ONLY.includes(a) && !boss) || (EDIT_ONLY.includes(a) && !canEdit(z))) { toast("在庫の係の端末だけができます"); return; }

  /* 見る（だれでも） */
  if (a === "pl") { reset({ iid: "" }); Object.assign(ui, { pl: t.dataset.v, grp: "" }); lsSet(PL_KEY, ui.pl); draw(true); return; }   // 全部／伊予工場／松前工場（12/25）
  if (a === "logw") { ui.logOpen = !(ui.logOpen === true); draw(true); return; }   // パソコンの広い画面：出し入れの記録を右に出す・しまう（12/17）
  if (a === "open") { const id = t.dataset.iid, close = ui.iid === id && !ui.mode; reset(); ui.iid = close ? "" : id; draw(true); return; }
  if (a === "tab") { reset(); Object.assign(ui, { tab: t.dataset.tab, grp: "", iid: "", q: "" }); lsSet(TAB_KEY, ui.tab); draw(true); return; }   // 種類のタブ（在庫のアプリ。12/5）
  if (a === "grp") { const g = t.dataset.g, close = ui.grp === g; reset(); ui.iid = ""; ui.grp = close ? "" : g; draw(true); return; }   // まとめた行を開く・閉じる
  if (a === "view") { ui.view = t.dataset.v === "loc" ? "loc" : "name"; lsSet(VIEW_KEY, ui.view === "loc" ? "loc" : ""); draw(true); return; }
  if (a === "seeme" && APP) { opts.toggleSet(true); return; }   // 在庫のアプリは ⚙ 設定を開く（12/5）
  if (a === "setclose") { opts.toggleSet(false); return; }
  if (a === "seeme") { ui.meOpen = true; draw(true); const m = w.querySelector(".zk-me"); if (m) m.scrollIntoView({ block: "start" }); return; }
  if (a === "autoopen") { lsSet(OPEN_KEY, t.checked ? "1" : ""); toast(t.checked ? "この端末では、アプリを開いたらすぐ工場の在庫を出します" : "アプリを開いたときは、ふつうの画面にします"); return; }
  /* 画面の中だけ（ボタンをえらぶ） */
  if (a === "unit") {
    w.querySelectorAll('[data-zk="unit"]').forEach(b => b.setAttribute("aria-pressed", String(b === t)));
    w.querySelector("#zkUnit").value = t.dataset.v; w.querySelectorAll(".zk-u").forEach(s => { s.textContent = t.dataset.v; }); return;
  }
  if (a === "locpick") {
    const on = t.getAttribute("aria-pressed") !== "true";
    w.querySelectorAll('[data-zk="locpick"]').forEach(b => b.setAttribute("aria-pressed", String(on && b === t)));
    w.querySelector("#zkLocSel").value = on ? t.dataset.v : ""; if (on) w.querySelector("#zkLoc").value = ""; return;
  }
  if (a === "amari") { const s = w.querySelector("#zkAmBox"), p = w.querySelector("#zkPrBox"); if (s) s.hidden = !t.checked; if (p) p.hidden = t.checked; return; }
  if (a === "who") {
    const on = t.getAttribute("aria-pressed") !== "true"; ui.who = on ? t.dataset.v : "";
    w.querySelectorAll('[data-zk="who"]').forEach(b => b.setAttribute("aria-pressed", String(on && b === t))); if (on) w.querySelector("#zkWho").value = ""; return;
  }
  if (a === "cat") { ui.cat = t.dataset.cat; draw(true); return; }
  if (a === "ordpl") {   // 在庫用に注文する：どちらの工場の分か（書いた数はそのまま。入れるのは、見えている工場の分だけ。12/25）
    w.querySelectorAll('[data-zk="ordpl"]').forEach(b => b.setAttribute("aria-checked", String(b === t)));
    w.querySelectorAll(".zk-order li[data-pl]").forEach(li => { li.hidden = li.dataset.pl !== t.dataset.v; });
    const o = w.querySelector("[data-ordto]"), er = w.querySelector(".zk-err"); if (o) o.textContent = PLACE_NAME[t.dataset.v]; if (er) er.textContent = "";
    return;
  }
  if (a === "addpl") {   // 品物を足す：置き場をえらぶ（書いた字を消さないように、画面はかきなおさない。12/25）
    ui.addPl = t.dataset.v;
    w.querySelectorAll('[data-zk="addpl"]').forEach(b => b.setAttribute("aria-checked", String(b === t)));
    const n = w.querySelector(".zk-plneed"), y = w.querySelector('[data-zk="itemyes"]'), er = w.querySelector(".zk-err");
    if (n) n.remove(); if (y) y.textContent = addBtnText(ui); if (er) er.textContent = "";
    return;
  }

  /* 在庫の係（合言葉。サーバーの係がたしかめる） */
  if (a === "join" || a === "chg") {
    ui.meOpen = true;
    const data = a === "join" ? { action: "join", place, code: txt("#zkCode") } : { action: "change", place, code: txt("#zkOld"), newCode: txt("#zkNew") };
    if (!data.code) return er2(a === "join" ? "在庫の合言葉を入れてください" : "今の合言葉を入れてください");
    if (a === "chg") {
      if ([...data.newCode].length < 6) return er2("新しい合言葉は6文字以上にしてください");
      if (data.newCode !== txt("#zkNew2")) return er2("新しい合言葉が、1回目と2回目でちがいます");
    }
    if (!online) return er2(OFFLINE);
    const old = t.textContent; t.disabled = true; t.textContent = "たしかめています…";
    try { await call("zairyoZaikoKeeper")(data); }
    catch (ex) { t.disabled = false; t.textContent = old; return er2(String((ex && ex.message) || ex)); }
    toast(a === "join" ? "この端末を在庫の係にしました" : "在庫の合言葉を変えました");
    if (a === "join") ui.meOpen = false;
    draw(true); return;
  }
  if (a === "kick") {
    if (!t.dataset.sure) { t.dataset.sure = "1"; t.textContent = "本当にはずす"; return; }
    ui.meOpen = true;
    try { await call("zairyoZaikoKeeper")({ action: "remove", place, uid: t.dataset.uid }); } catch (ex) { return er2(String((ex && ex.message) || ex)); }
    toast("その端末を在庫の係からはずしました"); draw(true); return;
  }
  if (a === "unwatch") {
    if (!t.dataset.sure) { t.dataset.sure = "1"; t.textContent = "本当にはずす（もどすには合言葉がいります）"; return; }
    if (!online) throw new Error(OFFLINE);
    await update(ref(db, base), { [`watch/${uid}`]: null });
    toast("この端末を在庫の係からはずしました"); reset({ iid: "" }); draw(true); return;
  }
  if (a === "noirai") {
    if (!online) throw new Error(OFFLINE);
    await update(ref(db, `${base}/watch/${uid}`), { noIrai: !!t.checked });
    toast(t.checked ? "この端末には依頼の通知を送りません" : "この端末にも依頼の通知を送ります"); return;
  }

  /* 画面を切りかえる */
  if (["fix", "min", "add", "out", "loc", "plc"].includes(a)) {
    reset({ mode: a, iid: t.dataset.iid }); draw(true);
    const f = w.querySelector(".zk-edit .zk-qbig"); if (f) f.focus();
    return;
  }
  if (a === "cancel") { reset(); draw(true); return; }
  if (a === "tana" || a === "order" || a === "item") {
    reset({ mode: a, iid: "" });
    if (a === "item") ui.addPl = ui.pl || plGet(ADDPL_KEY);   // 工場をえらんだ画面から足すときは、その工場。「全部」から足すときは、前に入れた置き場（12/25）
    if (a === "item" && (APP || isWide()) && opts.catalog && opts.catalog.cats.some(c => c.id === ui.tab && c.items.length)) ui.cat = ui.tab;   // 品物を足す：今のタブの種類から（12/5。事務所もパソコンの広い画面ではタブがあるので。12/17）
    draw(true); return;
  }
  if (a === "again") {   // 前と同じに注文（12/4）：前の注文先と数を入れた「在庫用に注文する」を開く（たしかめてから入れる）
    const p = lastStockOrder(opts.getOrders ? opts.getOrders() : [], place, t.dataset.iid);
    reset({ mode: "order", iid: "", pre: p ? { sid: p.sid, qty: { [t.dataset.iid]: p.qty } } : null });
    draw(true); return;
  }
  if (a === "manual") { ui.manual = true; draw(true); return; }
  /* 品物を足す：配管用ボルト・ナット（12/8）。圧力 → 配管の太さ → 材質 → 「これにする」 */
  if (a === "pickfb") {
    const fl = flangeOf(opts.catalog); if (!fl) return;
    if (!ui.addPl) { toast(PL_NEED); return; }
    const ps = fbPresses(fl), def = String(fl.pressDef || "").trim();
    ui.fb = { p: ps.includes(def) ? def : ps.includes("10K") ? "10K" : ps[0] || "", a: "", mat: fbMats(fl)[0] }; ui.done = ""; draw(true); return;
  }
  if (["fbp", "fba", "fbm"].includes(a) && ui.fb) {
    const fl = flangeOf(opts.catalog), v = t.dataset.v; if (!fl) return;
    if (a === "fbp") ui.fb = { ...ui.fb, p: v, a: fbRow(fl, v, ui.fb.a) ? ui.fb.a : "" };
    else ui.fb = { ...ui.fb, [a === "fba" ? "a" : "mat"]: v };
    draw(true); return;
  }
  if (a === "fbback") { ui.fb = null; draw(true); return; }
  if (a === "fbyes") {
    const c = opts.catalog, fl = flangeOf(c), f = ui.fb || {};
    if (!f.p) return err("圧力をえらんでください");
    if (!f.a) return err("配管の太さをえらんでください");
    if (!f.mat) return err("材質をえらんでください");
    const line = fl && fbStockLine(fl, c.item.get(fbHexKey(fl)), f);
    if (!line) return err("六角ボルトか表が品物一覧にありません（事務所の ⚙ 設定の品物一覧をたしかめてください）");
    const same = zkMatch(z, line, ui.addPl);
    if (same) {   // もう在庫にある：その品物の「足す」へ
      seePl(ui, ui.addPl);
      reset({ mode: "add", iid: same[0], view: "name", q: "", pre: { note: `「${same[1].spec}」は、もう${PLACE_NAME[ui.addPl]}の在庫にあります。ここで足してください。` } }); draw(true);
      const f2 = w.querySelector(".zk-edit"); if (f2) f2.scrollIntoView({ block: "center" });
      return;
    }
    ui.fb = null; ui.line = line; draw(true); return;
  }
  if (a === "rechoose") { ui.line = null; ui.manual = false; draw(true); return; }
  if (a === "pickitem") {   // 現場と同じ「品物をえらぶ」画面。えらんだら台帳にもどる
    if (!ui.addPl) { toast(PL_NEED); return; }
    const back = (line, add) => openZaiko(opts, { ...ui, mode: "item", line: line || null, done: "", addLine: add || null });
    openItem(opts.catalog, t.dataset.key, null, line => back(null, line), null, { label: addBtnText(ui), noDraft: true, noWeb: true, onCancel: () => back(ui.line),
      lens: { have: (vals, mm, note) => { const it = opts.catalog.item.get(t.dataset.key), m = zkMatch(st.z || {}, lenLine({ key: it.key, vals, note, spec: buildSpec({ ...it, opts: it.opts.filter(o => o[0] !== LEN_ROW) }, vals) }, mm), ui.addPl); return m ? Number(m[1].qty) : null; } } });   // えらんだら、その数・単位ですぐ入れる（12/17 addPicked）
    return;
  }
  if (a === "gotoadd") {   // 品物を足す で、もう在庫にある品物だったとき：その品物の「足す」へ（書いた数・余りはそのまま）
    seePl(ui, zkPlaceOf((z.items || {})[t.dataset.iid]));
    reset({ mode: "add", iid: t.dataset.iid, pre: st.gotoPre || null, view: "name", q: "" }); draw(true);
    const f = w.querySelector(".zk-edit"); if (f) f.scrollIntoView({ block: "center" });
    return;
  }
  if (a === "backask") { reset({ mode: "backask", log: t.dataset.log }); draw(true); return; }
  if (a === "pipe") {   // 配管用に入れる・はずす（見せる場所だけ。品物・数はそのまま。12/8）
    const iid = t.dataset.iid, x0 = (z.items || {})[iid];
    if (!x0) return;
    const v = t.dataset.v === "t" ? true : t.dataset.v === "f" ? false : null, on = v === true || (v === null && x0.pipe === false);
    return busy("しまっています…", async () => {
      await update(ref(db, `${base}/items/${iid}`), { pipe: v, at: serverTimestamp(), by });
      toast(on ? `${x0.spec}：「配管用ボルト・ナット」に出します` : `${x0.spec}：配管用からはずしました（「六角ボルト」に出します）`);
      reset({ iid }); draw(true);
    });
  }

  if (a === "jimupick") {   // 品物を足す：事務員さんに 見せない／見せる（書いた字を消さないように、画面はかきなおさない。12/10）
    const box = t.closest(".zk-jimu");
    if (!box) return;
    box.querySelectorAll("[data-zk=jimupick]").forEach(b => b.setAttribute("aria-pressed", String(b === t)));
    const h = box.querySelector("#zkJimu"); if (h) h.value = t.dataset.v === "t" ? "t" : "f";
    return;
  }
  if (a === "shoku") {   // 職人さんに見せる オン・オフ（12/10 野村さん【2】。サーバーが写しを作る・消す）
    const on = t.dataset.v === "t";
    if (((z.shokunin || {}).on === true) === on) return;
    return busy("しまっています…", async () => {
      await update(ref(db, `${base}/shokunin`), { on, at: serverTimestamp(), by });
      toast(on ? "職人さんに見せるをオンにしました。少しすると、現場のスマホに「工場の在庫」のボタンが出ます" : "職人さんに見せるをオフにしました。現場のスマホの「工場の在庫」は消えます");
      draw(true);
    });
  }
  if (a === "jimu") {   // 事務員さんに見せる・見せない（品物・数はそのまま。見せるときは印を消す。12/10）
    const iid = t.dataset.iid, x0 = (z.items || {})[iid];
    if (!x0) return;
    const hide = t.dataset.v === "t";
    return busy("しまっています…", async () => {
      await update(ref(db, `${base}/items/${iid}`), { hideOrder: hide ? true : null, at: serverTimestamp(), by });
      toast(hide ? `${x0.spec}：事務員さんの注文の画面に出しません` : `${x0.spec}：事務員さんの注文の画面に「工場に在庫あり」を出します`);
      reset({ iid }); draw(true);
    });
  }

  const x = (z.items || {})[ui.iid];
  if (["fixyes", "minyes", "addyes", "outyes", "locyes", "plcyes"].includes(a) && !x) return err("在庫の品物が見つかりません（ほかの端末で消したかもしれません）");
  if (a === "fixyes") {
    const to = val("#zkVal");
    if (to == null || to < 0 || to >= 100000) return err("数を入れてください（0 より小さい数はだめです）");
    if (to === Number(x.qty)) return err("数が同じです（直すときは数を変えてください）");
    const why = txt("#zkWhy");
    return busy("しまっています…", async () => { await setCount(place, ui.iid, to, "fix", why, by); toast(`${x.spec}：${fmtQty(x.qty)}${x.unit} → ${fmtQty(to)}${x.unit} にしました`); reset(); draw(true); });
  }
  if (a === "minyes") {
    const raw = txt("#zkMin"), m = raw ? num(raw) : null;
    if (raw && (m == null || m < 0 || m >= 100000)) return err("数を入れてください");
    const gid = push(ref(db, `${base}/log`)).key;
    return busy("しまっています…", async () => {
      await update(ref(db, base), { [`items/${ui.iid}/min`]: m, [`log/${gid}`]: { at: serverTimestamp(), by, role: ZK_ROLE(), kind: "min", iid: ui.iid, place: zkPlaceOf(x), spec: x.spec, unit: x.unit, from: x.min != null ? Number(x.min) : 0, to: m != null ? m : 0 } });
      toast(m != null ? `${x.spec}：残り ${fmtQty(m)}${x.unit} より少なくなったら知らせます` : `${x.spec}：知らせないようにしました`); reset(); draw(true);
    });
  }
  if (a === "addyes") {
    const q = val("#zkQty"), am = !!(w.querySelector("#zkAmari") || {}).checked, amCh = am ? normCh(txt("#zkAmCh")) : "";
    const pr = am ? "" : txt("#zkPrice"), price = pr ? num(pr) : null, why = txt("#zkWhy");
    if (!(q > 0 && q < 100000)) return err("足す数を入れてください");
    if (amCh && !/^[A-Z]{2}\d{5}$/.test(amCh)) return err("注番は、英字2文字＋数字5けたです（分からなければ空）");
    if (pr && !(price >= 0)) return err("単価は数字で入れてください（分からなければ空）");
    return busy("しまっています…", async () => {
      await update(ref(db, base), addPaths(base, by, ui.iid, x, { q, am, amCh, price, why }));
      toast(`${zkPlaceName(x)}の在庫に足しました（${x.spec} ＋${fmtQty(q)}${x.unit}${am ? "・工事の余り" : ""}）`); reset(); draw(true);
    });
  }
  if (a === "outyes") {
    const q = val("#zkQty");
    if (!(q > 0)) return err("出す数を入れてください");
    if (q > Number(x.qty)) return err(`在庫の残り（${fmtQty(x.qty)}${x.unit}）より多いです`);
    const je = st.picker ? st.picker.check() : "どの工事の分か、えらんでください";
    if (je) return err(je);
    const job = st.picker.value(), who = txt("#zkWho") || ui.who || "";
    return busy("出しています…", async () => {
      const r = await stockOut({ place, iid: ui.iid, q, to: { chuban: job.chuban, kenmei: job.kenmei }, me: opts.me, z, who });
      toast(`${zkPlaceName(x)}の在庫から出しました（${x.spec} ${fmtQty(q)}${x.unit}・${job.chuban}${APP ? (r.amari ? `・工事の余りから ${fmtQty(r.amari)}${x.unit}` : "") : `・${outMoneyText(r, q, x.unit)}`}）`); reset(); draw(true);
    });
  }
  if (a === "locdel") {   // 棚をはずす（12/17）
    if (!x) return err("在庫の品物が見つかりません（ほかの端末で消したかもしれません）");
    return busy("しまっています…", async () => {
      await update(ref(db, base), { [`items/${ui.iid}/loc`]: null, [`items/${ui.iid}/at`]: serverTimestamp(), [`items/${ui.iid}/by`]: by });
      toast(`${x.spec}：棚をはずしました`); reset(); draw(true);
    });
  }
  if (a === "locyes") {
    const loc = (txt("#zkLoc") || txt("#zkLocSel")).slice(0, 30);
    if (!loc) return err("棚をえらぶか、新しい棚の名前を書いてください");
    if (loc === locOf(x)) return err("いまと同じ棚です");
    return busy("しまっています…", async () => {
      await update(ref(db, base), { [`items/${ui.iid}/loc`]: loc, [`items/${ui.iid}/at`]: serverTimestamp(), [`items/${ui.iid}/by`]: by });
      toast(`${x.spec}：棚を「${loc}」にしました`); reset(); draw(true);
    });
  }
  if (a === "plcyes") {   // 置き場を変える（12/25）：品物をまるごと、もう1つの工場へ。棚ははずす（前の工場の棚なので）
    const from = zkPlaceOf(x), to = ZK_FACTORIES.find(p => p !== from), same = zkMatch(z, x, to);
    if (same) return err(`${PLACE_NAME[to]}にも同じ品物があります（残り ${fmtQty(same[1].qty)}${same[1].unit}）。${PLACE_NAME[to]}の品物に「足す」をして、こちらは「数を直す」で 0 にしてください`);
    const gid = push(ref(db, `${base}/log`)).key;
    return busy("しまっています…", async () => {
      await update(ref(db, base), { [`items/${ui.iid}/place`]: to, [`items/${ui.iid}/loc`]: null, [`items/${ui.iid}/at`]: serverTimestamp(), [`items/${ui.iid}/by`]: by,
        [`log/${gid}`]: { at: serverTimestamp(), by, role: ZK_ROLE(), kind: "move", iid: ui.iid, place: to, spec: x.spec, unit: x.unit, from: Number(x.qty), to: Number(x.qty), reason: `${PLACE_NAME[from]} → ${PLACE_NAME[to]}` } });
      toast(`${x.spec}：置き場を${PLACE_NAME[to]}にしました`); seePl(ui, to); reset(); draw(true);
    });
  }
  if (a === "itemyes") {
    const pl = ui.addPl;
    if (!pl) return err(PL_NEED);
    const spec = ui.line ? lineSpec(ui.line) : txt("#zkSpec").replace(/\s*\n\s*/g, " "), unit = txt("#zkUnit") || "組";
    const raw = txt("#zkQty"), q = raw ? num(raw) : null;
    const am = !!(w.querySelector("#zkAmari") || {}).checked, amCh = am ? normCh(txt("#zkAmCh")) : "", pr = am ? "" : txt("#zkPrice"), price = pr ? num(pr) : null;
    if (!spec) return err("品名・寸法を書いてください");
    if (q == null || q < 0 || q >= 100000) return err("数を入れてください（数えた数）");
    if (amCh && !/^[A-Z]{2}\d{5}$/.test(amCh)) return err("注番は、英字2文字＋数字5けたです（分からなければ空）");
    if (pr && !(price >= 0)) return err("単価は数字で入れてください（分からなければ空）");
    const same = ui.line ? zkMatch(z, { ...ui.line, unit }, pl) : zkItems(z).find(([, x2]) => zkPlaceOf(x2) === pl && specKey(x2.spec) === specKey(spec) && x2.unit === unit);
    if (same) {   // もう在庫にある：その品物に足す（1つの品物は1つの棚）
      st.gotoPre = { qty: raw, amari: am, amCh, price: pr };
      const er = w.querySelector(".zk-err");
      er.innerHTML = `この品物は、もう${esc(PLACE_NAME[pl])}の在庫にあります（${locOf(same[1]) ? `棚：${esc(locOf(same[1]))}・` : ""}残り ${esc(fmtQty(same[1].qty))}${esc(same[1].unit)}）。 <button type="button" class="btn" data-zk="gotoadd" data-iid="${esc(same[0])}">この品物に ${esc(raw || "")}${esc(unit)} 足す</button>`;
      er.scrollIntoView({ block: "nearest" });
      return;
    }
    return busy("しまっています…", async () => {
      await writeNewItem(opts, place, st, { spec, unit, q, line: ui.line, am, amCh, price, jimu: txt("#zkJimu") === "t", pl });
      draw(true);
      const p0 = w.closest(".panel"); if (p0) p0.scrollTop = 0;
    });
  }
  if (a === "tanayes") {
    const why = txt("#zkWhy") || "棚卸し";
    const changes = [];
    for (const inp of w.querySelectorAll("[data-tana]")) {
      const raw = inp.value.trim(); if (!raw) continue;
      const n = num(raw), it = (z.items || {})[inp.dataset.tana];
      if (n == null || n < 0 || n >= 100000) return err(`${it ? it.spec : ""}：数を入れてください`);
      if (it && n !== Number(it.qty)) changes.push([inp.dataset.tana, n]);
    }
    return busy("しまっています…", async () => {
      for (const [iid, n] of changes) await setCount(place, iid, n, "tana", why, by);
      await update(ref(db, base), { tanaAt: serverTimestamp() });
      toast(changes.length ? `棚卸しをおえました（${changes.length}つ直しました）` : "棚卸しをおえました（数はアプリのとおりでした）"); reset({ iid: "" }); draw(true);
    });
  }
  if (a === "print") {
    const items = tanaSort(zkItems(z)), d = new Date();
    const html = `<!doctype html><meta charset="utf-8"><title>棚卸し ${d.getMonth() + 1}月</title><style>body{font-family:sans-serif;padding:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:10px;font-size:15px}th{background:#eee}</style>
      <h2>工場の在庫 棚卸し　${d.getMonth() + 1}月　数えた人：＿＿＿＿</h2>
      <table><tr><th>工場</th><th>棚</th><th>品物</th><th>アプリの数</th><th>数えた数</th></tr>${items.map(([, x2]) => `<tr><td>${esc(zkPlaceName(x2))}</td><td>${esc(locOf(x2))}</td><td>${esc(x2.spec)}</td><td>${esc(fmtQty(x2.qty))}${esc(x2.unit)}</td><td></td></tr>`).join("")}</table><script>print()<\/script>`;
    const win = window.open("", "_blank"); if (win) { win.document.write(html); win.document.close(); }
    return;
  }
  if (a === "orderyes") {
    const sid = w.querySelector("#zkSup").value, sup = (opts.sups || {})[sid];
    const picks = [...w.querySelectorAll(".zk-order li:not([hidden]) [data-zkord]")].map(i => [i.dataset.zkord, num(i.value)]).filter(([, n]) => n > 0);
    if (!picks.length) return err("注文する数を入れてください");
    if (picks.some(([, n]) => !(n < 100000))) return err("数が大きすぎます");
    if (!sup) return err("材料屋をえらんでください");
    const pls = [...new Set(picks.map(([iid]) => zkPlaceOf((z.items || {})[iid])))];
    if (pls.length > 1) return err("伊予工場と松前工場の品物が、いっしょに入っています。画面を開きなおしてください");   // 開いているあいだに、だれかが置き場を変えた（12/25）
    const pl = (opts.places || {})[pls[0]] || {};
    const lines = {};
    picks.forEach(([iid, n], i) => { const it = z.items[iid]; lines["l" + pad(i + 1)] = { spec: it.spec, qty: n, unit: it.unit, ...(it.key ? { key: it.key } : {}), ...(it.vals ? { vals: it.vals } : {}), zk: `${place}/${iid}` }; });
    const order = {
      supplier: sid, supplierName: sup.name, to: sup.to || "御中", chuban: stockChuban(z), kenmei: stockName(z), tantou: "", chumonsha: by,
      kibou: "最短", basho: pl.name || PLACE_NAME[pls[0]] || "", bashoText: pl.text || "", contacted: false, memo: "", status: "wait", lines,
      orderedAt: serverTimestamp(), orderedBy: by, ...(auth.currentUser ? { orderedByUid: auth.currentUser.uid } : {}),
    };
    return busy("入れています…", async () => {
      const r = push(ref(db, "zairyo/orders"));
      await update(ref(db), { [`zairyo/orders/${r.key}`]: order });
      toast(`${sup.name} への在庫用の注文を入れました。材料屋に送ってください`);
      reset({ iid: "" });
      if (opts.onOrder) opts.onOrder(r.key); else draw(true);
    });
  }
  if (a === "back") {   // 出したのをもどす（12/4）。現場の依頼から出した分は、依頼の品物の「在庫から」の印も消す（依頼は「済み」でなくなる）
    const g = (z.log || {})[t.dataset.log];
    if (!g) return;
    const extra = {};
    if (g.reqId && g.lid && !APP) {
      const r = (opts.getReqs ? opts.getReqs() : []).find(x2 => x2.id === g.reqId);
      const ln = r && (r.lines || {})[g.lid];
      if (ln && ln.stock && ln.stock.log === t.dataset.log) {
        extra[`zairyo/requests/${g.reqId}/lines/${g.lid}/stock`] = null;
        if (r.status === "ordered") extra[`zairyo/requests/${g.reqId}/status`] = "sent";
        extra[`zairyo/requests/${g.reqId}/log/${push(ref(db, `zairyo/requests/${g.reqId}/log`)).key}`] = { at: serverTimestamp(), by, what: `「${g.spec}」の工場の在庫から出したのを、もどした` };
      }
    }
    return busy("もどしています…", async () => { await stockBack({ place, logId: t.dataset.log, z, me: opts.me, extra }); toast("在庫にもどしました"); reset(); draw(true); });
  }
}
