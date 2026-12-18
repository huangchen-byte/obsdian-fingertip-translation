interface ElementInfo {
  cls?: string;
  text?: string;
}

interface SvgInfo {
  cls?: string;
  attr?: Record<string, string>;
}

interface ObsidianWindow extends Window {
  createEl?: <K extends keyof HTMLElementTagNameMap>(tag: K, info?: ElementInfo) => HTMLElementTagNameMap[K];
  createSvg?: <K extends keyof SVGElementTagNameMap>(tag: K, info?: SvgInfo) => SVGElementTagNameMap[K];
}

export function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const win = doc.defaultView as ObsidianWindow | null;
  const info: ElementInfo = {};
  if (className) info.cls = className;
  if (text) info.text = text;
  if (win && typeof win.createEl === "function") {
    return win.createEl(tag, info);
  }
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function svgElement<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attr?: Record<string, string>,
  cls?: string,
): SVGElementTagNameMap[K] {
  const win = doc.defaultView as ObsidianWindow | null;
  const info: SvgInfo = {};
  if (cls) info.cls = cls;
  if (attr) info.attr = attr;
  if (win && typeof win.createSvg === "function") {
    return win.createSvg(tag, info);
  }
  const el = doc.createElementNS("http://www.w3.org/2000/svg", tag);
  if (cls) el.setAttribute("class", cls);
  if (attr) {
    for (const [key, value] of Object.entries(attr)) {
      el.setAttribute(key, value);
    }
  }
  return el;
}
