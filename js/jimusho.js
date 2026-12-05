// 事務所のパソコン（jimusho.html）
// 登録していない → 事務所の合言葉＋このパソコンの名前 → 登録ずみの画面（上の箱・依頼／注文ごと／工事ごと・⚙ 設定。js/jimusho-app.js）
import { $, esc, initTheme, watchVersion } from "./common.js";
import { whoAmI, register, errorText } from "./touroku.js";
import { startOfficeApp } from "./jimusho-app.js";
import { refreshPush } from "./tsuuchi.js";

initTheme();
watchVersion();   // 新しいプログラムが出たら、使っていないときに自動で読みなおす（11/4）
const main = $("#main");
start();

async function start() {
  main.innerHTML = '<section class="card"><p class="muted">しらべています…</p></section>';
  let me;
  try {
    me = await whoAmI();
  } catch (ex) {
    main.innerHTML = `<section class="card"><h2>つながりません</h2><p class="err">${esc(errorText(ex))}</p>
      <button class="btn big" type="button" id="retry">もう一度</button></section>`;
    $("#retry").addEventListener("click", start);
    return;
  }
  if (me && me.role === "office") return showHome(me);
  showCode(me);
}

/** 事務所の合言葉と、このパソコンの名前を入れる */
function showCode(me) {
  $("#who").textContent = "事務所のパソコン";
  main.innerHTML = `
    <section class="card narrow-card">
      <h2>はじめての登録</h2>
      ${me && me.removed ? '<p class="warn">このパソコンの登録は消されています。もう一度登録してください。</p>' : ""}
      ${me && me.lost ? '<p class="warn">このパソコンに覚えていた登録が、消えていました。もう一度登録してください。</p>' : ""}
      ${me && me.role === "genba" ? '<p class="warn">この端末は、現場のスマホとして登録されています。事務所の合言葉で登録すると、事務所のパソコンに変わります。</p>' : ""}
      ${me && me.role === "sup" ? '<p class="warn">この端末は、材料屋のアプリで登録されています。事務所の合言葉で登録すると、事務所のパソコンに変わります。</p>' : ""}
      ${me && me.role === "zaiko" ? '<p class="warn">この端末は、在庫のアプリ（資材便 在庫）で登録されています。事務所の合言葉で登録すると、事務所のパソコンに変わります（在庫のアプリも、事務所の端末のまま使えます）。</p>' : ""}
      <form id="codeForm" class="form" novalidate>
        <div class="field">
          <label for="code">事務所の合言葉</label>
          <input id="code" class="inp" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        </div>
        <div class="field">
          <label for="pcName">このパソコンの名前</label>
          <input id="pcName" class="inp" type="text" maxlength="20" autocomplete="off" placeholder="例：事務所の窓ぎわのパソコン">
          <p class="hint">登録した端末の一覧で、どのパソコンか分かるようにするためです。</p>
        </div>
        <p class="err" id="err" role="alert"></p>
        <button class="btn primary big full" type="submit" id="go">登録する</button>
      </form>
    </section>`;
  const go = $("#go"), err = $("#err");
  $("#codeForm").addEventListener("submit", async e => {
    e.preventDefault();
    const code = $("#code").value, name = $("#pcName").value.trim();
    if (!code.trim()) { err.textContent = "合言葉を入れてください"; return; }
    if (!name) { err.textContent = "このパソコンの名前を入れてください"; return; }
    go.disabled = true;
    go.textContent = "登録しています…";
    err.textContent = "";
    try {
      await register("office", code, name);
      start();
    } catch (ex) {
      err.textContent = errorText(ex);
      go.disabled = false;
      go.textContent = "登録する";
    }
  });
}

/** 登録ずみ */
function showHome(me) {
  $("#who").textContent = `事務所のパソコン・${me.name}`;
  startOfficeApp(main, me);
  // 通知がオンのパソコンは、開いたときにだまって通知の番号を新しくする（番号はときどき変わるため。失敗しても画面は止めない）
  refreshPush().catch(err => console.warn("[通知] 番号を新しくできませんでした", err));
}
