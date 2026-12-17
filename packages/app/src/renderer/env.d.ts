interface Window {
  api: {
    loadState: () => Promise<unknown>;
    saveState: (state: unknown) => Promise<void>;
    openExternal: (url: string) => Promise<void>;
  };
}
