import { Notice, Plugin } from "obsidian";
import {
  FINGERTIP_DEFAULTS,
  FingertipController,
  fingertipData,
  type FingertipConfig,
} from "./fingertip";
import { createFingertipOfficialAPI, type FingertipOfficialAPI } from "./official-api";
import { TranslationSettingTab } from "./settings";
import { mountWeavePopoverActions } from "./weave-actions";

export default class FingertipTranslationPlugin extends Plugin {
  settings: FingertipConfig = { ...FINGERTIP_DEFAULTS };
  fingertip!: FingertipController;
  private stopped = false;
  private officialAPI: FingertipOfficialAPI | null = null;

  /**
   * Third-party integration surface (Weave study UI, etc.).
   * Uninstalled / unloaded plugin -> callers simply get no API.
   */
  getOfficialAPI(): FingertipOfficialAPI {
    if (!this.officialAPI) {
      this.officialAPI = createFingertipOfficialAPI({
        pluginVersion: this.manifest.version,
        getSettings: () => this.settings,
        playTTS: (term, accent) => {
          const targetWin = typeof activeWindow !== "undefined" ? activeWindow : window;
          this.fingertip.playTTS(term, accent, targetWin);
        },
      });
    }
    return this.officialAPI;
  }

  async onload(): Promise<void> {
    this.stopped = false;
    await this.loadSettings();

    this.fingertip = new FingertipController({
      isStopped: () => this.stopped,
      getFingertipConfig: () => this.settings,
      renderPopoverWeaveActions: (container, doc, payload) =>
        mountWeavePopoverActions(this.app, container, doc, payload),
    });

    this.addSettingTab(new TranslationSettingTab(this.app, this));

    this.addCommand({
      id: "toggle-translation",
      name: "切换划词查译开关",
      callback: () => {
        const next = !this.settings.enabled;
        void this.saveSettings({ enabled: next })
          .then(() => {
            new Notice(next ? "已开启划词查译" : "已关闭划词查译");
          })
          .catch((error: unknown) => {
            new Notice(error instanceof Error ? error.message : String(error));
          });
      },
    });

    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      const mainDoc = this.app.workspace.containerEl?.ownerDocument;
      if (mainDoc) {
        this.watchDocument(mainDoc);
      }
      this.app.workspace.iterateAllLeaves?.((leaf) => {
        const doc = leaf.view?.containerEl?.ownerDocument;
        if (doc) {
          this.watchDocument(doc);
        }
      });
      this.syncActiveDocument();
    });

    this.registerInterval(window.setInterval(() => this.syncActiveDocument(), 500));
    this.registerEvent(
      this.app.workspace.on("window-open", (_workspaceWindow, win) => {
        this.watchDocument(win.document);
      }),
    );
    this.registerEvent(
      this.app.workspace.on("window-close", (_workspaceWindow, win) => {
        this.unwatchDocument(win.document);
      }),
    );
  }

  onunload(): void {
    this.stopped = true;
    this.fingertip?.dispose();
    this.officialAPI = null;
  }

  async loadSettings(): Promise<void> {
    this.settings = fingertipData(await this.loadData());
  }

  async saveSettings(patch?: Partial<FingertipConfig>): Promise<void> {
    this.settings = patch
      ? fingertipData({ ...this.settings, ...patch })
      : fingertipData(this.settings);
    await this.saveData(this.settings);
    this.fingertip?.syncEnabled();
  }

  private syncActiveDocument(): void {
    if (this.stopped) return;
    if (typeof activeDocument !== "undefined" && activeDocument) {
      this.watchDocument(activeDocument);
    }
  }

  watchDocument(doc: Document): void {
    this.fingertip?.watchDocument(doc);
  }

  unwatchDocument(doc: Document): void {
    this.fingertip?.unwatchDocument(doc);
  }
}
