import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@overtchat/shared/i18n";
import {
  DEFAULT_PROJECT_APPEARANCE,
  type ProjectAppearance,
  ProjectAppearancePicker,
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

// The dialogs' wiring: the choices start from the saved ones, or from none.
function Harness({ initial }: { initial: ProjectAppearance }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <output data-icon={value.icon ?? ""} data-color={value.color ?? ""} />
      <ProjectAppearancePicker value={value} onChange={setValue} />
    </>
  );
}

let root: Root;
let container: HTMLElement;

async function render(initial: ProjectAppearance = DEFAULT_PROJECT_APPEARANCE) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness initial={initial} />
      </I18nextProvider>,
    ),
  );
}

/** The choices held, whichever tab is showing; "" where none was made. */
function icon() {
  return container.querySelector("output")!.getAttribute("data-icon");
}

function color() {
  return container.querySelector("output")!.getAttribute("data-color");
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

it("shows a gray folder until an icon or a color is picked", async () => {
  await render();
  expect(checked(groups().icons)).toBe("Folder");
  expect(checked(groups().colors)).toBe("Gray");
  expect(icon()).toBe("");
  expect(color()).toBe("");

  // Each choice is held on its own; the other stays at its default.
  await click(byLabel("Blue", groups().colors));
  expect(checked(groups().colors)).toBe("Blue");
  expect(color()).toBe("blue");
  expect(icon()).toBe("");

  await click(byLabel("Music", groups().icons));
  expect(checked(groups().icons)).toBe("Music");
  expect(icon()).toBe("music");
  expect(color()).toBe("blue");
});

it("searches icons by their terms and says when none is found", async () => {
  await render();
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
  await render();
  expect(activeTab()).toBe("Symbols");
  await click(tab("Emoji"));
  expect(activeTab()).toBe("Emoji");

  await click(byLabel("🐶", groups().icons));
  expect(icon()).toBe("🐶");
  expect(checked(groups().icons)).toBe("🐶");

  // The last emoji of pasted text is the one taken.
  const field = 'input[aria-label="Your own emoji"]';
  await type(field, "beach 🏖️ party 🎉");
  expect(icon()).toBe("🎉");
  expect((container.querySelector(field) as HTMLInputElement).value).toBe("🎉");
  expect(checked(groups().icons)).toBeUndefined();

  // Text without an emoji changes nothing.
  await type(field, "abc");
  expect(icon()).toBe("🎉");
});

it("opens on the emoji tab for a project that wears one", async () => {
  await render({ icon: "🏖️", color: "amber" });
  expect(activeTab()).toBe("Emoji");
  expect(checked(groups().icons)).toBe("🏖️");
  expect(checked(groups().colors)).toBe("Amber");
});
