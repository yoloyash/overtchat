import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { createPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = createPageMetadata({
  title: "OvertChat vs Open WebUI and LibreChat",
  description:
    "How OvertChat, Open WebUI, and LibreChat compare for self-hosted AI chat: phone apps, voice, web search, code execution, coding agents, documents, sign-in, and licensing.",
  path: "/compare/",
  absoluteTitle: true,
});

const CHOICES = [
  {
    name: "OvertChat",
    points: [
      "You want real iPhone and Android apps, not a home screen shortcut.",
      "You want natural speech and live voice running on your own hardware, set up for you.",
      "You are setting it up for a household, and want one installer and one database file.",
    ],
  },
  {
    name: "Open WebUI",
    points: [
      "You want large knowledge bases with built-in embeddings and vector search.",
      "You need groups and detailed permissions, LDAP, or SCIM.",
      "You want its large community and library of extensions.",
    ],
  },
  {
    name: "LibreChat",
    points: [
      "You want to build and share custom assistants with a team.",
      "You need LDAP or SAML sign-in, or an admin panel for groups and roles.",
      "You are comfortable running several services side by side.",
    ],
  },
] as const;

const ROWS = [
  {
    label: "Phone apps",
    overtchat: "Native apps on the App Store and Google Play",
    openWebui: "Web app you add to the home screen",
    librechat: "None listed; use the browser",
  },
  {
    label: "Desktop apps",
    overtchat: "macOS, Windows, and Linux, connected to your server",
    openWebui: "macOS, Windows, and Linux, running a local copy",
    librechat: "None listed; use the browser",
  },
  {
    label: "Speech to text without an API key",
    overtchat: "Parakeet on your server, installed by setup",
    openWebui: "Whisper on your server, in the standard image",
    librechat: "The browser’s own, or a speech service you run",
  },
  {
    label: "Spoken replies without an API key",
    overtchat: "Kokoro on your server, installed by setup",
    openWebui: "The browser’s own voice, or a speech service you run",
    librechat: "The browser’s own voice, or a speech service you run",
  },
  {
    label: "Web search without an API key",
    overtchat: "SearXNG, installed by setup",
    openWebui: "DuckDuckGo, once an administrator turns it on",
    librechat: "Keenable, or a SearXNG you run",
  },
  {
    label: "Running code",
    overtchat: "Optional Python sandbox on your server, installed by setup",
    openWebui: "Python in the browser, or a machine you connect",
    librechat: "A separate sandbox service you deploy",
  },
  {
    label: "Coding agents on your machines",
    overtchat: "Codex, Claude Code, OpenCode, Pi, Oh My Pi, and Hermes, local or over SSH",
    openWebui: "Codex, Claude Code, and others through Open Terminal",
    librechat: "Experimental: its agents can work in a folder on your computer",
  },
  {
    label: "Documents",
    overtchat: "Files in chats and projects; no vector search",
    openWebui: "Knowledge bases with built-in embeddings and vector search",
    librechat: "File chat, with vector search in the default Compose file",
  },
  {
    label: "Sign-in",
    overtchat: "Passwords, two-factor, and one OpenID Connect provider",
    openWebui: "Passwords, OpenID Connect, LDAP, and SCIM",
    librechat: "Passwords, two-factor, OpenID Connect, SAML, and LDAP",
  },
  {
    label: "Where data lives",
    overtchat: "One SQLite database beside your uploads",
    openWebui: "SQLite and local files by default",
    librechat: "MongoDB, with Meilisearch and Postgres beside it",
  },
  {
    label: "License",
    overtchat: "MIT",
    openWebui: "Open WebUI License; more than 50 users must keep its branding",
    librechat: "MIT",
  },
] as const;

const SOURCES = [
  { label: "Open WebUI voice", href: "https://docs.openwebui.com/features/voice/" },
  { label: "web search", href: "https://docs.openwebui.com/features/web-search/" },
  { label: "code execution", href: "https://docs.openwebui.com/features/chat/code-execution" },
  { label: "agents", href: "https://docs.openwebui.com/features/open-terminal/agents" },
  { label: "installing as an app", href: "https://docs.openwebui.com/getting-started/open-webui-as-app" },
  { label: "license", href: "https://docs.openwebui.com/license" },
  { label: "LibreChat overview", href: "https://github.com/danny-avila/LibreChat" },
  { label: "speech", href: "https://www.librechat.ai/docs/configuration/stt_tts" },
  { label: "web search", href: "https://www.librechat.ai/docs/features/web_search" },
  { label: "code interpreter", href: "https://www.librechat.ai/docs/features/code_interpreter" },
  { label: "sign-in", href: "https://www.librechat.ai/docs/configuration/authentication" },
] as const;

export default function ComparePage() {
  return (
    <main className="site-main" id="main-content" tabIndex={-1}>
      <section className="page-hero site-container">
        <div>
          <p className="eyebrow">Compare</p>
          <h1 className="page-title">OvertChat, Open WebUI, or LibreChat?</h1>
        </div>
        <div>
          <p className="page-lede">
            All three run on your own server and work with local and hosted
            models. Here is where they differ, including where another one is
            the better choice.
          </p>
        </div>
      </section>

      <section className="site-container compare-choices" aria-label="Which to choose">
        {CHOICES.map((choice) => (
          <div key={choice.name}>
            <h2>Choose {choice.name} if</h2>
            <ul>
              {choice.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="site-container compare-details" aria-labelledby="compare-details-title">
        <h2 id="compare-details-title">Side by side</h2>
        {/* Phones stack each row; explicit roles keep it a table for screen readers. */}
        <table className="compare-table" role="table" aria-labelledby="compare-details-title">
          <thead role="rowgroup">
            <tr role="row">
              <td role="cell" />
              <th role="columnheader" scope="col">OvertChat</th>
              <th role="columnheader" scope="col">Open WebUI</th>
              <th role="columnheader" scope="col">LibreChat</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {ROWS.map((row) => (
              <tr role="row" key={row.label}>
                <th role="rowheader" scope="row">{row.label}</th>
                <td role="cell" data-product="OvertChat">{row.overtchat}</td>
                <td role="cell" data-product="Open WebUI">{row.openWebui}</td>
                <td role="cell" data-product="LibreChat">{row.librechat}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="compare-note">
          Checked on 27 December 2026 against each project’s own documentation:{" "}
          {SOURCES.map((source, index) => (
            <span key={source.href}>
              <a href={source.href}>{source.label}</a>
              {index < SOURCES.length - 1 ? ", " : ". "}
            </span>
          ))}
          All three move quickly. If something here is out of date,{" "}
          <a href="https://github.com/yoloyash/overtchat/issues">tell us</a>.
        </p>
        <div className="button-row">
          <Link className="button button-primary" href="/setup/">
            Set up OvertChat <ArrowRight aria-hidden="true" />
          </Link>
          <Link className="button" href="/downloads/">
            Get the apps
          </Link>
        </div>
      </section>
    </main>
  );
}
