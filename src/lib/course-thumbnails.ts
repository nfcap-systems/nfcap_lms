/** Course thumbnails: a gallery key ("g:pine") or an object in the public bucket ("u:<file>").
 * docs/superpowers/specs/2026-12-16-course-editor-design.md, goal 6. */

export const THUMBNAIL_BUCKET = 'course-thumbnails';

const gradient = (from: string, to: string) => `linear-gradient(135deg,${from},${to})`;

export const GALLERY_COLORS: Record<string, { label: string; background: string }> = {
  slate: { label: 'Slate', background: gradient('#6b7280', '#374151') },
  ember: { label: 'Ember', background: gradient('#f97316', '#c2410c') },
  sand: { label: 'Sand', background: gradient('#fde68a', '#f59e0b') },
  pine: { label: 'Pine', background: gradient('#34d399', '#047857') },
  teal: { label: 'Teal', background: gradient('#2dd4bf', '#0f766e') },
  sky: { label: 'Sky', background: gradient('#38bdf8', '#0369a1') },
  indigo: { label: 'Indigo', background: gradient('#818cf8', '#4338ca') },
  berry: { label: 'Berry', background: gradient('#f472b6', '#be185d') },
  rose: { label: 'Rose', background: gradient('#fda4af', '#e11d48') },
  graphite: { label: 'Graphite', background: gradient('#4b5563', '#111827') },
};

export const GALLERY_PATTERNS: Record<string, { label: string; background: string }> = {
  hardwood: {
    label: 'Hardwood planks',
    background: 'repeating-linear-gradient(90deg,#c08a52 0 46px,#a8723f 46px 48px),#c08a52',
  },
  tile: {
    label: 'Tile grid',
    background:
      'linear-gradient(#e5e7eb 2px,transparent 2px) 0 0/40px 40px,linear-gradient(90deg,#e5e7eb 2px,transparent 2px) 0 0/40px 40px,#f8fafc',
  },
  herringbone: {
    label: 'Herringbone',
    background: 'repeating-linear-gradient(45deg,#b98b5e 0 14px,#9c7249 14px 28px)',
  },
  concrete: {
    label: 'Concrete',
    background: 'radial-gradient(circle at 20% 30%,#d1d5db,#9ca3af 70%)',
  },
  checker: {
    label: 'Checker',
    background: 'conic-gradient(#1f2937 25%,#e5e7eb 0 50%,#1f2937 0 75%,#e5e7eb 0) 0 0/60px 60px',
  },
  blueprint: {
    label: 'Blueprint',
    background:
      'linear-gradient(rgba(255,255,255,.25) 1px,transparent 1px) 0 0/20px 20px,linear-gradient(90deg,rgba(255,255,255,.25) 1px,transparent 1px) 0 0/20px 20px,#1d4ed8',
  },
  vinyl: {
    label: 'Vinyl plank',
    background: 'repeating-linear-gradient(90deg,#d6d3d1 0 60px,#a8a29e 60px 62px)',
  },
  carpet: {
    label: 'Carpet',
    background: 'repeating-linear-gradient(0deg,#64748b 0 3px,#586577 3px 6px)',
  },
};

const UPLOAD_KEY = /^u:[a-z0-9-]+\.(webp|jpg|png)$/;

export function galleryBackground(value: string): string | undefined {
  if (!value.startsWith('g:')) return undefined;
  const key = value.slice(2);
  for (const set of [GALLERY_COLORS, GALLERY_PATTERNS]) {
    if (Object.hasOwn(set, key)) return set[key].background;
  }
  return undefined;
}

export function isValidThumbnail(value: string): boolean {
  return UPLOAD_KEY.test(value) || galleryBackground(value) !== undefined;
}

/** CSS `background` for a stored value, or undefined when unset/unknown. */
export function thumbnailBackground(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (UPLOAD_KEY.test(value)) {
    return `center / cover url(${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${THUMBNAIL_BUCKET}/${value.slice(2)})`;
  }
  return galleryBackground(value);
}

const BLANK_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** `src`/`style` for an existing <Image>: the course's thumbnail if it has one, else the photo
 * that slot already showed. Keeps the element an <img>, so its current CSS still applies. */
export function courseImage(
  course: { thumbnail?: string | null },
  fallbackSrc: string,
  style?: React.CSSProperties,
) {
  const background = thumbnailBackground(course.thumbnail);
  return background
    ? { src: BLANK_GIF, unoptimized: true, style: { ...style, background } }
    : { src: fallbackSrc, style };
}
