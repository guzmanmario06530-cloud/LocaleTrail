export const $ = id => document.getElementById(id);
export const tag = (type, cls = "", text) => {
  const element = document.createElement(type);
  if (cls) element.className = cls;
  if (text !== undefined) element.textContent = text;
  return element;
};
const drawings = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9a2.8 2.8 0 1 1 4.4 2.3c-1.3.8-1.7 1-1.7 2.2M12 16.8h.01"/>',
  file: '<path d="M14 2.5H6A1.5 1.5 0 0 0 4.5 4v16A1.5 1.5 0 0 0 6 21.5h12a1.5 1.5 0 0 0 1.5-1.5V8Z"/><path d="M14 2.5V8h5.5M9 12h6m-6 4h4"/>',
  folder: '<path d="M2.5 8.5v-3a1.5 1.5 0 0 1 1.5-1.5h5l2 2h7A1.5 1.5 0 0 1 19.5 7.5V9M2.5 9h18a1 1 0 0 1 1 1.2L20 18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  right: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  down: '<path d="M12 4v16M6 14l6 6 6-6"/>',
  back: '<path d="m15 6-6 6 6 6"/>', forward: '<path d="m9 6 6 6-6 6"/>',
  branch: '<circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M6 7.5v9M18 7.5c0 8-12 2-12 9"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
  filter: '<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  shield: '<path d="M12 2.5c3 2 5 3 8 3v6c0 5.5-5 8-8 10-3-2-8-4.5-8-10v-6c3 0 5-1 8-3Z"/><path d="m9 12 2 2 4-4"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M9 15h6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>', plus: '<path d="M5 12h14M12 5v14"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.5h.01"/>',
  review: '<path d="M4 10a8.5 8.5 0 1 1 .8 6M4 5v5h5M12 7v5l3 2"/>',
  gap: '<rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke-dasharray="3.2 3.2"/><path d="M9 12h6"/>',
  extra: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M4 14V6a2 2 0 0 1 2-2h8m-3 10h6m-3-3v6"/>',
  copy: '<rect x="8" y="8" width="12.5" height="12.5" rx="2.5"/><path d="M4 15V6a2 2 0 0 1 2-2h9"/>',
  ok: '<path d="m5 12 4.5 4.5L19 7"/>', done: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  undo: '<path d="M9 5 4 10l5 5m-5-5h10a6 6 0 0 1 0 12"/>',
  edit: '<path d="m15 5 4 4m-15 11 5-1 12-12a2.7 2.7 0 0 0-4-4L5 15Z"/>',
  braces: '<path d="M9 3H7v6q0 3-3 3 3 0 3 3v6h2m6-18h2v6q0 3 3 3-3 0-3 3v6h-2"/>'
};
export function icon(name) {
  const node = tag("span", "icon");
  // Only static SVG paths from the table above go through this HTML sink.
  node.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + drawings[name] + "</svg>";
  return node;
}
export function button(label, cls, action, symbol) {
  const b = tag("button", cls);
  if (symbol) b.append(icon(symbol));
  if (label) b.append(tag("span", "", label));
  b.addEventListener("click", action);
  return b;
}
export function tip(node, label) {
  node.title = label;
  node.setAttribute("aria-label", label);
  return node;
}
export function iconButton(name, label, action) {
  return tip(button(null, "button subtle square", action, name), label);
}
