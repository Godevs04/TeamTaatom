import React, { useState, useEffect, useRef, useCallback } from 'react';
import HashtagMentionText from '../HashtagMentionText';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, TouchableWithoutFeedback, Animated, Modal, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '../ui/MaskedView';
import { PostType } from '../../types/post';
import SongPlayer from '../SongPlayer';
import { useTheme } from '../../context/ThemeContext';
import { BlurView } from 'expo-blur';
import ShortsActions from './ShortsActions';
import { updatePost } from '../../services/posts';
import AlertService from '../../services/alertService';
import { useRouter } from 'expo-router';
import { connectPagePath } from '../../utils/connectRoutes';

interface ShortsOverlayProps {
  post: PostType;
  isActive: boolean;
  videoPlaying: boolean;
  onVideoPlaybackChange: (shortId: string, isPlaying: boolean) => void;
  isFollowing: boolean;
  isScreenFocused: boolean;
  isMuted: boolean;
  onProfilePress: (userId: string) => void;
  onLocationPress: (address: string) => void;
  onSongPlayingChange: (sound: any) => void;
  // State-isolated action props
  currentUser: any;
  isSaved: boolean;
  actionLoading: boolean;
  onLikePress: (shortId: string) => void;
  onCommentPress: (shortId: string) => void;
  onSharePress: (short: PostType) => void;
  onSavePress: (shortId: string) => void;
  onDeletePress: (shortId: string) => void;
  // Gesture props
  onTouchStart: (e: any) => void;
  onTouchMove: (e: any) => void;
  onTouchEnd: (e: any, userId: string) => void;
}

const ShortsOverlay = ({
  post,
  isActive,
  videoPlaying,
  onVideoPlaybackChange,
  isFollowing,
  isScreenFocused,
  isMuted,
  onProfilePress,
  onLocationPress,
  onSongPlayingChange,
  currentUser,
  isSaved,
  actionLoading,
  onLikePress,
  onCommentPress,
  onSharePress,
  onSavePress,
  onDeletePress,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
}: ShortsOverlayProps) => {
  const { theme, isDark } = useTheme();
  const router = useRouter();
  const [isExpanded, setIsExpanded] = useState(false);

  // Absolute State Isolation: manage likes, counts, and interactive animations locally
  const [localIsLiked, setLocalIsLiked] = useState(post.isLiked || false);
  const [localLikesCount, setLocalLikesCount] = useState(post.likesCount || 0);
  const [showPauseButton, setShowPauseButton] = useState(false);
  const [showLikeAnimation, setShowLikeAnimation] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editCaptionText, setEditCaptionText] = useState(post.caption || '');
  const [isUpdatingCaption, setIsUpdatingCaption] = useState(false);

  const likeAnimValue = useRef(new Animated.Value(0)).current;
  const pauseTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastTapRef = useRef<number | null>(null);

  // Seed from the post only when the cell switches to a different short
  useEffect(() => {
    setLocalIsLiked(post.isLiked || false);
    setLocalLikesCount(post.likesCount || 0);
    setEditCaptionText(post.caption || '');
  }, [post._id, post.caption]);

  const handleSaveCaption = useCallback(async () => {
    try {
      setIsUpdatingCaption(true);
      const updated: any = await updatePost(post._id, { caption: editCaptionText });
      const updatedPost = updated?.post || updated?.data?.post || updated;
      if (updatedPost && updatedPost.caption !== undefined) {
        post.caption = updatedPost.caption;
      } else {
        post.caption = editCaptionText;
      }
      setShowEditModal(false);
      AlertService.showSuccess('Success', 'Short caption updated successfully');
    } catch (error: any) {
      AlertService.showError('Update Failed', error.message || 'Failed to update short caption');
    } finally {
      setIsUpdatingCaption(false);
    }
  }, [post, editCaptionText]);

  useEffect(() => {
    return () => {
      if (pauseTimerRef.current) {
        clearTimeout(pauseTimerRef.current);
      }
    };
  }, []);

  const toggleVideoPlayback = useCallback(() => {
    const nextPlaying = !videoPlaying;
    onVideoPlaybackChange(post._id, nextPlaying);

    setShowPauseButton(true);
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
    }
    pauseTimerRef.current = setTimeout(() => {
      setShowPauseButton(false);
    }, 800);
  }, [videoPlaying, onVideoPlaybackChange, post._id]);

  const handleDoubleTapLike = useCallback(() => {
    if (!localIsLiked) {
      setLocalIsLiked(true);
      setLocalLikesCount(prev => prev + 1);
      onLikePress(post._id);
    }

    // Heart popping animation
    setShowLikeAnimation(true);
    likeAnimValue.setValue(0);
    Animated.sequence([
      Animated.spring(likeAnimValue, {
        toValue: 1.2,
        tension: 140,
        friction: 5,
        useNativeDriver: true,
      }),
      Animated.timing(likeAnimValue, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setShowLikeAnimation(false);
    });
  }, [localIsLiked, onLikePress, post._id]);

  const handlePress = useCallback(() => {
    const now = Date.now();
    if (lastTapRef.current && now - lastTapRef.current < 300) {
      handleDoubleTapLike();
    } else {
      toggleVideoPlayback();
    }
    lastTapRef.current = now;
  }, [handleDoubleTapLike, toggleVideoPlayback]);

  const handleLongPress = useCallback(() => {
    if (post.user._id === currentUser?._id) {
      onDeletePress(post._id);
    }
  }, [post.user._id, currentUser?._id, onDeletePress, post._id]);

  const handleLikePressLocal = useCallback(() => {
    const nextIsLiked = !localIsLiked;
    setLocalIsLiked(nextIsLiked);
    setLocalLikesCount(prev => prev + (nextIsLiked ? 1 : -1));
    onLikePress(post._id);
  }, [localIsLiked, onLikePress, post._id]);

  const handleShareLocal = useCallback(() => {
    onSharePress(post);
  }, [onSharePress, post]);

  // Heart pop animation values
  const likeOpacity = likeAnimValue.interpolate({
    inputRange: [0, 0.5, 1, 1.2],
    outputRange: [0, 0.4, 0.5, 0.5],
  });

  const likeScale = likeAnimValue.interpolate({
    inputRange: [0, 0.5, 1, 1.2],
    outputRange: [0.3, 0.8, 1, 1.2],
  });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Full screen touch area for gestures and video controls */}
      <View
        style={StyleSheet.absoluteFill}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={(e) => onTouchEnd(e, post.user._id)}
      >
        <TouchableWithoutFeedback
          onPress={handlePress}
          onLongPress={handleLongPress}
          accessible={true}
          accessibilityLabel="Tap to play or pause video, double tap to like"
          accessibilityRole="button"
        >
          <View style={StyleSheet.absoluteFill} />
        </TouchableWithoutFeedback>
      </View>

      {/* Atmospheric gradient overlay behind bottom info to boost legibility */}
      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0.85)']}
        style={styles.gradientOverlay}
        pointerEvents="none"
      />

      <View style={styles.bottomContent} pointerEvents="box-none">
        <View style={styles.overlayContainer}>
          {/* Profile and caption container */}
          <TouchableOpacity
            style={styles.profileSection}
            onPress={() => onProfilePress(post.user._id)}
            activeOpacity={0.8}
            accessibilityLabel={`View ${post.user.username || 'user'}'s profile`}
            accessibilityRole="button"
          >
            <View style={styles.avatarWrapper}>
              <ExpoImage
                source={post.user.profilePic ? { uri: post.user.profilePic } : require('../../assets/avatars/male_avatar.png')}
                style={styles.avatar as any}
                cachePolicy="memory-disk"
                placeholder={require('../../assets/avatars/male_avatar.png')}
                contentFit="cover"
                transition={200}
              />
              <View style={styles.avatarBorder} />
            </View>
            
            <View style={styles.userDetails}>
              <View style={styles.usernameRow}>
                <Text style={styles.fullName}>{post.user.fullName}</Text>
                {isFollowing && (
                  <View style={styles.followingBadge}>
                    <Text style={styles.followingText}>Following</Text>
                  </View>
                )}
              </View>

              {/* Glassmorphic Caption Card */}
              {post.caption && (
                <BlurView
                  intensity={75}
                  tint={isDark ? 'dark' : 'light'}
                  style={[styles.captionCard, { overflow: 'hidden', backgroundColor: isDark ? 'rgba(10, 18, 32, 0.45)' : 'rgba(255, 255, 255, 0.45)', borderColor: theme.colors.glassBorder }]}
                >
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      setIsExpanded(!isExpanded);
                    }}
                    style={styles.captionPressable}
                  >
                    <Text 
                      style={[styles.captionText, { color: '#38BDF8', fontWeight: isExpanded ? '400' : 'normal' }]}
                      numberOfLines={isExpanded ? undefined : 1}
                    >
                      <HashtagMentionText
                        text={post.caption}
                        postId={post._id}
                        style={[styles.captionText, { color: '#38BDF8', fontWeight: isExpanded ? '400' : 'normal' }]}
                        linkColor="#FFFFFF"
                        mentionColor="#FFFFFF"
                        hashtagColor="#86EFAC"
                      />
                      {!isExpanded && (
                        <Text style={{ color: '#50C878', fontWeight: 'bold' }}> ...More</Text>
                      )}
                    </Text>
                  </Pressable>
                </BlurView>
              )}

              {/* Tag Badges */}
              {isExpanded && post.tags && post.tags.length > 0 && (
                <View style={styles.tagsRow}>
                  {post.tags.slice(0, 3).map((tag, i) => (
                    <View key={i} style={[styles.tagBadge, { backgroundColor: theme.colors.primary + '24', borderColor: theme.colors.primary + '66' }]}>
                      <Text style={styles.tagText}>#{tag}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Song Badge - Instagram Style */}
              {post.song?.songId && (
                <View style={[styles.inlineBadge, { backgroundColor: theme.colors.glassSurface, borderColor: theme.colors.glassBorder }]}>
                  <Ionicons name="musical-notes" size={13} color="#38BDF8" />
                  <Text style={[styles.inlineBadgeText, { color: '#38BDF8' }]} numberOfLines={1}>
                    {post.song.songId.title || 'Original Audio'} · {post.song.songId.artist || 'Unknown Artist'}
                  </Text>
                </View>
              )}

              {(post.communityEventId || post.isCommunityEventEntry) ? (
                <TouchableOpacity
                  style={[
                    styles.inlineBadge,
                    styles.locationBadge,
                    { backgroundColor: 'rgba(56, 189, 248, 0.12)', borderColor: 'rgba(56, 189, 248, 0.28)' },
                  ]}
                  disabled={!post.connectPageId}
                  onPress={() => {
                    if (!post.connectPageId) return;
                    router.push(
                      connectPagePath(post.connectPageId, { eventId: post.communityEventId }) as any
                    );
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trophy-outline" size={13} color="#38BDF8" />
                  <Text style={[styles.inlineBadgeText, styles.locationText, { color: '#38BDF8' }]} numberOfLines={1}>
                    {(post.communityEventTitle || post.communityPageName || 'Community event').trim()} · Event
                  </Text>
                </TouchableOpacity>
              ) : null}

              {/* Location Badge - Linked to interactive map */}
              {post.location?.address &&
              !(
                (post.communityEventId || post.isCommunityEventEntry) &&
                ['event entry', 'unknown location'].includes(
                  String(post.location.address).trim().toLowerCase()
                )
              ) ? (
                <TouchableOpacity
                  style={[styles.inlineBadge, styles.locationBadge, { backgroundColor: 'rgba(56, 189, 248, 0.08)', borderColor: 'rgba(56, 189, 248, 0.2)' }]}
                  onPress={() => onLocationPress(post.location.address)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="location" size={13} color="#38BDF8" />
                  <Text style={[styles.inlineBadgeText, styles.locationText, { color: '#38BDF8' }]} numberOfLines={1}>
                    {post.location.address}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </TouchableOpacity>
        </View>
      </View>

      {/* Action buttons (Likes, Comments, Saves, Shares, profile nav) */}
      <ShortsActions
        shortId={post._id}
        userId={post.user._id}
        username={post.user.username || ''}
        profilePic={post.user.profilePic}
        isLiked={localIsLiked}
        likesCount={localLikesCount}
        commentsCount={post.commentsCount || 0}
        sharesCount={post.sharesCount || 0}
        isSaved={isSaved}
        isFollowing={isFollowing}
        isOwn={post.user._id === currentUser?._id}
        actionLoading={actionLoading}
        onProfilePress={onProfilePress}
        onLikePress={handleLikePressLocal}
        onCommentPress={onCommentPress}
        onSharePress={handleShareLocal}
        onSavePress={onSavePress}
        onEditCaptionPress={() => {
          setEditCaptionText(post.caption || '');
          setShowEditModal(true);
        }}
        onDeletePress={onDeletePress}
      />

      {/* Big heart popping double tap indicator */}
      {showLikeAnimation && (
        <Animated.View
          style={[
            styles.likeAnimationContainer,
            {
              opacity: likeOpacity,
              transform: [{ scale: likeScale }],
            },
          ]}
          pointerEvents="none"
        >
          <MaskedView
            style={{ width: 80, height: 80 }}
            maskElement={
              <Ionicons name="heart" size={80} color="#000000" />
            }
          >
            <LinearGradient
              colors={['#50C878', '#1C73B4']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ flex: 1 }}
            />
          </MaskedView>
        </Animated.View>
      )}

      {/* Translucent Play/Pause overlay */}
      {showPauseButton && (
        <View style={styles.playButton} pointerEvents="none">
          <View style={styles.playButtonBlur}>
            <Ionicons name={videoPlaying ? 'pause' : 'play'} size={50} color="white" />
          </View>
        </View>
      )}

      {/* Edit Short Caption Modal */}
      <Modal
        visible={showEditModal}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => {
          if (!isUpdatingCaption) {
            setShowEditModal(false);
            setEditCaptionText(post.caption || '');
          }
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={(styles as any).editModalOverlay}
        >
          <TouchableOpacity
            style={(styles as any).editModalOverlayTouchable}
            activeOpacity={1}
            onPress={() => {
              if (!isUpdatingCaption) {
                setShowEditModal(false);
                setEditCaptionText(post.caption || '');
              }
            }}
          >
            <TouchableOpacity
              style={(styles as any).editModalContainerTouchable}
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
            >
              <View style={[(styles as any).editModalContainer, { backgroundColor: theme.colors.surface }]}>
                <Text style={[(styles as any).editModalTitle, { color: theme.colors.text }]}>Edit Short Caption</Text>
                <TextInput
                  style={[(styles as any).editInput, {
                    color: theme.colors.text,
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border
                  }]}
                  value={editCaptionText}
                  onChangeText={setEditCaptionText}
                  placeholder="Enter caption for this short..."
                  placeholderTextColor={theme.colors.textSecondary}
                  multiline
                  maxLength={1000}
                  autoFocus
                />
                <View style={(styles as any).editModalActions}>
                  <TouchableOpacity
                    style={[(styles as any).editModalButton, (styles as any).editModalButtonCancel, { borderColor: theme.colors.border }]}
                    onPress={() => {
                      setShowEditModal(false);
                      setEditCaptionText(post.caption || '');
                    }}
                    disabled={isUpdatingCaption}
                  >
                    <Text style={[(styles as any).editModalButtonText, { color: theme.colors.text }]}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[(styles as any).editModalButton, (styles as any).editModalButtonSave, { backgroundColor: theme.colors.primary }]}
                    onPress={handleSaveCaption}
                    disabled={isUpdatingCaption}
                  >
                    {isUpdatingCaption ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={[(styles as any).editModalButtonText, { color: '#FFFFFF' }]}>Save</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  gradientOverlay: {
    ...StyleSheet.absoluteFill,
  },
  bottomContent: {
    position: 'absolute',
    bottom: 120,
    left: 16,
    right: 90,
    height: 320,
    justifyContent: 'flex-end',
    zIndex: 10,
  },
  overlayContainer: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    width: '100%',
  },
  profileSection: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  avatarWrapper: {
    position: 'relative',
    marginRight: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#333',
  },
  avatarBorder: {
    ...StyleSheet.absoluteFill,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.5)',
  },
  userDetails: {
    flex: 1,
  },
  usernameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  fullName: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '700',
    textShadowColor: 'rgba(0, 0, 0, 0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  followingBadge: {
    marginLeft: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 0.5,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  followingText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '600',
  },
  captionCard: {
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
    borderWidth: 0.5,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    zIndex: 10,
  },
  captionPressable: {
    width: '100%',
  },
  captionText: {
    color: 'rgba(255, 255, 255, 0.95)',
    fontSize: 14,
    lineHeight: 18,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  tagBadge: {
    backgroundColor: 'rgba(0, 102, 255, 0.25)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginRight: 6,
    marginBottom: 4,
    borderWidth: 0.5,
    borderColor: 'rgba(0, 102, 255, 0.4)',
  },
  tagText: {
    color: '#00E5FF',
    fontSize: 11,
    fontWeight: '600',
  },
  inlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    alignSelf: 'flex-start',
    marginBottom: 6,
    borderWidth: 0.5,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  inlineBadgeText: {
    color: '#FFF',
    fontSize: 12,
    marginLeft: 6,
    fontWeight: '500',
    maxWidth: 200,
  },
  locationBadge: {
    borderColor: 'rgba(0, 229, 255, 0.2)',
    backgroundColor: 'rgba(0, 229, 255, 0.08)',
  },
  locationText: {
    color: '#00E5FF',
  },
  likeAnimationContainer: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 4,
  },
  playButton: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 3,
  },
  playButtonBlur: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  editModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  editModalOverlayTouchable: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 28,
  },
  editModalContainerTouchable: {
    width: '100%',
    maxWidth: 420,
  },
  editModalContainer: {
    width: '100%',
    borderRadius: 16,
    padding: 20,
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  editModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
  },
  editInput: {
    minHeight: 90,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    textAlignVertical: 'top',
    marginBottom: 20,
  },
  editModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  editModalButton: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 80,
  },
  editModalButtonCancel: {
    borderWidth: 1,
    marginRight: 10,
  },
  editModalButtonSave: {},
  editModalButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
});

export default React.memo(ShortsOverlay);
