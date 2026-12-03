import type { ReplyLifecycle } from "@overtchat/shared";

/**
 * What a browser tells the reply reader. A page keeps its connections while
 * it is hidden, so a reply goes on arriving in a background tab; what breaks
 * them is the network. When it returns the reader replaces its connection at
 * once, and when the page is looked at again it stops waiting to retry.
 */
export const replyLifecycle: ReplyLifecycle = {
  active: () => true,
  subscribe(listener) {
    const online = () => listener({ reconnect: true });
    const visible = () => {
      if (document.visibilityState === "visible") {
        listener({ reconnect: false });
      }
    };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  },
};
