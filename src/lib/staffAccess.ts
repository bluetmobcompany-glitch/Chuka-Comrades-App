import type { AccountRole } from '../components/AuthDialog';

const STAFF_EMAIL_ROLES: Record<string, 'manager' | 'admin'> = {
  'barasasido@gmail.com': 'manager',
  'sidenywafula30@gmail.com': 'admin',
};

export function staffRoleForEmail(email: string | null | undefined): Extract<AccountRole, 'manager' | 'admin'> | null {
  return email ? STAFF_EMAIL_ROLES[email.trim().toLowerCase()] ?? null : null;
}

export function isStaffEmailVerified(email: string | null | undefined, emailVerified: boolean): boolean {
  return !staffRoleForEmail(email) || emailVerified;
}
