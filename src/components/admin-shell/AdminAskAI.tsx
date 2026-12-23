'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { HeaderAssistant } from '@/components/learner/LessonAssistant';

/** AI02a — "Ask AI" beside the admin header search. The server picks the admin material from the
 * session role; nothing here grants access. */
export function AdminAskAI() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  // Panel unmounts the opener's focus on close; hand it back after the render.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!open && wasOpen.current) btn.current?.focus();
    wasOpen.current = open;
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        // Same violet as the learner header's Ask AI (.lhdr-askai), with its tint always on.
        className="flex h-8 items-center gap-1.5 rounded-full border border-[#ddd6fe] bg-[#f5f3ff] px-3 text-sm font-semibold text-[#6d3fe0] hover:bg-[#ede9fe]"
      >
        <Sparkles className="h-4 w-4" aria-hidden /> Ask AI
      </button>
      <HeaderAssistant admin open={open} onOpenChange={setOpen} />
    </>
  );
}
