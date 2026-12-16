import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** Whether the app is the one in front of the person. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) =>
      setActive(state === "active"),
    );
    return () => listener.remove();
  }, []);
  return active;
}
