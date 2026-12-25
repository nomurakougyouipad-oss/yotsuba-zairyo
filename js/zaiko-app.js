// 在庫のアプリ（zaiko.html・12/5 野村さん 案A）── 工場の在庫だけの単体アプリ。ホーム画面の名前「資材便 在庫」・赤いアイコン（12/5 野村さん ②赤）
// - 入り方：在庫の合言葉と、この端末の名前で登録する（最初の1回だけ）→ 「在庫の端末」（zr_role zaiko）になる
//   12/25 野村さん：登録しただけでは見るだけ。野村さんが事務所の ⚙「登録した端末」で 伊予工場／松前工場／両方 をえらぶと、その工場の在庫を入れる・出すができる（すぐ変わる）。
//   どの端末でも、上のボタンで伊予工場と松前工場を切りかえて両方見られる
//   事務所の合言葉はいらない。事務所の端末（パソコン・Android で同じブラウザ）は、在庫の係ならそのまま使える。係でなければ在庫の合言葉で係になる
// - iPhone はホーム画面のアプリごとに保存場所が別なので、ホーム画面に追加してから、そこで登録する（材料屋のアプリと同じ）
// - できること：今日（12/5）作ったスマホの在庫の画面と同じ（さがす・棚ごと・品物を足す・足す・出す（数 → 注番 → だれの分）・数を直す・知らせる数・棚を変える・記録）
//   出さないもの：注文・請求書・お金（在庫用に注文する・前と同じに注文・単価・金額・在庫の金額）。棚卸しは後で（2回目）
// - 通知：在庫の通知（少なくなった・在庫から出した）だけ届く（/zairyo/notify/zaikoTokens。事務所の依頼などの通知は届かない）
// - データは今のまま（/zairyo/zaiko）。ルールで、在庫の端末が読めるのは在庫・注文する人・品物一覧・届け先・固定の注番／会社名だけ（注文・お金は読めない）
import { ref, onValue } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-database.js";
import { db, auth, call, watchConnected } from "./firebase.js";
import { $, esc, toast, initTheme, watchVersion, registerSW } from "./common.js";
import { whoAmI, register, errorText, isIPhoneBrowser } from "./touroku.js";
import { pushState, enablePush, disablePush, refreshPush, testPush } from "./tsuuchi.js";
import { normCatalog } from "./tanomu.js";
import { ZK_PLACE, ZK_FACTORIES, PLACE_NAME, zkPath, zkFirstPlace, openZaiko, setZaikoApp } from "./zaiko.js";

initTheme();
watchVersion();   // 新しいプログラムが出たら、使っていないときに自動で読みなおす
registerSW();
const main = $("#main");
start();

async function start() {
  main.innerHTML = '<section class="card"><p class="muted">しらべています…</p></section>';
  let me;
  try {
    me = await whoAmI();
  } catch (ex) {
    main.innerHTML = `<section class="card"><h2>つながりません</h2><p class="err">${esc(errorText(ex))}</p>
      <button class="btn big full" type="button" id="retry">もう一度</button></section>`;
    $("#retry").addEventListener("click", start);
    return;
  }
  if (me && (me.role === "zaiko" || me.role === "office")) return keeperGate(me);
  showCode(me);
}

const IPHONE_NOTE = `
  <section class="card notice">
    <h2>iPhone の方は、先にホーム画面に追加してください</h2>
    <ol class="steps">
      <li>［共有］ボタン（□から↑が出ている形）を押す</li>
      <li>「ホーム画面に追加」を押す（名前は「資材便 在庫」）</li>
      <li>ホーム画面にできた「資材便 在庫」を開いて、そこで登録する</li>
    </ol>
    <p class="muted">Safari のまま登録すると、ホーム画面のアプリでは登録が消えてしまいます。</p>
  </section>`;

/** はじめての登録：在庫の合言葉と、この端末の名前 */
function showCode(me) {
  $("#who").textContent = "工場の在庫";
  const other = me && (me.role === "genba" || me.role === "sup");
  main.innerHTML = `
    ${isIPhoneBrowser() ? IPHONE_NOTE : ""}
    <section class="card narrow-card zk-reg">
      <span class="eyebrow">よつば資材便 在庫（工場の在庫の係のアプリ）</span>
      <h2>はじめての登録</h2>
      <p class="hint">登録すると、伊予工場と松前工場の在庫を見られます。品物を入れる・出すは、野村さんがこの端末の工場をえらんだあとにできます。登録したら、野村さんに知らせてください。</p>
      ${me && me.removed ? '<p class="warn">この端末の登録は消されています。もう一度登録してください。</p>' : ""}
      ${me && me.lost ? '<p class="warn">この端末に覚えていた登録が、消えていました。もう一度登録してください。</p>' : ""}
      ${other ? `<p class="warn">この端末は、${me.role === "sup" ? "材料屋" : "現場"}の端末として登録されています。ここで登録すると、在庫のアプリの端末に変わります（${me.role === "sup" ? "材料屋" : "現場"}のアプリは使えなくなります）。</p>` : ""}
      <form id="codeForm" class="form" novalidate>
        <div class="field">
          <label for="code">在庫の合言葉</label>
          <input id="code" class="inp" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
          <p class="hint">野村さんから聞いた、在庫のアプリの合言葉です。事務所の合言葉ではありません。</p>
        </div>
        <div class="field">
          <label for="devName">この端末の名前（だれの端末か）</label>
          <input id="devName" class="inp" type="text" maxlength="20" autocomplete="off" placeholder="例：野村">
          <p class="hint">人の名前にしてください。同じ名前の端末には「在庫から出しました」の通知を送りません（自分で出したのが自分に届かないように）。</p>
        </div>
        <p class="err" id="err" role="alert"></p>
        <button class="btn primary big full" type="submit" id="go">登録する</button>
      </form>
    </section>`;
  const go = $("#go"), err = $("#err");
  $("#codeForm").addEventListener("submit", async e => {
    e.preventDefault();
    const code = $("#code").value, name = $("#devName").value.trim();
    if (!code.trim()) { err.textContent = "在庫の合言葉を入れてください"; return; }
    if (!name) { err.textContent = "この端末の名前を入れてください"; return; }
    go.disabled = true;
    go.textContent = "登録しています…";
    err.textContent = "";
    try {
      await register("zaiko", code, name);
      start();
    } catch (ex) {
      err.textContent = errorText(ex);
      go.disabled = false;
      go.textContent = "登録する";
    }
  });
}

/** この端末がさわれる工場（在庫の係の工場。watch/{この端末} がある工場）を見つづける
 *  - 在庫の端末（zr_role zaiko）：いつも在庫の画面を出す。工場をえらんでもらうまでは見るだけ（12/25）。使っている間に野村さんがえらぶと、すぐ変わる
 *  - 事務所の端末（パソコン・Android で、事務所のアプリと同じブラウザ）：どちらかの工場の係ならそのまま使える。係でなければ、在庫の合言葉で係になる */
function keeperGate(me) {
  $("#who").textContent = `${me.name}・工場の在庫`;
  main.innerHTML = '<section class="card"><p class="muted">しらべています…</p></section>';
  let home = null;
  const own = {}, mine = () => ZK_FACTORIES.filter(p => own[p]), offs = [];
  const change = () => {
    if (ZK_FACTORIES.some(p => own[p] === undefined)) return;   // 両方の工場を読むまで待つ
    if (me.role === "zaiko" || mine().length) { if (home) home(); else home = showHome(me, mine); return; }
    if (home) { offs.forEach(f => f()); location.reload(); return; }   // 使っているあいだに係からはずされた（事務所の端末）
    askJoin(me);
  };
  for (const p of ZK_FACTORIES) offs.push(onValue(ref(db, `${zkPath(p)}/watch/${uidOf()}`), s => { own[p] = !!s.val(); change(); },
    ex => { main.innerHTML = `<section class="card"><p class="err">在庫を読めませんでした（${esc(errorText(ex))}）</p></section>`; }));
}
/** 事務所の端末で、在庫の係でないとき：在庫の合言葉で係になる（伊予工場の係。松前工場もさわるときは ⚙「登録した端末」で「両方」） */
function askJoin(me) {
  main.innerHTML = `
      <section class="card narrow-card zk-reg">
        <span class="eyebrow">よつば資材便 在庫</span>
        <h2>この端末は、在庫の係ではありません</h2>
        <p class="hint">この端末は事務所の端末（${esc(me.name)}）です。在庫の合言葉を入れると在庫の係になって、このアプリを使えます。</p>
        <div class="field"><label for="code">在庫の合言葉</label><input id="code" class="inp" type="password" autocomplete="off"></div>
        <p class="err" id="err" role="alert"></p>
        <button class="btn primary big full" type="button" id="go">在庫の係になる</button>
        <p class="hint mt6"><a href="./jimusho.html">事務所のアプリにもどる</a></p>
      </section>`;
    $("#go").addEventListener("click", async () => {
      const code = $("#code").value.trim(), err = $("#err"), go = $("#go");
      if (!code) { err.textContent = "在庫の合言葉を入れてください"; return; }
      go.disabled = true; go.textContent = "たしかめています…"; err.textContent = "";
      try { await call("zairyoZaikoKeeper")({ action: "join", place: ZK_PLACE, code }); toast("この端末を在庫の係にしました"); }
      catch (ex) { err.textContent = errorText(ex); go.disabled = false; go.textContent = "在庫の係になる"; }
    });
}
const uidOf = () => (auth.currentUser ? auth.currentUser.uid : "");
// ⚙ の形（歯車）
const GEAR = "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z";

/** 在庫の画面（在庫だけ。注文・お金は出さない）。mine()＝この端末がさわれる工場。返り値＝工場が変わったときに呼ぶ（画面をかきなおす）。12/25 */
function showHome(me, mine) {
  const who = () => { const m = mine(); $("#who").textContent = `${me.name}・${m.length ? `${m.length === ZK_FACTORIES.length ? "両方の工場" : PLACE_NAME[m[0]]}の係` : "見るだけ"}`; };
  who();
  setZaikoApp(true, me.role);
  main.innerHTML = `
    <p class="warn" id="zkNet" role="status" hidden>サーバーとつながっていません。電波やネットをたしかめてください（つながると、自動でつなぎなおします）。</p>
    <div id="zkRoot"></div>`;
  // サーバーとつながっているか：5秒以上とぎれたら知らせる
  let online = true, netTimer = 0;
  watchConnected(on => {
    online = on;
    clearTimeout(netTimer);
    if (on) $("#zkNet").hidden = true;
    else netTimer = setTimeout(() => { $("#zkNet").hidden = online; }, 5000);
  });
  // ⚙ 設定（12/5 野村さん）：右上（☀／☾ の横）。押すと在庫の通知と、この端末のこと。通知がオンでないときは小さいオレンジの点
  let gear = $("#zkGear");
  if (!gear) {
    gear = document.createElement("button");
    gear.type = "button"; gear.id = "zkGear"; gear.className = "zk-gear";
    gear.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="${GEAR}"/></svg><span class="zk-gdot" hidden></span>`;
    document.querySelector(".top .theme").after(gear);
    gear.addEventListener("click", () => { if (opts.toggleSet) drawGear(opts.toggleSet()); });
  }
  const drawGear = (open = gear.getAttribute("aria-pressed") === "true") => {
    const off = pushState() !== "on";
    gear.querySelector(".zk-gdot").hidden = !off;
    gear.setAttribute("aria-pressed", String(open));
    gear.setAttribute("aria-label", `設定（在庫の通知・この端末）${off ? "。通知がオフです" : ""}`);
  };
  // 通知：オフ・オン・使えない（⚙ 設定の中の #zkPush に書く）
  let pushBusy = "";
  const drawPush = (busy = pushBusy) => {
    pushBusy = busy;
    drawGear();
    const st = pushState(), el = $("#zkPush");
    if (!el) return;
    el.innerHTML = st === "on" ? `<div class="row push-row"><span>在庫の通知：<b>オン</b></span>
        <button type="button" class="btn" data-push="test"${busy ? " disabled" : ""}>${busy === "test" ? "送っています…" : "ためしに送る"}</button>
        <button type="button" class="linkbtn muted" data-push="off"${busy ? " disabled" : ""}>オフにする</button></div>`
      : st === "off" ? `<div class="row push-row"><span>在庫の通知：<b>まだオフ</b></span>
        <button type="button" class="btn primary" data-push="on"${busy ? " disabled" : ""}>${busy === "on" ? "オンにしています…" : "通知をオンにする"}</button></div>
        <p class="hint">この端末の工場の在庫が少なくなったとき・だれかが在庫から出したときに、この端末に知らせます。${mine().length ? "" : "見るだけの端末には届きません。"}</p>`
      : st === "blocked" ? '<p class="hint">通知が止められています。スマホ（またはブラウザ）の設定で、このアプリの通知を許可してください。</p>'
      : '<p class="hint">この端末・このブラウザでは、通知を使えません。iPhone は「ホーム画面に追加」した「資材便 在庫」で開くと使えます。</p>';
  };
  drawPush();
  refreshPush().catch(() => { });   // オンのときは、だまって受け取り番号を新しくする
  $("#zkRoot").addEventListener("click", async e => {
    const b = e.target.closest("[data-push]");
    if (!b || b.disabled) return;
    const act = b.dataset.push;
    drawPush(act);
    try {
      if (act === "on") { await enablePush(); toast("通知をオンにしました。「ためしに送る」で、届くかたしかめられます"); }
      else if (act === "off") { await disablePush(); toast("通知をオフにしました"); }
      else { const r = await testPush(); toast(r.ok ? "ためしの通知を送りました（数秒で届きます）" : `送れませんでした（${r.error}）`); }
    } catch (ex) { toast(errorText(ex)); }
    drawPush("");
  });
  // 品物一覧（品物を足すの「種類」・一覧の種類のタブとまとめた行）
  const opts = { place: zkFirstPlace(mine()), factories: ZK_FACTORIES, mine, me, catalog: null, places: Object.fromEntries(ZK_FACTORIES.map(p => [p, { name: PLACE_NAME[p] }])), root: $("#zkRoot"),
    afterDraw: (w, ui) => { drawGear(!!ui.set); if (ui.set) drawPush(); } };   // かきなおしたら、設定の通知の欄と ⚙ のようす
  onValue(ref(db, "zairyo/master/catalog"), s => { opts.catalog = normCatalog(s.val()); if (opts.redraw) opts.redraw(); }, () => { });   // 読んだら種類のタブを出す（12/5）
  openZaiko(opts);
  return () => { who(); drawPush(); if (opts.redraw) opts.redraw(); };
}
