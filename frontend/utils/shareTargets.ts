import { Linking, Platform, Share, type ShareContent } from 'react-native';

export type ShareAppTarget = 'instagram' | 'whatsapp' | 'whatsappStatus';

const tryOpen = async (url: string): Promise<boolean> => {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
};

/**
 * Open a specific installed app with the share payload.
 * Do not gate this on Linking.canOpenURL: iOS returns false unless the scheme is
 * listed in LSApplicationQueriesSchemes, which previously made app taps fall
 * through to the system share sheet again.
 */
export async function openShareTarget(
  target: ShareAppTarget,
  payload: { url: string; message: string },
): Promise<boolean> {
  const text = payload.message || payload.url;
  const encoded = encodeURIComponent(text);

  if (target === 'whatsapp' || target === 'whatsappStatus') {
    const candidates = [
      `whatsapp://send?text=${encoded}`,
      `whatsapp://send?text=${encodeURIComponent(payload.url)}`,
      Platform.OS === 'android' ? `https://wa.me/?text=${encoded}` : '',
    ].filter(Boolean);
    for (const candidate of candidates) {
      if (await tryOpen(candidate)) return true;
    }
    return false;
  }

  const instagramCandidates = [
    `instagram://sharesheet?text=${encoded}`,
    `instagram://sharesheet?text=${encodeURIComponent(payload.url)}`,
    'instagram://direct-inbox',
    'instagram://app',
  ];
  for (const candidate of instagramCandidates) {
    if (await tryOpen(candidate)) return true;
  }
  return false;
}

/** iOS treats message+url as two items when message already contains the link. */
export function buildNativeShareContent(opts: {
  title: string;
  text: string;
  url: string;
}): ShareContent {
  const title = opts.title;
  const url = opts.url;
  const text = (opts.text || '').trim();
  const textWithoutUrl = text && url ? text.split(url).join('').trim() : text;

  if (Platform.OS === 'ios') {
    if (textWithoutUrl && textWithoutUrl !== url) {
      return { title, message: textWithoutUrl, url };
    }
    return { title, url: url || text };
  }

  const androidText = textWithoutUrl
    ? `${textWithoutUrl}${url ? `\n\n${url}` : ''}`
    : url || text;
  return { title, message: androidText };
}

export async function presentNativeShare(opts: {
  title: string;
  text: string;
  url: string;
}) {
  return Share.share(buildNativeShareContent(opts));
}
