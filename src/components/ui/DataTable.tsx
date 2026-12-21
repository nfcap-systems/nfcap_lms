'use client';

import { Fragment, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { Pagination, RowActionsMenu } from './DataTableCard';

export type DataTableColumn<T> = {
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
  style?: CSSProperties;
  /** Fixed column width; omit to share the leftover space equally. */
  width?: number | string;
};

export type DataTableProps<T> = {
  /** Already filtered/sorted by the caller — the table only slices, selects and renders. */
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  /** Checkbox column + "N selected" row. */
  selectable?: boolean;
  pageSize?: number;
  /** Kebab menu per row; return `DropdownMenuItem`s. Adds the Actions column. */
  rowActions?: (row: T) => ReactNode;
  rowActionsLabel?: (row: T) => string;
  empty?: ReactNode;
  /** false = render every row with no footer/pagination (small embedded tables). Default true. */
  paginate?: boolean;
  /** Controlled page (for pages that reset it on filter change). Omit to let the table own it. */
  page?: number;
  onPageChange?: (page: number) => void;
  /** Controlled selection (for bulk actions). Omit to let the table own it. */
  selected?: Set<string>;
  onSelectedChange?: (selected: Set<string>) => void;
  /** Per-row <tr> props — clickable rows, dimmed rows, etc. */
  rowProps?: (row: T) => HTMLAttributes<HTMLTableRowElement>;
  /** Optional full-width row rendered under a data row (expandable details). Return null for none. */
  rowDetail?: (row: T) => ReactNode;
};

const ACCENT: CSSProperties = { background: 'var(--nfcap-accent)' };

/** The shared admin list table: markup, row selection, footer and pagination for every Staff list
 * view. Wrap in `DataTableCard` (header/filters live there); callers own search + filter state. */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  selectable = false,
  pageSize = 10,
  rowActions,
  rowActionsLabel,
  empty = 'No results.',
  paginate = true,
  page: pageProp,
  onPageChange,
  selected: selectedProp,
  onSelectedChange,
  rowProps,
  rowDetail,
}: DataTableProps<T>) {
  const [ownPage, setOwnPage] = useState(1);
  const [ownSelected, setOwnSelected] = useState<Set<string>>(new Set());
  const page = pageProp ?? ownPage;
  const setPage = onPageChange ?? setOwnPage;
  const selected = selectedProp ?? ownSelected;
  const setSelected = onSelectedChange ?? setOwnSelected;

  const pageCount = paginate ? Math.max(1, Math.ceil(rows.length / pageSize)) : 1;
  const current = Math.min(page, pageCount);
  const pageRows = paginate ? rows.slice((current - 1) * pageSize, current * pageSize) : rows;
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(rowKey(r)));
  const colCount = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0);

  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(selected);
    for (const k of keys) {
      if (on) next.add(k);
      else next.delete(k);
    }
    setSelected(next);
  };

  const check = (checked: boolean, label: string, onToggle: () => void) => (
    <span
      className="tcheck"
      aria-label={label}
      role="checkbox"
      aria-checked={checked}
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={(e) => e.key === 'Enter' && onToggle()}
      style={checked ? ACCENT : undefined}
    >
      {checked && (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path
            d="M2 5.2 4.2 7.4 8 2.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );

  return (
    <>
      {selectable && selected.size > 0 && (
        <div className="dt-selrow">
          <span className="dt-selcount">{selected.size} selected</span>
        </div>
      )}

      <table className="data-table dt-fixed">
        {/* Fixed layout: first column gets a larger share, the rest split the remainder equally. */}
        <colgroup>
          {selectable && <col style={{ width: 44 }} />}
          {columns.map((c, i) => (
            <col
              key={i}
              style={
                c.width
                  ? { width: c.width }
                  : i === 0 && columns.length > 2
                    ? { width: '30%' }
                    : undefined
              }
            />
          ))}
          {rowActions && <col style={{ width: 80 }} />}
        </colgroup>
        <thead>
          <tr>
            {selectable && (
              <th className="tcol-check">
                {check(allOnPage, 'Select all', () => toggle(pageRows.map(rowKey), !allOnPage))}
              </th>
            )}
            {columns.map((c, i) => (
              <th key={i} style={c.align === 'right' ? { textAlign: 'right' } : undefined}>
                {c.header}
              </th>
            ))}
            {rowActions && <th style={{ textAlign: 'right' }}>Actions</th>}
          </tr>
        </thead>
        <tbody>
          {pageRows.length === 0 ? (
            <tr>
              <td
                colSpan={colCount}
                style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--ink-muted)' }}
              >
                {empty}
              </td>
            </tr>
          ) : (
            pageRows.map((row) => {
              const key = rowKey(row);
              const detail = rowDetail?.(row);
              return (
                <Fragment key={key}>
                  <tr {...rowProps?.(row)}>
                    {selectable && (
                      <td className="tcol-check">
                        {check(selected.has(key), 'Select row', () =>
                          toggle([key], !selected.has(key)),
                        )}
                      </td>
                    )}
                    {columns.map((c, i) => (
                      <td
                        key={i}
                        style={{ ...(c.align === 'right' && { textAlign: 'right' }), ...c.style }}
                      >
                        {c.cell(row)}
                      </td>
                    ))}
                    {rowActions && (
                      <td style={{ textAlign: 'right' }}>
                        <RowActionsMenu label={rowActionsLabel?.(row)}>
                          {rowActions(row)}
                        </RowActionsMenu>
                      </td>
                    )}
                  </tr>
                  {detail != null && (
                    <tr>
                      <td colSpan={colCount}>{detail}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>

      {paginate && (
        <div className="dt-footer">
          <span>
            Showing {pageRows.length} of {rows.length}
          </span>
          <span>
            Page {current} of {pageCount}
          </span>
        </div>
      )}
      {paginate && pageCount > 1 && (
        <Pagination page={current} pageCount={pageCount} onPageChange={setPage} />
      )}
    </>
  );
}
