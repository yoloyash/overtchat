import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import { autoProjectColor } from "@overtchat/shared";
import {
  type ProjectAppearance,
  ProjectAppearancePicker,
  useProjectAppearanceDraft,
} from "@/components/projects/ProjectAppearancePicker";

// The DOM must exist before React loads, or it never listens for input events.
const { window } = await vi.hoisted(async () => {
  const { parseHTML } = await import("linkedom");
  const { window } = parseHTML("<html><body></body></html>");
  // linkedom has no pointer events, which Base UI's radios create.
  Object.assign(window, { MouseEvent: window.Event, PointerEvent: window.Event });
  // React types into fields through input events only where a page has them.
  Object.assign(window.document, { oninput: null });
  // Read when modules load; the page has no address of its own.
  Object.assign(window, { location: new URL("http://localhost/") });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", window.document);
  vi.stubGlobal("navigator", window.navigator);
  vi.stubGlobal("Node", window.Node);
  vi.stubGlobal("Element", window.Element);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("Event", window.Event);
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) =>
    setTimeout(callback, 0),
  );
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  return { window };
});

// The create dialog's wiring: the look follows the name until picked by hand.
function Harness({
  name,
  initial,
}: {
  name: string;
  initial?: ProjectAppearance;
}) {
  const draft = useProjectAppearanceDraft(name, initial);
  return (
    <>
      <output data-icon={draft.value.icon} />
      <ProjectAppearancePicker
        name={name}
        value={draft.value}
        onChange={draft.pick}
        onAutomatic={draft.custom ? draft.reset : undefined}
      />
    </>
  );
}

let root: Root;
let container: HTMLElement;

async function render(name: string, initial?: ProjectAppearance) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness name={name} initial={initial} />
      </I18nextProvider>,
    ),
  );
}

/** The icon the draft holds, whichever tab is showing. */
function icon() {
  return container.querySelector("output")!.getAttribute("data-icon");
}

function activeTab() {
  return container
    .querySelector('[role="tab"][aria-selected="true"]')
    ?.textContent;
}

function tab(name: string) {
  const found = [...container.querySelectorAll('[role="tab"]')].find(
    (element) => element.textContent === name,
  );
  if (!found) throw new Error(`No tab ${name}`);
  return found as HTMLElement;
}

function groups() {
  const [colors, icons] = container.querySelectorAll('[role="radiogroup"]');
  return { colors, icons };
}

function checked(group: Element | undefined) {
  return group
    ?.querySelector('[role="radio"][aria-checked="true"]')
    ?.getAttribute("aria-label");
}

function byLabel(label: string, scope: Element = container) {
  const element = scope.querySelector(`[aria-label="${label}"]`);
  if (!element) throw new Error(`No element labelled ${label}`);
  return element as HTMLElement;
}

function automaticButton() {
  return [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Automatic",
  );
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.dispatchEvent(new window.Event("click", { bubbles: true }));
  });
}

async function search(query: string) {
  await type('input[type="search"]', query);
}

async function type(selector: string, text: string) {
  const input = container.querySelector(selector) as HTMLInputElement;
  // React tracks the value it set, so the change goes through the prototype.
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(input),
    "value",
  )!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  container = window.document.createElement("div") as unknown as HTMLElement;
  window.document.body.appendChild(container as unknown as Node);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it("follows the name until an icon or color is picked by hand", async () => {
  await render("");
  expect(checked(groups().icons)).toBe("Folder");
  expect(automaticButton()).toBeUndefined();

  await render("Dog walks");
  expect(checked(groups().icons)).toBe("Dog");
  const tripColor = autoProjectColor("Dog walks");
  expect(checked(groups().colors)).toBe(i18n.t(`projects.appearance.colors.${tripColor}`));
  expect(automaticButton()).toBeUndefined();

  await click(byLabel("Music", groups().icons));
  expect(checked(groups().icons)).toBe("Music");
  expect(automaticButton()).toBeDefined();

  // A picked look stays while the name goes on changing.
  await render("Homeserver");
  expect(checked(groups().icons)).toBe("Music");
  expect(checked(groups().colors)).toBe(i18n.t(`projects.appearance.colors.${tripColor}`));

  await click(byLabel("Blue", groups().colors));
  expect(checked(groups().colors)).toBe("Blue");
  expect(checked(groups().icons)).toBe("Music");
});

it("goes back to the look that fits the name with Automatic", async () => {
  await render("Homeserver");
  await click(byLabel("Music", groups().icons));
  await click(byLabel("Rose", groups().colors));
  await click(automaticButton()!);

  expect(checked(groups().icons)).toBe("Server");
  expect(checked(groups().colors)).toBe(
    i18n.t(`projects.appearance.colors.${autoProjectColor("Homeserver")}`),
  );
  expect(automaticButton()).toBeUndefined();
});

it("offers icons that fit the name", async () => {
  await render("Homeserver");
  const row = container.querySelector('[role="group"]')!;
  expect(row).not.toBeNull();
  expect(byLabel("Home", row).getAttribute("aria-pressed")).toBe("false");
  expect(byLabel("Server", row).getAttribute("aria-pressed")).toBe("true");

  await click(byLabel("Home", row));
  expect(checked(groups().icons)).toBe("Home");
  expect(automaticButton()).toBeDefined();

  // Without a name nothing fits, so there is no row.
  await render("");
  expect(container.querySelector('[role="group"]')).toBeNull();
});

it("searches icons by their terms and says when none is found", async () => {
  await render("");
  await search("flight");
  expect(
    [...groups().icons!.querySelectorAll('[role="radio"]')].map((radio) =>
      radio.getAttribute("aria-label"),
    ),
  ).toEqual(["Travel"]);

  await search("zzzz");
  expect(groups().icons).toBeUndefined();
  expect(container.textContent).toContain("No icon found");
});

it("takes an emoji from the grid or from what is typed", async () => {
  await render("Dog walks");
  expect(activeTab()).toBe("Symbols");
  await click(tab("Emoji"));
  expect(activeTab()).toBe("Emoji");

  await click(byLabel("🐶", groups().icons));
  expect(icon()).toBe("🐶");
  expect(checked(groups().icons)).toBe("🐶");
  expect(automaticButton()).toBeDefined();

  // The last emoji of pasted text is the one taken.
  const field = 'input[aria-label="Your own emoji"]';
  await type(field, "beach 🏖️ party 🎉");
  expect(icon()).toBe("🎉");
  expect((container.querySelector(field) as HTMLInputElement).value).toBe("🎉");
  expect(checked(groups().icons)).toBeUndefined();

  // Text without an emoji changes nothing.
  await type(field, "abc");
  expect(icon()).toBe("🎉");

  // Automatic goes back to the symbol that fits the name.
  await click(automaticButton()!);
  expect(icon()).toBe("dog");
  expect(activeTab()).toBe("Symbols");
  expect(checked(groups().icons)).toBe("Dog");
});

it("opens on the emoji tab for a project that wears one", async () => {
  await render("Holidays", { icon: "🏖️", color: "amber" });
  expect(activeTab()).toBe("Emoji");
  expect(checked(groups().icons)).toBe("🏖️");
  expect(checked(groups().colors)).toBe("Amber");
});
