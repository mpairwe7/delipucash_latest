import { SPACING } from '@/utils/theme';

export const SEEK_HIT_AREA_HEIGHT = 36;
export const BOTTOM_INFO_CLEARANCE = 64;
export const CREATOR_AVATAR_SLOT_HEIGHT = 66;
export const ACTION_BUTTONS_BASE_HEIGHT = 229;

export function computeSideActionsLayout(
  itemHeight: number,
  bottomInset: number,
  hasCreatorAvatar: boolean,
): { bottom: number; gap: number } {
  const minBottom = bottomInset + SEEK_HIT_AREA_HEIGHT;
  const preferredBottom = bottomInset + 96;
  const itemCount = hasCreatorAvatar ? 6 : 5;
  const gapSlots = itemCount - 1;
  const baseHeight =
    (hasCreatorAvatar ? CREATOR_AVATAR_SLOT_HEIGHT : 0) + ACTION_BUTTONS_BASE_HEIGHT;
  const preferredGap = itemHeight < 560 ? SPACING.xs : SPACING.md;
  const availableHeight = itemHeight - minBottom - SPACING.md;
  const maxFittingGap = Math.max(0, Math.floor((availableHeight - baseHeight) / gapSlots));
  const gap = Math.min(preferredGap, maxFittingGap);
  const estimatedHeight = baseHeight + gapSlots * gap;
  const maxSafeBottom = itemHeight - estimatedHeight - SPACING.md;
  const bottom = Math.max(minBottom, Math.min(preferredBottom, maxSafeBottom));
  return { bottom, gap };
}
