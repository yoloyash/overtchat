/**
 * When a message was sent, for display beside it: the time alone for today,
 * the day and time for anything older.
 */
export function formatMessageTime(
  timestamp: number,
  locale: string,
  now = Date.now(),
) {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
  return new Date(now).toDateString() === date.toDateString()
    ? time
    : `${date.toLocaleDateString(locale, { month: "short", day: "numeric" })}, ${time}`;
}
