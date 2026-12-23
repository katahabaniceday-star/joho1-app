// 問題を画面に表示する部品（アプリと点検ページで共通）
import { MARKS, TYPE_NAMES } from "./core.js";

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/* ---------- 文章 ---------- */

// 【ア】を空欄の枠にする
function withBlanks(text) {
  return text.split(/(【[^】]{1,4}】)/).filter(Boolean).map((part) =>
    /^【.+】$/.test(part) ? h("span", { class: "blank" }, part.slice(1, -1)) : part);
}

// `プログラムの一部` を読みやすく表示する
export function rich(text) {
  return String(text).split(/`([^`]+)`/).map((part, i) =>
    i % 2 ? h("code", {}, codeParts(part)) : withBlanks(part));
}

/* ---------- プログラム ---------- */

// 配列の添字 [ ] だけを目立たせる。配列に値を入れる [12, 8] は対象にしない
function codeParts(src) {
  const out = [];
  let plain = "";
  const flush = () => { if (plain) out.push(...withBlanks(plain)); plain = ""; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "「") {
      const end = src.indexOf(c === '"' ? '"' : "」", i + 1);
      const stop = end < 0 ? src.length - 1 : end;
      plain += src.slice(i, stop + 1);
      i = stop;
    } else if (c === "[" && /[\p{L}\p{N}_\]]/u.test(src[i - 1] || "")) {
      let depth = 0;
      let end = i;
      for (; end < src.length; end++) {
        if (src[end] === "[") depth++;
        if (src[end] === "]" && --depth === 0) break;
      }
      if (end >= src.length) { plain += c; continue; }
      flush();
      out.push(h("span", { class: "index" }, "[", codeParts(src.slice(i + 1, end)), "]"));
      i = end;
    } else plain += c;
  }
  flush();
  return out;
}

// 行頭の空白から字下げの深さを求め、縦線（｜）と終わりの線（⎿）を決める
export function programGuides(lines) {
  const stack = [0];
  const rows = lines.map((line) => {
    const lead = /^[ \u3000\t]*/.exec(line)[0];
    const width = [...lead].reduce((n, c) => n + (c === " " ? 1 : 2), 0);
    while (width < stack[stack.length - 1]) stack.pop();
    if (width > stack[stack.length - 1]) stack.push(width);
    return { depth: stack.length - 1, text: line.slice(lead.length) };
  });
  return rows.map((row, i) => {
    const next = rows[i + 1];
    const guides = Array.from({ length: row.depth }, (_, k) => {
      const level = k + 1;
      if (!next) return "end";
      if (next.depth >= level) return "cont";
      return next.depth === level - 1 && next.text.startsWith("そうでなければ") ? "cont" : "end";
    });
    return { guides, text: row.text };
  });
}

function programView(lines) {
  return h("div", { class: "program", role: "group", "aria-label": "プログラム", tabindex: "0" },
    h("ol", {}, programGuides(lines).map((row, i) =>
      h("li", {},
        h("span", { class: "line-no" }, `(${String(i + 1).padStart(2, "0")})`),
        h("span", { class: "line" }, row.guides.map((g) => h("span", { class: `guide ${g}`, "aria-hidden": "true" })), h("span", {}, codeParts(row.text)))))));
}

/* ---------- 問題文 ---------- */

export function questionBody(q) {
  return [
    h("p", { class: "question-text" }, rich(q.question)),
    q.image ? h("img", { class: "figure", src: q.image, alt: q.imageAlt || "問題の図" }) : null,
    q.program ? programView(q.program) : null,
  ];
}

/* ---------- 解答欄 ---------- */

// state.answer を書き換え、変化を onchange で知らせる
export function answerForm(q, state, onchange) {
  if (q.type === "number") {
    const input = h("input", {
      id: "number-answer", type: "text", inputmode: "decimal", autocomplete: "off", enterkeyhint: "done",
      value: state.raw || "",
      oninput: () => { state.raw = input.value; onchange(); },
    });
    return h("div", { class: "number-form" },
      h("label", { for: "number-answer" }, "答え"), input, q.unitText ? h("span", {}, q.unitText) : null);
  }
  const single = q.type === "single";
  return h("fieldset", { class: "choices" },
    h("legend", {}, single ? "1つ選んでください" : "当てはまるものをすべて選んでください"),
    q.choices.map((c, i) => {
      const input = h("input", {
        type: single ? "radio" : "checkbox", name: "choice", value: i, checked: (state.answer || []).includes(i),
        onchange: () => {
          const set = single ? [i] : [...form(input)].filter((x) => x.checked).map((x) => Number(x.value));
          state.answer = set.length ? set : null;
          onchange();
        },
      });
      return h("label", { class: "choice" }, input, h("span", { class: "mark", "aria-hidden": "true" }, MARKS[i]), h("span", { class: "choice-text" }, rich(c.text)));
    }));
}
const form = (input) => input.closest("fieldset").querySelectorAll("input");

/* ---------- 解答後の表示 ---------- */

// 正誤・解答群・誤答の理由・解説
export function feedback(q, answer, result) {
  const none = answer === null || answer === undefined;
  return h("div", { class: "feedback" },
    h("p", { class: `verdict ${result.ok ? "ok" : "ng"}`, tabindex: "-1" },
      h("span", { class: "verdict-icon", "aria-hidden": "true" }, result.ok ? "○" : "×"), result.ok ? "正解" : none ? "不正解（未解答）" : "不正解"),
    q.type === "number" ? numberResult(q, answer, result, none) : choiceResult(q, answer || []),
    explanationView(q));
}

export function explanationView(q) {
  return h("section", { class: "explanation" }, h("h3", {}, "解説"), h("p", {}, rich(q.explanation)));
}

function numberResult(q, answer, result, none) {
  const unit = q.unitText || "";
  return h("div", { class: "number-result" },
    none ? null : h("p", {}, "あなたの答え：", h("strong", {}, `${answer}${unit}`)),
    result.reason ? h("p", { class: "reason ng" }, h("b", {}, "なぜ違うのか："), rich(result.reason)) : null,
    result.ok ? null : h("p", {}, "正解：", h("strong", {}, `${q.answer}${unit}`)));
}

function choiceResult(q, chosen) {
  const others = [];
  const rows = q.choices.map((c, i) => {
    const picked = chosen.includes(i);
    const missed = c.correct && !picked && q.type === "multiple" && chosen.length > 0;
    const showReason = c.reason && ((picked && !c.correct) || missed);
    if (c.reason && !showReason) others.push(h("li", {}, h("b", {}, `${MARKS[i]} ${c.correct ? "正しい理由：" : "違う理由："}`), rich(c.reason)));
    return h("li", { class: `result-choice ${c.correct ? "correct" : picked ? "wrong" : ""}` },
      h("span", { class: "mark" }, MARKS[i]),
      h("div", {},
        h("div", { class: "choice-text" }, rich(c.text)),
        h("div", { class: "tags" },
          c.correct ? h("span", { class: "tag ok" }, "○ 正解") : null,
          picked ? h("span", { class: `tag ${c.correct ? "" : "ng"}` }, c.correct ? "あなたの解答" : "× あなたの解答") : null,
          missed ? h("span", { class: "tag ng" }, "選び忘れ") : null),
        showReason ? h("p", { class: `reason ${missed ? "" : "ng"}` }, h("b", {}, missed ? "なぜ正しいのか：" : "なぜ違うのか："), rich(c.reason)) : null));
  });
  return [
    h("ul", { class: "result-choices" }, rows),
    others.length ? h("details", { class: "other-reasons" }, h("summary", {}, "ほかの選択肢の理由も見る"), h("ul", {}, others)) : null,
  ];
}

export const typeName = (q) => TYPE_NAMES[q.type] + (q.program ? "・プログラム" : "");
