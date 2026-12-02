import { Alert } from 'react-native';
import { isCommunitySurface } from './communitySurface';

/**
 * Standard "Keep" / destructive-confirm dialog (same style as CommunityHub).
 * Soft actions (accept, follow, assign) should NOT use this.
 */
export function confirmDestructive(
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void | Promise<void>,
  cancelLabel: string = 'Keep'
): void {
  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    {
      text: confirmLabel,
      style: 'destructive',
      onPress: () => {
        void onConfirm();
      },
    },
  ]);
}

type UnfollowablePage = {
  category?: string;
  isAdminPage?: boolean;
  chatRoomId?: string | null;
  features?: { groupChat?: boolean } | null;
};

/** Confirm leaving a connect page / community (community + chat also leaves the group chat). */
export function confirmConnectUnfollow(
  page: UnfollowablePage | null | undefined,
  onConfirm: () => void | Promise<void>
): void {
  const isCommunity = isCommunitySurface(page);
  const hasChat = !!page?.chatRoomId || !!page?.features?.groupChat;
  if (isCommunity && hasChat) {
    confirmDestructive(
      'Leave this community?',
      'You’ll leave the group chat too.',
      'Leave',
      onConfirm
    );
    return;
  }
  confirmDestructive('Unfollow this page?', 'You can follow again anytime.', 'Unfollow', onConfirm);
}
