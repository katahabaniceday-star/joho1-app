// 教員用：問題データの点検ページ
import { loadAll, MARKS } from "./core.js";
import { h, questionBody, explanationView, typeName, rich } from "./view.js";

const root = document.getElementById("app");

function answers(q) {
  if (q.type === "number") {
    return h("div", {}, h("p", {}, "正解：", h("strong", {}, `${q.answer}${q.unitText || ""}`)),
      (q.mistakes || []).length ? h("ul", { class: "result-choices" }, q.mistakes.map((m) =>
        h("li", { class: "result-choice" }, h("span", { class: "mark" }, "×"), h("div", {}, h("b", {}, `${m.value}`), h("p", { class: "reason" }, rich(m.reason)))))) : null);
  }
  return h("ul", { class: "result-choices" }, q.choices.map((c, i) =>
    h("li", { class: `result-choice ${c.correct ? "correct" : ""}` }, h("span", { class: "mark" }, MARKS[i]),
      h("div", {}, h("div", { class: "choice-text" }, rich(c.text)), c.correct ? h("div", { class: "tags" }, h("span", { class: "tag ok" }, "○ 正解")) : null,
        c.reason ? h("p", { class: "reason" }, rich(c.reason)) : null))));
}

function issueList(title, list, cls) {
  return list.length ? h("section", { class: `card issues ${cls}` }, h("h2", {}, `${title}（${list.length}件）`),
    h("ul", {}, list.map((i) => h("li", {}, h("b", {}, `${i.file}　${i.where}`), h("br"), i.message)))) : null;
}

try {
  const { units, issues } = await loadAll();
  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");
  const total = units.reduce((n, u) => n + u.questions.length, 0);
  root.replaceChildren(...[
    h("h1", {}, "問題データの点検（教員用）"),
    h("p", { class: "summary" }, errors.length ? "直す必要がある箇所があります。間違いのある問題は、生徒には出題されません。" : `間違いは見つかりませんでした。${total}問が出題されます。`),
    issueList("直してください", errors, "errors"),
    issueList("確認してください", warnings, "warnings"),
    ...units.flatMap((u) => [
      h("h2", {}, `${u.name}（${u.questions.length}問）`),
      ...u.questions.map((q) => h("article", { class: "card" }, h("p", { class: "meta" }, `${q.id}　${typeName(q)}`), questionBody(q), answers(q), explanationView(q))),
    ]),
    h("p", {}, h("a", { href: "./" }, "生徒用のページを開く")),
  ].filter(Boolean));
  root.querySelectorAll("img").forEach((img) => img.addEventListener("error", () =>
    img.replaceWith(h("p", { class: "notice" }, `画像が見つかりません：${img.getAttribute("src")}`))));
} catch (e) {
  root.replaceChildren(h("h1", {}, "units.json を読み込めませんでした"), h("p", { class: "notice" }, e.message));
}
