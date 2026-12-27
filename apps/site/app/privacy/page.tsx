import type { Metadata } from "next";
import Link from "next/link";
import { createPageMetadata } from "@/lib/metadata";

export const metadata: Metadata = createPageMetadata({
  title: "Privacy Policy",
  description:
    "How the OvertChat app, OvertChat Cloud, and the project website handle data, permissions, and diagnostics.",
  path: "/privacy/",
});

export default function PrivacyPage() {
  return (
    <main
      className="site-main legal-page"
      id="main-content"
      tabIndex={-1}
    >
      <article className="legal-document site-container">
        <header className="legal-header">
          <p className="eyebrow">Legal</p>
          <h1 className="page-title">Privacy Policy</h1>
          <p className="legal-updated">Last updated 27 December 2026</p>
          <p className="page-lede">
            OvertChat is open-source software that runs on a server you choose.
            The short version: we do not operate a hosted chat service, and the
            server you use is governed by whoever operates it—which may be you.
            If you use the optional OvertChat Cloud, we also hold a small
            account record, described below.
          </p>
        </header>

        <div className="legal-content">
          <section>
            <h2>What OvertChat is</h2>
            <p>
              The mobile app is a thin client. On first launch you enter a server
              URL—usually one you self-host, but it can be any compatible
              deployment. Your chats, messages, projects, and uploaded files live
              on that server, not on our infrastructure. We do not operate a
              hosted chat backend.
            </p>
          </section>

          <section>
            <h2>What the app sends to your server</h2>
            <p>
              Except for crash reporting and optional push notifications
              described below, the app communicates with the server URL you
              configured, over HTTPS or HTTP, in order to:
            </p>
            <ul>
              <li>
                sign you in and keep you signed in (a session cookie stored
                locally on your device),
              </li>
              <li>
                send your messages, attachments, voice dictation, and realtime
                voice audio to your server so it can use the speech and language
                model providers configured by its administrator,
              </li>
              <li>
                load chat history, projects, and settings you have created on
                that server.
              </li>
            </ul>
            <p>
              How that server stores, retains, or shares that data is governed by
              whoever administers it—that is a separate policy from this one. If
              you self-host, you are that administrator. Local providers can keep
              processing on infrastructure the administrator controls; hosted
              providers receive the requests routed to them under their own
              policies.
            </p>
            <p>
              When a server uses OpenRouter, its requests there also carry
              OvertChat&apos;s name and website address, the same on every
              server. OpenRouter uses them to publish how much OvertChat is used
              across all servers combined, such as total tokens and popular
              models. They do not identify your server or its users. An
              administrator can replace them by setting their own{" "}
              <code>HTTP-Referer</code> header on the model.
            </p>
          </section>

          <section>
            <h2>What is stored on your device</h2>
            <ul>
              <li>The server URL you entered (in device secure storage).</li>
              <li>Your auth session cookie (in device secure storage).</li>
              <li>
                Your appearance, chat font, and web-search toggle preferences.
              </li>
              <li>
                Notification preferences and, if enabled, a push registration
                identifier and token.
              </li>
              <li>
                How many chat replies and agent turns have finished and when,
                used only on the device to decide when to ask for a store
                rating.
              </li>
              <li>
                Cached image previews and temporary copies of files you select,
                which the operating system may retain in the app cache until
                cleanup or uninstall.
              </li>
            </ul>
            <p>
              You can sign out and change the server from inside the app.
              Uninstalling removes ordinary app data, but iOS may retain secure
              storage entries in Keychain. Removing the app does not delete
              your account or conversations from your server; contact its
              administrator to manage that data.
            </p>
          </section>

          <section>
            <h2>What we collect</h2>
            <p>
              We—the publisher of the app—do not operate a hosted OvertChat
              backend, and your chats never pass through our servers in readable
              form. The app does not include usage analytics or advertising
              SDKs. The project website uses cookie-free visit statistics,
              described under “Project website hosting”.
            </p>
            <p>
              We receive limited crash diagnostics through Sentry when crash
              reporting is configured in the distributed app, and hold an
              account record if you use OvertChat Cloud, as described next.
            </p>
          </section>

          <section>
            <h2>OvertChat Cloud</h2>
            <p>
              OvertChat Cloud is an optional service that gives your server a
              public address such as <code>name.overtchat.app</code>. It has two
              parts: an account site at account.overtchat.com, and a relay that
              forwards visitors to your server. Using it is subject to our{" "}
              <Link href="/terms/">Terms of Service</Link>.
            </p>
            <p>When you create an account, we store:</p>
            <ul>
              <li>
                the name, email address, and profile picture link from your
                Google account. We do not keep Google&apos;s access tokens.
              </li>
              <li>
                your sign-in sessions, with the IP address and browser they
                came from. A session ends when you sign out or after 30 days
                without use.
              </li>
              <li>
                your server&apos;s name, a hashed connection credential, and when
                it was linked, first connected, and last connected.
              </li>
            </ul>
            <p>
              The relay forwards encrypted connections to your server without
              decrypting them, so it cannot read pages, chats, passwords, or
              files. It sees your server&apos;s name, visitors&apos; IP addresses
              (which it passes on to your server), and when connections happen
              and how much data they carry. It does not log visitors&apos; IP
              addresses. The relay&apos;s code is public at{" "}
              <a href="https://github.com/yoloyash/overtchat-relay">
                github.com/yoloyash/overtchat-relay
              </a>
              , with instructions for checking this yourself.
            </p>
            <p>
              Your server&apos;s address is public. Its HTTPS certificate is
              issued by Let&apos;s Encrypt and, like every public certificate,
              recorded in public Certificate Transparency logs.
            </p>
            <p>
              The account site runs on{" "}
              <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>,
              which keeps short-lived request logs we use for troubleshooting.
              The relay runs on a server rented from{" "}
              <a href="https://www.hetzner.com/legal/privacy-policy/">Hetzner</a>.
              We do not sell or share account data with anyone else.
            </p>
            <p>
              You can delete your account at any time from account.overtchat.com.
              Deleting it removes your account and turns off your address. If
              your server ever connected, we keep its name and your Google
              account identifier for 7 days so no one else can take over the
              address straight away, then delete them.
            </p>
          </section>

          <section>
            <h2>Project website hosting</h2>
            <p>
              The project website at overtchat.com is delivered through{" "}
              <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>.
              When you visit, Cloudflare processes ordinary web request data
              such as your IP address, browser and device information, requested
              URL, and request time to deliver and protect the site.
            </p>
            <p>
              The site uses{" "}
              <a href="https://www.cloudflare.com/web-analytics/">
                Cloudflare Web Analytics
              </a>{" "}
              to count visits and measure page load times. It shows us totals
              such as which pages are viewed, which sites link to them, and
              visitors’ countries and browsers. Cloudflare states that it does
              not use cookies or local storage for this and does not fingerprint
              visitors. We do not add advertising trackers or analytics cookies.
              Cloudflare handles request data under its own{" "}
              <a href="https://www.cloudflare.com/privacypolicy/">
                privacy policy
              </a>
              . This website hosting is separate from your chats: visiting the
              project website does not send your conversations, account
              credentials, or configured OvertChat server URL to us.
            </p>
          </section>

          <section>
            <h2>Crash reporting (Sentry)</h2>
            <p>
              When the app encounters an unhandled error or crashes, it may send
              a diagnostic report to{" "}
              <a href="https://sentry.io/security/">Sentry</a>, a third-party
              error monitoring service, so we can fix bugs. A report may
              contain:
            </p>
            <ul>
              <li>the JavaScript error and stack trace,</li>
              <li>device model, OS version, and app version,</li>
              <li>
                a randomly generated install identifier (not tied to your name
                or email).
              </li>
              <li>
                recent network request metadata, which may include the
                configured server URL, HTTP method, and status code.
              </li>
            </ul>
            <p>
              Sentry is initialized with default PII collection disabled. The
              app does not intentionally attach chat or attachment contents,
              session cookies, API keys, or other credentials to crash reports.
              Because reports capture diagnostic context, we do not make an
              absolute guarantee that user-provided data can never appear in an
              error message.
            </p>
            <p>
              Sentry is governed by its own{" "}
              <a href="https://sentry.io/privacy/">privacy notice</a> and{" "}
              <a href="https://sentry.io/security/">security information</a>. If
              you would prefer no crash reports leave your device, you can build
              the app from source without the Sentry DSN configured.
            </p>
          </section>

          <section>
            <h2>Push notifications</h2>
            <p>
              Notifications are optional and off until you enable them. The app
              registers with Expo Push Service and sends its push token and a
              registration identifier to your configured server, which associates
              them with your account to deliver chat-response and agent-idle
              notifications. Expo handles push registration information to route
              notifications through Apple Push Notification service on iOS or
              Firebase Cloud Messaging on Android.
            </p>
            <p>
              Notification payloads include identifiers used to open the relevant
              chat or agent session. Message previews are off by default. If you
              enable previews, a response excerpt or agent-session name is also
              sent through the push services and may appear on your lock screen.
              You can disable previews or notifications in the app settings.
            </p>
            <p>
              Expo states that notification contents are held only as needed for
              delivery. See its{" "}
              <a href="https://docs.expo.dev/push-notifications/faq/">
                push notification privacy information
              </a>{" "}
              and <a href="https://expo.dev/privacy">privacy policy</a>.
            </p>
          </section>

          <section>
            <h2>Server version checks</h2>
            <p>
              When an administrator opens the account menu, an OvertChat server
              may request the public release manifest from overtchat.com to
              determine whether a newer server version is available. The result
              is cached for 12 hours. The request does not include an instance
              identifier, account information, server configuration, chat data,
              or the installed version.
            </p>
            <p>
              Cloudflare processes ordinary request data such as the server IP
              address and request time when delivering the manifest. Server
              operators can disable version checks by running{" "}
              <code>overtchat setup</code> and choosing No for “Automatically
              check for updates?”. Manually managed deployments can set{" "}
              <code>DISABLE_UPDATE_CHECK=true</code>.
            </p>
          </section>

          <section>
            <h2>Permissions and why we ask for them</h2>
            <ul>
              <li>
                <strong>Microphone</strong>—used only after you start dictation or
                a realtime voice conversation. Dictation is sent to your server
                for transcription when you stop recording and is deleted from
                the mobile app cache afterward. During browser realtime voice,
                audio streams to your server while the session is active; its
                transcript is saved there as a chat.
              </li>
              <li>
                <strong>Camera</strong>—used only when you choose “Take Photo” to
                attach an image to a message.
              </li>
              <li>
                <strong>Photos / Storage</strong>—used only when you pick an image
                or document to attach to a message.
              </li>
              <li>
                <strong>Foreground Service / Media Playback</strong>—used so
                audio playback (text-to-speech) does not cut off when you switch
                apps.
              </li>
            </ul>
            <p>
              None of these permissions transmit data simply by being granted.
              Data selected through them leaves the device only when you choose
              an app action that uses it—for example, selecting an attachment
              uploads it to your server, and stopping dictation sends the
              recording for transcription. Realtime microphone streaming stops
              when you mute or end the voice session. Crash diagnostics and
              optional push notifications are separate data flows, described
              above.
            </p>
          </section>

          <section>
            <h2>Children</h2>
            <p>
              OvertChat is not directed at children under 13. We do not knowingly
              collect personal information from children. Crash reporting
              handles limited technical diagnostics as described above.
            </p>
          </section>

          <section>
            <h2>Changes to this policy</h2>
            <p>
              If we change this policy, we will update the “Last updated” date at
              the top of this page. The change history is visible on{" "}
              <a href="https://github.com/yoloyash/overtchat/commits/main/apps/site/app/privacy/page.tsx">
                GitHub
              </a>.
            </p>
          </section>

          <section>
            <h2>Contact</h2>
            <p>
              Questions or concerns? Email{" "}
              <a href="mailto:support@overtchat.com">support@overtchat.com</a>{" "}
              or open an issue at{" "}
              <a href="https://github.com/yoloyash/overtchat/issues">
                github.com/yoloyash/overtchat/issues
              </a>.
            </p>
          </section>

          <p className="legal-closing">
            OvertChat is open source under the MIT license. Source code is at{" "}
            <a href="https://github.com/yoloyash/overtchat">
              github.com/yoloyash/overtchat
            </a>.
          </p>
        </div>
      </article>
    </main>
  );
}
