/**
 * Human session activity/expiry text. Expiry is in the future, so using a
 * past-oriented "time ago" helper made every session say "expires just now".
 */
export function sessionActivityLabel(
  lastSeenAt: Date | string,
  expiresAt: Date | string,
  now: Date = new Date(),
): string {
  const lastSeen = typeof lastSeenAt === "string" ? new Date(lastSeenAt) : lastSeenAt;
  const expires = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;

  const seenSeconds = Math.max(0, Math.floor((now.getTime() - lastSeen.getTime()) / 1000));
  let active: string;
  if (seenSeconds < 60) active = "Active now";
  else if (seenSeconds < 3_600) active = `Active ${Math.floor(seenSeconds / 60)}m ago`;
  else if (seenSeconds < 86_400) active = `Active ${Math.floor(seenSeconds / 3_600)}h ago`;
  else active = `Active ${Math.floor(seenSeconds / 86_400)}d ago`;

  const remaining = expires.getTime() - now.getTime();
  if (remaining <= 0) return `${active} · expired`;
  if (remaining < 60_000) return `${active} · expires in under a minute`;
  const minutes = Math.floor(remaining / 60_000);
  if (minutes < 60) return `${active} · expires in ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${active} · expires in ${hours}h`;
  const days = Math.floor(hours / 24);
  return `${active} · expires in ${days} ${days === 1 ? "day" : "days"}`;
}
