/** The part of a `BrowserWindow` that showing it depends on. */
export interface HiddenWindow {
  once(event: "ready-to-show", listener: () => void): unknown;
  webContents: { once(event: "did-finish-load", listener: () => void): unknown };
  isDestroyed(): boolean;
  show(): void;
}

/**
 * Shows a window that was created hidden, once, when it has a first frame.
 * On Linux that frame can wait on a compositor that is itself waiting for the
 * window to appear, so a loaded page shows it too.
 */
export function showWhenReady(win: HiddenWindow, platform: NodeJS.Platform = process.platform): void {
  let shown = false;
  const show = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
  };
  win.once("ready-to-show", show);
  if (platform === "linux") win.webContents.once("did-finish-load", show);
}
