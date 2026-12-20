'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import 'temporal-polyfill/global';
import { Temporal } from 'temporal-polyfill';
import { useNextCalendarApp, ScheduleXCalendar } from '@schedule-x/react';
import {
  createViewDay,
  createViewWeek,
  createViewMonthGrid,
  createViewList,
} from '@schedule-x/calendar';
import { createEventsServicePlugin } from '@schedule-x/events-service';
import '@schedule-x/theme-default/dist/index.css';
import { Icon } from '@/components/icons';
import { Button, Dialog, Field, Input, Textarea, SegmentedToggle } from '@/components/ui';
import { DateTimeField } from '@/components/ui/DateTimeField';
import { getCalendarEventsForRange } from '@/lib/actions/calendar';
import {
  createPersonalCalendarEvent,
  updatePersonalCalendarEvent,
  deletePersonalCalendarEvent,
  type ActionResult,
} from '@/lib/actions/personalCalendarEvents';
import type { CalendarEvent, CalendarEventSource } from '@/lib/data/calendar';

const SOURCE_LABEL: Record<CalendarEventSource, string> = {
  SESSION: 'Class',
  APPOINTMENT: 'Appointment',
  DEADLINE: 'Deadline',
  PERSONAL: 'Personal',
};

const SOURCE_TAG_STYLE: Record<CalendarEventSource, { bg: string; ink: string }> = {
  SESSION: { bg: 'var(--cal-class-bg)', ink: 'var(--cal-class-ink)' },
  APPOINTMENT: { bg: 'var(--cal-appt-bg)', ink: 'var(--cal-appt-ink)' },
  DEADLINE: { bg: 'var(--cal-deadline-bg)', ink: 'var(--cal-deadline-ink)' },
  PERSONAL: { bg: 'var(--cal-personal-bg)', ink: 'var(--cal-personal-ink)' },
};

function formatDay(d: Date) {
  return {
    mon: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: d.toLocaleDateString('en-US', { day: 'numeric' }),
  };
}

function formatTimeRange(event: CalendarEvent) {
  if (event.allDay) return 'All day';
  const start = event.startsAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (!event.endsAt) return start;
  const end = event.endsAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${start} – ${end}`;
}

function toLocalInputValue(d: Date | null): string {
  if (!d) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

const CALENDAR_TZ = Temporal.Now.timeZoneId();

function toPlainDate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return Temporal.PlainDate.from(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
}

function toZonedDateTime(d: Date) {
  return Temporal.Instant.fromEpochMilliseconds(d.getTime()).toZonedDateTimeISO(CALENDAR_TZ);
}

// Schedule-X requires both start and end; FullCalendar allowed an open-ended end.
function toSxEvent(e: CalendarEvent) {
  const endSource =
    e.endsAt ?? (e.allDay ? e.startsAt : new Date(e.startsAt.getTime() + 30 * 60 * 1000));
  return {
    id: e.id,
    title: e.title,
    start: e.allDay ? toPlainDate(e.startsAt) : toZonedDateTime(e.startsAt),
    end: e.allDay ? toPlainDate(endSource) : toZonedDateTime(endSource),
    _options: { additionalClasses: [`cal-evt-${e.source.toLowerCase()}`] },
  };
}

// Schedule-X's onRangeUpdate gives Temporal values (PlainDate or ZonedDateTime, undocumented
// which) whose `.toString()` is always ISO-date-prefixed; strip any `[Zone]` suffix so
// `new Date(...)` can parse it.
function sxRangeBoundToJs(value: unknown): Date {
  return new Date(String(value).replace(/\[.*\]$/, ''));
}

type PersonalEventDialogState =
  { mode: 'add'; startsAt?: Date } | { mode: 'edit'; event: CalendarEvent };

export function CalendarView({
  initialEvents,
  initialFrom,
  initialTo,
}: {
  initialEvents: CalendarEvent[];
  initialFrom: Date;
  initialTo: Date;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [events, setEvents] = useState(initialEvents);
  const [loadedRange, setLoadedRange] = useState({ from: initialFrom, to: initialTo });
  const [personalDialog, setPersonalDialog] = useState<PersonalEventDialogState | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [month, setMonth] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [detail, setDetail] = useState<CalendarEvent | null>(null);

  // `useState(initialEvents)` only seeds state on first mount — `router.refresh()` re-runs the
  // server page and passes a new `initialEvents` array, but a mounted client component never
  // re-reads its own initial useState value from a changed prop. Without this, an add/edit/delete
  // of a personal event would never show up in the list until a hard reload. Adjusting state
  // during render (React's documented pattern for this) rather than in an effect, which would
  // cause an extra render pass.
  const [prevInitialEvents, setPrevInitialEvents] = useState(initialEvents);
  if (initialEvents !== prevInitialEvents) {
    setPrevInitialEvents(initialEvents);
    setEvents(initialEvents);
    setLoadedRange({ from: initialFrom, to: initialTo });
  }

  const upcoming = useMemo(() => {
    const now = new Date();
    return events.filter((e) => e.startsAt >= now).slice(0, 10);
  }, [events]);

  const shown = useMemo(
    () => (selectedDay ? events.filter((e) => sameDay(e.startsAt, selectedDay)) : upcoming),
    [events, upcoming, selectedDay],
  );

  const sourcesByDay = useMemo(() => {
    const map = new Map<string, CalendarEventSource[]>();
    for (const e of events) {
      const key = dayKey(e.startsAt);
      const list = map.get(key) ?? [];
      if (!list.includes(e.source)) list.push(e.source);
      map.set(key, list);
    }
    return map;
  }, [events]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      const key = dayKey(e.startsAt);
      map.set(key, [...(map.get(key) ?? []), e]);
    }
    return map;
  }, [events]);

  const monthCells = useMemo(() => {
    const lead = month.getDay();
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const total = Math.ceil((lead + daysInMonth) / 7) * 7;
    return Array.from(
      { length: total },
      (_, i) => new Date(month.getFullYear(), month.getMonth(), i - lead + 1),
    );
  }, [month]);

  function goToMonth(next: Date) {
    setMonth(next);
    setSelectedDay(null);
    const from = next;
    const to = new Date(next.getFullYear(), next.getMonth() + 1, 1);
    if (from >= loadedRange.from && to <= loadedRange.to) return;
    startTransition(async () => {
      const fresh = await getCalendarEventsForRange(from, to);
      setEvents(fresh);
      setLoadedRange({ from, to });
    });
  }

  // useNextCalendarApp builds the calendar once; these refs let its callbacks (closed over that
  // first render) always read current state instead of stale values from creation time.
  const eventsRef = useRef(events);
  const loadedRangeRef = useRef(loadedRange);
  useEffect(() => {
    eventsRef.current = events;
    loadedRangeRef.current = loadedRange;
  });

  const eventsServicePlugin = useMemo(() => createEventsServicePlugin(), []);
  const calendar = useNextCalendarApp({
    views: [createViewWeek(), createViewMonthGrid(), createViewDay(), createViewList()],
    defaultView: 'week',
    events: events.map(toSxEvent),
    plugins: [eventsServicePlugin],
    callbacks: {
      onEventClick(calendarEvent: { id: string | number }) {
        const event = eventsRef.current.find((e) => e.id === calendarEvent.id);
        if (!event) return;
        if (event.editable) {
          setPersonalDialog({ mode: 'edit', event });
          return;
        }
        if (event.meetingLink) {
          window.open(event.meetingLink, '_blank', 'noopener,noreferrer');
          return;
        }
        if (event.href) router.push(event.href);
      },
      onClickDateTime(dateTime: { epochMilliseconds: number }) {
        setPersonalDialog({ mode: 'add', startsAt: new Date(dateTime.epochMilliseconds) });
      },
      onRangeUpdate(range: { start: unknown; end: unknown }) {
        const from = sxRangeBoundToJs(range.start);
        const to = sxRangeBoundToJs(range.end);
        if (from >= loadedRangeRef.current.from && to <= loadedRangeRef.current.to) return;
        startTransition(async () => {
          const fresh = await getCalendarEventsForRange(from, to);
          setEvents(fresh);
          setLoadedRange({ from, to });
        });
      },
    },
  });

  useEffect(() => {
    eventsServicePlugin.set(events.map(toSxEvent));
  }, [events, eventsServicePlugin]);

  function runAction(action: Promise<ActionResult>, successMessage: string, onDone?: () => void) {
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

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 16,
          marginBottom: 24,
        }}
      >
        <div>
          <div
            style={{
              fontSize: 26,
              fontWeight: 700,
              fontFamily: 'var(--font-display)',
              letterSpacing: '-0.01em',
            }}
          >
            Calendar
          </div>
          <div style={{ fontSize: 13.5, color: 'var(--ink-muted)', marginTop: 4 }}>
            Classes, WIOA appointments, deadlines, and your own reminders — in one place.
          </div>
        </div>
        <Button onClick={() => setPersonalDialog({ mode: 'add' })}>
          <Icon name="plus" className="size-4" />
          Add event
        </Button>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 20,
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <SegmentedToggle
          options={[
            { value: 'list', label: 'Upcoming list' },
            { value: 'grid', label: 'Full calendar' },
          ]}
          value={view}
          onChange={setView}
        />
        <div className="cal-legend">
          {(['SESSION', 'APPOINTMENT', 'DEADLINE', 'PERSONAL'] as const).map((source) => (
            <span
              key={source}
              style={{
                background: SOURCE_TAG_STYLE[source].bg,
                color: SOURCE_TAG_STYLE[source].ink,
              }}
            >
              {SOURCE_LABEL[source]}
            </span>
          ))}
        </div>
      </div>

      {view === 'list' ? (
        <div className="cal-stage">
          <div className="cal-split">
            <div className="cal-split-left">
              <div className="cal-month-head">
                <h2>
                  {month.toLocaleDateString('en-US', { month: 'long' })}{' '}
                  <span>{month.getFullYear()}</span>
                </h2>
                <div className="cal-month-nav">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() =>
                      goToMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
                    }
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const n = new Date();
                      goToMonth(new Date(n.getFullYear(), n.getMonth(), 1));
                    }}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() =>
                      goToMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
                    }
                  >
                    ›
                  </button>
                </div>
              </div>
              <div className="cal-month-grid">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="cal-dow">
                    {w}
                  </span>
                ))}
                {monthCells.map((day) => {
                  const outside = day.getMonth() !== month.getMonth();
                  const selected = selectedDay !== null && sameDay(day, selectedDay);
                  const sources = (sourcesByDay.get(dayKey(day)) ?? []).slice(0, 3);
                  const dayEvents = eventsByDay.get(dayKey(day)) ?? [];
                  // A day with events takes its first event type's colour (the dots show the rest).
                  const tint =
                    !selected && sources.length > 0 ? SOURCE_TAG_STYLE[sources[0]].ink : null;
                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      aria-pressed={selected}
                      aria-label={day.toLocaleDateString('en-US', {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                      })}
                      className={`cal-day${day.getDay() === 0 ? ' tip-l' : day.getDay() === 6 ? ' tip-r' : ''}${outside ? ' out' : ''}${selected ? ' sel' : ''}${sameDay(day, new Date()) ? ' today' : ''}`}
                      onClick={() => setSelectedDay(selected ? null : day)}
                      style={
                        tint
                          ? {
                              background: `color-mix(in srgb, ${tint} 16%, white)`,
                              color: tint,
                              fontWeight: 700,
                            }
                          : undefined
                      }
                    >
                      <span>{day.getDate()}</span>
                      {dayEvents.length > 0 && (
                        <span className="cal-tip" role="tooltip">
                          {dayEvents.slice(0, 4).map((e) => (
                            <span key={e.id} className="cal-tip-row">
                              <i style={{ background: SOURCE_TAG_STYLE[e.source].ink }} />
                              <b>{e.title}</b>
                              <small>
                                {SOURCE_LABEL[e.source]} · {formatTimeRange(e)}
                              </small>
                            </span>
                          ))}
                          {dayEvents.length > 4 && <small>+{dayEvents.length - 4} more</small>}
                        </span>
                      )}
                      <span className="cal-dots">
                        {sources.map((src) => (
                          <i
                            key={src}
                            style={{ background: selected ? '#fff' : SOURCE_TAG_STYLE[src].ink }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="cal-split-right">
              <div className="cal-right-head">
                <h2>
                  {selectedDay
                    ? selectedDay.toLocaleDateString('en-US', {
                        weekday: 'long',
                        month: 'short',
                        day: 'numeric',
                      })
                    : 'Your events'}
                </h2>
                {selectedDay && (
                  <button type="button" className="cal-clear" onClick={() => setSelectedDay(null)}>
                    Show all upcoming
                  </button>
                )}
              </div>
              {shown.length === 0 ? (
                <p style={{ fontSize: 13.5, color: 'var(--ink-muted)', padding: '12px 4px' }}>
                  {selectedDay ? 'Nothing on this day.' : 'Nothing coming up.'}
                </p>
              ) : (
                shown.map((event) => {
                  const { mon, day } = formatDay(event.startsAt);
                  const tag = SOURCE_TAG_STYLE[event.source];
                  return (
                    <div className="calrow" key={event.id}>
                      <div className="caldate">
                        <div className="mon">{mon}</div>
                        <div className="day">{day}</div>
                      </div>
                      <div className="calbar" style={{ background: tag.ink }} />
                      <div className="calrow-mid">
                        <div className="calrow-title">{event.title}</div>
                        <div className="calrow-sub">
                          <Icon name="clock" className="size-3" />
                          {formatTimeRange(event)}
                        </div>
                      </div>
                      <span className="srctag" style={{ background: tag.bg, color: tag.ink }}>
                        {SOURCE_LABEL[event.source]}
                      </span>
                      <div className="calrow-actions">
                        <Button variant="secondary" size="sm" onClick={() => setDetail(event)}>
                          Details
                        </Button>
                        {event.meetingLink && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() =>
                              window.open(event.meetingLink!, '_blank', 'noopener,noreferrer')
                            }
                          >
                            Join link
                          </Button>
                        )}
                        {!event.meetingLink && event.href && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => router.push(event.href!)}
                          >
                            View
                          </Button>
                        )}
                        {event.editable && (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              aria-label="Edit"
                              className="iconbtn-sm"
                              onClick={() => setPersonalDialog({ mode: 'edit', event })}
                            >
                              <Icon name="edit" className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete"
                              className="iconbtn-sm"
                              onClick={() => setConfirmDeleteId(event.id)}
                            >
                              <Icon name="trash" className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="panel sx-calendar-panel" style={{ padding: 0, overflow: 'hidden' }}>
          <ScheduleXCalendar calendarApp={calendar} />
        </div>
      )}

      <PersonalEventDialog
        state={personalDialog}
        onClose={() => setPersonalDialog(null)}
        onCreate={(input) =>
          runAction(createPersonalCalendarEvent(input), 'Event added', () =>
            setPersonalDialog(null),
          )
        }
        onUpdate={(id, input) =>
          runAction(updatePersonalCalendarEvent(id, input), 'Event updated', () =>
            setPersonalDialog(null),
          )
        }
      />

      <EventDetailDialog event={detail} onClose={() => setDetail(null)} />

      <Dialog
        open={confirmDeleteId !== null}
        onClose={() => setConfirmDeleteId(null)}
        title="Delete event?"
        description="This personal event will be permanently removed."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDeleteId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                confirmDeleteId &&
                runAction(
                  deletePersonalCalendarEvent(confirmDeleteId.replace('personal-', '')),
                  'Event deleted',
                  () => setConfirmDeleteId(null),
                )
              }
            >
              Delete
            </Button>
          </>
        }
      />
    </div>
  );
}

function EventDetailDialog({
  event,
  onClose,
}: {
  event: CalendarEvent | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const tag = event ? SOURCE_TAG_STYLE[event.source] : null;
  return (
    <Dialog open={event !== null} onClose={onClose} title={event?.title ?? ''}>
      {event && tag && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 14 }}>
          <span
            className="srctag"
            style={{ background: tag.bg, color: tag.ink, alignSelf: 'flex-start' }}
          >
            {SOURCE_LABEL[event.source]}
          </span>
          <div>
            <div style={{ fontWeight: 600 }}>
              {event.startsAt.toLocaleDateString('en-US', {
                weekday: 'long',
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}
            </div>
            <div style={{ color: 'var(--ink-muted)', marginTop: 2 }}>{formatTimeRange(event)}</div>
          </div>
          {event.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{event.notes}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            {event.meetingLink && (
              <Button
                onClick={() => window.open(event.meetingLink!, '_blank', 'noopener,noreferrer')}
              >
                Join link
              </Button>
            )}
            {!event.meetingLink && event.href && (
              <Button onClick={() => router.push(event.href!)}>View</Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function PersonalEventDialog({
  state,
  onClose,
  onCreate,
  onUpdate,
}: {
  state: PersonalEventDialogState | null;
  onClose: () => void;
  onCreate: (input: {
    title: string;
    startsAt: string;
    endsAt: string | null;
    notes: string | null;
  }) => void;
  onUpdate: (
    id: string,
    input: { title: string; startsAt: string; endsAt: string | null; notes: string | null },
  ) => void;
}) {
  const editing = state?.mode === 'edit' ? state.event : null;
  const defaultStart =
    state?.mode === 'add' ? (state.startsAt ?? null) : (editing?.startsAt ?? null);

  return (
    <Dialog
      key={editing?.id ?? (state?.mode === 'add' ? 'add' : 'closed')}
      open={state !== null}
      onClose={onClose}
      title={editing ? 'Edit personal event' : 'Add personal event'}
      className="sm:max-w-xl"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const input = {
            title: String(form.get('title') ?? ''),
            startsAt: String(form.get('startsAt') ?? ''),
            endsAt: form.get('endsAt') ? String(form.get('endsAt')) : null,
            notes: form.get('notes') ? String(form.get('notes')) : null,
          };
          if (editing) onUpdate(editing.id.replace('personal-', ''), input);
          else onCreate(input);
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      >
        <Field label="Title" htmlFor="pce-title">
          <Input id="pce-title" name="title" defaultValue={editing?.title} required />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Start" htmlFor="pce-start">
            <DateTimeField
              id="pce-start"
              name="startsAt"
              defaultValue={toLocalInputValue(defaultStart)}
              required
            />
          </Field>
          <Field label="End (optional)" htmlFor="pce-end">
            <DateTimeField
              id="pce-end"
              name="endsAt"
              defaultValue={toLocalInputValue(editing?.endsAt ?? null)}
            />
          </Field>
        </div>
        <Field label="Notes (optional)" htmlFor="pce-notes">
          <Textarea id="pce-notes" name="notes" rows={3} defaultValue={editing?.notes ?? ''} />
        </Field>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save event</Button>
        </div>
      </form>
    </Dialog>
  );
}
