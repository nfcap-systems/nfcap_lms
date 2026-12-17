'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Badge } from '@/components/admin-ui/badge';
import { Button } from '@/components/admin-ui/button';
import { Card, CardContent } from '@/components/admin-ui/card';
import { Checkbox } from '@/components/admin-ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { saveHandsOnAttendance } from '@/lib/actions/attendance';
import type { AttendanceRoster } from '@/lib/data/attendance';
import type { CohortOption } from '@/lib/data/cohorts';

type Props = {
  cohorts: CohortOption[];
  courses: { id: string; title: string }[];
  cohortId?: string;
  courseId?: string;
  lessonId?: string;
  roster: AttendanceRoster | null;
};

export function AttendanceView({ cohorts, courses, cohortId, courseId, lessonId, roster }: Props) {
  const router = useRouter();
  const go = (next: { cohort?: string; course?: string; lesson?: string }) => {
    const params = new URLSearchParams();
    if (next.cohort) params.set('cohort', next.cohort);
    if (next.course) params.set('course', next.course);
    if (next.lesson) params.set('lesson', next.lesson);
    router.push(`/admin/attendance?${params}`);
  };
  const lesson = roster?.lessons.find((l) => l.lessonId === lessonId);

  return (
    <div className="flex flex-col gap-4">
      <div className="pagehdr">
        <div>
          <h1>Attendance</h1>
          <p>Mark hands-on attendance for a whole session at once.</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Select value={cohortId ?? ''} onValueChange={(v) => go({ cohort: v, course: courseId })}>
          <SelectTrigger className="w-60">
            <SelectValue placeholder="Choose a cohort" />
          </SelectTrigger>
          <SelectContent>
            {cohorts.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={courseId ?? ''} onValueChange={(v) => go({ cohort: cohortId, course: v })}>
          <SelectTrigger className="w-60">
            <SelectValue placeholder="Choose a course" />
          </SelectTrigger>
          <SelectContent>
            {courses.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {roster && roster.lessons.length > 0 && (
          <Select
            value={lessonId ?? ''}
            onValueChange={(v) => go({ cohort: cohortId, course: courseId, lesson: v })}
          >
            <SelectTrigger className="w-72">
              <SelectValue placeholder="Choose a hands-on lesson" />
            </SelectTrigger>
            <SelectContent>
              {roster.lessons.map((l) => (
                <SelectItem key={l.lessonId} value={l.lessonId} disabled={!l.eligible}>
                  {l.title}
                  {l.eligible ? '' : ' (not held yet)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {!cohortId || !courseId ? (
        <Prompt>Choose a cohort and a course to start.</Prompt>
      ) : !roster || roster.learners.length === 0 ? (
        <Prompt>No one in this cohort is enrolled in this course.</Prompt>
      ) : roster.lessons.length === 0 ? (
        <Prompt>This course has no hands-on lessons.</Prompt>
      ) : !lesson ? (
        <Prompt>Choose a lesson to mark attendance for.</Prompt>
      ) : (
        <RollCall
          // Re-initialise the ticks whenever the lesson or its saved marks change.
          key={`${lesson.lessonId}:${roster.learners.map((l) => roster.marked[`${l.id}:${lesson.lessonId}`] ?? '-').join('|')}`}
          courseId={courseId}
          cohortId={cohortId}
          lesson={lesson}
          roster={roster}
        />
      )}
    </div>
  );
}

function Prompt({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="py-10 text-center text-sm text-muted-foreground">
        {children}
      </CardContent>
    </Card>
  );
}

function RollCall({
  courseId,
  cohortId,
  lesson,
  roster,
}: {
  courseId: string;
  cohortId: string;
  lesson: AttendanceRoster['lessons'][number];
  roster: AttendanceRoster;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const saved = new Set(
    roster.learners.filter((l) => roster.marked[`${l.id}:${lesson.lessonId}`]).map((l) => l.id),
  );
  const [present, setPresent] = useState<Set<string>>(saved);
  const dirty = present.size !== saved.size || [...present].some((id) => !saved.has(id));
  const toggle = (id: string, on: boolean) =>
    setPresent((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  function save() {
    startTransition(async () => {
      const result = await saveHandsOnAttendance(courseId, cohortId, lesson.lessonId, [...present]);
      if (!result.ok) return void toast.error(result.error);
      toast.success(
        `Attendance saved: ${result.marked} marked${result.unmarked ? `, ${result.unmarked} removed` : ''}.`,
      );
      router.refresh();
    });
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-foreground">{lesson.title}</div>
            <div className="text-xs text-muted-foreground">
              Hands-on{' '}
              {lesson.handsOnMinutes / 60 >= 1
                ? `${lesson.handsOnMinutes / 60}h`
                : `${lesson.handsOnMinutes} min`}
              {' · '}
              {present.size} of {roster.learners.length} present
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPresent(new Set(roster.learners.map((l) => l.id)))}
            >
              Mark all present
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPresent(new Set())}>
              Clear all
            </Button>
          </div>
        </div>

        <ul className="divide-y rounded-lg border">
          {roster.learners.map((l) => {
            const markedAt = roster.marked[`${l.id}:${lesson.lessonId}`];
            return (
              <li key={l.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/40">
                  <Checkbox
                    checked={present.has(l.id)}
                    onCheckedChange={(v) => toggle(l.id, v === true)}
                    aria-label={`${l.name} present`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{l.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{l.email}</span>
                  </span>
                  {markedAt && (
                    <Badge variant="outline">
                      Marked{' '}
                      {new Date(markedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </Badge>
                  )}
                </label>
              </li>
            );
          })}
        </ul>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={!dirty || pending} onClick={() => setPresent(saved)}>
            Reset
          </Button>
          <Button disabled={!dirty || pending} onClick={save}>
            {pending ? 'Saving…' : 'Save attendance'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
