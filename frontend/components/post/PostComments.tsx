import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Modal,
  FlatList,
  Image,
  Platform,
  Dimensions,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  ActionSheetIOS,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { addComment, toggleCommentLike } from '../../services/posts';
import { getUserFromStorage } from '../../services/auth';
import CustomAlert from '../CustomAlert';
import HashtagMentionText from '../HashtagMentionText';
import { confirmDestructive } from '../../utils/confirmDestructive';

const { height: screenHeight } = Dimensions.get('window');

interface Comment {
  _id: string;
  text: string;
  user: {
    _id: string;
    fullName: string;
    username?: string;
    profilePic: string;
  };
  createdAt: string;
  parentCommentId?: string | null;
  likesCount?: number;
  isLiked?: boolean;
}

interface PostCommentsProps {
  visible: boolean;
  postId: string;
  comments: Comment[];
  onClose: () => void;
  onCommentAdded: (newComment: Comment, meta?: { replaceId?: string }) => void;
  onCommentDeleted?: (commentId: string) => void;
  commentsDisabled?: boolean;
}

function parentIdOf(c: Comment): string | null {
  const raw = c.parentCommentId as unknown;
  if (!raw) return null;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object' && raw !== null && '_id' in (raw as object)) {
    return String((raw as { _id: string })._id);
  }
  return String(raw);
}

function displayHandle(user?: Comment['user'] | null): string {
  if (!user) return 'user';
  if (user.username) return user.username;
  if (user.fullName) return user.fullName;
  return 'user';
}

export default function PostComments({
  visible,
  postId,
  comments,
  onClose,
  onCommentAdded,
  onCommentDeleted,
  commentsDisabled = false,
}: PostCommentsProps) {
  const { theme } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [newComment, setNewComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingCommentRef = useRef(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [likingIds, setLikingIds] = useState<Set<string>>(new Set());
  const [showCustomAlert, setShowCustomAlert] = useState(false);
  const [alertConfig, setAlertConfig] = useState({
    title: '',
    message: '',
    type: 'info' as 'success' | 'error' | 'warning' | 'info',
    onConfirm: () => {},
  });
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const translateY = useRef(new Animated.Value(screenHeight)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.8)).current;
  const flatListRef = useRef<FlatList>(null);
  const inputRef = useRef<React.ElementRef<typeof TextInput>>(null);

  const rootComments = useMemo(
    () => comments.filter((c) => !parentIdOf(c)),
    [comments]
  );

  const repliesByParent = useMemo(() => {
    const map = new Map<string, Comment[]>();
    for (const c of comments) {
      const pid = parentIdOf(c);
      if (!pid) continue;
      const list = map.get(pid) || [];
      list.push(c);
      map.set(pid, list);
    }
    for (const [, list] of map) {
      list.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
    }
    return map;
  }, [comments]);

  useEffect(() => {
    if (visible) {
      translateY.setValue(screenHeight);
      opacity.setValue(0);
      scale.setValue(0.9);

      Animated.parallel([
        Animated.timing(translateY, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: true,
          tension: 100,
          friction: 8,
        }),
      ]).start();
    }
  }, [visible, opacity, scale, translateY]);

  React.useEffect(() => {
    const loadUser = async () => {
      const user = await getUserFromStorage();
      setCurrentUser(user);
    };
    loadUser();
  }, []);

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      setReplyTo(null);
      return;
    }

    const keyboardDidShowListener = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        const height = e.endCoordinates.height;
        setKeyboardHeight(height);
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 100);
      }
    );

    const keyboardDidHideListener = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setKeyboardHeight(0);
      }
    );

    return () => {
      keyboardDidShowListener.remove();
      keyboardDidHideListener.remove();
    };
  }, [visible]);

  const showCustomAlertMessage = (
    title: string,
    message: string,
    type: 'success' | 'error' | 'warning' | 'info',
    onConfirm?: () => void
  ) => {
    setAlertConfig({
      title,
      message,
      type,
      onConfirm: onConfirm || (() => {}),
    });
    setShowCustomAlert(true);
  };

  const addCommentWithRetry = async (
    comment: string,
    parentCommentId: string | null,
    retries = 3
  ): Promise<any> => {
    for (let i = 0; i < retries; i++) {
      try {
        const response = await addComment(postId, comment, parentCommentId);
        return response;
      } catch (error: any) {
        if (error?.response?.status === 429 && i < retries - 1) {
          const waitTime = Math.pow(2, i) * 1000;
          await new Promise((resolve) => setTimeout(resolve, waitTime));
          continue;
        }
        throw error;
      }
    }
  };

  const startReply = useCallback((comment: Comment) => {
    setReplyTo(comment);
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  const clearReply = useCallback(() => setReplyTo(null), []);

  const handleToggleLike = useCallback(
    async (item: Comment) => {
      if (!currentUser) {
        showCustomAlertMessage('Error', 'You must be signed in to like a comment.', 'error');
        return;
      }
      if (likingIds.has(item._id) || String(item._id).startsWith('temp-')) return;

      const prevLiked = !!item.isLiked;
      const prevCount = item.likesCount || 0;
      const nextLiked = !prevLiked;
      const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

      onCommentAdded(
        { ...item, isLiked: nextLiked, likesCount: nextCount },
        { replaceId: item._id }
      );
      setLikingIds((prev) => new Set(prev).add(item._id));

      try {
        const res = await toggleCommentLike(postId, item._id);
        onCommentAdded(
          {
            ...item,
            isLiked: !!res.isLiked,
            likesCount: typeof res.likesCount === 'number' ? res.likesCount : nextCount,
          },
          { replaceId: item._id }
        );
      } catch {
        onCommentAdded(
          { ...item, isLiked: prevLiked, likesCount: prevCount },
          { replaceId: item._id }
        );
        showCustomAlertMessage('Error', 'Failed to update like. Please try again.', 'error');
      } finally {
        setLikingIds((prev) => {
          const next = new Set(prev);
          next.delete(item._id);
          return next;
        });
      }
    },
    // showCustomAlertMessage is stable enough for this sheet lifecycle
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser, likingIds, onCommentAdded, postId]
  );

  const handleSubmitComment = async () => {
    if (commentsDisabled) {
      showCustomAlertMessage('Comments Disabled', 'Comments are disabled for this post.', 'warning');
      return;
    }

    if (!newComment.trim()) {
      showCustomAlertMessage('Error', 'Please enter a comment.', 'error');
      return;
    }

    if (!currentUser) {
      showCustomAlertMessage('Error', 'You must be signed in to comment.', 'error');
      return;
    }

    if (isSubmitting || submittingCommentRef.current) return;
    submittingCommentRef.current = true;

    const commentText = newComment.trim();
    // One-level threads: reply-to-reply still attaches under the root parent
    const parentCommentId = replyTo
      ? parentIdOf(replyTo) || replyTo._id
      : null;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticComment: Comment = {
      _id: tempId,
      user: {
        _id: currentUser._id,
        fullName: currentUser.fullName,
        username: currentUser.username,
        profilePic: currentUser.profilePic || null,
      },
      text: commentText,
      createdAt: new Date().toISOString(),
      parentCommentId,
      likesCount: 0,
      isLiked: false,
    };

    onCommentAdded(optimisticComment);
    setNewComment('');
    setReplyTo(null);
    setIsSubmitting(true);

    try {
      const response = await addCommentWithRetry(commentText, parentCommentId);
      if (response?.comment) {
        onCommentAdded(response.comment, { replaceId: tempId });
      }
    } catch (error: any) {
      onCommentDeleted?.(tempId);
      if (error?.response?.status === 429) {
        showCustomAlertMessage(
          'Rate Limited',
          'Too many requests. Please wait a moment before commenting again.',
          'warning'
        );
      } else {
        showCustomAlertMessage('Error', 'Failed to add comment. Please try again.', 'error');
      }
    } finally {
      submittingCommentRef.current = false;
      setIsSubmitting(false);
    }
  };

  const openCommentProfile = (userId?: string | null) => {
    if (!userId || userId === 'unknown') return;
    onClose();
    router.push(`/profile/${userId}`);
  };

  const renderCommentBody = (item: Comment, isReply: boolean) => {
    const commentUser = item.user || {
      _id: 'unknown',
      fullName: 'Unknown User',
      profilePic: null,
    };
    const canOpenProfile = !!commentUser._id && commentUser._id !== 'unknown';
    const avatarSize = isReply ? 28 : 36;

    return (
      <View
        style={[
          styles.commentItem,
          isReply && styles.replyItem,
        ]}
      >
        <TouchableOpacity
          onPress={() => openCommentProfile(commentUser._id)}
          disabled={!canOpenProfile}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Open ${commentUser.fullName || 'user'} profile`}
        >
          {commentUser.profilePic ? (
            <Image
              source={{ uri: commentUser.profilePic }}
              style={{
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                marginRight: 12,
              }}
            />
          ) : (
            <View
              style={{
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                marginRight: 12,
                backgroundColor: theme.colors.border,
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <Ionicons name="person" size={isReply ? 12 : 16} color={theme.colors.textSecondary} />
            </View>
          )}
        </TouchableOpacity>
        <View style={styles.commentContent}>
          <View style={styles.commentHeader}>
            <TouchableOpacity
              onPress={() => openCommentProfile(commentUser._id)}
              disabled={!canOpenProfile}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
              accessibilityRole="button"
              accessibilityLabel={`Open ${commentUser.fullName || 'user'} profile`}
            >
              <Text style={[styles.commentUsername, { color: theme.colors.text }]}>
                {commentUser.fullName || 'Unknown User'}
              </Text>
            </TouchableOpacity>
            <Text style={[styles.commentTime, { color: theme.colors.textPassive }]}>
              {new Date(item.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          </View>
          <HashtagMentionText
            text={item.text}
            style={[styles.commentText, { color: theme.colors.text }]}
          />
          {!commentsDisabled && (
            <TouchableOpacity
              onPress={() => startReply(item)}
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              style={styles.replyButton}
              accessibilityRole="button"
              accessibilityLabel="Reply"
            >
              <Text style={[styles.replyButtonText, { color: theme.colors.textSecondary }]}>
                Reply
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.commentActions}>
          <TouchableOpacity
            style={styles.likeCommentButton}
            onPress={() => handleToggleLike(item)}
            disabled={likingIds.has(item._id) || String(item._id).startsWith('temp-')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={item.isLiked ? 'Unlike comment' : 'Like comment'}
          >
            <Ionicons
              name={item.isLiked ? 'heart' : 'heart-outline'}
              size={18}
              color={item.isLiked ? '#FF3B30' : theme.colors.textSecondary}
            />
            {(item.likesCount || 0) > 0 ? (
              <Text style={[styles.likeCount, { color: theme.colors.textSecondary }]}>
                {item.likesCount}
              </Text>
            ) : null}
          </TouchableOpacity>
          {currentUser && commentUser._id === currentUser._id && (
            <TouchableOpacity
              style={styles.deleteCommentButton}
              onPress={() =>
                confirmDestructive(
                  'Delete this comment?',
                  isReply
                    ? 'This can’t be undone.'
                    : 'This will also remove replies. This can’t be undone.',
                  'Delete',
                  () => onCommentDeleted?.(item._id)
                )
              }
              accessibilityLabel="Delete comment"
              accessibilityRole="button"
            >
              <Ionicons name="trash-outline" size={18} color={theme.colors.error || '#FF3B30'} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const renderComment = ({ item }: { item: Comment }) => {
    const replies = repliesByParent.get(item._id) || [];
    return (
      <View>
        {renderCommentBody(item, false)}
        {replies.map((reply) => (
          <View key={reply._id}>{renderCommentBody(reply, true)}</View>
        ))}
      </View>
    );
  };

  const handleMoreOptions = () => {
    const options = ['Sort by Top', 'Sort by Newest', 'Close Comments', 'Cancel'];
    const destructiveButtonIndex = 2;
    const cancelButtonIndex = 3;

    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex,
          destructiveButtonIndex,
          title: 'Comment Options',
        },
        (buttonIndex) => {
          if (buttonIndex === 0) {
            showCustomAlertMessage('Sort', 'Sort by Top is not connected to backend yet.', 'info');
          } else if (buttonIndex === 1) {
            showCustomAlertMessage('Sort', 'Sort by Newest is not connected to backend yet.', 'info');
          } else if (buttonIndex === 2) {
            handleClose();
          }
        }
      );
    } else {
      Alert.alert(
        'Comment Options',
        'Select an option:',
        [
          {
            text: 'Sort by Top',
            onPress: () =>
              showCustomAlertMessage('Sort', 'Sort by Top is not connected to backend yet.', 'info'),
          },
          {
            text: 'Sort by Newest',
            onPress: () =>
              showCustomAlertMessage(
                'Sort',
                'Sort by Newest is not connected to backend yet.',
                'info'
              ),
          },
          { text: 'Close Comments', onPress: () => handleClose(), style: 'destructive' },
          { text: 'Cancel', style: 'cancel' },
        ],
        { cancelable: true }
      );
    }
  };

  const handleClose = () => {
    setNewComment('');
    setReplyTo(null);
    setIsSubmitting(false);
    setShowCustomAlert(false);

    Animated.parallel([
      Animated.timing(translateY, {
        toValue: screenHeight,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 0.9,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => {
      onClose();
    });
  };

  const replyHandle = replyTo ? displayHandle(replyTo.user) : null;

  return (
    <>
      <Modal
        visible={visible}
        animationType="none"
        transparent
        onRequestClose={handleClose}
        statusBarTranslucent
      >
        <Animated.View
          style={[
            styles.overlay,
            {
              opacity: opacity,
            },
          ]}
        >
          <TouchableOpacity style={styles.overlayTouchable} activeOpacity={1} onPress={handleClose}>
            <View />
          </TouchableOpacity>

          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
            style={{ width: '100%' }}
            keyboardVerticalOffset={0}
          >
            <Animated.View
              style={[
                styles.bottomSheet,
                {
                  backgroundColor: theme.colors.background,
                  transform: [{ translateY: translateY }, { scale: scale }],
                  opacity: opacity,
                  paddingBottom: 0,
                },
              ]}
            >
              <View style={styles.handleBar}>
                <View style={[styles.handle, { backgroundColor: theme.colors.border }]} />
              </View>

              <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
                <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={theme.colors.text} />
                </TouchableOpacity>
                <Text style={[styles.headerTitle, { color: theme.colors.text }]}>
                  Comments ({comments.length})
                </Text>
                <TouchableOpacity
                  style={styles.moreButton}
                  onPress={handleMoreOptions}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color={theme.colors.text} />
                </TouchableOpacity>
              </View>

              <View style={styles.container}>
                <FlatList
                  ref={flatListRef}
                  data={rootComments}
                  renderItem={renderComment}
                  keyExtractor={(item) => item._id}
                  style={styles.commentsList}
                  contentContainerStyle={[
                    styles.commentsContent,
                    keyboardHeight > 0 && { paddingBottom: 20 },
                  ]}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <View style={styles.emptyComments}>
                      <Ionicons
                        name="chatbubbles-outline"
                        size={48}
                        color={theme.colors.textSecondary}
                      />
                      <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                        No comments yet
                      </Text>
                      <Text style={[styles.emptySubtext, { color: theme.colors.textSecondary }]}>
                        Be the first to comment!
                      </Text>
                    </View>
                  }
                />

                {commentsDisabled ? (
                  <View
                    style={[
                      styles.inputContainer,
                      styles.disabledInputContainer,
                      {
                        borderTopColor: theme.colors.border,
                        backgroundColor: theme.colors.surfaceSecondary,
                        paddingBottom: Platform.OS === 'ios' ? Math.max(insets.bottom, 12) : 12,
                      },
                    ]}
                  >
                    <Ionicons name="lock-closed" size={20} color={theme.colors.textSecondary} />
                    <Text style={[styles.disabledText, { color: theme.colors.textSecondary }]}>
                      Comments are disabled for this post
                    </Text>
                  </View>
                ) : (
                  <View>
                    {replyTo && replyHandle ? (
                      <View
                        style={[
                          styles.replyChip,
                          {
                            borderTopColor: theme.colors.border,
                            backgroundColor: theme.colors.surfaceSecondary || theme.colors.surface,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.replyChipText, { color: theme.colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          Replying to{' '}
                          <Text style={{ fontWeight: '600', color: theme.colors.text }}>
                            @{replyHandle}
                          </Text>
                        </Text>
                        <TouchableOpacity
                          onPress={clearReply}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel="Cancel reply"
                          accessibilityRole="button"
                        >
                          <Ionicons name="close" size={16} color={theme.colors.textSecondary} />
                        </TouchableOpacity>
                      </View>
                    ) : null}
                    <View
                      style={[
                        styles.inputContainer,
                        {
                          borderTopColor: theme.colors.border,
                          borderTopWidth: replyTo ? 0 : StyleSheet.hairlineWidth,
                          paddingBottom:
                            keyboardHeight > 0
                              ? 12
                              : Platform.OS === 'ios'
                                ? Math.max(insets.bottom, 12)
                                : 12,
                        },
                      ]}
                    >
                      {currentUser?.profilePic ? (
                        <Image source={{ uri: currentUser.profilePic }} style={styles.userAvatar} />
                      ) : (
                        <View
                          style={[
                            styles.userAvatar,
                            {
                              backgroundColor: theme.colors.border,
                              justifyContent: 'center',
                              alignItems: 'center',
                            },
                          ]}
                        >
                          <Ionicons name="person" size={16} color={theme.colors.textSecondary} />
                        </View>
                      )}
                      <TextInput
                        ref={inputRef}
                        style={[
                          styles.commentInput,
                          {
                            backgroundColor: theme.colors.surface,
                            color: theme.colors.text,
                            borderColor: theme.colors.border,
                          },
                        ]}
                        placeholder={
                          replyHandle ? `Reply to @${replyHandle}...` : 'Add a comment...'
                        }
                        placeholderTextColor={theme.colors.textSecondary}
                        value={newComment}
                        onChangeText={setNewComment}
                        multiline
                        maxLength={500}
                        returnKeyType="default"
                        blurOnSubmit={false}
                        onFocus={() => {
                          setTimeout(() => {
                            flatListRef.current?.scrollToEnd({ animated: true });
                          }, 300);
                        }}
                      />
                      {newComment.trim() ? (
                        <TouchableOpacity
                          onPress={handleSubmitComment}
                          disabled={isSubmitting}
                          activeOpacity={0.7}
                        >
                          <LinearGradient
                            colors={['#50C878', '#1C73B4']}
                            style={styles.sendButton}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                          >
                            {isSubmitting ? (
                              <Ionicons name="hourglass-outline" size={20} color="#ffffff" />
                            ) : (
                              <Ionicons name="send" size={20} color="#ffffff" />
                            )}
                          </LinearGradient>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          disabled={true}
                          style={[
                            styles.sendButton,
                            {
                              backgroundColor: theme.colors.border,
                            },
                          ]}
                        >
                          <Ionicons name="send" size={20} color={theme.colors.textSecondary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                )}
              </View>
            </Animated.View>
          </KeyboardAvoidingView>
        </Animated.View>
      </Modal>

      <CustomAlert
        visible={showCustomAlert}
        title={alertConfig.title}
        message={alertConfig.message}
        type={alertConfig.type}
        onConfirm={alertConfig.onConfirm || (() => {})}
        onClose={() => setShowCustomAlert(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  overlayTouchable: {
    flex: 1,
  },
  bottomSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
    maxHeight: '90%',
    minHeight: 400,
  },
  container: {
    flex: 1,
    minHeight: 0,
  },
  handleBar: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  handle: {
    width: 48,
    height: 5,
    borderRadius: 999,
    opacity: 0.5,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  moreButton: {
    padding: 4,
  },
  commentsList: {
    flex: 1,
  },
  commentsContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    flexGrow: 1,
  },
  commentItem: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  replyItem: {
    marginLeft: 48,
    marginBottom: 8,
  },
  commentContent: {
    flex: 1,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  commentUsername: {
    fontSize: 14,
    fontWeight: '600',
  },
  commentTime: {
    fontSize: 12,
  },
  commentText: {
    fontSize: 14,
    lineHeight: 20,
  },
  replyButton: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  replyButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  replyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyChipText: {
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  emptyComments: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  emptySubtext: {
    fontSize: 14,
    marginTop: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  disabledInputContainer: {
    justifyContent: 'center',
  },
  disabledText: {
    marginLeft: 12,
    fontSize: 14,
  },
  userAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginRight: 12,
  },
  commentInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    maxHeight: 120,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  commentActions: {
    alignItems: 'center',
    marginLeft: 4,
    paddingTop: 2,
  },
  likeCommentButton: {
    alignItems: 'center',
    padding: 4,
    minWidth: 28,
  },
  likeCount: {
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
  },
  deleteCommentButton: {
    padding: 6,
    marginTop: 4,
  },
});
