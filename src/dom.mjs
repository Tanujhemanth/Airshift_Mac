export const $ = (id) => document.getElementById(id);

export function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}
export function status(id, value) {
  $(id).textContent = value;
  $(id).hidden = !value;
}
