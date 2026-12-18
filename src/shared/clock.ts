export interface Clock {
  set(callback: () => void, delay: number): () => void;
}

// Node/libuv callbacks can run inside FreeEnvironment when an Obsidian popout
// closes. Keep renderer scheduling on the main browser window instead.
export const defaultClock: Clock = {
  set(callback, delay) {
    const timer = window.setTimeout(callback, delay);
    return () => window.clearTimeout(timer);
  },
};
