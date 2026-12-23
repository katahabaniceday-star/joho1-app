// 画面の切り替えと演習の進行
import { loadAll, grade, parseNumber, pickMock } from "./core.js";
import * as store from "./store.js";
import { h, questionBody, answerForm, feedback, typeName, rich } from "./view.js";

const MOCK_COUNT = 10;
const app = document.getElementById("app");
let units = [];
let issues = [];
let session = null; // { mode, title, questions, states, index, restart }

/* ---------- 画面の切り替え ---------- */

const screens = { "#/": home, "#/records": recordsScreen, "#/quiz": quizScreen, "#/result": resultScreen };

function go(hash, replace = false) {
  if (location.hash === hash) return render();
  if (replace) location.replace(hash);
  else location.hash = hash;
}

function render() {
  let screen = screens[location.hash] || home;
  if (screen === quizScreen && (!session || session.finished)) screen = session ? resultScreen : home;
  if (screen === resultScreen && !session?.finished) screen = home;
  show(screen());
}

function show(...nodes) {
  app.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  window.scrollTo(0, 0);
  const title = app.querySelector("h1");
  if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
}

window.addEventListener("hashchange", render);

const button = (label, onclick, cls = "") => h("button", { type: "button", class: `btn ${cls}`, onclick }, label);
const unitName = (id) => units.find((u) => u.id === id).name;
const backHome = () => button("ホームへ戻る", () => go("#/"), "quiet");

/* ---------- ホーム ---------- */

function home() {
  const wrong = units.flatMap(store.wrongQuestions).length;
  const total = units.reduce((n, u) => n + u.questions.length, 0);
  return [
    h("h1", {}, "情報Ⅰ 共通テスト演習"),
    store.canSave() ? null : h("p", { class: "notice" }, "このブラウザでは学習記録を保存できません。プライベートブラウズを使っている場合は、通常のタブで開いてください。"),
    issues.some((i) => i.level === "error") ? h("p", { class: "notice" }, "一部の問題を読み込めなかったため、残りの問題だけを出題します。") : null,
    showTip() ? homeTip() : null,
    h("section", {}, h("h2", {}, "単元を選んで演習"),
      h("ul", { class: "unit-list" }, units.map((u) => {
        const s = store.unitStats(u);
        return h("li", {}, h("button", { type: "button", class: "unit", disabled: !s.total, onclick: () => startUnit(u) },
          h("span", { class: "unit-name" }, u.name),
          s.weak ? h("span", { class: "tag ng" }, "苦手") : null,
          h("span", { class: "unit-sub" }, s.total ? `${s.solved} / ${s.total}問 解答済み${s.rate === null ? "" : `　正答率 ${s.rate}%`}` : "問題がありません")));
      }))),
    h("section", { class: "modes" },
      h("div", {}, h("h2", {}, "模試"), h("p", {}, `全単元からランダムに${Math.min(MOCK_COUNT, total)}問。採点は最後にまとめて行います。`),
        h("button", { type: "button", class: "btn primary", disabled: !total, onclick: startMock }, "模試を始める")),
      h("div", {}, h("h2", {}, "復習"), h("p", {}, wrong ? `間違えた問題が${wrong}問あります。正解すると一覧から外れます。` : "間違えた問題は、今はありません。"),
        h("button", { type: "button", class: "btn", disabled: !wrong, onclick: () => startReview() }, "復習を始める"))),
    button("学習記録を見る", () => go("#/records"), "quiet wide"),
  ];
}

// iPad・iPhoneのSafariで、ホーム画面に追加せずに開いているときだけ案内する
const showTip = () => navigator.standalone === false && !store.tipClosed();
const TIP_TEXT = "Safariの共有ボタンから「ホーム画面に追加」を選び、追加されたアイコンから開いてください。しばらく使わないときも、学習記録が消えにくくなります。Safariで開いたときとは記録が別になるので、最初に追加するのがおすすめです。";
function homeTip() {
  return h("aside", { class: "tip" }, h("h2", {}, "はじめに：ホーム画面に追加しよう"), h("p", {}, TIP_TEXT),
    button("閉じる", () => { store.closeTip(); render(); }, "quiet"));
}

/* ---------- 演習の開始 ---------- */

function start(mode, title, questions, restart) {
  if (!questions.length) return go("#/");
  session = { mode, title, questions, restart, index: 0, finished: false, states: questions.map(() => ({ answer: null, raw: "", result: null })) };
  go("#/quiz");
}

function startUnit(unit) {
  // まだ解いていない問題を先に出す
  const fresh = unit.questions.filter((q) => !store.getRecord(q.id));
  const done = unit.questions.filter((q) => store.getRecord(q.id));
  start("unit", unit.name, [...fresh, ...done], () => startUnit(unit));
}

function startMock() {
  start("mock", "模試", pickMock(units, MOCK_COUNT), startMock);
}

function startReview(unit) {
  start("review", unit ? `復習：${unit.name}` : "復習", (unit ? [unit] : units).flatMap(store.wrongQuestions), null);
}

/* ---------- 問題 ---------- */

function quizScreen() {
  const s = session;
  const q = s.questions[s.index];
  const state = s.states[s.index];
  const mock = s.mode === "mock";
  const last = s.index === s.questions.length - 1;
  const message = h("p", { class: "input-error", role: "alert" });
  const area = h("div");
  const actions = h("div", { class: "actions" });

  // 数値入力を読み取る。数として読めないときは false
  function readAnswer() {
    message.textContent = "";
    if (q.type !== "number") return true;
    if (!state.raw.trim()) { state.answer = null; return true; }
    state.answer = parseNumber(state.raw);
    if (state.answer !== null) return true;
    message.textContent = "数字だけで入力してください（例：12、0.5）。";
    return false;
  }

  function move(step) {
    if (!readAnswer()) return;
    s.index += step;
    render();
  }

  function submit() {
    if (!readAnswer() || state.answer === null) return;
    state.result = grade(q, state.answer);
    store.saveResult(q.id, state.result.ok);
    draw();
    const verdict = area.querySelector(".verdict");
    verdict.focus({ preventScroll: true });
    verdict.scrollIntoView({ block: "center" });
  }

  function finishMock() {
    if (!readAnswer()) return;
    const empty = s.states.filter((x) => x.answer === null).length;
    if (empty && !confirm(`まだ解答していない問題が${empty}問あります。採点しますか？`)) return;
    s.questions.forEach((x, i) => {
      s.states[i].result = grade(x, s.states[i].answer);
      store.saveResult(x.id, s.states[i].result.ok);
    });
    finish();
  }

  function draw() {
    message.textContent = "";
    if (state.result) {
      area.replaceChildren(feedback(q, state.answer, state.result));
      actions.replaceChildren(last ? button("結果を見る", finish, "primary") : button("次の問題へ", () => move(1), "primary"));
      return;
    }
    const submitButton = mock ? null : button("解答する", submit, "primary");
    const update = () => {
      message.textContent = "";
      if (submitButton) submitButton.disabled = q.type === "number" ? !state.raw.trim() : state.answer === null;
    };
    const form = answerForm(q, state, update);
    form.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing && q.type === "number" && !mock) submit();
    });
    area.replaceChildren(form);
    if (mock) {
      actions.replaceChildren(
        ...(s.index ? [button("前の問題", () => move(-1))] : []),
        last ? button("採点する", finishMock, "primary") : button("次の問題へ", () => move(1), "primary"));
    } else actions.replaceChildren(submitButton);
    update();
  }

  draw();
  return [
    h("header", { class: "quiz-head" },
      h("h1", {}, s.title),
      button("やめる", () => {
        if (mock && !confirm("模試を途中でやめますか？ここまでの解答は記録されません。")) return;
        session = null;
        go("#/", true);
      }, "quiet")),
    h("div", { class: "progress" }, h("progress", { max: s.questions.length, value: s.index + 1, "aria-label": "進み具合" }),
      h("span", {}, `${s.index + 1} / ${s.questions.length}問`)),
    h("article", { class: "card" },
      h("p", { class: "meta" }, mock ? typeName(q) : `${unitName(q.unitId)}　${typeName(q)}`),
      questionBody(q), area, message),
    actions,
  ];
}

function finish() {
  session.finished = true;
  go("#/result", true);
}

/* ---------- 結果 ---------- */

function resultScreen() {
  const s = session;
  const right = s.states.filter((x) => x.result.ok).length;
  const wrongIds = s.questions.filter((q, i) => !s.states[i].result.ok).map((q) => q.id);
  const retry = () => start("review", "解き直し", s.questions.filter((q) => wrongIds.includes(q.id)), null);
  const inUnits = units.filter((u) => s.questions.some((q) => q.unitId === u.id));
  return [
    h("h1", {}, `${s.title}の結果`),
    h("div", { class: "card score" }, h("p", { class: "score-num" }, h("strong", {}, right), ` / ${s.questions.length}問 正解`),
      h("p", {}, wrongIds.length ? `間違えた${wrongIds.length}問は、復習モードでも解き直せます。` : "全問正解です。")),
    s.mode === "mock" ? h("section", {}, h("h2", {}, "単元別の結果"),
      h("table", {}, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "単元"), h("th", { scope: "col" }, "正解"))),
        h("tbody", {}, inUnits.map((u) => {
          const list = s.states.filter((x, i) => s.questions[i].unitId === u.id);
          return h("tr", {}, h("th", { scope: "row" }, u.name), h("td", {}, `${list.filter((x) => x.result.ok).length} / ${list.length}問`));
        })))) : null,
    h("section", {}, h("h2", {}, "各問題の解説"), h("p", { class: "hint" }, "問題をタップすると、解答と解説が開きます。"),
      s.questions.map((q, i) => {
        const { answer, result } = s.states[i];
        return h("details", { class: "review-item" },
          h("summary", {}, h("span", { class: `badge ${result.ok ? "ok" : "ng"}` }, result.ok ? "○" : "×"),
            h("span", {}, h("b", {}, `問${i + 1}　`), rich(q.question))),
          h("div", { class: "review-body" }, h("p", { class: "meta" }, unitName(q.unitId)), questionBody(q), feedback(q, answer, result)));
      })),
    h("div", { class: "actions" },
      backHome(),
      s.restart ? button(s.mode === "mock" ? "もう一度模試をする" : "もう一度解く", s.restart) : null,
      wrongIds.length ? button("間違えた問題を解き直す", retry, "primary") : null),
  ];
}

/* ---------- 学習記録 ---------- */

function recordsScreen() {
  const stats = units.map((u) => ({ unit: u, ...store.unitStats(u) }));
  const weak = stats.filter((s) => s.weak).sort((a, b) => a.right / a.solved - b.right / b.solved);
  const judged = stats.some((s) => s.solved >= store.WEAK_MIN_SOLVED);
  return [
    h("h1", {}, "学習記録"),
    h("div", { class: `card weak-summary ${weak.length ? "has-weak" : ""}` }, h("h2", {}, "苦手な単元"),
      weak.length ? h("ul", {}, weak.map((s) => h("li", {}, `${s.unit.name}（正答率 ${s.rate}%）`)))
        : h("p", {}, judged ? "今のところ、苦手な単元はありません。" : `1つの単元で${store.WEAK_MIN_SOLVED}問以上解くと判定します。`)),
    h("section", {}, h("h2", {}, "単元ごとの正答率"),
      stats.map((s) => {
        const wrong = store.wrongQuestions(s.unit).length;
        const bar = h("span", { class: `bar-fill ${s.weak ? "weak" : ""}` });
        bar.style.width = `${s.rate || 0}%`;
        return h("div", { class: "card stat" },
          h("div", { class: "stat-head" }, h("h3", {}, s.unit.name, s.weak ? h("span", { class: "tag ng" }, "苦手") : null),
            h("strong", { class: "rate" }, s.rate === null ? "―" : `${s.rate}%`)),
          h("div", { class: "bar", "aria-hidden": "true" }, bar),
          h("div", { class: "stat-foot" }, h("span", {}, s.solved ? `${s.solved}問中 ${s.right}問 正解（全${s.total}問）` : `まだ解いていません（全${s.total}問）`),
            wrong ? button(`間違えた${wrong}問を復習`, () => startReview(s.unit)) : null));
      }),
      h("p", { class: "hint" }, `正答率は、各問題を最後に解いたときの結果で計算しています。${store.WEAK_MIN_SOLVED}問以上解いて正答率が${store.WEAK_RATE}%未満の単元に「苦手」と表示します。`)),
    h("section", {}, h("h2", {}, "記録の保存について"),
      h("p", {}, "記録はこの端末のブラウザの中だけに保存され、先生やほかの人には送られません。"),
      h("details", { class: "other-reasons" }, h("summary", {}, "iPadで記録を消えにくくするには"), h("p", {}, TIP_TEXT))),
    h("div", { class: "actions" }, backHome(),
      button("記録をすべて消す", () => {
        if (!confirm("この端末の学習記録をすべて消します。元には戻せません。消しますか？")) return;
        store.clearRecords();
        render();
      }, "danger")),
  ];
}

/* ---------- 起動 ---------- */

try {
  ({ units, issues } = await loadAll());
  render();
} catch (e) {
  show(h("h1", {}, "問題を読み込めませんでした"), h("p", {}, e.message || "ページを開き直してください。"),
    button("もう一度読み込む", () => location.reload(), "primary"));
}
