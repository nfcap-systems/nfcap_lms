'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { showActionError } from '@/lib/toast';
import { updateUserRole } from '@/lib/actions/roles';
import { setUserActive } from '@/lib/actions/users';
import { ALL_ROLES, ROLE_DISPLAY_LABEL, type Role } from '@/lib/roles';
import type { UserRecord } from '@/lib/data/users';
import { Icon } from '@/components/icons';
import { DataTable, DataTableCard, DataTableCardHeader, DataTableFilters } from '@/components/ui';
import { DropdownMenuItem } from '@/components/admin-ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/admin-ui/select';

type ActionMessage = { type: 'error' | 'success'; text: string } | null;
type RoleFilter = 'all' | Role | 'unassigned';
type StatusFilter = 'all' | 'active' | 'deactivated';

const PAGE_SIZE = 20;

function RoleCell({ user }: { user: UserRecord }) {
  const [role, setRole] = useState<Role | ''>(user.role ?? '');
  const [rolePending, setRolePending] = useState(false);
  const [roleMessage, setRoleMessage] = useState<ActionMessage>(null);

  const roleDirty = role !== (user.role ?? '');

  // A role change grants real permissions, so an explicit Save stays as a deliberate safety
  // choice rather than auto-saving on select.
  async function handleSaveRole() {
    if (!role) return;
    setRolePending(true);
    setRoleMessage(null);
    const result = await updateUserRole(user.id, role);
    setRolePending(false);
    if ('error' in result) {
      setRoleMessage({ type: 'error', text: result.error });
      showActionError(result.error);
    } else {
      setRoleMessage({ type: 'success', text: 'Role updated.' });
      toast.success(`${user.name}'s role updated to ${ROLE_DISPLAY_LABEL[role]}`);
    }
  }

  // Learners are a permanently separate pool, not a staff-track starting point (NFCAP
  // decision, 2026-11-26) — updateUserRole (src/lib/actions/roles.ts) enforces the same rule
  // server-side regardless of what this cell renders.
  if (user.role === 'LEARNER') {
    return <span style={{ fontSize: 13 }}>{ROLE_DISPLAY_LABEL.LEARNER}</span>;
  }
  return (
    <>
      <Select
        value={role || '__unassigned__'}
        onValueChange={(v) => {
          setRole(v === '__unassigned__' ? ('' as Role) : (v as Role));
          setRoleMessage(null);
        }}
      >
        <SelectTrigger style={{ height: 34, width: 150 }} aria-label={`Role for ${user.name}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {!user.role && <SelectItem value="__unassigned__">Unassigned</SelectItem>}
          {ALL_ROLES.map((r) => (
            <SelectItem key={r} value={r}>
              {ROLE_DISPLAY_LABEL[r]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {roleDirty && (
        <button
          type="button"
          className="btn-primary btn-sm"
          style={{ marginLeft: 8 }}
          onClick={handleSaveRole}
          disabled={rolePending || !role}
        >
          {rolePending ? 'Saving…' : 'Save'}
        </button>
      )}
      {roleMessage && (
        <p
          style={{
            fontSize: 12,
            margin: '4px 0 0',
            color:
              roleMessage.type === 'error' ? 'var(--status-problem)' : 'var(--status-complete)',
          }}
        >
          {roleMessage.text}
        </p>
      )}
    </>
  );
}

export function RoleManagementTable({
  users,
  currentUserId,
}: {
  users: UserRecord[];
  currentUserId: string;
}) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  // Active state lives here (not per row) because the row dimming, status badge and actions menu
  // all read it.
  const [activeOverride, setActiveOverride] = useState<Record<string, boolean>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const isActive = (u: UserRecord) => activeOverride[u.id] ?? u.active;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === 'unassigned' && u.role) return false;
      if (roleFilter !== 'all' && roleFilter !== 'unassigned' && u.role !== roleFilter)
        return false;
      if (statusFilter === 'active' && !u.active) return false;
      if (statusFilter === 'deactivated' && u.active) return false;
      if (!query) return true;
      return u.name.toLowerCase().includes(query) || u.email.toLowerCase().includes(query);
    });
  }, [users, search, roleFilter, statusFilter]);

  async function handleToggleActive(user: UserRecord) {
    const nextActive = !isActive(user);
    setPendingIds((p) => new Set(p).add(user.id));
    const result = await setUserActive(user.id, nextActive);
    setPendingIds((p) => {
      const n = new Set(p);
      n.delete(user.id);
      return n;
    });
    if ('error' in result) {
      showActionError(result.error);
    } else {
      setActiveOverride((m) => ({ ...m, [user.id]: nextActive }));
      toast.success(nextActive ? `${user.name} reactivated` : `${user.name} deactivated`);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <DataTableCard>
        <DataTableCardHeader
          title="All users"
          description="Role and account status for every user, across every role."
          actions={
            <div className="dtsearch">
              <Icon name="search" className="h-3.5 w-3.5" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name or email..."
                aria-label="Search users"
              />
            </div>
          }
        />

        <DataTableFilters>
          <div className="dt-filter-group">
            <div className="dt-filter">
              <span className="lbl">Role:</span>
              <Select
                value={roleFilter}
                onValueChange={(v) => {
                  setRoleFilter(v as RoleFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  {ALL_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_DISPLAY_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="dt-filter">
              <span className="lbl">Status:</span>
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v as StatusFilter);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Filter by status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="deactivated">Deactivated</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </DataTableFilters>

        <DataTable
          rows={filtered}
          rowKey={(u) => u.id}
          selectable
          pageSize={PAGE_SIZE}
          page={page}
          onPageChange={setPage}
          empty="No users found."
          rowProps={(u) => ({ style: !isActive(u) ? { opacity: 0.55 } : undefined })}
          columns={[
            {
              header: 'User',
              cell: (u) => (
                <>
                  {u.name}
                  {u.id === currentUserId && (
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginLeft: 6 }}>
                      (you)
                    </span>
                  )}
                </>
              ),
            },
            { header: 'Email', cell: (u) => u.email, style: { color: 'var(--ink-muted)' } },
            { header: 'Role', cell: (u) => <RoleCell user={u} /> },
            {
              header: 'Status',
              cell: (u) => (
                <span className={isActive(u) ? 'badge-complete' : 'badge-neutral'}>
                  {isActive(u) ? 'Active' : 'Deactivated'}
                </span>
              ),
            },
          ]}
          rowActionsLabel={(u) => `Actions for ${u.name}`}
          rowActions={(u) => (
            <DropdownMenuItem
              onSelect={() => handleToggleActive(u)}
              disabled={pendingIds.has(u.id)}
            >
              <Icon name={isActive(u) ? 'lock' : 'check'} className="h-4 w-4" />
              {pendingIds.has(u.id) ? 'Saving…' : isActive(u) ? 'Deactivate' : 'Reactivate'}
            </DropdownMenuItem>
          )}
        />
      </DataTableCard>
    </div>
  );
}
