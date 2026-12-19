import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  Pressable,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import {
  findUsers,
  getCountries,
  getLanguages,
  type GeoItem,
} from '../../services/connect';
import FollowButton, { FollowState } from '../ui/FollowButton';
import LoadingGlobe from '../LoadingGlobe';

const TRAVEL_STYLES = [
  { code: 'solo', name: 'Solo Traveler' },
  { code: 'couple', name: 'Couple' },
  { code: 'group', name: 'Group' },
  { code: 'backpacker', name: 'Backpacker' },
  { code: 'luxury', name: 'Luxury' },
] as const;

type FoundTraveler = {
  _id: string;
  username: string;
  fullName: string;
  profilePic: string;
  bio: string;
  language?: string;
  travelStyle?: string;
  isFollowing: boolean;
  followRequestSent?: boolean;
  profileVisibility?: 'public' | 'followers' | 'private';
};

type Props = {
  /** When set, search is limited to members of this community. */
  pageId?: string;
};

type PickerKind = 'country' | 'currentCountry' | 'language' | 'travelStyle' | null;

export default function FindTravelersPanel({ pageId }: Props) {
  const { theme, isDark } = useTheme();
  const router = useRouter();
  const communityScoped = !!pageId;

  const [countries, setCountries] = useState<GeoItem[]>([]);
  const [languages, setLanguages] = useState<GeoItem[]>([]);
  const [selectedCountry, setSelectedCountry] = useState('');
  const [selectedCurrentCountry, setSelectedCurrentCountry] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState('');
  const [selectedTravelStyle, setSelectedTravelStyle] = useState('');
  const [users, setUsers] = useState<FoundTraveler[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerKind>(null);

  const accent = isDark ? '#38BDF8' : '#1C73B4';
  const fieldBg = isDark ? '#0A1E35' : '#E6F0FA';
  const fieldBorder = isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(28, 115, 180, 0.2)';
  const mutedAccent = isDark ? 'rgba(56, 189, 248, 0.65)' : 'rgba(28, 115, 180, 0.65)';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [c, l] = await Promise.all([getCountries(), getLanguages()]);
        if (cancelled) return;
        setCountries(c.countries || []);
        setLanguages(l.languages || []);
      } catch {
        /* keep empty lists */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const labelFor = (list: GeoItem[], code: string, fallback: string) => {
    if (!code) return fallback;
    return list.find((item) => item.code === code)?.name || code;
  };

  const travelStyleLabel = useMemo(() => {
    if (!selectedTravelStyle) return 'Select Travel Style (optional)';
    return TRAVEL_STYLES.find((s) => s.code === selectedTravelStyle)?.name || selectedTravelStyle;
  }, [selectedTravelStyle]);

  const runSearch = async () => {
    if (!selectedLanguage) {
      setError('Please select a language.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await findUsers({
        lang: selectedLanguage,
        target_country: selectedCountry || undefined,
        current_country: selectedCurrentCountry || undefined,
        travel_style: selectedTravelStyle || undefined,
        pageId: pageId || undefined,
        page: 1,
        limit: 30,
      });
      setUsers((res.users || []) as FoundTraveler[]);
      setSearched(true);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Search failed';
      setError(message);
      setUsers([]);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  };

  const syncFollowState = (userId: string, state: FollowState) => {
    setUsers((prev) =>
      prev.map((u) =>
        u._id === userId
          ? {
              ...u,
              isFollowing: state === 'FOLLOWING',
              followRequestSent: state === 'REQUESTED',
            }
          : u
      )
    );
  };

  const FieldButton = ({
    icon,
    label,
    onPress,
  }: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    onPress: () => void;
  }) => {
    const isPlaceholder =
      label.includes('(optional)') ||
      label.startsWith('Select language') ||
      label.startsWith('Select Travel');
    return (
      <TouchableOpacity
        style={[styles.field, { backgroundColor: fieldBg, borderColor: fieldBorder }]}
        onPress={onPress}
        activeOpacity={0.75}
      >
        <Ionicons name={icon} size={18} color={accent} />
        <Text
          style={[styles.fieldText, { color: isPlaceholder ? mutedAccent : accent }]}
          numberOfLines={1}
        >
          {label}
        </Text>
        <Ionicons name="chevron-down" size={18} color={accent} />
      </TouchableOpacity>
    );
  };

  const pickerItems: { code: string; name: string }[] =
    picker === 'country' || picker === 'currentCountry'
      ? countries
      : picker === 'language'
        ? languages
        : picker === 'travelStyle'
          ? [...TRAVEL_STYLES]
          : [];

  const pickerData =
    picker === 'country' || picker === 'currentCountry' || picker === 'travelStyle'
      ? [{ code: '', name: 'Any / Clear' }, ...pickerItems]
      : pickerItems;

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.card,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)',
          },
        ]}
      >
        <Text style={[styles.title, { color: theme.colors.text }]}>
          {communityScoped ? 'Find Community Members' : 'Find Fellow Travelers'}
        </Text>
        <Text style={[styles.subtitle, { color: accent }]}>
          {communityScoped
            ? 'Discover people in this community who speak your language'
            : 'Discover travelers who speak your language'}
        </Text>

        <Text style={[styles.label, { color: theme.colors.text }]}>
          Nationality of the users you are searching for
        </Text>
        <FieldButton
          icon="flag-outline"
          label={labelFor(countries, selectedCountry, 'Select country (optional)')}
          onPress={() => setPicker('country')}
        />

        <Text style={[styles.label, { color: theme.colors.text }]}>
          Current Location of the users you are searching for
        </Text>
        <FieldButton
          icon="location-outline"
          label={labelFor(countries, selectedCurrentCountry, 'Select country (optional)')}
          onPress={() => setPicker('currentCountry')}
        />

        <Text style={[styles.label, { color: theme.colors.text }]}>
          Language the users you are searching for should know
        </Text>
        <FieldButton
          icon="language-outline"
          label={labelFor(languages, selectedLanguage, 'Select language')}
          onPress={() => setPicker('language')}
        />

        <Text style={[styles.label, { color: theme.colors.text }]}>Travel Style</Text>
        <FieldButton
          icon="compass-outline"
          label={travelStyleLabel}
          onPress={() => setPicker('travelStyle')}
        />

        {error ? (
          <Text style={{ color: theme.colors.error || '#EF4444', marginTop: 8, fontSize: 13 }}>
            {error}
          </Text>
        ) : null}

        <TouchableOpacity
          onPress={() => void runSearch()}
          disabled={loading || !selectedLanguage}
          activeOpacity={0.85}
          style={{ marginTop: 14, opacity: loading || !selectedLanguage ? 0.6 : 1 }}
        >
          <LinearGradient
            colors={isDark ? ['#0EA5E9', '#1C73B4'] : ['#1C73B4', '#0EA5E9']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.searchBtn}
          >
            {loading ? (
              <LoadingGlobe size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="search" size={18} color="#FFFFFF" />
            )}
            <Text style={styles.searchBtnText}>
              {communityScoped ? 'Find Members' : 'Find Travelers'}
            </Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>

      {searched && !loading && users.length === 0 ? (
        <Text style={[styles.empty, { color: theme.colors.textSecondary }]}>
          {communityScoped
            ? 'No community members matched your filters. Try broadening your search.'
            : 'No travelers matched your filters. Try broadening your search.'}
        </Text>
      ) : null}

      {users.map((user) => {
        const followState: FollowState = user.isFollowing
          ? 'FOLLOWING'
          : user.followRequestSent
            ? 'REQUESTED'
            : 'NOT_FOLLOWING';
        const isPrivate =
          user.profileVisibility === 'private' || user.profileVisibility === 'followers';
        return (
          <View
            key={user._id}
            style={[
              styles.resultRow,
              {
                borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)',
                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#FFFFFF',
              },
            ]}
          >
            <TouchableOpacity
              style={styles.resultIdentity}
              activeOpacity={0.75}
              onPress={() => router.push(`/profile/${user._id}` as never)}
            >
              <View
                style={[
                  styles.avatar,
                  { backgroundColor: isDark ? 'rgba(56,189,248,0.16)' : 'rgba(28,115,180,0.12)' },
                ]}
              >
                <Text style={{ color: accent, fontWeight: '700', fontSize: 14 }}>
                  {(user.fullName || user.username || '?').charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={1}>
                  {user.fullName || user.username}
                </Text>
                <Text style={[styles.handle, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                  @{user.username}
                  {user.bio ? ` · ${user.bio}` : ''}
                </Text>
              </View>
            </TouchableOpacity>
            <FollowButton
              userId={user._id}
              initialState={followState}
              isPrivate={isPrivate}
              size="small"
              onToggle={(state) => syncFollowState(user._id, state)}
            />
          </View>
        );
      })}

      <Modal visible={!!picker} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={() => setPicker(null)} accessibilityLabel="Close" />
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.surface || (isDark ? '#111827' : '#FFFFFF') },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.colors.text }]}>
              {picker === 'language'
                ? 'Select language'
                : picker === 'travelStyle'
                  ? 'Select travel style'
                  : 'Select country'}
            </Text>
            <FlatList
              data={pickerData}
              keyExtractor={(item) => item.code || 'any'}
              style={{ maxHeight: 360 }}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalRow}
                  onPress={() => {
                    if (picker === 'country') setSelectedCountry(item.code);
                    if (picker === 'currentCountry') setSelectedCurrentCountry(item.code);
                    if (picker === 'language') setSelectedLanguage(item.code);
                    if (picker === 'travelStyle') setSelectedTravelStyle(item.code);
                    setPicker(null);
                  }}
                >
                  <Text style={{ color: theme.colors.text, fontWeight: '600' }}>{item.name}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, marginBottom: 8 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    padding: 14,
  },
  title: { fontSize: 18, fontWeight: '800' },
  subtitle: { fontSize: 13, fontWeight: '600', marginTop: 4, marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 10, marginBottom: 6 },
  field: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fieldText: { flex: 1, fontSize: 14, fontWeight: '600' },
  searchBtn: {
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  searchBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  empty: { textAlign: 'center', fontSize: 13, paddingHorizontal: 8 },
  resultRow: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  resultIdentity: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 14, fontWeight: '700' },
  handle: { fontSize: 12, marginTop: 2 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  modalCard: {
    borderRadius: 18,
    padding: 14,
    maxHeight: Platform.OS === 'ios' ? '70%' : '80%',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', marginBottom: 8 },
  modalRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148,163,184,0.35)',
  },
});
