import type { ComponentRef } from 'react';
import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Platform,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Alert,
} from 'react-native';
import LoadingGlobe from '../../components/LoadingGlobe';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { useTheme } from '../../context/ThemeContext';
import { theme as themeConstants } from '../../constants/theme';
import ConnectCard from '../../components/ConnectCard';
import EmptyState from '../../components/EmptyState';
import {
  searchByName,
  followConnectPage,
  unfollowConnectPage,
  ConnectPageType,
} from '../../services/connect';
import logger from '../../utils/logger';
import { confirmConnectUnfollow } from '../../utils/confirmDestructive';

const { width: screenWidth } = Dimensions.get('window');
const isTablet = screenWidth >= 768;
const isWeb = Platform.OS === 'web';
const isIOS = Platform.OS === 'ios';

const getFontFamily = (weight: '400' | '500' | '600' | '700' = '400') => {
  if (isWeb) return 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  if (isIOS) return 'System';
  return 'Roboto';
};

export default function ConnectSearchScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ConnectPageType[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const performSearch = useCallback(async (searchQuery: string, pageNum = 1) => {
    if (!searchQuery.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }

    try {
      if (pageNum === 1) setLoading(true);
      else setLoadingMore(true);

      const response = await searchByName(searchQuery.trim(), pageNum, 20);
      if (pageNum === 1) {
        setResults(response.pages);
      } else {
        setResults(prev => [...prev, ...response.pages]);
      }
      setHasMore(response.pagination.page < response.pagination.totalPages);
      setPage(pageNum);
      setSearched(true);
    } catch (error) {
      logger.error('Error searching connect pages:', error);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  const handleQueryChange = (text: string) => {
    setQuery(text);
    // Debounced search
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      performSearch(text, 1);
    }, 400);
  };

  const handleLoadMore = () => {
    if (!loadingMore && hasMore && !loading && query.trim()) {
      performSearch(query, page + 1);
    }
  };

  const [followBusyId, setFollowBusyId] = useState<string | null>(null);

  const handleFollowToggle = (pageItem: ConnectPageType) => {
    if (pageItem.isOwn) return;
    if (followBusyId === pageItem._id) return;
    if (pageItem.isFollowing) {
      confirmConnectUnfollow(pageItem, () => runFollowToggle(pageItem));
      return;
    }
    if (pageItem.followRequestPending) {
      Alert.alert('Cancel join request?', 'Your request will be withdrawn.', [
        { text: 'Keep request', style: 'cancel' },
        {
          text: 'Cancel request',
          style: 'destructive',
          onPress: () => void runFollowToggle(pageItem),
        },
      ]);
      return;
    }
    void runFollowToggle(pageItem);
  };

  const runFollowToggle = async (pageItem: ConnectPageType) => {
    const wasFollowing = !!pageItem.isFollowing;
    const wasPending = !!pageItem.followRequestPending;
    const wantsRequest = pageItem.type === 'private' && !wasFollowing && !wasPending;
    const rollback = (list: ConnectPageType[]) =>
      list.map((p) =>
        p._id === pageItem._id
          ? {
              ...p,
              isFollowing: pageItem.isFollowing,
              followRequestPending: pageItem.followRequestPending,
              followerCount: pageItem.followerCount,
            }
          : p
      );

    setFollowBusyId(pageItem._id);
    setResults((prev) =>
      prev.map((p) => {
        if (p._id !== pageItem._id) return p;
        if (wasFollowing || wasPending) {
          return {
            ...p,
            isFollowing: false,
            followRequestPending: false,
            followerCount: wasFollowing
              ? Math.max(0, (p.followerCount || 0) - 1)
              : pageItem.followerCount,
          };
        }
        if (wantsRequest) {
          return { ...p, isFollowing: false, followRequestPending: true };
        }
        return {
          ...p,
          isFollowing: true,
          followRequestPending: false,
          followerCount: (p.followerCount || 0) + 1,
        };
      })
    );

    try {
      if (wasFollowing || wasPending) {
        await unfollowConnectPage(pageItem._id);
      } else {
        const result = await followConnectPage(pageItem._id);
        if (result?.isOwn) {
          setResults(rollback);
          return;
        }
        const pending = !!(result?.followRequestPending || result?.status === 'pending');
        const following = !!(result?.isFollowing || result?.status === 'active');
        setResults((prev) =>
          prev.map((p) =>
            p._id === pageItem._id
              ? {
                  ...p,
                  isFollowing: following,
                  followRequestPending: pending && !following,
                  followerCount: following
                    ? wantsRequest
                      ? pageItem.followerCount + 1
                      : p.followerCount
                    : pageItem.followerCount,
                }
              : p
          )
        );
        if (pending) {
          Alert.alert('Join request sent', 'You’ll unlock this community after the owner accepts.');
        }
      }
    } catch (error: any) {
      setResults(rollback);
      logger.warn('Follow toggle failed:', error?.message || error);
      Alert.alert(
        'Follow',
        typeof error?.message === 'string' && error.message.trim()
          ? error.message
          : 'Could not update follow. Please try again.'
      );
    } finally {
      setFollowBusyId(null);
    }
  };

  const renderItem = ({ item }: { item: ConnectPageType }) => (
    <ConnectCard
      page={item}
      onPress={() => router.push(`/connect/page/${item._id}`)}
      onFollowPress={() => handleFollowToggle(item)}
      isFollowing={!!item.isFollowing}
      followRequestPending={!!item.followRequestPending}
      followBusy={followBusyId === item._id}
      showFollowButton={!item.isOwn}
    />
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* Search Header */}
        <View style={[styles.header, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.border }]}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={isTablet ? 28 : 24} color={theme.colors.text} />
          </TouchableOpacity>
          <View style={[styles.searchInputContainer, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}>
            <Ionicons name="search" size={18} color={theme.colors.textSecondary} />
            <TextInput
              ref={searchInputRef}
              style={[styles.searchInput, { color: theme.colors.text }]}
              placeholder="Search Connect pages..."
              placeholderTextColor={theme.colors.textSecondary}
              value={query}
              onChangeText={handleQueryChange}
              autoFocus
              returnKeyType="search"
              onSubmitEditing={() => {
                Keyboard.dismiss();
                performSearch(query, 1);
              }}
            />
            {query.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setQuery('');
                  setResults([]);
                  setSearched(false);
                  searchInputRef.current?.focus();
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Results */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <LoadingGlobe size="large" color={theme.colors.primary} />
          </View>
        ) : searched && results.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title="No pages found"
            description={`No Connect pages match "${query}". Try a different search term.`}
          />
        ) : results.length > 0 ? (
          <FlashList
            data={results}
            renderItem={renderItem}
            keyExtractor={item => item._id}
            contentContainerStyle={styles.listContent as any}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              loadingMore ? (
                <View style={styles.footerLoader}>
                  <LoadingGlobe size="small" color={theme.colors.primary} />
                </View>
              ) : null
            }
          />
        ) : (
          <View style={styles.hintContainer}>
            <Ionicons name="search-outline" size={48} color={theme.colors.textSecondary + '40'} />
            <Text style={[styles.hintText, { color: theme.colors.textSecondary }]}>
              Search for Connect pages by name
            </Text>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    ...(isWeb && {
      maxWidth: isTablet ? 1000 : 800,
      alignSelf: 'center',
      width: '100%',
    } as any),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: isTablet ? themeConstants.spacing.xl : themeConstants.spacing.md,
    paddingVertical: isTablet ? themeConstants.spacing.md : 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  backButton: {
    padding: isTablet ? themeConstants.spacing.sm : 8,
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: themeConstants.borderRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: isTablet ? 16 : 15,
    fontFamily: getFontFamily('400'),
    padding: 0,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      outlineStyle: 'none',
    } as any),
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    paddingTop: themeConstants.spacing.sm,
    paddingBottom: 20,
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  hintContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 16,
  },
  hintText: {
    fontSize: 16,
    textAlign: 'center',
  },
});
