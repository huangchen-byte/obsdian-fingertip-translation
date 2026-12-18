export let requestHandler: (options: unknown) => Promise<unknown> = async () => {
  throw new Error("测试未配置网络响应");
};

export function setRequestHandler(fn: (options: unknown) => Promise<unknown>): void {
  requestHandler = fn;
}

export function requestUrl(options: unknown): Promise<unknown> {
  return requestHandler(options);
}

export const noticeMessages: string[] = [];

export function resetNotices(): void {
  noticeMessages.length = 0;
}

export class Notice {
  constructor(
    public message: string,
    public timeout?: number,
  ) {
    noticeMessages.push(message);
  }
}

interface MockMenuItem {
  title: string;
  checked: boolean;
  clickCb?: () => void;
}

export const lastOpenedMenus: MockMenuItem[][] = [];

export function resetMenus(): void {
  lastOpenedMenus.length = 0;
}

export class Menu {
  private items: MockMenuItem[] = [];

  addItem(cb: (item: {
    setTitle: (t: string) => unknown;
    setChecked: (c: boolean) => unknown;
    onClick: (fn: () => void) => unknown;
  }) => void): this {
    const entry: MockMenuItem = { title: "", checked: false };
    const api = {
      setTitle(t: string) {
        entry.title = t;
        return api;
      },
      setChecked(c: boolean) {
        entry.checked = c;
        return api;
      },
      onClick(fn: () => void) {
        entry.clickCb = fn;
        return api;
      },
    };
    cb(api);
    this.items.push(entry);
    return this;
  }

  showAtMouseEvent(_evt: MouseEvent): this {
    lastOpenedMenus.push(this.items);
    if (typeof document !== "undefined") {
      const menuEl = document.createElement("div");
      menuEl.className = "menu";
      for (const item of this.items) {
        const btn = document.createElement("div");
        btn.className = "menu-item";
        btn.textContent = item.title;
        if (item.checked) {
          btn.dataset.checked = "true";
        }
        btn.addEventListener("click", () => item.clickCb?.());
        menuEl.appendChild(btn);
      }
      document.body.appendChild(menuEl);
    }
    return this;
  }
}

export class Plugin {
  app: any;
  manifest: any;
  constructor(app?: any, manifest?: any) {
    this.app = app;
    this.manifest = manifest;
  }
  register(_cb: () => void): void {}
  registerEvent(_ref: unknown): void {}
  registerInterval(id: number): number {
    return id;
  }
  addSettingTab(_tab: unknown): void {}
  addCommand(_cmd: unknown): void {}
  async loadData(): Promise<unknown> {
    return null;
  }
  async saveData(_data: unknown): Promise<void> {}
}

export class PluginSettingTab {
  containerEl: HTMLElement;
  constructor(
    public app: any,
    public plugin: any,
  ) {
    const doc = typeof document !== "undefined" ? document : ({ createElement: () => ({}) } as unknown as Document);
    this.containerEl = doc.createElement("div");
  }
  display(): void {}
  hide(): void {}
}

export class Setting {
  settingEl: HTMLElement;
  infoEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;
  constructor(containerEl: HTMLElement) {
    const doc = containerEl.ownerDocument || document;
    this.settingEl = doc.createElement("div");
    this.settingEl.className = "setting-item";
    this.infoEl = doc.createElement("div");
    this.infoEl.className = "setting-item-info";
    this.nameEl = doc.createElement("div");
    this.nameEl.className = "setting-item-name";
    this.descEl = doc.createElement("div");
    this.descEl.className = "setting-item-description";
    this.controlEl = doc.createElement("div");
    this.controlEl.className = "setting-item-control";
    this.infoEl.append(this.nameEl, this.descEl);
    this.settingEl.append(this.infoEl, this.controlEl);
    containerEl.append(this.settingEl);
  }
  setName(name: string): this {
    this.nameEl.textContent = name;
    return this;
  }
  setDesc(desc: string): this {
    this.descEl.textContent = desc;
    return this;
  }
  setHeading(): this {
    this.settingEl.classList.add("setting-item-heading");
    return this;
  }
  addButton(cb: (btn: any) => void): this {
    const doc = this.controlEl.ownerDocument || document;
    const el = doc.createElement("button");
    el.type = "button";
    const api = {
      buttonEl: el,
      setButtonText(text: string) {
        el.textContent = text;
        return api;
      },
      setDisabled(disabled: boolean) {
        el.disabled = disabled;
        return api;
      },
      onClick(handler: () => void) {
        el.addEventListener("click", handler);
        return api;
      },
    };
    this.controlEl.append(el);
    cb(api);
    return this;
  }
  addDropdown(cb: (dropdown: any) => void): this {
    const doc = this.controlEl.ownerDocument || document;
    const el = doc.createElement("select");
    el.className = "dropdown";
    const api = {
      selectEl: el,
      addOption(value: string, text: string) {
        const opt = doc.createElement("option");
        opt.value = value;
        opt.textContent = text;
        el.append(opt);
        return api;
      },
      setValue(v: string) {
        el.value = v;
        return api;
      },
      setDisabled(disabled: boolean) {
        el.disabled = disabled;
        return api;
      },
      onChange(handler: (v: string) => void) {
        el.addEventListener("change", () => handler(el.value));
        return api;
      },
    };
    this.controlEl.append(el);
    cb(api);
    return this;
  }
  addToggle(cb: (toggle: any) => void): this {
    const doc = this.controlEl.ownerDocument || document;
    const el = doc.createElement("input");
    el.type = "checkbox";
    const api = {
      toggleEl: el,
      setValue(v: boolean) {
        el.checked = v;
        return api;
      },
      setDisabled(disabled: boolean) {
        el.disabled = disabled;
        return api;
      },
      onChange(handler: (v: boolean) => void) {
        el.addEventListener("change", () => handler(el.checked));
        return api;
      },
    };
    this.controlEl.append(el);
    cb(api);
    return this;
  }
}
