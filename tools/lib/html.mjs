// Small helpers for editing the site's own hand-written HTML files by element id.

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

// Finds the element carrying id="..." and returns where its start tag, content and end tag are.
export function locate(html, id) {
  const idAttr = new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`, "g");
  const match = idAttr.exec(html);
  if (!match) return null;
  if (idAttr.exec(html)) throw new Error(`More than one element has id="${id}".`);
  const tag = match[1].toLowerCase();
  const openStart = match.index;
  const openEnd = match.index + match[0].length;
  if (VOID.has(tag)) throw new Error(`id="${id}" is on a <${tag}>, which has no content.`);

  // Walk forward, counting nested tags of the same name, skipping comments and script/style bodies.
  const scan = new RegExp(`<!--[\\s\\S]*?-->|<(script|style)\\b[\\s\\S]*?<\\/\\1\\s*>|<(\\/?)(${tag})\\b[^>]*>`, "gi");
  scan.lastIndex = openEnd;
  let depth = 1;
  let m;
  while ((m = scan.exec(html))) {
    if (!m[3]) continue; // a comment or a script/style block
    if (m[0].endsWith("/>")) continue;
    depth += m[2] ? -1 : 1;
    if (depth === 0) return { tag, openStart, openEnd, closeStart: m.index, closeEnd: m.index + m[0].length };
  }
  throw new Error(`No closing </${tag}> for id="${id}".`);
}

export function setInner(html, id, inner) {
  const at = locate(html, id);
  if (!at) return html;
  return html.slice(0, at.openEnd) + inner + html.slice(at.closeStart);
}

export function getInner(html, id) {
  const at = locate(html, id);
  return at ? html.slice(at.openEnd, at.closeStart) : null;
}

// Rewrites the start tag of the element with this id: fn receives the tag text and returns the new one.
export function editStartTag(html, id, fn) {
  const at = locate(html, id);
  if (!at) return html;
  return html.slice(0, at.openStart) + fn(html.slice(at.openStart, at.openEnd)) + html.slice(at.openEnd);
}

export function setAttr(tag, name, value) {
  const re = new RegExp(`\\s${name}(="[^"]*")?(?=[\\s>/])`);
  const attr = value === null ? "" : value === true ? ` ${name}` : ` ${name}="${escapeAttr(value)}"`;
  if (re.test(tag)) return tag.replace(re, attr);
  return value === null ? tag : tag.replace(/\s*(\/?)>$/, `${attr}$1>`);
}

export const escapeAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escapeText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
