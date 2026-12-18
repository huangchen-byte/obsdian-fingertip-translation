interface ElementInfo {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
}

function applyElementInfo(el: Element, options?: ElementInfo): void {
  if (!options) return;
  if (options.cls) {
    const cls = Array.isArray(options.cls) ? options.cls.join(" ") : options.cls;
    el.setAttribute("class", cls);
  }
  if (options.text !== undefined) el.textContent = options.text;
  if (options.attr) {
    for (const [key, value] of Object.entries(options.attr)) {
      if (value === null || value === false) continue;
      el.setAttribute(key, value === true ? "" : String(value));
    }
  }
}

if (typeof HTMLElement !== "undefined") {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.empty = function (this: HTMLElement) {
    this.replaceChildren();
  };
}

if (typeof document !== "undefined") {
  const g = globalThis as unknown as {
    createEl?: (tag: keyof HTMLElementTagNameMap, options?: ElementInfo) => HTMLElement;
    createSvg?: (tag: keyof SVGElementTagNameMap, options?: ElementInfo) => SVGElement;
  };
  g.createEl = (tag, options) => {
    const el = document.createElement(tag);
    applyElementInfo(el, options);
    return el;
  };
  g.createSvg = (tag, options) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    applyElementInfo(el, options);
    return el;
  };
}
