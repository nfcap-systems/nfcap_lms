'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import { toast } from 'sonner';
import {
  bulkEnrollLearners,
  exportEvidenceReviewHistoryCsv,
  exportLearnersCsv,
  exportWioaCasesCsv,
  type BulkEnrollResult,
} from '@/lib/actions/data-io';
import { Button } from '@/components/admin-ui/button';
import { Input } from '@/components/admin-ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';
import { Checkbox } from '@/components/admin-ui/checkbox';
import { Icon } from '@/components/icons';
import { triggerDownload } from '@/lib/download';

type Step = 'config' | 'map' | 'issues' | 'import';
const STEPS: { key: Step; label: string }[] = [
  { key: 'config', label: 'Config' },
  { key: 'map', label: 'Map columns' },
  { key: 'issues', label: 'Fix issues' },
  { key: 'import', label: 'Import' },
];
const STEP_ORDER: Step[] = STEPS.map((s) => s.key);

type ColumnRole = 'name' | 'email' | 'pathway' | 'ignore';
const PREVIEW_ROWS = 8;

const TEMPLATE_CSV = 'name,email\nJane Trainee,jane@example.com\n';
const MAX_ROWS = 500;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_HEADER_GUESSES = ['name', 'full name', 'learner name', 'trainee name'];
const EMAIL_HEADER_GUESSES = ['email', 'email address', 'e-mail'];
const PATHWAY_HEADER_GUESSES = ['pathway'];

function downloadText(filename: string, content: string, mimeType = 'text/csv') {
  triggerDownload(new Blob([content], { type: mimeType }), filename);
}

/** Delimiter-aware CSV parser with quoted-field support ("" escapes an inner quote) — still no
 * multi-line quoted cells, which is enough for the flat, single-sheet rosters this import
 * targets; a real CSV library would be overkill. */
function parseCsv(text: string, delimiter = ','): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inQuotes) {
        if (c === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (c === '"') {
          inQuotes = false;
        } else {
          cur += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === delimiter) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
    }
    cells.push(cur.trim());
    return cells;
  };
  const [header, ...dataLines] = lines;
  return { headers: parseLine(header), rows: dataLines.map(parseLine) };
}

/** Picks whichever of , ; or tab appears most in the header line — used by "Detect CSV type". */
function sniffDelimiter(text: string): string {
  const headerLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  let best = ',';
  let bestCount = -1;
  for (const candidate of [',', ';', '\t']) {
    const count = headerLine.split(candidate).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = candidate;
    }
  }
  return best;
}

/** A public Google Sheet's "export?format=csv" URL, built from any of its share-link forms. */
function sheetUrlToCsvExportUrl(url: string): string | null {
  const match = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) return null;
  const gidMatch = url.match(/[?#&]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : '0';
  return `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=csv&gid=${gid}`;
}

function guessColumn(headers: string[], candidates: string[]): string | null {
  const lower = headers.map((h) => h.toLowerCase());
  for (const candidate of candidates) {
    const idx = lower.indexOf(candidate);
    if (idx !== -1) return headers[idx];
  }
  return null;
}

function initialRoles(headers: string[]): Record<string, ColumnRole> {
  const nameCol = guessColumn(headers, NAME_HEADER_GUESSES);
  const emailCol = guessColumn(headers, EMAIL_HEADER_GUESSES);
  const pathwayCol = guessColumn(headers, PATHWAY_HEADER_GUESSES);
  const roles: Record<string, ColumnRole> = {};
  for (const h of headers) {
    roles[h] =
      h === emailCol ? 'email' : h === nameCol ? 'name' : h === pathwayCol ? 'pathway' : 'ignore';
  }
  return roles;
}

type ValidatedRow = {
  rowNumber: number;
  name: string;
  email: string;
  pathway: string;
  error: string | null;
};

function validateRows(
  rows: string[][],
  headers: string[],
  nameColumn: string | null,
  emailColumn: string | null,
  pathwayColumn: string | null,
): ValidatedRow[] {
  if (!emailColumn) return [];
  const nameIdx = nameColumn ? headers.indexOf(nameColumn) : -1;
  const emailIdx = headers.indexOf(emailColumn);
  const pathwayIdx = pathwayColumn ? headers.indexOf(pathwayColumn) : -1;
  const seen = new Set<string>();

  return rows.map((cells, i) => {
    const name = nameIdx === -1 ? '' : (cells[nameIdx] ?? '').trim();
    const email = (cells[emailIdx] ?? '').trim();
    const pathway = pathwayIdx === -1 ? '' : (cells[pathwayIdx] ?? '').trim();
    const rowNumber = i + 2; // +1 for 1-indexing, +1 for the header row

    let error: string | null = null;
    if (!email) {
      error = 'No email address in this row';
    } else if (!EMAIL_PATTERN.test(email)) {
      error = `"${email}" doesn't look like a valid email address (e.g. name@example.com)`;
    } else if (seen.has(email.toLowerCase())) {
      error = `"${email}" appears more than once in this file — only the first row for it was kept`;
    } else {
      seen.add(email.toLowerCase());
    }

    return { rowNumber, name, email, pathway, error };
  });
}

const EXPORTS = [
  {
    key: 'learners',
    title: 'All learners (CSV)',
    description: 'Name, email, pathway, status',
    run: exportLearnersCsv,
    filename: 'learners.csv',
  },
  {
    key: 'evidence',
    title: 'Evidence review history (CSV)',
    description: 'All approve/reject decisions',
    run: exportEvidenceReviewHistoryCsv,
    filename: 'evidence-review-history.csv',
  },
  {
    key: 'wioa',
    title: 'WIOA funding cases (CSV)',
    description: 'Case status, board, dates',
    run: exportWioaCasesCsv,
    filename: 'wioa-funding-cases.csv',
  },
] as const;

function FileDropzone({
  accept,
  hint,
  promptLabel,
  fileName,
  meta,
  error,
  onFile,
  onClear,
}: {
  accept: string;
  hint: string;
  promptLabel: string;
  fileName: string | null;
  meta: string;
  error: string | null;
  onFile: (file: File) => void;
  onClear: () => void;
}) {
  return (
    <div>
      {error && (
        <div
          style={{
            marginBottom: 14,
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
            color: '#b91c1c',
            fontSize: 12.5,
          }}
        >
          <Icon name="alert-circle" className="h-4 w-4" style={{ marginTop: 1 }} />
          <div>{error}</div>
        </div>
      )}

      {!fileName || error ? (
        <label
          className="dropzone"
          style={{
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
            minHeight: 180,
            justifyContent: 'center',
          }}
        >
          <input
            type="file"
            accept={accept}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
            }}
          />
          <Icon
            name="upload"
            className="h-6 w-6"
            style={{ marginBottom: 6, color: 'var(--ink-muted)' }}
          />
          <div style={{ fontSize: 13.5 }}>{promptLabel}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{hint}</div>
        </label>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            border: '1px solid var(--nfcap-border)',
            borderRadius: 'var(--nfcap-radius-md)',
            padding: '12px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 36,
                height: 36,
                borderRadius: 'var(--nfcap-radius-md)',
                background: 'var(--surface-muted, #f3f4f6)',
                flexShrink: 0,
              }}
            >
              <Icon name="file-text" className="h-4 w-4" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontWeight: 600,
                  fontSize: 13.5,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {fileName}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{meta}</div>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={onClear}>
            Clear
          </Button>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        border: '1px solid var(--nfcap-border)',
        borderRadius: 'var(--nfcap-radius-md)',
        padding: '12px 14px',
      }}
    >
      <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{value}</div>
    </div>
  );
}

const cellStyle: CSSProperties = {
  padding: '8px 10px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: 220,
};

export function DataIoView() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [dataRows, setDataRows] = useState<string[][]>([]);
  const [columnRoles, setColumnRoles] = useState<Record<string, ColumnRole>>({});
  const [result, setResult] = useState<BulkEnrollResult | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [overLimit, setOverLimit] = useState(false);
  const [step, setStep] = useState<Step>('config');
  const [resultFilter, setResultFilter] = useState<'all' | 'enrolled' | 'flagged'>('all');
  const [source, setSource] = useState<'file' | 'sheet'>('file');
  const [sheetInput, setSheetInput] = useState('');
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [muteEmails, setMuteEmails] = useState(true);
  const [customDelimiters, setCustomDelimiters] = useState(false);
  const [delimiterOption, setDelimiterOption] = useState('');
  const [useCsvSniffer, setUseCsvSniffer] = useState(false);

  const emailColumn = headers.find((h) => columnRoles[h] === 'email') ?? null;
  const nameColumn = headers.find((h) => columnRoles[h] === 'name') ?? null;
  const pathwayColumn = headers.find((h) => columnRoles[h] === 'pathway') ?? null;

  const validated = useMemo(
    () => validateRows(dataRows, headers, nameColumn, emailColumn, pathwayColumn),
    [dataRows, headers, nameColumn, emailColumn, pathwayColumn],
  );
  const validRows = validated.filter((r) => !r.error);
  const errorRows = validated.filter((r) => r.error);
  const canMap = !!fileName && !overLimit;
  const canIssues = canMap && !!emailColumn;
  const mappedColumns = headers.filter((h) => columnRoles[h] !== 'ignore').length;

  const reset = () => {
    setFileName(null);
    setHeaders([]);
    setDataRows([]);
    setColumnRoles({});
    setResult(null);
    setOverLimit(false);
    setStep('config');
    setResultFilter('all');
    setSource('file');
    setSheetInput('');
    setSheetUrl(null);
    setSheetError(null);
  };
  // Import settings (mute emails, custom delimiters, sniffer) deliberately persist across
  // reset() — an admin importing several CSVs in a row expects them to stick, same as Frappe's.

  const resolveDelimiter = (text: string): string => {
    if (customDelimiters && delimiterOption.trim()) return delimiterOption.trim();
    if (useCsvSniffer) return sniffDelimiter(text);
    return ',';
  };

  const ingestCsv = (label: string, text: string) => {
    const { headers: parsedHeaders, rows } = parseCsv(text, resolveDelimiter(text));
    setFileName(label);
    setResult(null);
    if (rows.length > MAX_ROWS) {
      setOverLimit(true);
      setHeaders([]);
      setDataRows([]);
      return;
    }
    setOverLimit(false);
    setHeaders(parsedHeaders);
    setDataRows(rows);
    setColumnRoles(initialRoles(parsedHeaders));
  };

  const handleFile = async (file: File) => {
    const text = await file.text();
    ingestCsv(file.name, text);
  };

  const loadSheet = async () => {
    setSheetError(null);
    const exportUrl = sheetUrlToCsvExportUrl(sheetInput.trim());
    if (!exportUrl) {
      setSheetError('Enter a valid Google Sheets URL.');
      return;
    }
    setSheetLoading(true);
    try {
      const res = await fetch(exportUrl);
      if (!res.ok) {
        throw new Error(
          'Could not read this sheet. Make sure it is shared as "Anyone with the link".',
        );
      }
      const text = await res.text();
      ingestCsv(sheetInput.trim(), text);
      setSheetUrl(sheetInput.trim());
    } catch (e) {
      setSheetError(e instanceof Error ? e.message : 'Could not load this sheet.');
    } finally {
      setSheetLoading(false);
    }
  };

  const setColumnRole = (header: string, role: ColumnRole) => {
    setColumnRoles((prev) => {
      const next = { ...prev };
      if (role !== 'ignore') {
        for (const h of headers) if (next[h] === role) next[h] = 'ignore';
      }
      next[header] = role;
      return next;
    });
  };

  const runImport = async () => {
    setEnrolling(true);
    try {
      const outcome = await bulkEnrollLearners(
        validRows.map((r) => ({ name: r.name, email: r.email, pathway: r.pathway })),
        { notify: !muteEmails },
      );
      setResult(outcome);
      setResultFilter('all');
      toast.success(
        `Enrolled ${outcome.enrolledCount} learner${outcome.enrolledCount === 1 ? '' : 's'}${
          outcome.notFoundCount > 0 ? ` · ${outcome.notFoundCount} flagged` : ''
        }`,
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Bulk enroll failed.');
    } finally {
      setEnrolling(false);
    }
  };

  const resultRows = result
    ? result.outcomes.map((o, i) => ({
        row: validRows[i]?.rowNumber ?? i + 2,
        ...o,
      }))
    : [];
  const visibleResultRows = resultRows.filter((r) =>
    resultFilter === 'all'
      ? true
      : resultFilter === 'enrolled'
        ? r.status === 'enrolled'
        : r.status === 'not-found',
  );

  return (
    <div className="flex flex-col gap-4">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div>
          <div style={{ fontSize: 17, color: 'var(--ink-muted)', marginBottom: 20 }}>
            Data Import /{' '}
            <span style={{ color: 'var(--ink)', fontWeight: 600 }}>Bulk-enroll learners</span>
          </div>

          <ol
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 4,
              marginBottom: 16,
            }}
          >
            {STEPS.map((s, i) => {
              const active = step === s.key;
              const completed = STEP_ORDER.indexOf(step) > i;
              const locked =
                s.key === 'map'
                  ? !canMap
                  : s.key === 'issues' || s.key === 'import'
                    ? !canIssues
                    : false;
              return (
                <li
                  key={s.key}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}
                >
                  <button
                    type="button"
                    disabled={locked || active}
                    onClick={() => setStep(s.key)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      width: '100%',
                      textAlign: 'left',
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      cursor: locked || active ? 'default' : 'pointer',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: active ? 600 : 400,
                        color: active
                          ? 'var(--ink)'
                          : completed
                            ? 'var(--ink-muted)'
                            : 'var(--ink-faint, #9ca3af)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {s.label}
                    </span>
                    <span
                      style={{
                        display: 'block',
                        height: 3,
                        width: '100%',
                        borderRadius: 999,
                        background: active || completed ? 'var(--ink)' : 'var(--nfcap-border)',
                        transition: 'background-color 200ms',
                      }}
                    />
                  </button>
                </li>
              );
            })}
          </ol>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              border: '1px solid var(--nfcap-border)',
              borderRadius: 'var(--nfcap-radius-md)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '18px 20px', flex: 1 }}>
              {step === 'config' && (
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14 }}>
                    Import settings
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 24,
                      marginBottom: 20,
                      paddingBottom: 20,
                      borderBottom: '1px solid var(--nfcap-border)',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 4 }}>
                          Document Type
                        </div>
                        <Select value="learner" disabled>
                          <SelectTrigger
                            aria-label="Document Type"
                            title="This page only imports learner rosters — there's nothing else to pick."
                            style={{ width: '100%', fontWeight: 400 }}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="learner">Learner</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 4 }}>
                          Import Type
                        </div>
                        <Select value="enroll" disabled>
                          <SelectTrigger
                            aria-label="Import Type"
                            title="This importer only matches existing learner accounts by email — it never creates new accounts."
                            style={{ width: '100%', fontWeight: 400 }}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="enroll">Enroll existing records</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 13,
                          cursor: 'pointer',
                        }}
                      >
                        <Checkbox
                          checked={muteEmails}
                          onCheckedChange={(v) => setMuteEmails(v === true)}
                        />
                        Don&apos;t Send Emails
                      </label>
                      <div>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13,
                            cursor: 'pointer',
                          }}
                        >
                          <Checkbox
                            checked={customDelimiters}
                            onCheckedChange={(v) => setCustomDelimiters(v === true)}
                          />
                          Custom Delimiters
                        </label>
                        {customDelimiters && (
                          <Input
                            value={delimiterOption}
                            onChange={(e) => setDelimiterOption(e.target.value)}
                            placeholder="e.g. ;"
                            style={{ marginTop: 8, maxWidth: 120 }}
                          />
                        )}
                      </div>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 13,
                          cursor: 'pointer',
                        }}
                      >
                        <Checkbox
                          checked={useCsvSniffer}
                          onCheckedChange={(v) => setUseCsvSniffer(v === true)}
                        />
                        Detect CSV type
                      </label>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 14,
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 14 }}>Upload file</div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => downloadText('learner-import-template.csv', TEMPLATE_CSV)}
                    >
                      Download Template
                    </Button>
                  </div>

                  {!fileName && (
                    <div
                      style={{
                        display: 'flex',
                        gap: 20,
                        marginBottom: 14,
                        borderBottom: '1px solid var(--nfcap-border)',
                      }}
                    >
                      {(
                        [
                          ['file', 'upload', 'File upload'],
                          ['sheet', 'external-link', 'Google Sheet'],
                        ] as const
                      ).map(([key, icon, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSource(key)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 13,
                            fontWeight: 500,
                            padding: '0 0 10px',
                            background: 'none',
                            border: 'none',
                            borderBottom:
                              source === key ? '2px solid var(--ink)' : '2px solid transparent',
                            color: source === key ? 'var(--ink)' : 'var(--ink-muted)',
                            cursor: 'pointer',
                            marginBottom: -1,
                          }}
                        >
                          <Icon name={icon} className="h-3.5 w-3.5" />
                          {label}
                        </button>
                      ))}
                    </div>
                  )}

                  {source === 'file' ? (
                    <FileDropzone
                      accept=".csv"
                      promptLabel="Drag a CSV here, or click to browse"
                      hint={`.csv up to ${MAX_ROWS} rows`}
                      fileName={fileName}
                      meta={`CSV · ${dataRows.length} row${dataRows.length === 1 ? '' : 's'}`}
                      error={
                        overLimit
                          ? `${fileName} has more than ${MAX_ROWS} rows. Split it into smaller files and try again.`
                          : null
                      }
                      onFile={(file) => void handleFile(file)}
                      onClear={reset}
                    />
                  ) : fileName && !overLimit ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        border: '1px solid var(--nfcap-border)',
                        borderRadius: 'var(--nfcap-radius-md)',
                        padding: '12px 14px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <Icon
                          name="external-link"
                          className="h-4 w-4"
                          style={{ color: 'var(--ink-muted)', flexShrink: 0 }}
                        />
                        <a
                          href={sheetUrl ?? undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={sheetUrl ?? undefined}
                          style={{
                            fontSize: 13,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {sheetUrl}
                        </a>
                      </div>
                      <Button size="sm" variant="outline" onClick={reset}>
                        Clear
                      </Button>
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
                        Import from Google Sheets
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 10 }}>
                        Must be a publicly accessible Google Sheets URL ("Anyone with the link").
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <Input
                          value={sheetInput}
                          onChange={(e) => setSheetInput(e.target.value)}
                          placeholder="https://docs.google.com/spreadsheets/d/..."
                        />
                        <Button
                          size="sm"
                          disabled={sheetLoading || !sheetInput.trim()}
                          onClick={loadSheet}
                        >
                          {sheetLoading ? 'Loading…' : 'Load'}
                        </Button>
                      </div>
                      {(sheetError || overLimit) && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 8,
                            alignItems: 'flex-start',
                            color: '#b91c1c',
                            fontSize: 12.5,
                            marginTop: 10,
                          }}
                        >
                          <Icon name="alert-circle" className="h-4 w-4" style={{ marginTop: 1 }} />
                          <div>
                            {overLimit
                              ? `This sheet has more than ${MAX_ROWS} rows. Use a smaller range and try again.`
                              : sheetError}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {step === 'map' && (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      marginBottom: 14,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>Map columns</div>
                      <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                        Map each file column to Name or Email.
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                      {dataRows.length <= PREVIEW_ROWS
                        ? `Showing all ${dataRows.length} rows`
                        : `Showing first ${PREVIEW_ROWS} of ${dataRows.length} rows`}
                    </div>
                  </div>

                  <div
                    style={{
                      overflowX: 'auto',
                      border: '1px solid var(--nfcap-border)',
                      borderRadius: 'var(--nfcap-radius-md)',
                    }}
                  >
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--nfcap-border)' }}>
                          <th
                            style={{
                              ...cellStyle,
                              color: 'var(--ink-muted)',
                              fontWeight: 500,
                              width: 40,
                            }}
                          >
                            Sr
                          </th>
                          {headers.map((h) => (
                            <th key={h} style={{ ...cellStyle, maxWidth: 180 }}>
                              <div
                                style={{
                                  fontWeight: 600,
                                  marginBottom: 6,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={h}
                              >
                                {h}
                              </div>
                              <Select
                                value={columnRoles[h] ?? 'ignore'}
                                onValueChange={(v) => setColumnRole(h, v as ColumnRole)}
                              >
                                <SelectTrigger
                                  aria-label={`Map ${h}`}
                                  style={{ width: '100%', fontWeight: 400 }}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="name">Name</SelectItem>
                                  <SelectItem value="email">Email</SelectItem>
                                  <SelectItem value="pathway">Pathway</SelectItem>
                                  <SelectItem value="ignore">Ignore</SelectItem>
                                </SelectContent>
                              </Select>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr style={{ borderBottom: '1px solid var(--nfcap-border)' }}>
                          <td style={{ ...cellStyle, color: 'var(--ink-muted)' }} />
                          {headers.map((h) => {
                            const role = columnRoles[h] ?? 'ignore';
                            const label =
                              role === 'name'
                                ? 'Name'
                                : role === 'email'
                                  ? 'Email'
                                  : role === 'pathway'
                                    ? 'Pathway'
                                    : 'Ignore';
                            return (
                              <td key={h} style={{ ...cellStyle, fontWeight: 600 }} title={label}>
                                {label}
                              </td>
                            );
                          })}
                        </tr>
                        {dataRows.slice(0, PREVIEW_ROWS).map((row, i) => (
                          <tr key={i} style={{ borderBottom: '1px solid var(--nfcap-border)' }}>
                            <td style={{ ...cellStyle, color: 'var(--ink-muted)' }}>{i + 1}</td>
                            {row.map((cell, j) => (
                              <td key={j} style={cellStyle} title={cell}>
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {step === 'issues' && (
                <div>
                  <div style={{ display: 'flex', gap: 12, marginBottom: 18 }}>
                    <StatCard label="Rows checked" value={dataRows.length} />
                    <StatCard label="Columns mapped" value={mappedColumns} />
                    <StatCard label="Valid rows" value={validRows.length} />
                    <StatCard label="Flagged rows" value={errorRows.length} />
                  </div>

                  {errorRows.length === 0 ? (
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>No issues to fix</div>
                      <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                        No warnings or mapping issues were found. You can continue to import.
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>
                        Row errors
                      </div>
                      <ul
                        style={{
                          fontSize: 12.5,
                          color: '#b91c1c',
                          paddingLeft: 18,
                          maxHeight: 200,
                          overflowY: 'auto',
                        }}
                      >
                        {errorRows.map((r) => (
                          <li key={r.rowNumber}>
                            Row {r.rowNumber}: {r.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {step === 'import' && !result && (
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  {validRows.length} row{validRows.length === 1 ? '' : 's'} from {fileName} ready to
                  import.
                </div>
              )}

              {step === 'import' && result && (
                <div>
                  <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 14 }}>
                    Import complete
                  </div>

                  <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
                    <StatCard label="Total rows" value={validRows.length} />
                    <StatCard label="Enrolled" value={result.enrolledCount} />
                    {!muteEmails && <StatCard label="Notified" value={result.notifiedCount} />}
                    <StatCard label="Flagged" value={result.notFoundCount} />
                    <StatCard label="Skipped before import" value={errorRows.length} />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      marginBottom: 12,
                    }}
                  >
                    {(
                      [
                        ['all', `All (${resultRows.length})`],
                        ['enrolled', `Enrolled (${result.enrolledCount})`],
                        ['flagged', `Flagged (${result.notFoundCount})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setResultFilter(key)}
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          padding: '5px 10px',
                          borderRadius: 999,
                          border: '1px solid var(--nfcap-border)',
                          background:
                            resultFilter === key ? 'var(--surface-muted, #f3f4f6)' : 'transparent',
                          cursor: 'pointer',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div
                    style={{
                      border: '1px solid var(--nfcap-border)',
                      borderRadius: 'var(--nfcap-radius-md)',
                    }}
                  >
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--nfcap-border)' }}>
                          <th style={{ ...cellStyle, fontWeight: 600, width: 60 }}>Row</th>
                          <th style={{ ...cellStyle, fontWeight: 600, width: 100 }}>Status</th>
                          <th style={{ ...cellStyle, fontWeight: 600 }}>Message</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleResultRows.map((r) => (
                          <tr
                            key={`${r.row}-${r.email}`}
                            style={{ borderBottom: '1px solid var(--nfcap-border)' }}
                          >
                            <td style={cellStyle}>{r.row}</td>
                            <td style={cellStyle}>
                              <span
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  color: r.status === 'enrolled' ? '#15803d' : '#b45309',
                                }}
                              >
                                {r.status === 'enrolled' ? 'Success' : 'Flagged'}
                              </span>
                            </td>
                            <td style={cellStyle}>
                              {r.status === 'enrolled'
                                ? `Enrolled ${r.name || r.email}`
                                : `${r.email} — no existing account; they need to sign up first.`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      marginTop: 12,
                      fontSize: 12.5,
                    }}
                  >
                    <Icon name="check" className="h-4 w-4" style={{ color: '#2563eb' }} />
                    Enrolled {result.enrolledCount} out of {resultRows.length} rows.
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTop: '1px solid var(--nfcap-border)',
                padding: '14px 20px',
              }}
            >
              <div>
                {step !== 'config' && !(step === 'import' && result) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setStep(STEPS[STEP_ORDER.indexOf(step) - 1].key)}
                  >
                    ← Back
                  </Button>
                )}
              </div>
              <div>
                {step === 'config' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canMap}
                    onClick={() => setStep('map')}
                  >
                    Next →
                  </Button>
                )}
                {step === 'map' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canIssues}
                    onClick={() => setStep('issues')}
                  >
                    Next →
                  </Button>
                )}
                {step === 'issues' && (
                  <Button size="sm" variant="outline" onClick={() => setStep('import')}>
                    Next →
                  </Button>
                )}
                {step === 'import' && !result && (
                  <Button
                    size="sm"
                    disabled={enrolling || validRows.length === 0}
                    onClick={runImport}
                  >
                    {enrolling ? 'Starting…' : 'Import'}
                  </Button>
                )}
                {step === 'import' && result && (
                  <Button size="sm" onClick={reset}>
                    + Start new import
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="panel">
          <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Export data</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 14 }}>
            Download a snapshot for reporting or backup.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {EXPORTS.map((exp) => (
              <div
                key={exp.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  border: '1px solid var(--nfcap-border)',
                  borderRadius: 'var(--nfcap-radius-md)',
                  padding: '12px 14px',
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{exp.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{exp.description}</div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={exportingKey === exp.key}
                  onClick={async () => {
                    setExportingKey(exp.key);
                    try {
                      const csv = await exp.run();
                      downloadText(exp.filename, csv);
                      toast.success(`${exp.title} downloaded`);
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : 'Export failed.');
                    } finally {
                      setExportingKey(null);
                    }
                  }}
                >
                  {exportingKey === exp.key ? 'Exporting…' : 'Export'}
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
