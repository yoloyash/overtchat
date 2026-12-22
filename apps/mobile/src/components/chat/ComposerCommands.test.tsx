import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import { ChatMessageQueue } from "@overtchat/shared";

const mocks = vi.hoisted(() => ({
  toastError: vi.fn(),
  startDictation: vi.fn(),
}));

vi.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
vi.mock("./AttachmentChip", () => ({ AttachmentChip: () => null }));
vi.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: vi.fn(async () => {}),
  selectionAsync: vi.fn(async () => {}),
}));
vi.mock("expo-paste-input", () => ({
  TextInputWrapper: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock("react-native-svg", () => {
  const Svg = ({ children }: { children?: ReactNode }) => <svg>{children}</svg>;
  const Path = ({ d }: { d?: string }) => <path d={d} />;
  const Circle = () => <circle />;
  return { default: Svg, Svg, Path, Circle };
});
vi.mock("@/lib/theme", () => ({
  useTheme: () => ({
    colors: {
      background: "#000",
      foreground: "#fff",
      card: "#111",
      primary: "#fff",
      primaryForeground: "#000",
      secondary: "#222",
      secondaryForeground: "#fff",
      muted: "#181818",
      mutedForeground: "#888",
      accent: "#333",
      destructive: "#ef4444",
      border: "#333",
    },
    radii: { md: 8, lg: 12, xl: 16, xxl: 24, pill: 999 },
    fonts: {
      sansRegular: "System",
      sansMedium: "System",
      sansSemiBold: "System",
    },
    scheme: "dark",
  }),
}));
vi.mock("@/lib/toast", () => ({ toastError: mocks.toastError }));
vi.mock("@/lib/useDictation", () => ({
  useDictation: () => ({
    status: "idle",
    error: null,
    start: mocks.startDictation,
    stop: vi.fn(),
    clearError: vi.fn(),
  }),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  class AnimatedValue {
    setValue() {}
    stopAnimation() {}
    interpolate() {
      return "0deg";
    }
  }
  const noopLoop = { start: () => {}, stop: () => {} };
  return {
    View,
    ScrollView: View,
    Text: ({ children, numberOfLines }: { children?: ReactNode; numberOfLines?: number }) => (
      <span data-number-of-lines={numberOfLines}>{children}</span>
    ),
    ActivityIndicator: () => <span data-testid="spinner" />,
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: () => ({ remove: () => {} }),
    },
    Animated: {
      Value: AnimatedValue,
      View,
      timing: () => noopLoop,
      sequence: () => noopLoop,
      loop: () => noopLoop,
    },
    Easing: { linear: () => 0, sin: () => 0, inOut: () => () => 0 },
    TextInput: ({
      value,
      onChangeText,
      editable,
      placeholder,
    }: {
      value: string;
      onChangeText: (value: string) => void;
      editable?: boolean;
      placeholder?: string;
    }) => (
      <textarea
        placeholder={placeholder}
        disabled={editable === false}
        value={value}
        onInput={(event) => onChangeText(event.currentTarget.value)}
      />
    ),
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
      accessibilityState,
    }: {
      children: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityState?: { disabled?: boolean; busy?: boolean; selected?: boolean };
    }) => (
      <button
        aria-label={accessibilityLabel}
        aria-pressed={accessibilityState?.selected}
        aria-disabled={accessibilityState?.disabled}
        aria-busy={accessibilityState?.busy}
        onClick={onPress}
        disabled={disabled}
      >
        {children}
      </button>
    ),
  };
});

import { Composer, type ComposerCommandActions } from "./Composer";

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  for (const [key, value] of Object.entries({
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    Event: window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    vi.stubGlobal(key, value);
  }
  container = window.document.getElementById("root") as unknown as HTMLElement;
  const reactRoot = createRoot(container);
  root = {
    render: (node) => reactRoot.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>),
    unmount: () => reactRoot.unmount(),
  };
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

function commandActions(
  overrides: Partial<ComposerCommandActions> = {},
): ComposerCommandActions {
  return {
    onToggleSearch: vi.fn(),
    onToggleOpenUI: vi.fn(),
    onNewChat: vi.fn(),
    onSearchChats: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
}

function composerProps(actions: ComposerCommandActions = commandActions()) {
  const queue = new ChatMessageQueue();
  return {
    chatQueue: { queue, ...queue.getSnapshot() },
    configured: true,
    streaming: false,
    searchAvailable: true,
    searchRequested: false,
    modelLabel: "DeepSeek V4",
    attachments: [],
    attachmentMeta: {},
    uploading: false,
    uploadError: null,
    isAdmin: true,
    onClearSearch: vi.fn(),
    onOpenModelPicker: vi.fn(),
    onOpenAddSheet: vi.fn(),
    commandActions: actions,
    onRemoveAttachment: vi.fn(),
    onDismissUploadError: vi.fn(),
    onPasteImages: vi.fn(),
    onSubmit: vi.fn(() => true),
    onStop: vi.fn(),
  };
}

async function type(draft: string) {
  const textarea = container.querySelector("textarea")!;
  await act(async () => {
    textarea.value = draft;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const draft = () => container.querySelector("textarea")!.value;
const command = (name: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label$=", /${name}"]`);
const commandNames = () =>
  [...container.querySelectorAll('button[aria-label*=", /"]')].map((button) =>
    button.getAttribute("aria-label")!.split(", /")[1],
  );
const send = () =>
  act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!
      .click(),
  );

it("lists the commands for a slash and narrows them as the name is typed", async () => {
  await act(async () => root.render(<Composer {...composerProps()} />));
  expect(commandNames()).toEqual([]);

  await type("/");
  expect(commandNames()).toEqual([
    "search",
    "openui",
    "attach",
    "dictate",
    "compact",
    "model",
    "new",
    "chats",
    "settings",
  ]);
  expect(container.textContent).toContain("Actions");
  expect(container.textContent).toContain("Navigate");

  await type("/se");
  expect(commandNames()).toEqual(["search", "settings"]);

  await type("/etc/hosts");
  expect(commandNames()).toEqual([]);
});

it("offers MCP servers only when there are some", async () => {
  const onOpen = vi.fn();
  const props = composerProps(commandActions({ mcp: { onOpen } }));
  await act(async () => root.render(<Composer {...props} />));
  await type("/mcp");
  await act(async () => command("mcp")!.click());
  expect(onOpen).toHaveBeenCalledOnce();
  expect(draft()).toBe("");
});

it("runs a command from its row and clears the draft without sending", async () => {
  const actions = commandActions();
  const props = composerProps(actions);
  await act(async () => root.render(<Composer {...props} />));

  await type("/sea");
  await act(async () => command("search")!.click());
  expect(actions.onToggleSearch).toHaveBeenCalledOnce();
  expect(draft()).toBe("");

  await type("/");
  await act(async () => command("dictate")!.click());
  expect(mocks.startDictation).toHaveBeenCalledOnce();

  await type("/");
  await act(async () => command("compact")!.click());
  expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith("/compact", []);
});

it("shows which switches are on", async () => {
  const props = { ...composerProps(), searchRequested: true };
  await act(async () => root.render(<Composer {...props} />));
  await type("/");
  expect(command("search")!.getAttribute("aria-pressed")).toBe("true");
  expect(command("openui")!.getAttribute("aria-pressed")).toBe("false");
});

it("disables a command that cannot run and says why", async () => {
  const props = composerProps(
    commandActions({ compactUnavailableReason: "Start a conversation first" }),
  );
  await act(async () => root.render(<Composer {...props} />));
  await type("/compact");

  expect(command("compact")!.disabled).toBe(true);
  expect(command("compact")!.textContent).toContain("Start a conversation first");

  await act(async () => command("compact")!.click());
  await send();
  expect(props.onSubmit).not.toHaveBeenCalled();
  expect(draft()).toBe("/compact");
});

it("keeps dictation for after the reply, when its stop control is back", async () => {
  const props = { ...composerProps(), streaming: true };
  await act(async () => root.render(<Composer {...props} />));
  await type("/dictate");
  expect(command("dictate")!.disabled).toBe(true);
  expect(command("dictate")!.textContent).toContain("Wait for the response to finish");
});

it("runs a command sent by its full name and sends anything shorter as a message", async () => {
  const actions = commandActions();
  const props = composerProps(actions);
  await act(async () => root.render(<Composer {...props} />));

  await type("/new");
  await send();
  expect(actions.onNewChat).toHaveBeenCalledOnce();
  expect(props.onSubmit).not.toHaveBeenCalled();
  expect(draft()).toBe("");

  await type("/ne");
  await send();
  expect(actions.onNewChat).toHaveBeenCalledOnce();
  expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith("/ne", []);
});

it("has no commands during a voice conversation", async () => {
  const actions = commandActions();
  const props = { ...composerProps(actions), voiceActive: true };
  await act(async () => root.render(<Composer {...props} />));
  await type("/new");
  expect(commandNames()).toEqual([]);
  await send();
  expect(actions.onNewChat).not.toHaveBeenCalled();
  expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith("/new", []);
});

describe("editing a sent message", () => {
  const edit = { messageId: "sent-1", text: "Old question" };
  const banner = () => container.textContent?.includes("Editing message");

  it("puts the draft aside while a message is edited and gives it back", async () => {
    const props = composerProps();
    await act(async () => root.render(<Composer {...props} />));
    await type("Unsent draft");

    await act(async () => root.render(<Composer {...props} editing={edit} />));
    expect(draft()).toBe("Old question");
    expect(banner()).toBe(true);

    await act(async () => root.render(<Composer {...props} editing={null} />));
    expect(draft()).toBe("Unsent draft");
    expect(banner()).toBe(false);
  });

  it("sends the edited text and then gives the draft back", async () => {
    const props = composerProps();
    await act(async () => root.render(<Composer {...props} />));
    await type("Unsent draft");
    await act(async () => root.render(<Composer {...props} editing={edit} />));
    await type("New question");
    await send();
    expect(props.onSubmit).toHaveBeenCalledExactlyOnceWith("New question", []);

    // The screen ends the edit once it has sent it.
    await act(async () => root.render(<Composer {...props} editing={null} />));
    expect(draft()).toBe("Unsent draft");
  });

  it("loads another message without losing the draft underneath", async () => {
    const props = composerProps();
    await act(async () => root.render(<Composer {...props} />));
    await type("Unsent draft");
    await act(async () => root.render(<Composer {...props} editing={edit} />));
    await act(async () =>
      root.render(
        <Composer {...props} editing={{ messageId: "sent-2", text: "Other question" }} />,
      ),
    );
    expect(draft()).toBe("Other question");
    await act(async () => root.render(<Composer {...props} editing={null} />));
    expect(draft()).toBe("Unsent draft");
  });

  it("cancels from the bar above the message box", async () => {
    const onCancelEdit = vi.fn();
    await act(async () =>
      root.render(<Composer {...composerProps()} editing={edit} onCancelEdit={onCancelEdit} />),
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Cancel editing"]')!
        .click(),
    );
    expect(onCancelEdit).toHaveBeenCalledOnce();
  });
});
