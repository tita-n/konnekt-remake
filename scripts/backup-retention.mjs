/**
 * Retention for the encrypted logical backups.
 *
 * Keeps the newest N daily objects and the newest N weekly objects, and returns
 * every other key for deletion. Keys carry the date, so ordering is lexical and
 * does not depend on LastModified (which the storage provider controls).
 *
 * CLI: node scripts/backup-retention.mjs --daily-keep=7 --weekly-keep=4 < listing.json
 * The listing is `aws s3api list-objects-v2` output; keys are printed one per line.
 */

const DAILY = /^daily\/konnekt-(\d{4}-\d{2}-\d{2})\.dump\.age$/;
const WEEKLY = /^weekly\/konnekt-(\d{4}-W\d{2})\.dump\.age$/;

export function selectExpired(objects, options = {}) {
  const dailyKeep = options.dailyKeep ?? 7;
  const weeklyKeep = options.weeklyKeep ?? 4;
  const contents = Array.isArray(objects?.Contents) ? objects.Contents : Array.isArray(objects) ? objects : [];
  const groups = { daily: [], weekly: [] };
  for (const object of contents) {
    const key = typeof object?.Key === "string" ? object.Key : "";
    if (DAILY.test(key)) groups.daily.push(key);
    else if (WEEKLY.test(key)) groups.weekly.push(key);
  }
  const expired = [];
  for (const [group, keep] of [
    ["daily", dailyKeep],
    ["weekly", weeklyKeep],
  ]) {
    const sorted = groups[group].sort((a, b) => b.localeCompare(a));
    expired.push(...sorted.slice(Math.max(0, keep)));
  }
  return expired;
}

if (process.argv[1]?.endsWith("backup-retention.mjs")) {
  const arg = (name) => {
    const hit = process.argv.find((value) => value.startsWith(`--${name}=`));
    return hit ? Number(hit.slice(name.length + 3)) : undefined;
  };
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const listing = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  const expired = selectExpired(listing, {
    dailyKeep: arg("daily-keep") ?? 7,
    weeklyKeep: arg("weekly-keep") ?? 4,
  });
  for (const key of expired) console.log(key);
}
