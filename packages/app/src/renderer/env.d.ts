interface Window {
  api: {
    loadState: () => Promise<unknown>;
    saveState: (state: unknown) => Promise<void>;
  };
}
