'use client';

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Icon } from '@/components/icons';
import { lessonTypeIcon, lessonTypeLabel } from '@/components/learner/lesson-type';
import { Badge, Button, Card, CardContent, Dialog, Input, Textarea } from '@/components/ui';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import {
  addCriterion,
  addQuestion,
  createBlankLesson,
  addSection,
  attachExistingQuestion,
  deleteCriterion,
  deleteLesson,
  deleteQuestion,
  deleteSection,
  duplicateLesson,
  moveCriterion,
  saveLesson,
  updateCriterion,
  updateQuestion,
  updateSection,
} from '@/lib/actions/curriculum';
import { updateCourseDetails } from '@/lib/actions/courses';
import { createAutosaver, type AutosaveStatus } from '@/lib/autosave';
import { LessonCanvas, lessonToDoc, type CanvasDoc } from './course-editor/LessonCanvas';
import { createCourseSession, cancelCourseSession } from '@/lib/actions/courseSessions';
import type { CourseSessionForAdmin } from '@/lib/data/calendar';
import type { CohortOption } from '@/lib/data/cohorts';
import type { AssessmentCriterion, Course, Lesson, QuizQuestion, Section } from '@/lib/types';
import type { BankQuestion } from '@/lib/data/quiz-bank';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/admin-ui/sheet';
import { ThumbnailBanner } from './course-editor/ThumbnailBanner';
import { EditorRail, type RailSelection } from './course-editor/EditorRail';

const statusLabel: Record<AutosaveStatus, string> = {
  idle: '',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

const noSubscribe = () => () => {};

/** Renders the autosave state into the slot EditorTopBar leaves for it. */
function SaveState({ status }: { status: AutosaveStatus }) {
  const slot = useSyncExternalStore(
    noSubscribe,
    () => document.getElementById('editor-save-state'),
    () => null,
  );
  return slot ? createPortal(statusLabel[status], slot) : null;
}

type QuestionEditorTarget = { mode: 'add' } | { mode: 'edit'; question: QuizQuestion };

type SectionDialogTarget = 'add' | { editSectionId: string };

type ConfirmDeleteState = {
  title: string;
  description: string;
  onConfirm: () => void;
};

function LabeledField({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function CurriculumBuilderView({
  course,
  criteria,
  bankQuestions,
  sessions,
  cohortOptions,
  initialSectionId,
  initialLessonId,
  newLesson,
}: {
  course: Course;
  criteria: AssessmentCriterion[];
  bankQuestions: BankQuestion[];
  sessions: CourseSessionForAdmin[];
  cohortOptions: CohortOption[];
  initialSectionId?: string;
  initialLessonId?: string;
  /** Set by the redirect from the old /lessons/new URL. */
  newLesson?: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [railSelection, setRailSelection] = useState<RailSelection>(
    initialLessonId
      ? { type: 'lesson', lessonId: initialLessonId }
      : initialSectionId
        ? { type: 'section', sectionId: initialSectionId }
        : { type: 'general' },
  );
  const [saveStatus, setSaveStatus] = useState<AutosaveStatus>('idle');
  const [saver] = useState(() =>
    createAutosaver({ onStatus: setSaveStatus, onError: (m) => toast.error(m) }),
  );
  // What was typed this visit: a lesson reopened before its save lands must not show, and then
  // re-save, the older server copy.
  const [drafts] = useState(() => new Map<string, CanvasDoc>());
  const [details, setDetails] = useState({ title: course.title, description: course.description });

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saver.dirty()) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      void saver.flush();
    };
  }, [saver]);
  const [sectionDialog, setSectionDialog] = useState<SectionDialogTarget | null>(null);
  const [questionEditor, setQuestionEditor] = useState<QuestionEditorTarget | null>(null);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDeleteState | null>(null);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  function runAndRefresh(action: Promise<void>, successMessage?: string) {
    startTransition(async () => {
      try {
        await action;
        if (successMessage) toast.success(successMessage);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Something went wrong.');
      }
    });
  }

  function runResultAndRefresh(
    action: Promise<{ ok: true } | { ok: false; error: string }>,
    successMessage: string,
    onDone?: () => void,
  ) {
    startTransition(async () => {
      const result = await action;
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(successMessage);
      router.refresh();
      onDone?.();
    });
  }

  const selectedSection =
    railSelection.type === 'section'
      ? course.sections.find((s) => s.id === railSelection.sectionId)
      : undefined;

  function select(selection: RailSelection) {
    void saver.flush();
    setRailSelection(selection);
    setDrawerOpen(false);
    const query =
      selection.type === 'lesson'
        ? `?lesson=${selection.lessonId}`
        : selection.type === 'section'
          ? `?section=${selection.sectionId}`
          : '';
    window.history.replaceState(null, '', window.location.pathname + query);
  }

  const selectedLesson =
    railSelection.type === 'lesson'
      ? course.sections.flatMap((s) => s.lessons).find((l) => l.id === railSelection.lessonId)
      : undefined;

  function confirmDeleteLesson(lesson: Lesson) {
    setConfirmDelete({
      title: 'Delete lesson?',
      description: `"${lesson.title}" will be permanently removed.`,
      onConfirm: () => {
        saver.discard(`lesson:${lesson.id}`);
        runAndRefresh(deleteLesson(course.id, lesson.id), 'Lesson deleted');
        if (railSelection.type === 'lesson' && railSelection.lessonId === lesson.id) {
          select({ type: 'general' });
        }
        setConfirmDelete(null);
      },
    });
  }

  const creating = useRef(false);
  function addLessonTo(sectionId: string) {
    if (creating.current) return;
    creating.current = true;
    startTransition(async () => {
      try {
        const { id } = await createBlankLesson(course.id, sectionId);
        select({ type: 'lesson', lessonId: id });
        router.refresh();
      } catch {
        toast.error('Could not add the lesson. Try again.');
      } finally {
        creating.current = false;
      }
    });
  }
  const openLesson = (lessonId: string) => select({ type: 'lesson', lessonId });

  const newLessonHandled = useRef(false);
  useEffect(() => {
    if (!newLesson || !initialSectionId || newLessonHandled.current) return;
    newLessonHandled.current = true;
    addLessonTo(initialSectionId);
  });

  const rail = (
    <EditorRail
      course={course}
      selection={railSelection}
      onSelect={select}
      onAddSection={() => setSectionDialog('add')}
      onEditSection={(sectionId) => setSectionDialog({ editSectionId: sectionId })}
      onDeleteSection={(section) =>
        setConfirmDelete({
          title: 'Delete section?',
          description: `"${section.title}" and its ${section.lessons.length} lesson(s) will be permanently removed.`,
          onConfirm: () => {
            section.lessons.forEach((l) => saver.discard(`lesson:${l.id}`));
            runAndRefresh(deleteSection(course.id, section.id), 'Section deleted');
            if (
              (railSelection.type === 'section' && railSelection.sectionId === section.id) ||
              section.lessons.some((l) => l.id === selectedLesson?.id)
            ) {
              select({ type: 'general' });
            }
            setConfirmDelete(null);
          },
        })
      }
      onOpenLesson={openLesson}
      onAddLesson={addLessonTo}
      onDuplicateLesson={(lesson) =>
        runAndRefresh(
          saver.flush().then(async () => {
            if (saver.dirty())
              throw new Error('Wait until your changes are saved, then try again.');
            await duplicateLesson(course.id, lesson.id);
          }),
          'Lesson duplicated',
        )
      }
      onDeleteLesson={confirmDeleteLesson}
    />
  );

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-8">
      <aside className="hidden w-72 shrink-0 lg:block lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:overscroll-contain">{rail}</aside>
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <div className="flex flex-col lg:hidden">
          <SheetTrigger className="btn-secondary min-h-11 justify-center">
            <Icon name="list" className="size-4" />
            Course contents
          </SheetTrigger>
        </div>
        <SheetContent side="top" className="max-h-[85dvh] overflow-y-auto p-4 pt-12">
          <SheetTitle className="sr-only">Course contents</SheetTitle>
          {rail}
        </SheetContent>
      </Sheet>

      <div className="min-w-0 flex-1" onBlur={() => void saver.flush()}>
        <SaveState status={saveStatus} />
        {railSelection.type === 'general' && (
          <GeneralInfoPanel
            course={course}
            details={details}
            onChange={(next) => {
              setDetails(next);
              saver.schedule('course', () => updateCourseDetails(course.id, next));
            }}
            onAddSection={() => setSectionDialog('add')}
          />
        )}

        {railSelection.type === 'lesson' &&
          (selectedLesson ? (
            <LessonCanvas
              key={selectedLesson.id}
              lesson={selectedLesson}
              initialDoc={drafts.get(selectedLesson.id) ?? lessonToDoc(selectedLesson)}
              onChange={(doc, opts) => {
                drafts.set(selectedLesson.id, doc);
                saver.schedule(
                  `lesson:${selectedLesson.id}`,
                  () =>
                    saveLesson(course.id, selectedLesson.id, {
                      ...doc,
                      blocks: doc.blocks.map(({ type, content, items, url }) => ({
                        type,
                        content,
                        items,
                        url,
                      })),
                    }),
                  opts,
                );
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Loading lesson…</p>
          ))}

        {railSelection.type === 'criteria' && (
          <CriteriaPanel courseId={course.id} criteria={criteria} />
        )}

        {railSelection.type === 'sessions' && (
          <SessionsPanel
            sessions={sessions}
            onSchedule={() => setScheduleDialogOpen(true)}
            onCancel={(sessionId) =>
              setConfirmDelete({
                title: 'Cancel this session?',
                description: 'Enrolled learners will no longer see it on their calendar.',
                onConfirm: () => {
                  runResultAndRefresh(
                    cancelCourseSession(sessionId, course.id),
                    'Session canceled',
                  );
                  setConfirmDelete(null);
                },
              })
            }
          />
        )}

        {railSelection.type === 'section' &&
          (selectedSection ? (
            <SectionDetailPanel
              section={selectedSection}
              onRenameSection={() => setSectionDialog({ editSectionId: selectedSection.id })}
              onAddLesson={() => addLessonTo(selectedSection.id)}
              onEditLesson={openLesson}
              onDeleteLesson={confirmDeleteLesson}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Section not found.</p>
          ))}

        {railSelection.type === 'assessment' && (
          <AssessmentPanel
            course={course}
            onAddQuestion={() => setQuestionEditor({ mode: 'add' })}
            onImportFromBank={() => setBankPickerOpen(true)}
            onEditQuestion={(question) => setQuestionEditor({ mode: 'edit', question })}
            onDeleteQuestion={(question) =>
              setConfirmDelete({
                title: 'Delete question?',
                description: 'This question will be permanently removed from the assessment.',
                onConfirm: () => {
                  runAndRefresh(deleteQuestion(course.id, question.id), 'Question deleted');
                  setConfirmDelete(null);
                },
              })
            }
          />
        )}
      </div>

      {sectionDialog === 'add' && (
        <SectionDialog
          onClose={() => setSectionDialog(null)}
          onSubmit={(title) => runAndRefresh(addSection(course.id, title), 'Section added')}
        />
      )}
      {sectionDialog !== null && sectionDialog !== 'add' && (
        <SectionDialog
          initialTitle={
            course.sections.find((s) => s.id === sectionDialog.editSectionId)?.title ?? ''
          }
          onClose={() => setSectionDialog(null)}
          onSubmit={(title) => {
            const { editSectionId } = sectionDialog;
            runAndRefresh(updateSection(course.id, editSectionId, title), 'Section updated');
          }}
        />
      )}

      {questionEditor && (
        <QuestionDialog
          initial={questionEditor.mode === 'edit' ? questionEditor.question : undefined}
          onClose={() => setQuestionEditor(null)}
          onSubmit={(q) =>
            runAndRefresh(
              questionEditor.mode === 'edit'
                ? updateQuestion(questionEditor.question.id, q)
                : addQuestion(course.id, q),
              questionEditor.mode === 'edit' ? 'Question updated' : 'Question added',
            )
          }
        />
      )}

      {bankPickerOpen && (
        <QuestionBankPickerDialog
          bankQuestions={bankQuestions}
          attachedQuestionIds={new Set(course.assessment.questions.map((q) => q.id))}
          onClose={() => setBankPickerOpen(false)}
          onAttach={(questionId) => {
            runAndRefresh(
              attachExistingQuestion(course.id, questionId),
              'Question added from bank',
            );
            setBankPickerOpen(false);
          }}
        />
      )}

      {scheduleDialogOpen && (
        <ScheduleSessionDialog
          cohortOptions={cohortOptions}
          onClose={() => setScheduleDialogOpen(false)}
          onSubmit={(input) =>
            runResultAndRefresh(
              createCourseSession({ ...input, courseSlug: course.id }),
              'Session scheduled',
              () => setScheduleDialogOpen(false),
            )
          }
        />
      )}

      <Dialog
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.title}
        description={confirmDelete?.description}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => confirmDelete?.onConfirm()}>
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

function GeneralInfoPanel({
  course,
  details,
  onChange,
  onAddSection,
}: {
  course: Course;
  details: { title: string; description: string };
  onChange: (details: { title: string; description: string }) => void;
  onAddSection: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <ThumbnailBanner slug={course.id} thumbnail={course.thumbnail} />
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {course.code && <Badge tone="neutral">{course.code}</Badge>}
            <Badge tone="neutral">{course.category}</Badge>
            {course.access === 'restricted' ? (
              <Badge tone="neutral">
                <Icon name="lock" className="size-3" />
                Restricted
              </Badge>
            ) : (
              <Badge tone="neutral">Open</Badge>
            )}
          </div>
          <LabeledField
            label="Course title"
            htmlFor="course-title"
            hint={details.title.trim() ? undefined : 'A course needs a title.'}
          >
            <Input
              id="course-title"
              value={details.title}
              onChange={(e) => onChange({ ...details, title: e.target.value })}
            />
          </LabeledField>
          <LabeledField label="Description" htmlFor="course-description">
            <Textarea
              id="course-description"
              className="min-h-32"
              placeholder="What will learners be able to do after this course?"
              value={details.description}
              onChange={(e) => onChange({ ...details, description: e.target.value })}
            />
          </LabeledField>
        </CardContent>
      </Card>
      {course.sections.length === 0 && (
        <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed p-8 text-center">
          <h3 className="font-semibold">Add your first section</h3>
          <p className="mb-3 text-sm text-muted-foreground">
            Sections group lessons — e.g. “Safety basics”, “Surface prep”.
          </p>
          <Button onClick={onAddSection}>
            <Icon name="plus" className="size-4" />
            Add your first section
          </Button>
        </div>
      )}
    </div>
  );
}

function SectionDetailPanel({
  section,
  onRenameSection,
  onAddLesson,
  onEditLesson,
  onDeleteLesson,
}: {
  section: Section;
  onRenameSection: () => void;
  onAddLesson: () => void;
  onEditLesson: (lessonId: string) => void;
  onDeleteLesson: (lesson: Lesson) => void;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-foreground">
              {section.code && (
                <span className="mr-2 font-normal text-muted-foreground">{section.code}</span>
              )}
              {section.title}
            </h2>
            <button
              type="button"
              onClick={onRenameSection}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Rename section"
            >
              <Icon name="edit" className="size-3.5" />
            </button>
          </div>
          <Button size="sm" variant="outline" onClick={onAddLesson}>
            <Icon name="book" className="size-4" />
            Add Lesson
          </Button>
        </div>

        {section.lessons.length === 0 ? (
          <p className="text-xs text-muted-foreground">No lessons yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {section.lessons.map((lesson) => (
              <li key={lesson.id} className="group flex items-center gap-2.5 py-2 text-sm">
                <Icon
                  name={lessonTypeIcon[lesson.type]}
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="flex-1 truncate text-foreground">
                  {lesson.code && (
                    <span className="mr-1.5 text-xs text-muted-foreground">{lesson.code}</span>
                  )}
                  {lesson.title}
                </span>
                <span className="text-xs text-muted-foreground">
                  {lessonTypeLabel[lesson.type]}
                </span>
                <span className="text-xs text-muted-foreground">
                  {lesson.durationMinutes} min
                  {lesson.handsOnMinutes > 0 ? `, ${lesson.handsOnMinutes} min hands-on` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onEditLesson(lesson.id)}
                  className="rounded p-1 text-muted-foreground opacity-0 hover:bg-muted hover:text-foreground group-hover:opacity-100"
                  aria-label={`Edit ${lesson.title}`}
                >
                  <Icon name="edit" className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteLesson(lesson)}
                  className="rounded p-1 text-destructive opacity-0 hover:bg-muted group-hover:opacity-100"
                  aria-label={`Delete ${lesson.title}`}
                >
                  <Icon name="trash" className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AssessmentPanel({
  course,
  onAddQuestion,
  onImportFromBank,
  onEditQuestion,
  onDeleteQuestion,
}: {
  course: Course;
  onAddQuestion: () => void;
  onImportFromBank: () => void;
  onEditQuestion: (question: QuizQuestion) => void;
  onDeleteQuestion: (question: QuizQuestion) => void;
}) {
  const questions = course.assessment.questions;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">Knowledge Assessment</h2>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onImportFromBank}>
            <Icon name="list" className="size-4" />
            Choose from Quiz Bank
          </Button>
          <Button size="sm" variant="outline" onClick={onAddQuestion}>
            <Icon name="clipboard" className="size-4" />
            Add Question
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            Pass threshold: {Math.round(course.assessment.passThreshold * 100)}% ·{' '}
            {questions.length} questions
          </p>
          <ul className="flex flex-col gap-3">
            {questions.map((q, i) => (
              <li key={q.id} className="group rounded-xl border p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {i + 1}. {q.prompt}
                  </p>
                  <div className="flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onEditQuestion(q)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label="Edit question"
                    >
                      <Icon name="edit" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(q)}
                      className="rounded p-1 text-destructive hover:bg-muted"
                      aria-label="Delete question"
                    >
                      <Icon name="trash" className="size-3.5" />
                    </button>
                  </div>
                </div>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {q.options.map((option, oi) => (
                    <li
                      key={oi}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground"
                    >
                      {oi === q.correctIndex && (
                        <Icon name="check" className="size-3 shrink-0 text-green-600" />
                      )}
                      {option}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function CriteriaPanel({
  courseId,
  criteria,
}: {
  courseId: string;
  criteria: AssessmentCriterion[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formResetKey, setFormResetKey] = useState(0);

  function runAndRefresh(action: Promise<void>, successMessage?: string) {
    startTransition(async () => {
      try {
        await action;
        if (successMessage) toast.success(successMessage);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Something went wrong.');
      }
    });
  }

  const editing = criteria.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-4" style={{ flex: 1.4 }}>
        <div className="panel">
          <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Evidence criteria</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 14 }}>
            Each learner must show met evidence against every criterion marked &quot;required for
            certification&quot; before the course counts as complete.
          </div>
          {criteria.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
              No criteria yet — add one on the right.
            </p>
          ) : (
            criteria.map((criterion, i) => (
              <div
                key={criterion.id}
                className="crit"
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedId(criterion.id)}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={
                    criterion.mandatoryForCertification
                      ? 'var(--nfcap-accent)'
                      : 'var(--nfcap-border)'
                  }
                  strokeWidth="2"
                  style={{ marginTop: 1, flex: 'none' }}
                >
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                </svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13.5 }}>{criterion.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {criterion.guidance}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 2, flex: 'none' }}>
                  <button
                    type="button"
                    className="btn-icon"
                    disabled={i === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      runAndRefresh(moveCriterion(courseId, criterion.id, 'up'));
                    }}
                    aria-label="Move criterion up"
                  >
                    <Icon name="chevron-up" className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    disabled={i === criteria.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      runAndRefresh(moveCriterion(courseId, criterion.id, 'down'));
                    }}
                    aria-label="Move criterion down"
                  >
                    <Icon name="chevron-down" className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selectedId === criterion.id) setSelectedId(null);
                      runAndRefresh(deleteCriterion(courseId, criterion.id), 'Criterion deleted');
                    }}
                    aria-label="Delete criterion"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex justify-end">
          <button type="button" className="btn-primary btn-sm" onClick={() => setSelectedId(null)}>
            + Add criterion
          </button>
        </div>
        <CriterionForm
          key={editing?.id ?? `new-${formResetKey}`}
          courseId={courseId}
          existing={editing}
          onSaved={(id) => {
            setSelectedId(id);
            setFormResetKey((k) => k + 1);
            toast.success('Criterion saved');
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}

function SessionsPanel({
  sessions,
  onSchedule,
  onCancel,
}: {
  sessions: CourseSessionForAdmin[];
  onSchedule: () => void;
  onCancel: (sessionId: string) => void;
}) {
  return (
    <div className="panel">
      <div className="flex items-center justify-between" style={{ marginBottom: 14 }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14.5 }}>Upcoming sessions</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
            Virtual classes scheduled for this course. Enrolled learners see these on their own
            Calendar.
          </div>
        </div>
        <Button onClick={onSchedule}>
          <Icon name="plus" className="size-4" />
          Schedule session
        </Button>
      </div>
      {sessions.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          No sessions scheduled yet.
        </p>
      ) : (
        sessions.map((session) => (
          <div
            key={session.id}
            className="flex items-center gap-3"
            style={{ padding: '10px 0', borderTop: '1px solid var(--nfcap-border)' }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>{session.title}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                {session.startsAt.toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {session.cohortName ? ` · ${session.cohortName}` : ' · All enrolled learners'}
                {session.recurrenceGroupId ? ' · weekly series' : ''}
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => onCancel(session.id)}>
              Cancel
            </Button>
          </div>
        ))
      )}
    </div>
  );
}

function ScheduleSessionDialog({
  cohortOptions,
  onClose,
  onSubmit,
}: {
  cohortOptions: CohortOption[];
  onClose: () => void;
  onSubmit: (input: {
    cohortId: string | null;
    type: 'VIRTUAL_CLASS';
    title: string;
    startsAt: string;
    durationMinutes: number;
    timezone: string;
    meetingLink: string;
    repeatWeeks: number | null;
  }) => void;
}) {
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [cohortId, setCohortId] = useState('');

  return (
    <Dialog open onClose={onClose} title="Schedule a virtual class">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          onSubmit({
            cohortId: cohortId && cohortId !== 'all' ? cohortId : null,
            type: 'VIRTUAL_CLASS',
            title: String(form.get('title') ?? ''),
            startsAt: String(form.get('startsAt') ?? ''),
            durationMinutes: Number(form.get('durationMinutes') ?? 0),
            timezone: String(
              form.get('timezone') ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
            ),
            meetingLink: String(form.get('meetingLink') ?? ''),
            repeatWeeks: repeatEnabled ? Number(form.get('repeatWeeks') ?? 0) : null,
          });
        }}
        className="flex flex-col gap-4"
      >
        <LabeledField label="Cohort">
          <Select value={cohortId} onValueChange={setCohortId}>
            <SelectTrigger>
              <SelectValue placeholder="All enrolled learners" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All enrolled learners</SelectItem>
              {cohortOptions.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </LabeledField>
        <LabeledField label="Title" htmlFor="sess-title">
          <Input id="sess-title" name="title" required />
        </LabeledField>
        <div className="flex gap-3">
          <LabeledField label="Date & time" htmlFor="sess-start">
            <Input id="sess-start" name="startsAt" type="datetime-local" required />
          </LabeledField>
          <LabeledField label="Duration (minutes)" htmlFor="sess-duration">
            <Input
              id="sess-duration"
              name="durationMinutes"
              type="number"
              min={1}
              defaultValue={60}
              required
            />
          </LabeledField>
        </div>
        <LabeledField label="Timezone" htmlFor="sess-tz">
          <Input
            id="sess-tz"
            name="timezone"
            defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}
            required
          />
        </LabeledField>
        <LabeledField
          label="Meeting link"
          htmlFor="sess-link"
          hint="Plain URL — no provider integration in this version."
        >
          <Input id="sess-link" name="meetingLink" type="url" required />
        </LabeledField>
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={repeatEnabled}
              onChange={(e) => setRepeatEnabled(e.target.checked)}
            />
            Repeat weekly
          </label>
          {repeatEnabled && (
            <LabeledField label="For how many weeks" htmlFor="sess-repeat">
              <Input
                id="sess-repeat"
                name="repeatWeeks"
                type="number"
                min={2}
                max={52}
                defaultValue={6}
              />
            </LabeledField>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Schedule</Button>
        </div>
      </form>
    </Dialog>
  );
}

function CriterionForm({
  courseId,
  existing,
  onSaved,
}: {
  courseId: string;
  existing: AssessmentCriterion | null;
  onSaved: (id: string | null) => void;
}) {
  const [title, setTitle] = useState(existing?.title ?? '');
  const [guidance, setGuidance] = useState(existing?.guidance ?? '');
  const [photoRequired, setPhotoRequired] = useState(existing?.photoRequired ?? true);
  const [mandatoryForCertification, setMandatoryForCertification] = useState(
    existing?.mandatoryForCertification ?? true,
  );
  const [submitting, setSubmitting] = useState(false);

  const valid = title.trim().length > 0 && guidance.trim().length > 0;

  return (
    <div className="panel">
      <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 10 }}>
        {existing ? 'Edit criterion' : 'Add criterion'}
      </div>
      <label className="field-label" htmlFor="criterion-title">
        Criterion name
      </label>
      <input
        id="criterion-title"
        className="field-input"
        style={{ marginBottom: 12 }}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="e.g. Correct PPE worn"
      />
      <label className="field-label" htmlFor="criterion-guidance">
        Instructions to learner
      </label>
      <textarea
        id="criterion-guidance"
        className="field-textarea"
        style={{ marginBottom: 12 }}
        value={guidance}
        onChange={(e) => setGuidance(e.target.value)}
        placeholder="What the trainee's photo or description must show to satisfy this criterion."
      />
      <label className="field-label" htmlFor="criterion-evidence-type">
        Evidence type
      </label>
      <Select
        value={photoRequired ? 'photo' : 'description'}
        onValueChange={(v) => setPhotoRequired(v === 'photo')}
      >
        <SelectTrigger id="criterion-evidence-type" className="w-full" style={{ marginBottom: 12 }}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="photo">Photo</SelectItem>
          <SelectItem value="description">Description only</SelectItem>
        </SelectContent>
      </Select>
      <label
        className="flex items-center gap-2 text-sm"
        style={{ color: 'var(--ink-muted)', marginBottom: 16 }}
      >
        <input
          type="checkbox"
          className="field-checkbox"
          checked={mandatoryForCertification}
          onChange={(e) => setMandatoryForCertification(e.target.checked)}
        />
        Required for certification
      </label>
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="btn-primary btn-sm"
          disabled={!valid || submitting}
          onClick={async () => {
            setSubmitting(true);
            const fields = {
              title: title.trim(),
              guidance: guidance.trim(),
              photoRequired,
              mandatoryForCertification,
            };
            if (existing) {
              await updateCriterion(courseId, existing.id, fields);
              onSaved(existing.id);
            } else {
              await addCriterion(courseId, fields);
              onSaved(null);
            }
            setSubmitting(false);
          }}
        >
          Save
        </button>
        {existing && (
          <button type="button" className="btn-secondary btn-sm" onClick={() => onSaved(null)}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

function SectionDialog({
  initialTitle,
  onClose,
  onSubmit,
}: {
  initialTitle?: string;
  onClose: () => void;
  onSubmit: (title: string) => void;
}) {
  const isEdit = initialTitle !== undefined;
  const [title, setTitle] = useState(initialTitle ?? '');
  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Rename section' : 'Add section'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!title.trim()}
            onClick={() => {
              onSubmit(title.trim());
              onClose();
            }}
          >
            {isEdit ? 'Save' : 'Add section'}
          </Button>
        </>
      }
    >
      <LabeledField label="Section title" htmlFor="section-title">
        <Input
          id="section-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Finishing Techniques"
          autoFocus
        />
      </LabeledField>
    </Dialog>
  );
}

function QuestionDialog({
  initial,
  onClose,
  onSubmit,
}: {
  initial?: QuizQuestion;
  onClose: () => void;
  onSubmit: (question: { prompt: string; options: string[]; correctIndex: number }) => void;
}) {
  const [prompt, setPrompt] = useState(initial?.prompt ?? '');
  const [options, setOptions] = useState<string[]>(initial?.options ?? ['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState(initial?.correctIndex ?? 0);

  const valid = prompt.trim().length > 0 && options.every((o) => o.trim().length > 0);

  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? 'Edit question' : 'Add question'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!valid}
            onClick={() => {
              onSubmit({
                prompt: prompt.trim(),
                options: options.map((o) => o.trim()),
                correctIndex,
              });
              onClose();
            }}
          >
            {initial ? 'Save' : 'Add question'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <LabeledField label="Question prompt" htmlFor="question-prompt">
          <Textarea
            id="question-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. What PPE is required before operating a floor grinder?"
            autoFocus
          />
        </LabeledField>
        <LabeledField
          label="Answer options"
          hint="Select the radio button next to the correct answer."
        >
          <div className="flex flex-col gap-2">
            {options.map((option, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="correct-option"
                  checked={correctIndex === i}
                  onChange={() => setCorrectIndex(i)}
                  className="size-4 shrink-0 text-primary focus:ring-2 focus:ring-primary/20"
                  aria-label={`Option ${i + 1} is correct`}
                />
                <Input
                  value={option}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((o, oi) => (oi === i ? e.target.value : o)))
                  }
                  placeholder={`Option ${i + 1}`}
                />
              </div>
            ))}
          </div>
        </LabeledField>
      </div>
    </Dialog>
  );
}

/** Reuse-across-courses entry point into the shared question bank (Quiz Bank, `/admin/quiz-bank`)
 * — previously the only way to attach an existing question to a course was to go there and use
 * its own "Attach" dropdown; this lets an admin do it straight from the course's own Knowledge
 * Assessment screen instead, via the same `attachExistingQuestion` action. */
function QuestionBankPickerDialog({
  bankQuestions,
  attachedQuestionIds,
  onClose,
  onAttach,
}: {
  bankQuestions: BankQuestion[];
  attachedQuestionIds: Set<string>;
  onClose: () => void;
  onAttach: (questionId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const available = bankQuestions.filter((q) => !attachedQuestionIds.has(q.id));
  const q = search.trim().toLowerCase();
  const filtered = q
    ? available.filter((item) => item.prompt.toLowerCase().includes(q))
    : available;

  return (
    <Dialog open onClose={onClose} title="Choose from Quiz Bank">
      <div className="flex flex-col gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search questions..."
          aria-label="Search quiz bank"
          autoFocus
        />
        {available.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every bank question is already attached to this course.
          </p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">No questions match that search.</p>
        ) : (
          <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto">
            {filtered.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-foreground">{item.prompt}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.attachedCourses.length > 0
                      ? `Used in: ${item.attachedCourses.map((c) => c.title).join(', ')}`
                      : 'Not attached to any course yet'}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onAttach(item.id)}>
                  Attach
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
