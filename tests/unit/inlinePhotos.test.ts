import { describe, expect, it, vi } from 'vitest';
import { hasInlinePhotos, uploadInlinePhotos, isPermanentWriteError } from '../../src/lib/inlinePhotos';

const img = (n: number) => `data:image/webp;base64,${'A'.repeat(n)}`;

describe('inline photos in a queued log', () => {
  it('finds photos anywhere in the log', () => {
    expect(hasInlinePhotos({ meta: { photoUrl: 'https://x/y.webp' }, items: [] })).toBe(false);
    expect(hasInlinePhotos({ items: [{ meta: { photoUrl: img(5) } }] })).toBe(true);
    expect(hasInlinePhotos({ meta: { sections: [[null, { photo: img(5) }]] } })).toBe(true);
  });

  it('uploads each photo once and puts the link in its place', async () => {
    const same = img(10);
    const upload = vi.fn(async (d: string) => `https://storage/${d.length}`);
    const out = await uploadInlinePhotos(
      { a: same, b: [same, { c: img(20) }], keep: 'text', n: 3, z: null },
      upload,
    );
    expect(out).toEqual({
      a: `https://storage/${same.length}`,
      b: [`https://storage/${same.length}`, { c: `https://storage/${img(20).length}` }],
      keep: 'text',
      n: 3,
      z: null,
    });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(hasInlinePhotos(out)).toBe(false);
  });

  it('a failed upload leaves the log unsent (the error comes through)', async () => {
    await expect(uploadInlinePhotos({ a: img(3) }, async () => { throw new Error('offline'); })).rejects.toThrow('offline');
  });

  it('only gives up on errors that will never succeed', () => {
    expect(isPermanentWriteError({ code: 'permission-denied' })).toBe(true);
    expect(isPermanentWriteError({ code: 'invalid-argument' })).toBe(true);
    expect(isPermanentWriteError({ code: 'unavailable' })).toBe(false);
    expect(isPermanentWriteError(new Error('network'))).toBe(false);
  });
});
