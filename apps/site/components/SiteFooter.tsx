import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-container footer-inner">
        <div>
          <div className="footer-wordmark">overtchat</div>
          <p>Your AI chat, running on your side of the internet.</p>
        </div>
        <nav className="footer-links" aria-label="Footer navigation">
          <Link href="/downloads/">Downloads</Link>
          <Link href="/setup/">Set up a server</Link>
          <Link href="/compare/">Compare</Link>
          <Link href="/releases/">Releases</Link>
          <Link href="/privacy/">Privacy</Link>
          <Link href="/terms/">Terms</Link>
          <a href="https://github.com/yoloyash/overtchat/blob/main/docs/deploy.md">
            Deploy docs
          </a>
          <a href="https://github.com/yoloyash/overtchat">Source</a>
        </nav>
      </div>
      <div className="site-container footer-meta">
        <span>MIT licensed.</span>
        <span>No usage analytics in the app.</span>
      </div>
    </footer>
  );
}
