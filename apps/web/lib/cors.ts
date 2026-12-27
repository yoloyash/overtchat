const extraOrigins = new Set(
  (process.env.EXTRA_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

/** Where the desktop app serves its bundled UI (`APP_ORIGIN` in `apps/desktop`). */
const DESKTOP_ORIGIN = "overtchat://app";

/**
 * Returns the request origin when it belongs to an OvertChat client served
 * from elsewhere: the desktop app or an operator-configured origin. Each is
 * matched whole. Same-origin browser requests need no CORS, and neither does
 * the mobile app: it is not a browser and sends no `Origin`.
 */
export function allowedCorsOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (origin === DESKTOP_ORIGIN || extraOrigins.has(origin)) return origin;
  return null;
}

export function corsHeaders(origin: string): Headers {
  return new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, Cookie, X-OvertChat-Client, X-OvertChat-Voice-Ticket, X-OvertChat-Two-Factor",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    // Response headers clients read: the bearer session token on sign-in and
    // stream identity on chat generations.
    "Access-Control-Expose-Headers":
      "set-auth-token, X-OvertChat-Stream-Id, X-OvertChat-Generation",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  });
}
