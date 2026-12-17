import { Icon } from '@/components/icons';
import { listRows } from '@/lib/list-items';
import { renderRichText } from '@/lib/rich-text';
import type { ContentBlock, Lesson } from '@/lib/types';

export function LessonContent({ lesson, hideTitle }: { lesson: Lesson; hideTitle?: boolean }) {
  return (
    <div className="flex flex-col gap-5">
      {!hideTitle && (
        <h2 className="text-lg font-semibold text-[var(--ink)]">
          {lesson.code && (
            <span className="mr-2 font-normal text-[var(--ink-muted)]">{lesson.code}</span>
          )}
          {lesson.title}
        </h2>
      )}

      {lesson.blocks.length === 0 ? (
        <p className="text-sm text-[var(--ink-muted)]">This lesson has no content yet.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {lesson.blocks.map((block) => (
            <ContentBlockView key={block.id} block={block} />
          ))}
        </div>
      )}
    </div>
  );
}

function ContentBlockView({ block }: { block: ContentBlock }) {
  switch (block.type) {
    case 'header-1':
      return <h1 className="text-xl font-semibold text-[var(--ink)]">{block.content}</h1>;
    case 'header-2':
      return <h2 className="text-lg font-semibold text-[var(--ink)]">{block.content}</h2>;
    case 'header-3':
      return <h3 className="text-base font-semibold text-[var(--ink)]">{block.content}</h3>;
    case 'bullet-list':
    case 'numbered-list':
      return (
        <ul className="space-y-1 text-base leading-relaxed text-[var(--ink)]">
          {listRows(block.items, block.type === 'numbered-list').map((r, i) => (
            <li key={i} className="flex gap-2" style={{ paddingLeft: r.depth * 24 }}>
              <span className="w-6 shrink-0 text-right tabular-nums text-[var(--ink-muted)]" aria-hidden>
                {r.marker}
              </span>
              <span>{r.text}</span>
            </li>
          ))}
        </ul>
      );
    case 'image':
      return (
        <figure className="flex flex-col gap-2">
          {block.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- admin-supplied external URLs, not a local/optimizable asset
            <img
              src={block.url}
              alt={block.content || 'Lesson image'}
              className="w-full rounded-xl border border-[var(--nfcap-border)] object-cover"
            />
          ) : (
            <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--ink-muted)]">
              <Icon name="image" className="size-10" />
            </div>
          )}
          {block.content && (
            <figcaption className="text-xs text-[var(--ink-muted)]">{block.content}</figcaption>
          )}
        </figure>
      );
    case 'video':
      return (
        <figure className="flex flex-col gap-2">
          {block.url ? (
            <video
              controls
              className="w-full rounded-xl border border-[var(--nfcap-border)]"
              src={block.url}
            />
          ) : (
            <div className="flex aspect-video w-full items-center justify-center rounded-xl bg-[var(--nfcap-accent)] text-[var(--nfcap-accent-contrast)]">
              <div className="flex size-14 items-center justify-center rounded-full bg-white/15">
                <Icon name="play" className="size-6" />
              </div>
            </div>
          )}
          {block.content && (
            <figcaption className="text-xs text-[var(--ink-muted)]">{block.content}</figcaption>
          )}
        </figure>
      );
    case 'text':
    default:
      return (
        renderRichText(block.content) ??
        (block.content.startsWith('Remember:') ? (
          <p className="rounded-lg bg-[var(--surface-muted)] px-4 py-3 text-base leading-relaxed text-[var(--ink)]">
            <b>Remember:</b>
            {block.content.slice('Remember:'.length)}
          </p>
        ) : (
          <p className="text-base leading-relaxed whitespace-pre-line text-[var(--ink)]">
            {block.content}
          </p>
        ))
      );
  }
}
