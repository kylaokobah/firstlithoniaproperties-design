/** Coordinators operate the workspace; account grants and owner decisions stay owner-only. */
export function coordinatorRequestAllowed(method: string, pathname: string): boolean {
  let path: string;
  try {
    // Next decodes dynamic route parameters. Match that decoded form before
    // applying owner-only exclusions; never permit encoded path separators.
    const segments = pathname.split("/").map(segment => decodeURIComponent(segment));
    if (segments.some(segment => /[%/\\\x00-\x1f]/.test(segment) || segment === "." || segment === "..")) return false;
    path = segments.join("/").replace(/\/+$/, "");
  } catch { return false; }
  const read = ["GET", "HEAD"].includes(method.toUpperCase());
  if (/^\/api\/inspections\/inspectors(?:\/|$)/.test(path)) return false;
  if (/^\/api\/portfolio\/insurance\/reviews\/[^/]+\/acknowledge$/.test(path)) return false;
  if (!read && /^\/api\/communications\/(settings|knowledge)(?:\/|$)/.test(path)) return false;
  if (!read && path === "/api/utilities/reminders") return false;
  return /^\/api\/(state|reservations|properties|units|contacts|feeds|sync|portfolio|operations|inspections|utilities|operating-costs|listing-links|communications|monthly-cash-reports)(?:\/|$)/.test(path);
}
