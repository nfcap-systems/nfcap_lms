'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  Dialog as AdminDialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/admin-ui/dialog';

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Applied to the dialog box. Width is `sm:max-w-md`; override with e.g. `sm:max-w-5xl`. */
  className?: string;
};

/** The app's one dialog. Same props the old native-<dialog> version had, but built on the admin
 * library's Radix dialog so every screen (learner, WIOA, admin) gets the same look and behaviour. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
}: DialogProps) {
  // The dialog renders in a portal outside the page's `data-system` wrapper, which is where the
  // learner/staff colour tokens live (src/app/design-tokens.css). Copy it onto the dialog so
  // buttons and inputs inside keep that screen's accent. Only evaluated while open, in the browser.
  const system =
    typeof document === 'undefined'
      ? undefined
      : (document.querySelector('[data-system]')?.getAttribute('data-system') ?? undefined);
  return (
    <AdminDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        data-system={system}
        className={cn('max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md', className)}
        // Radix warns when a dialog has no description; a caller without one opts out explicitly.
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className={cn(!title && 'sr-only')}>{title || 'Dialog'}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </DialogContent>
    </AdminDialog>
  );
}
