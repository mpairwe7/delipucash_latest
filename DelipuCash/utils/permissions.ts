import { UserRole } from '@/types';

type RoleLike = UserRole | string | null | undefined;

export function isStrictAdmin(role?: RoleLike): boolean {
  return role === UserRole.ADMIN;
}

export function isStaffRole(role?: RoleLike): boolean {
  return role === UserRole.ADMIN || role === UserRole.MODERATOR;
}

export function canManagePlatformConfig(role?: RoleLike): boolean {
  return isStrictAdmin(role);
}

export function canManageDisbursements(role?: RoleLike): boolean {
  return isStrictAdmin(role);
}

/** Staff (`ADMIN` or `MODERATOR`) may create/bulk-upload reward questions and manage their own; only `ADMIN` may edit or delete another user's reward question. */
export function canManageRewards(role?: RoleLike): boolean {
  return isStaffRole(role);
}

export function canBulkUploadQuestions(role?: RoleLike): boolean {
  return isStaffRole(role);
}

export function canCreateAds(role?: RoleLike): boolean {
  return isStaffRole(role);
}

export function canModerateAds(role?: RoleLike): boolean {
  return isStaffRole(role);
}

export function hasStaffPremiumBypass(role?: RoleLike): boolean {
  return isStaffRole(role);
}
