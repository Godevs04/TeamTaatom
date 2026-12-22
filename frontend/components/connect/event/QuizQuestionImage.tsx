import React, { useEffect, useState } from 'react';
import { Image, ImageStyle, StyleProp } from 'react-native';

/** Shown to hosts next to the image upload. */
export const QUIZ_IMAGE_TIP =
  'Tip: use a landscape image, 16:10 (for example 1600 × 1000). Participants then see the whole picture without zooming.';

const DEFAULT_RATIO = 16 / 10;
const MIN_RATIO = 0.75; // tallest portrait we allow before letterboxing
const MAX_RATIO = 2.2; // widest panorama we allow before letterboxing

type Props = {
  uri: string;
  style?: StyleProp<ImageStyle>;
  backgroundColor?: string;
};

/**
 * Question image that always shows the WHOLE picture (never cropped to the top).
 * The box follows the image's own aspect ratio (clamped), and the image is "contain"-fit.
 */
export default function QuizQuestionImage({ uri, style, backgroundColor }: Props) {
  const [ratio, setRatio] = useState(DEFAULT_RATIO);

  useEffect(() => {
    let alive = true;
    if (!uri) return undefined;
    Image.getSize(
      uri,
      (w, h) => {
        if (!alive || !w || !h) return;
        setRatio(Math.min(MAX_RATIO, Math.max(MIN_RATIO, w / h)));
      },
      () => {
        if (alive) setRatio(DEFAULT_RATIO);
      }
    );
    return () => {
      alive = false;
    };
  }, [uri]);

  return (
    <Image
      source={{ uri }}
      resizeMode="contain"
      style={[
        { width: '100%', aspectRatio: ratio, backgroundColor: backgroundColor || 'rgba(15,23,42,0.08)' },
        style,
      ]}
    />
  );
}
