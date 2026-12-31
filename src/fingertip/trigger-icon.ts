import { element, svgElement } from "../shared";

export interface TriggerIconViewport {
  w: number;
  h: number;
}

export interface TriggerIconAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TriggerIconPositionOptions {
  iconSize?: number;
  offsetX?: number;
  margin?: number;
  pointer?: { x: number; y: number };
}

const DEFAULT_ICON_SIZE = 28;
const DEFAULT_OFFSET_X = 10;
const DEFAULT_MARGIN = 10;

const LANGUAGES_ICON_PATHS = [
  "m5 8 6 6",
  "m4 14 6-6 2-3",
  "M2 5h12",
  "M7 2h1",
  "m22 22-5-10-5 10",
  "M14 18h6",
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes a viewport-clamped position for the floating trigger icon behind the mouse cursor.
 */
export function calculateTriggerIconPosition(
  viewport: TriggerIconViewport,
  anchorRect: TriggerIconAnchorRect,
  options?: TriggerIconPositionOptions,
): { x: number; y: number } {
  const iconSize = options?.iconSize ?? DEFAULT_ICON_SIZE;
  const offsetX = options?.offsetX ?? DEFAULT_OFFSET_X;
  const margin = options?.margin ?? DEFAULT_MARGIN;
  const pointer = options?.pointer;

  const maxX = Math.max(margin, viewport.w - iconSize - margin);
  const maxY = Math.max(margin, viewport.h - iconSize - margin);
  const hasPointer = Boolean(pointer && (pointer.x > 0 || pointer.y > 0));
  const hasRect = anchorRect.width > 0 || anchorRect.height > 0;

  let x: number;
  let y: number;

  if (hasPointer && pointer) {
    x = pointer.x + offsetX;
    y = pointer.y - iconSize / 2;
    if (x > maxX) {
      x = pointer.x - iconSize - offsetX;
    }
  } else if (hasRect) {
    x = anchorRect.right + offsetX;
    y = anchorRect.top + anchorRect.height / 2 - iconSize / 2;
    if (x > maxX) {
      x = anchorRect.left - iconSize - offsetX;
    }
  } else {
    x = anchorRect.left + offsetX;
    y = anchorRect.top - iconSize / 2;
  }

  return {
    x: clamp(x, margin, maxX),
    y: clamp(y, margin, maxY),
  };
}

/**
 * Manages the floating translate trigger button shown near highlighted text
 * when triggerMode is set to "icon".
 */
export class FingertipTriggerIcon {
  private btn: HTMLButtonElement | null = null;
  private cleanups: Array<() => void> = [];

  isOpen(): boolean {
    return this.btn !== null;
  }

  getElement(): HTMLButtonElement | null {
    return this.btn;
  }

  show(
    doc: Document,
    rect: TriggerIconAnchorRect,
    onTrigger: () => void,
    pointer?: { x: number; y: number },
  ): void {
    this.hide();

    const win = doc.defaultView ?? window;
    const btn = element(doc, "button", "fingertip-trigger-icon");
    btn.type = "button";
    btn.dataset.baIgnore = "";
    btn.title = "翻译选中内容";
    btn.setAttribute("aria-label", "翻译选中内容");

    const svg = svgElement(doc, "svg", {
      viewBox: "0 0 24 24",
      width: "16",
      height: "16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    for (const d of LANGUAGES_ICON_PATHS) {
      svg.appendChild(svgElement(doc, "path", { d }));
    }
    btn.appendChild(svg);

    const pos = calculateTriggerIconPosition(
      { w: win.innerWidth, h: win.innerHeight },
      rect,
      { pointer },
    );
    btn.style.left = `${pos.x}px`;
    btn.style.top = `${pos.y}px`;

    // Prevent clearing the active text selection before click fires.
    const onMouseDown = (evt: MouseEvent) => {
      if (evt.button !== 0) return;
      evt.preventDefault();
      evt.stopPropagation();
    };
    const onClick = (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      this.hide();
      onTrigger();
    };
    const onDismiss = () => {
      this.hide();
    };
    const onSelectionChange = () => {
      const current = win.getSelection?.()?.toString().trim();
      if (!current) {
        this.hide();
      }
    };

    btn.addEventListener("mousedown", onMouseDown);
    btn.addEventListener("click", onClick);
    doc.addEventListener("scroll", onDismiss, { capture: true, passive: true });
    win.addEventListener("resize", onDismiss);
    doc.addEventListener("selectionchange", onSelectionChange);

    this.cleanups.push(() => {
      btn.removeEventListener("mousedown", onMouseDown);
      btn.removeEventListener("click", onClick);
      doc.removeEventListener("scroll", onDismiss, { capture: true });
      win.removeEventListener("resize", onDismiss);
      doc.removeEventListener("selectionchange", onSelectionChange);
    });

    doc.body.appendChild(btn);
    this.btn = btn;
  }

  hide(): void {
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
    if (this.btn) {
      this.btn.remove();
      this.btn = null;
    }
  }
}
