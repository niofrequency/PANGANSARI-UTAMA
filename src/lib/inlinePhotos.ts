// Photos taken without a connection stay inside the log as text-encoded
// images ("data:image/…", ~100–300 KB each). A log with a few of them is
// bigger than Firestore's 1 MB document limit, so it could never be
// saved. Before a queued log is written, every such photo is uploaded to
// Storage and replaced by its link (PhotoCapture.tsx does the same right
// away when online). Pure apart from `upload`, so it can be unit tested.
const isInlinePhoto = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/');

export function hasInlinePhotos(value: unknown): boolean {
  if (isInlinePhoto(value)) return true;
  if (Array.isArray(value)) return value.some(hasInlinePhotos);
  if (value && typeof value === 'object') return Object.values(value).some(hasInlinePhotos);
  return false;
}

export async function uploadInlinePhotos<T>(value: T, upload: (dataUrl: string) => Promise<string>): Promise<T> {
  const done = new Map<string, Promise<string>>();
  const walk = async (v: unknown): Promise<unknown> => {
    if (isInlinePhoto(v)) {
      if (!done.has(v)) done.set(v, upload(v));
      return done.get(v)!;
    }
    if (Array.isArray(v)) return Promise.all(v.map(walk));
    if (v && typeof v === 'object') {
      const entries = await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await walk(x)] as const));
      return Object.fromEntries(entries);
    }
    return v;
  };
  return (await walk(value)) as T;
}

// Firestore errors that will fail the same way on every retry: no
// permission (e.g. signed in as someone else), or a document that's still
// too big / malformed. Network and server hiccups are worth retrying.
export function isPermanentWriteError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  return /permission-denied|invalid-argument|failed-precondition|out-of-range/.test(code);
}
