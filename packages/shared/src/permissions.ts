import type { UserRole } from './schemas.js';

export const ROLE_LABELS: Record<UserRole, string> = {
    member: 'Mitglied',
    board: 'Vereinsleitung',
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
    | 'news:read'
    | 'news:manage'
    | 'members:read_all'
    | 'members:manage'
    | 'dues:read_self'
    | 'dues:manage'
    | 'invitations:manage'
    | 'birthdays:manage'
    | 'audit:read'
    | 'admin:manage_roles';

const MEMBER_PERMISSIONS: Permission[] = [
    'directory:read',
    'profile:read_self',
    'profile:update_self',
    'rehearsal:read',
    'rehearsal:rsvp',
    'rehearsal:checkin_self',
    'news:read',
    'dues:read_self',
];

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
    member: new Set<Permission>(MEMBER_PERMISSIONS),
    board: new Set<Permission>([
        ...MEMBER_PERMISSIONS,
        'rehearsal:manage',
        'news:manage',
        'members:read_all',
        'members:manage',
        'dues:manage',
        'invitations:manage',
        'birthdays:manage',
    ]),
    admin: new Set<Permission>([
        ...MEMBER_PERMISSIONS,
        'rehearsal:manage',
        'news:manage',
        'members:read_all',
        'members:manage',
        'dues:manage',
        'invitations:manage',
        'birthdays:manage',
        'audit:read',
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

export function hasManagementAccess(role: UserRole): boolean {
    return isBoardOrAdmin(role);
}
