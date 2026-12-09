# Learner time tracking — idle detection

Added 2026-12-07, as a follow-up to the Learner Time Tracking feature (`LessonTimeSpent` model,
`recordLessonTime` action, `LessonPlayerView`'s heartbeat — built the same day, no Plane ticket
yet, same as the rest of the active local-tracking work referenced in `CLAUDE.md`).

## Problem

The heartbeat that logs time-on-task only checks `document.visibilityState === 'visible'` —
i.e. "the tab is in the foreground," not "the learner is doing anything." A student can open a
lesson, walk away, and come back an hour later with the tab still focused, and the whole idle
gap gets counted (bounded only by the existing 120s-per-tick clamp in `recordLessonTime`, which
limits damage per tick but not across many ticks).

## Research — how other LMS/time-tracking tools handle this

Checked the actual source of all 4 cloned reference repos (`c:\Users\manji\Projects\temp\`)
before writing this, not from memory:

- **Moodle** (`mod/lesson`): no idle detection at all. `lesson_timer.lessontime` is stamped on
  each page-navigation request; duration = `lessontime - starttime`. Tolerated because Moodle
  uses this as a soft completion gate ("must spend ≥ N minutes"), not a precise engagement metric.
- **OpenOlat**: doesn't track real duration in the first place — its course "activity" field is a
  decay-weighted relevance score for sorting, unrelated to idle time.
- **ever-gauzy**: the one reference that solves this properly, via a **native desktop agent**
  with OS-level keyboard/mouse hooks, reporting `keyboardPercentage`/`mousePercentage` per
  10-minute `TimeSlot` back to the server (`packages/contracts/src/lib/timesheet.model.ts`).
  Only possible because it leaves the browser sandbox entirely — a web page can't see
  system-wide input, only input inside its own tab.

Conclusion: a browser page's equivalent of ever-gauzy's technique is page-level activity
listeners (mouse/keyboard/scroll) with an idle timeout — binary (active/idle) rather than a
graded percentage, which is proportionate for engagement analytics rather than payroll-grade
billing. This makes NFCAP stricter than either reference LMS, both of which skip idle detection
entirely.

## Plan

1. **Track last-activity timestamp** in `LessonPlayerView.tsx` via a `useRef` (no re-renders) —
   updated by `mousemove`/`keydown`/`scroll`/`touchstart` listeners attached once per lesson
   mount (same effect that owns the heartbeat interval).
2. **Gate each heartbeat tick on two conditions**, not one:
   `document.visibilityState === 'visible'` **and**
   `Date.now() - lastActivityAt < IDLE_THRESHOLD_MS` (proposed: 60s — generous enough not to
   punish someone reading/watching without touching the mouse, short enough to catch "walked
   away").
3. **Stopwatch display** (`sessionSeconds`) only increments on ticks that pass both checks, so
   the live timer visibly pauses when idle — doubles as user-facing proof it's working.
4. **No schema/DB change** — same `recordLessonTime` action and clamp logic in
   `src/lib/actions/progress.ts`; this only changes when the client decides to call it.

## Verification

Open a lesson, let the stopwatch tick a few seconds, then stop touching the mouse/keyboard for
over 60s without switching tabs — the stopwatch should visibly stop advancing. Touch the mouse
again and it should resume.

## Deliberately out of scope for this pass

Per-video-playback detection (only count time while the lesson's own `<video>` element is
actually playing, not just "the tab is active"). Possible as a later increment; flagged, not
decided.

## Status

**Planned, not yet built.**
