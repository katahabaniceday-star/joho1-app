// 学習記録（この端末のブラウザの localStorage だけに保存する）

const KEY = "joho1-app:records";
const TIP_KEY = "joho1-app:tip-closed";
export const WEAK_MIN_SOLVED = 3; // 苦手を判定するのに必要な問題数
export const WEAK_RATE = 60; // 正答率がこの値（％）未満なら苦手

let available = true;
let records = {}; // { 問題のid: { ok: 最後に解いた結果, at: 日時 } }

try {
  localStorage.setItem(KEY + ":test", "1");
  localStorage.removeItem(KEY + ":test");
} catch {
  available = false;
}
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved && typeof saved === "object" && !Array.isArray(saved)) records = saved;
} catch { /* 記録が壊れているときは、新しく始める */ }

export const canSave = () => available;
export const getRecord = (id) => (Object.hasOwn(records, id) ? records[id] : null);

export function saveResult(id, ok) {
  records[id] = { ok, at: new Date().toISOString() };
  write();
}

export function clearRecords() {
  records = {};
  write();
}

function write() {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
  } catch {
    available = false;
  }
}

export function unitStats(unit) {
  const solved = unit.questions.filter((q) => getRecord(q.id));
  const right = solved.filter((q) => getRecord(q.id).ok).length;
  const rate = solved.length ? Math.round((right / solved.length) * 100) : null;
  return {
    total: unit.questions.length,
    solved: solved.length,
    right,
    rate,
    weak: solved.length >= WEAK_MIN_SOLVED && right / solved.length < WEAK_RATE / 100,
  };
}

export const wrongQuestions = (unit) => unit.questions.filter((q) => getRecord(q.id)?.ok === false);

export function tipClosed() {
  try { return localStorage.getItem(TIP_KEY) === "1"; } catch { return false; }
}
export function closeTip() {
  try { localStorage.setItem(TIP_KEY, "1"); } catch { /* 保存できなくても動作に影響なし */ }
}
