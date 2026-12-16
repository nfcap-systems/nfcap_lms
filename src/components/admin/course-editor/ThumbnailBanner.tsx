'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Icon } from '@/components/icons';
import { Button, Dialog } from '@/components/ui';
import { setCourseThumbnail } from '@/lib/actions/courseThumbnail';
import { GALLERY_COLORS, GALLERY_PATTERNS, thumbnailBackground } from '@/lib/course-thumbnails';

const sets = [
  { title: 'Colours', items: GALLERY_COLORS },
  { title: 'Flooring patterns', items: GALLERY_PATTERNS },
];

/** docs/superpowers/specs/2026-12-16-course-editor-design.md, goal 6 (Gallery only). */
export function ThumbnailBanner({
  slug,
  thumbnail,
}: {
  slug: string;
  thumbnail: string | null | undefined;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const background = thumbnailBackground(thumbnail);

  function save(value: string | null) {
    startTransition(async () => {
      try {
        const result = await setCourseThumbnail(slug, value);
        if (!result.ok) return void toast.error(result.error);
        setOpen(false);
        router.refresh();
      } catch {
        toast.error('Could not save the thumbnail. Try again.');
      }
    });
  }

  return (
    <>
      {background ? (
        <div
          className="relative h-40 rounded-xl border"
          style={{ background }}
          data-testid="course-thumbnail"
        >
          <div className="absolute right-3 bottom-3 flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              style={{ background: 'var(--background)' }}
              disabled={pending}
              onClick={() => setOpen(true)}
            >
              Update
            </Button>
            <Button
              size="sm"
              variant="secondary"
              style={{ background: 'var(--background)' }}
              disabled={pending}
              onClick={() => save(null)}
            >
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-24 w-full items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-medium text-muted-foreground hover:bg-muted"
        >
          <Icon name="image" className="size-4" />
          Add thumbnail
        </button>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title="Choose a thumbnail">
        <div className="flex flex-col gap-4">
          {sets.map((set) => (
            <fieldset key={set.title} disabled={pending}>
              <legend className="mb-2 text-xs font-semibold text-muted-foreground">
                {set.title}
              </legend>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {Object.entries(set.items).map(([key, item]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => save(`g:${key}`)}
                    aria-label={item.label}
                    title={item.label}
                    aria-pressed={thumbnail === `g:${key}`}
                    className="h-14 rounded-lg border aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-offset-2"
                    style={{ background: item.background }}
                  />
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </Dialog>
    </>
  );
}
