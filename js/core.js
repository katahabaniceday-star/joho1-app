// 問題データの読み込み・点検・採点（画面には触らない部分）

export const MARKS = ["⓪", "①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨"];
export const TYPE_NAMES = { single: "選択式", multiple: "複数選択式", number: "数値入力式" };

const COMMON_KEYS = ["id", "type", "question", "program", "image", "imageAlt", "explanation"];
const KEYS = {
  single: [...COMMON_KEYS, "choices"],
  multiple: [...COMMON_KEYS, "choices"],
  number: [...COMMON_KEYS, "answer", "unitText", "mistakes"],
};

/* ---------- JSONの書き間違いの場所を調べる ---------- */

// 正しいJSONなら null、間違いがあれば { line, message } を返す
export function findJsonError(text) {
  let pos = 0;
  const lineAt = (p) => text.slice(0, p).split("\n").length;
  const fail = (message, at = pos) => { throw { line: lineAt(at), message }; };
  const skip = () => { while (pos < text.length && /[ \t\r\n]/.test(text[pos])) pos++; };

  function string() {
    const start = pos++;
    while (text[pos] !== '"') {
      if (pos >= text.length || text[pos] === "\n") fail('文字列を閉じる " がありません。', start);
      if (text[pos] === "\\") {
        if (!/^\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(text.slice(pos, pos + 6))) fail("\\ の使い方が正しくありません。改行は \\n と書きます。");
        pos++;
      } else if (text[pos] < " ") fail("文字列の中にタブなどの特殊な文字があります。");
      pos++;
    }
    pos++;
  }

  function list(close, item) {
    const open = pos++;
    skip();
    if (text[pos] === close) { pos++; return; }
    for (;;) {
      item();
      const end = pos;
      skip();
      if (text[pos] === close) { pos++; return; }
      if (pos >= text.length) fail(`${text[open]} に対応する ${close} がありません。`, open);
      if (text[pos] !== ",") fail(`項目の後ろに「,」がないか、余分な文字があります。`, end - 1);
      const comma = pos++;
      skip();
      if (text[pos] === close) fail("最後の項目の後ろに、余分な「,」があります。", comma);
    }
  }

  function value() {
    skip();
    const c = text[pos];
    if (c === "{") {
      return list("}", () => {
        skip();
        if (text[pos] !== '"') fail('項目名は半角の " で囲んでください。');
        string();
        skip();
        if (text[pos] !== ":") fail("項目名の後ろに半角の「:」がありません。");
        pos++;
        value();
      });
    }
    if (c === "[") return list("]", value);
    if (c === '"') return string();
    const m = /^(true|false|null|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)/.exec(text.slice(pos, pos + 60));
    if (!m) fail("ここに書かれている内容を読み取れません。全角の記号や、囲み忘れがないか確認してください。");
    pos += m[0].length;
  }

  try {
    value();
    skip();
    if (pos < text.length) fail("データの終わりの後ろに、余分な文字があります。");
    return null;
  } catch (e) {
    if (e && e.line) return e;
    throw e;
  }
}

/* ---------- 1問の点検 ---------- */

const isText = (v) => typeof v === "string" && v.trim() !== "";

// errors：出題できない間違い ／ warnings：出題はできるが確認してほしい点
export function validateQuestion(q) {
  const errors = [];
  const warnings = [];
  if (!q || typeof q !== "object" || Array.isArray(q)) {
    return { errors: ["問題は { } で囲んで書いてください。"], warnings };
  }
  if (!isText(q.id)) errors.push("id がありません。");
  if (!isText(q.question)) errors.push("question（問題文）がありません。");
  if (!isText(q.explanation)) errors.push("explanation（解説）がありません。");
  if (!Object.hasOwn(TYPE_NAMES, q.type)) {
    errors.push('type は "single"、"multiple"、"number" のどれかにしてください。');
    return { errors, warnings };
  }
  for (const key of Object.keys(q)) {
    if (!KEYS[q.type].includes(key)) warnings.push(`「${key}」は${TYPE_NAMES[q.type]}では使わない項目です。つづりを確認してください。`);
  }
  if (q.program !== undefined && !(Array.isArray(q.program) && q.program.length && q.program.every((l) => typeof l === "string"))) {
    errors.push('program は ["1行目", "2行目"] のように、1行ずつ " で囲んで並べてください。');
  }
  if (q.image !== undefined) {
    if (!isText(q.image)) errors.push("image には画像の場所を文字で書いてください。");
    else if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(q.image)) errors.push("image には外部のURLを使えません。images フォルダに入れた画像を指定してください。");
    if (!isText(q.imageAlt)) warnings.push("imageAlt（図の説明文）がありません。");
  }

  if (q.type === "number") {
    if (typeof q.answer !== "number") errors.push('answer（正解）は、" で囲まずに数値で書いてください。');
    if (q.unitText !== undefined && typeof q.unitText !== "string") errors.push("unitText（単位）は文字で書いてください。");
    if (q.mistakes !== undefined) {
      if (!Array.isArray(q.mistakes)) errors.push("mistakes は [ ] で囲んで書いてください。");
      else q.mistakes.forEach((m, i) => {
        if (!m || typeof m.value !== "number" || !isText(m.reason)) errors.push(`mistakes の${i + 1}つ目には、value（数値）と reason（理由）が必要です。`);
        else if (sameNumber(m.value, q.answer)) errors.push(`mistakes の${i + 1}つ目が、正解と同じ値です。`);
      });
    }
    return { errors, warnings };
  }

  if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > MARKS.length) {
    errors.push(`choices（選択肢）は2個から${MARKS.length}個までにしてください。`);
    return { errors, warnings };
  }
  let correct = 0;
  q.choices.forEach((c, i) => {
    const name = `選択肢${MARKS[i]}`;
    if (!c || typeof c !== "object" || !isText(c.text)) {
      errors.push(`${name}に text がありません。`);
      return;
    }
    if (c.correct !== undefined && typeof c.correct !== "boolean") errors.push(`${name}の correct は、" で囲まずに true と書いてください。`);
    if (c.reason !== undefined && typeof c.reason !== "string") errors.push(`${name}の reason は文字で書いてください。`);
    if (c.correct === true) correct++;
    else if (!isText(c.reason)) warnings.push(`${name}に reason（誤答の理由）がありません。`);
    for (const key of Object.keys(c)) {
      if (!["text", "correct", "reason"].includes(key)) warnings.push(`${name}の「${key}」は使わない項目です。つづりを確認してください。`);
    }
  });
  if (q.type === "single" && correct !== 1) errors.push(`選択式では "correct": true を1つだけ付けてください（今は${correct}個）。`);
  if (q.type === "multiple" && correct < 2) errors.push(`複数選択式では "correct": true を2つ以上付けてください（今は${correct}個）。`);
  return { errors, warnings };
}

/* ---------- 読み込み ---------- */

async function fetchJson(path) {
  let res;
  try {
    res = await fetch(path, { cache: "no-cache" });
  } catch {
    throw new Error("ファイルを読み込めませんでした。通信の状態を確認してください。");
  }
  if (!res.ok) throw new Error(res.status === 404 ? "ファイルが見つかりません。ファイル名を確認してください。" : `ファイルを読み込めませんでした（${res.status}）。`);
  const text = (await res.text()).replace(/^\uFEFF/, "");
  try {
    return JSON.parse(text);
  } catch {
    const e = findJsonError(text);
    throw new Error(e ? `${e.line}行目付近：${e.message}` : "JSONの書き方に間違いがあります。");
  }
}

// 間違いのあるファイルや問題だけを除き、残りは使えるようにする
export async function loadAll(base = "data/") {
  const issues = []; // { level, file, where, message }
  const units = await fetchJson(base + "units.json");
  if (!Array.isArray(units) || !units.every((u) => u && isText(u.id) && isText(u.name) && isText(u.file))) {
    throw new Error("units.json の各単元には id・name・file が必要です。");
  }
  const files = await Promise.all(units.map(async (unit) => {
    try {
      const list = await fetchJson(base + unit.file);
      if (!Array.isArray(list)) throw new Error("ファイル全体を [ ] で囲んでください。");
      return list;
    } catch (e) {
      issues.push({ level: "error", file: unit.file, where: "ファイル全体", message: e.message });
      return [];
    }
  }));
  const seen = new Map();
  const result = units.map((unit, u) => {
    const questions = [];
    files[u].forEach((q, i) => {
      const { errors, warnings } = validateQuestion(q);
      const id = q && isText(q.id) ? q.id : null;
      if (id && seen.has(id)) errors.push(`id「${id}」が ${seen.get(id)} の問題と重複しています。`);
      else if (id) seen.set(id, unit.file);
      const where = `${i + 1}問目${id ? `（${id}）` : ""}`;
      errors.forEach((message) => issues.push({ level: "error", file: unit.file, where, message }));
      warnings.forEach((message) => issues.push({ level: "warning", file: unit.file, where, message }));
      if (!errors.length) questions.push({ ...q, unitId: unit.id });
    });
    return { ...unit, questions };
  });
  return { units: result, issues };
}

/* ---------- 採点 ---------- */

function sameNumber(a, b) {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

// 全角数字・桁区切りのカンマも受け付ける。数として読めなければ null
export function parseNumber(input) {
  const s = String(input).normalize("NFKC").replace(/[\s]/g, "").replace(/[−ー‐‑–—]/g, "-");
  if (!/^[+-]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/.test(s) || !/\d/.test(s)) return null;
  return Number(s.replace(/,/g, ""));
}

// answer：選択式は選んだ番号の配列、数値入力式は数値。未解答は null
export function grade(q, answer) {
  if (answer === null || answer === undefined) return { ok: false, reason: null };
  if (q.type === "number") {
    if (sameNumber(answer, q.answer)) return { ok: true, reason: null };
    const m = (q.mistakes || []).find((x) => sameNumber(x.value, answer));
    return { ok: false, reason: m ? m.reason : null };
  }
  const ok = q.choices.every((c, i) => (c.correct === true) === answer.includes(i));
  return { ok, reason: null };
}

/* ---------- 出題の組み立て ---------- */

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 単元が偏らないように、各単元から順番に1問ずつ取り出す
export function pickMock(units, count) {
  const pools = shuffle(units.map((u) => shuffle(u.questions)).filter((p) => p.length));
  const picked = [];
  while (picked.length < count && pools.some((p) => p.length)) {
    for (const p of pools) if (p.length && picked.length < count) picked.push(p.pop());
  }
  return shuffle(picked);
}
