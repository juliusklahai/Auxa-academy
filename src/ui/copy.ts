// How Auxa says something went wrong (docs/DESIGN.md, section 5): what happened, then what to do.
// Raw technical messages never reach the screen.

/** "<what> didn't work. <next step>" from any thrown value. */
export function humanError(e: unknown, what: string): string {
  const m = String((e as Error)?.message ?? e ?? '');
  if (/failed to fetch|network|offline|load failed|timed? ?out|ERR_INTERNET/i.test(m)) return `${what} didn't work because you're offline. Check your connection and try again.`;
  if (/permission|not allowed|denied|row-level security|rls|jwt|401|403/i.test(m)) return `${what} didn't work. You may need to sign in again, then try once more.`;
  if (/quota|storage|full/i.test(m)) return `${what} didn't work because your phone's storage is full. Free some space and try again.`;
  // a message we wrote ourselves (a full sentence) can be shown as it is
  if (/^[A-Z][^{}<>\n]{8,160}[.?]$/.test(m) && !/error|exception|undefined|null|status \d/i.test(m)) return m;
  return `${what} didn't work. Try again in a moment.`;
}
