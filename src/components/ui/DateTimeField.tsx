'use client';

import { useState } from 'react';
import { Popover } from 'radix-ui';
import { CalendarDays, Clock } from 'lucide-react';
import { DayPicker, type DropdownProps } from 'react-day-picker';
import 'react-day-picker/style.css';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';

const pad = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
// shortcut: 5-minute steps only, widen if a user needs exact minutes.
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

/** Month/year caption dropdowns as Radix Selects; the library's own are native <select>s whose list CSS can't style. */
function CaptionDropdown({ options, value, onChange, 'aria-label': label }: DropdownProps) {
  return (
    <Select
      value={String(value)}
      // DayPicker's handler expects a select change event; only target.value is read.
      onValueChange={(v) =>
        onChange?.({ target: { value: v } } as React.ChangeEvent<HTMLSelectElement>)
      }
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options?.map((o) => (
          <SelectItem key={o.value} value={String(o.value)} disabled={o.disabled}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Parses `yyyy-MM-ddTHH:mm` (the datetime-local format) as local time. */
function parse(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}

function format(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Drop-in for `<input type="datetime-local">` without the browser's native picker: same
 * `yyyy-MM-ddTHH:mm` value, submitted through a hidden input so FormData callers are unchanged.
 */
export function DateTimeField({
  id,
  name,
  defaultValue = '',
  required,
  value: controlledValue,
  onChange,
  part = 'both',
}: {
  id: string;
  name: string;
  defaultValue?: string;
  required?: boolean;
  /** Controlled mode: `yyyy-MM-ddTHH:mm` or ''. Omit for the original uncontrolled behaviour. */
  value?: string;
  onChange?: (value: string) => void;
  /** 'date' / 'time' render only that half of the picker (pair two fields on one value). */
  part?: 'both' | 'date' | 'time';
}) {
  const [inner, setInner] = useState<Date | null>(parse(defaultValue));
  const value = controlledValue === undefined ? inner : parse(controlledValue);
  const setValue = (d: Date | null) => {
    setInner(d);
    onChange?.(d ? format(d) : '');
  };
  const [open, setOpen] = useState(false);

  const hour12 = value ? value.getHours() % 12 || 12 : 9;
  const pm = value ? value.getHours() >= 12 : false;
  const minute = value ? (Math.round(value.getMinutes() / 5) * 5) % 60 : 0;

  const set = (day: Date, h12: number, min: number, isPm: boolean) =>
    setValue(
      new Date(day.getFullYear(), day.getMonth(), day.getDate(), (h12 % 12) + (isPm ? 12 : 0), min),
    );

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      {/* Invisible text input (not type=hidden) so `required` still triggers browser validation. */}
      <input
        name={name}
        value={value ? format(value) : ''}
        required={required}
        tabIndex={-1}
        aria-hidden
        readOnly
        style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', height: 0, width: 0 }}
      />
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          className="field-input"
          disabled={part === 'time' && !value}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            textAlign: 'left',
            cursor: 'pointer',
            color: value ? undefined : 'var(--ink-muted)',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {value
              ? value.toLocaleString(
                  'en-US',
                  part === 'date'
                    ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
                    : part === 'time'
                      ? { hour: 'numeric', minute: '2-digit' }
                      : {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        },
                )
              : part === 'date'
                ? 'Select date'
                : part === 'time'
                  ? 'Select time'
                  : 'Select date & time'}
          </span>
          {part === 'time' ? (
            <Clock size={18} aria-hidden style={{ flex: 'none', color: 'var(--ink-muted)' }} />
          ) : (
            <CalendarDays
              size={18}
              aria-hidden
              style={{ flex: 'none', color: 'var(--ink-muted)' }}
            />
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="dtf-pop"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {part !== 'time' && (
            <DayPicker
              mode="single"
              captionLayout="dropdown"
              components={{ Dropdown: CaptionDropdown }}
              startMonth={new Date(new Date().getFullYear() - 2, 0)}
              endMonth={new Date(new Date().getFullYear() + 10, 11)}
              selected={value ?? undefined}
              defaultMonth={value ?? undefined}
              onSelect={(day) => day && set(day, hour12, minute, pm)}
            />
          )}
          {part !== 'date' && (
            <div className="dtf-time">
              <Select
                value={String(hour12)}
                onValueChange={(v) => set(value ?? new Date(), +v, minute, pm)}
              >
                <SelectTrigger aria-label="Hour">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HOURS.map((h) => (
                    <SelectItem key={h} value={String(h)}>
                      {h}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span>:</span>
              <Select
                value={String(minute)}
                onValueChange={(v) => set(value ?? new Date(), hour12, +v, pm)}
              >
                <SelectTrigger aria-label="Minute">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MINUTES.map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {pad(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={pm ? 'PM' : 'AM'}
                onValueChange={(v) => set(value ?? new Date(), hour12, minute, v === 'PM')}
              >
                <SelectTrigger aria-label="AM or PM">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="AM">AM</SelectItem>
                  <SelectItem value="PM">PM</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="dtf-actions">
            {part === 'time' ? (
              <span />
            ) : (
              <button type="button" onClick={() => setValue(null)}>
                Clear
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
