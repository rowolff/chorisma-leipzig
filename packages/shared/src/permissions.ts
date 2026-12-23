import type { UserRole } from './schemas.js';

export const ROLE_LABELS: Record<UserRole, string> = {
    member: 'Mitglied',
    board: 'Vorstand',
    admin: 'Admin',
};

export const ROLE_HIERARCHY: Record<UserRole, number> = {
    member: 1,
    board: 2,
    admin: 3,
};

export type Permission =
    | 'directory:read'
    | 'profile:read_self'
    | 'profile:update_self'
    | 'rehearsal:read'
    | 'rehearsal:rsvp'
    | 'rehearsal:checkin_self'
    | 'rehearsal:manage'
    | 'members:read_all'
    | 'members:manage'
    | 'dues:read_self'
    | 'dues:manage'
    | 'invitations:manage'
    | 'birthdays:manage'
    | 'admin:manage_roles';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
    member: new Set<Permission>([
        'directory:read',
        'profile:read_self',
        'profile:update_self',
        'rehearsal:read',
        'rehearsal:rsvp',
        'rehearsal:checkin_self',
        'dues:read_self',
    ]),
    board: new Set<Permission>([
        'directory:read',
        'profile:read_self',
        'profile:update_self',
        'rehearsal:read',
        'rehearsal:rsvp',
        'rehearsal:checkin_self',
        'rehearsal:manage',
        'members:read_all',
        'members:manage',
        'dues:read_self',
        'dues:manage',
        'invitations:manage',
        'birthdays:manage',
    ]),
    admin: new Set<Permission>([
        'directory:read',
        'profile:read_self',
        'profile:update_self',
        'rehearsal:read',
        'rehearsal:rsvp',
        'rehearsal:checkin_self',
        'rehearsal:manage',
        'members:read_all',
        'members:manage',
        'dues:read_self',
        'dues:manage',
        'invitations:manage',
        'birthdays:manage',
        'admin:manage_roles',
    ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
    return ROLE_PERMISSIONS[role].has(permission);
}

export function hasMinRole(role: UserRole, minRole: UserRole): boolean {
    return ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[minRole];
}

export function isBoardOrAdmin(role: UserRole): boolean {
    return role === 'board' || role === 'admin';
}
