'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

import { Button } from '@/components/admin-ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/admin-ui/dialog';
import { Icon } from '@/components/icons';
import { setCoursePublished } from '@/lib/actions/courses';
import { PUBLISH_CHECKS, publishBlockers } from '@/lib/publish-check';
import type { AdminCourse } from '@/lib/data/courses';

export function PublishButton({ course, className }: { course: AdminCourse; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const { published } = course;
  const blocked = !published && publishBlockers(course).length > 0;

  function confirm() {
    startTransition(async () => {
      const result = await setCoursePublished(course.id, !published);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(published ? 'Course unpublished' : 'Course published');
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={published ? 'outline' : 'default'}
        className={className}
        onClick={() => setOpen(true)}
      >
        {published ? 'Unpublish' : 'Publish'}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{published ? 'Unpublish this course?' : 'Publish this course'}</DialogTitle>
            <DialogDescription>
              {published
                ? 'Learners will no longer see it, including learners already enrolled. They get access back when you publish it again.'
                : 'Once published, learners can see and open this course.'}
            </DialogDescription>
          </DialogHeader>
          {!published && (
            <ul className="flex flex-col gap-2 text-sm">
              {PUBLISH_CHECKS.map((check) => {
                const ok = check.passes(course);
                return (
                  <li key={check.label} className="flex items-center gap-2">
                    <Icon
                      name={ok ? 'check' : 'x'}
                      className={ok ? 'size-4 text-green-700' : 'size-4 text-destructive'}
                    />
                    {check.label}
                    <span className="sr-only">{ok ? '(done)' : '(missing)'}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={blocked || pending} onClick={confirm}>
              {published ? 'Unpublish' : 'Publish'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
