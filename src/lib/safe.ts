/** Small guards for untrusted input. */

/** A same-site path, or '/'. Goes through URL so backslash and tab tricks normalize first. */
export function safePath(path: string): string {
  if (!path.startsWith('/')) return '/';
  const base = 'http://x.invalid';
  const url = new URL(path, base);
  const out = url.pathname + url.search + url.hash;
  return url.origin === base && !out.startsWith('//') ? out : '/';
}

/** For the last segment of a storage key: no slashes, so it can't leave its folder. */
export function safeFileName(name: string): string {
  return name.replace(/[^\w.-]+/g, '_');
}

/** A leading = + - @ would make Excel run the cell as a formula. */
export function csvEscape(value: string): string {
  const v = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}
