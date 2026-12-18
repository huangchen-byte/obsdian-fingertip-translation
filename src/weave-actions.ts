import { Menu, Notice, type App } from "obsidian";
import type { FingertipPopoverWeavePayload } from "./fingertip";
import { element, svgElement } from "./shared";
import {
  DEFAULT_VOCAB_DECK_NAME,
  canSaveVocabularyToWeave,
  findExistingVocabularyTerm,
  listVocabularyDeckChoices,
  saveVocabularyCardToWeave,
} from "./weave-bridge";

const BOOK_ICON_PATH =
  "M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z";

async function saveCurrentTermToWeave(
  app: App,
  payload: FingertipPopoverWeavePayload,
  button: HTMLButtonElement,
  deckBadge: HTMLElement,
  deckName: string,
): Promise<void> {
  const term = String(payload.originalText || "").trim();
  if (!term) {
    return;
  }

  button.disabled = true;
  const labelEl = button.querySelector("span");
  const previousLabel = labelEl?.textContent || "加入复习";
  if (labelEl) {
    labelEl.textContent = "保存中…";
  }

  const glossFromMeanings = (payload.meanings || [])
    .map((m) => (m.pos ? `${m.pos} ${m.def}` : m.def).trim())
    .filter(Boolean)
    .join("；");
  const gloss = glossFromMeanings || String(payload.text || "").trim();
  const phonetic = payload.phonetics?.us || payload.phonetics?.uk || undefined;
  const targetDeck = String(deckName || DEFAULT_VOCAB_DECK_NAME).trim() || DEFAULT_VOCAB_DECK_NAME;

  try {
    const result = await saveVocabularyCardToWeave(app, {
      term,
      gloss,
      phonetic,
      deckName: targetDeck,
    });
    if (!result.success) {
      new Notice(result.error || "加入 Weave 失败");
      if (labelEl) {
        labelEl.textContent = previousLabel;
      }
      button.disabled = false;
      return;
    }

    deckBadge.hidden = false;
    deckBadge.textContent = `已在：${targetDeck}`;
    deckBadge.title = `该词已在牌组「${targetDeck}」中`;
    if (result.created === false && !result.updated) {
      new Notice(`「${term}」已在「${targetDeck}」中`);
    } else if (result.updated) {
      new Notice(`已更新「${term}」→ ${targetDeck}`);
    } else {
      new Notice(`已加入「${targetDeck}」：${term}`);
    }
    if (labelEl) {
      labelEl.textContent = "更换牌组";
    }
    button.title = "选择牌组（可更换）";
    button.disabled = false;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    new Notice(`加入 Weave 失败：${message}`);
    if (labelEl) {
      labelEl.textContent = previousLabel;
    }
    button.disabled = false;
  }
}

async function promptDeckAndSaveToWeave(
  app: App,
  payload: FingertipPopoverWeavePayload,
  button: HTMLButtonElement,
  deckBadge: HTMLElement,
  event: MouseEvent,
): Promise<void> {
  const term = String(payload.originalText || "").trim();
  if (!term) {
    return;
  }

  const [decks, existing] = await Promise.all([
    listVocabularyDeckChoices(app),
    findExistingVocabularyTerm(app, term),
  ]);
  const currentDeck = existing?.deckName?.trim() || DEFAULT_VOCAB_DECK_NAME;

  const menu = new Menu();
  for (const deck of decks) {
    const deckName = deck.name;
    menu.addItem((item) => {
      item
        .setTitle(deckName)
        .setChecked(deckName === currentDeck && Boolean(existing))
        .onClick(() => {
          void saveCurrentTermToWeave(app, payload, button, deckBadge, deckName);
        });
    });
  }
  menu.showAtMouseEvent(event);
}

/**
 * Renders the optional Weave vocabulary action bar inside a translation popover when Weave is active.
 */
export function mountWeavePopoverActions(
  app: App,
  container: HTMLElement,
  doc: Document,
  payload: FingertipPopoverWeavePayload,
): void {
  const term = String(payload.originalText || "").trim();
  if (!term || !canSaveVocabularyToWeave(app)) {
    return;
  }

  const actionsDiv = element(doc, "div", "popover-actions");
  const deckBadge = element(doc, "div", "popover-weave-deck");
  deckBadge.hidden = true;
  actionsDiv.appendChild(deckBadge);

  const saveBtn = element(doc, "button", "fingertip-weave-save-btn clickable-icon");
  saveBtn.type = "button";
  saveBtn.setAttribute("aria-label", "加入 Weave 复习");
  saveBtn.title = "选择牌组后加入复习";

  const icon = svgElement(doc, "svg", {
    viewBox: "0 0 24 24",
    width: "16",
    height: "16",
    fill: "currentColor",
  });
  icon.appendChild(svgElement(doc, "path", { d: BOOK_ICON_PATH }));
  const saveLabel = element(doc, "span", "", "加入复习");
  saveBtn.append(icon, saveLabel);

  void findExistingVocabularyTerm(app, term).then((existing) => {
    if (!container.isConnected || !container.contains(deckBadge)) {
      return;
    }
    if (existing?.deckName) {
      deckBadge.hidden = false;
      deckBadge.textContent = `已在：${existing.deckName}`;
      deckBadge.title = `该词已在牌组「${existing.deckName}」中`;
      saveLabel.textContent = "更换牌组";
      saveBtn.title = "选择牌组（可更换）";
    }
  });

  saveBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    void promptDeckAndSaveToWeave(app, payload, saveBtn, deckBadge, e);
  });

  actionsDiv.appendChild(saveBtn);
  container.appendChild(actionsDiv);
}
