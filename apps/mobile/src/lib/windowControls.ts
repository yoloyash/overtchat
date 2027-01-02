import { requireOptionalNativeModule } from "expo";
import { useEffect, useState } from "react";
import { Platform, useWindowDimensions } from "react-native";

/**
 * How far the system's window controls reach into the top-left corner of the
 * app's window: `left` to sit beside them, `top` to sit below them.
 */
export type WindowControlsInset = { left: number; top: number };

type NativeWindowControls = {
  getInset(): Promise<WindowControlsInset>;
  addListener(
    event: "onChange",
    listener: (inset: WindowControlsInset) => void,
  ): { remove(): void };
};

const NONE: WindowControlsInset = { left: 0, top: 0 };

// Only an iPad has these controls. A build from before the module reads zero.
const native =
  Platform.OS === "ios" && Platform.isPad
    ? requireOptionalNativeModule<NativeWindowControls>("OvertChatWindowControls")
    : null;

/**
 * The space to leave for an iPad's window controls. They cover the top-left
 * corner of an app in a resizable window, and the safe area does not include
 * them. A native header moves its own buttons aside; a header or sidebar drawn
 * here has to. Zero in full screen and on every other device.
 */
export function useWindowControlsInset(): WindowControlsInset {
  const { width, height } = useWindowDimensions();
  const [inset, setInset] = useState(NONE);
  useEffect(() => {
    if (!native) return;
    let stopped = false;
    const apply = (next: WindowControlsInset) => {
      if (stopped) return;
      setInset((prev) =>
        prev.left === next.left && prev.top === next.top ? prev : next,
      );
    };
    const changes = native.addListener("onChange", apply);
    native.getInset().then(apply).catch(() => undefined);
    return () => {
      stopped = true;
      changes.remove();
    };
    // The module says when the controls come and go. A window that is resized
    // or moved in or out of full screen is asked about again as well.
  }, [width, height]);
  return inset;
}
