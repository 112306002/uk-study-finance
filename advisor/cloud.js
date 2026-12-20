// 僅在雲端版傳回加密的計畫。未儲存的內容留在分頁，儲存後才跨分頁。
export const cloud = document.documentElement.hasAttribute("data-cloud");
const key = (id) => "study-plan:" + id;
function version(id) {
  return JSON.parse(localStorage.getItem(key(id)))?.value.slice(-24);
}
function read(id) {
  let raw = sessionStorage.getItem(key(id));
  const tab = JSON.parse(raw);
  if (raw && (!(tab.until > Date.now()) || (tab.overlay && (!tab.base || tab.base !== version(id))))) {
    sessionStorage.removeItem(key(id));
    raw = null;
  }
  raw = raw || localStorage.getItem(key(id));
  if (!raw) return null;
  const record = JSON.parse(raw);
  if (record.until > Date.now()) return record.value;
  clear(id);
  return null;
}
function clear(id) {
  localStorage.removeItem(key(id));
  sessionStorage.removeItem(key(id));
}
export function packet(body) {
  if (!cloud || !body?.plan_id) return JSON.stringify(body || {});
  return JSON.stringify({ ...body, _state: read(body.plan_id) });
}
export function accept(body, json) {
  if (!cloud) return;
  const id = body?.plan_id || json.plan?.plan_id;
  if (!id) return;
  if (json.forgotten) {
    clear(id);
    return;
  }
  const record = json._state;
  if (!record || (body?.plan_id && !read(id))) return;
  if (record.overlay) record.base = version(id);
  const target = record.saved ? localStorage : sessionStorage;
  target.setItem(key(id), JSON.stringify(record));
  if (record.saved) sessionStorage.removeItem(key(id));
}
if (cloud) {
  for (const store of [sessionStorage, localStorage]) {
    for (const k of Object.keys(store)) if (k.startsWith("study-plan:")) read(k.slice(11));
  }
}

// 同一份計畫的上傳、修改與儲存依序處理，避免兩份回應互相覆蓋。
const queues = new Map();
export function serial(id, task) {
  if (!cloud || !id) return task();
  if (navigator.locks) return navigator.locks.request(key(id), task);
  const result = (queues.get(id) || Promise.resolve()).then(task, task);
  queues.set(id, result);
  const done = () => {
    if (queues.get(id) === result) queues.delete(id);
  };
  result.then(done, done);
  return result;
}
export function headers() {
  const base = { "Content-Type": "application/json" };
  if (!cloud) return base;
  const invite = new URLSearchParams(location.hash.slice(1)).get("class");
  if (invite && /^[a-f0-9]{32}$/.test(invite)) sessionStorage.setItem("study-class", invite);
  const link = sessionStorage.getItem("study-class");
  if (link) base["X-Study-Class"] = link;
  return base;
}
