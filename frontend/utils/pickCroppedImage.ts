import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import logger from './logger';

export type PickedImage = {
  uri: string;
  width: number;
  height: number;
  fileName?: string | null;
  mimeType?: string | null;
};

type Options = {
  /** Output aspect ratio (width, height). Default square. */
  aspect?: [number, number];
  /** Max output width in px. Default 1200. */
  maxWidth?: number;
  quality?: number;
};

/**
 * Pick one photo and crop it to `aspect` automatically.
 *
 * Why not `allowsEditing: true`? On recent iOS versions the system editor/selection UI
 * leaves a selected photo with no visible Done/Add button, so people get stuck. A plain
 * single-select picker returns the moment a photo is tapped; we then center-crop it here.
 *
 * Returns null when the user cancels. Callers still request library permission first.
 */
export async function pickCroppedImage(options: Options = {}): Promise<PickedImage | null> {
  const { aspect = [1, 1], maxWidth = 1200, quality = 0.85 } = options;

  const result = await ImagePicker.launchImageLibraryAsync({
    presentationStyle: ImagePicker.UIImagePickerPresentationStyle.FULL_SCREEN,
    mediaTypes: ['images'],
    allowsEditing: false,
    allowsMultipleSelection: false,
    quality: 1,
  });
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset?.uri) return null;

  const base: PickedImage = {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    fileName: asset.fileName,
    mimeType: asset.mimeType,
  };

  try {
    const { width, height } = asset;
    if (!width || !height) return base;

    const target = aspect[0] / aspect[1];
    let cropW = width;
    let cropH = height;
    if (width / height > target) cropW = Math.round(height * target);
    else cropH = Math.round(width / target);

    const actions: ImageManipulator.Action[] = [
      {
        crop: {
          originX: Math.max(0, Math.round((width - cropW) / 2)),
          originY: Math.max(0, Math.round((height - cropH) / 2)),
          width: cropW,
          height: cropH,
        },
      },
    ];
    if (cropW > maxWidth) actions.push({ resize: { width: maxWidth } });

    const out = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: quality,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return {
      uri: out.uri,
      width: out.width,
      height: out.height,
      fileName: asset.fileName ? asset.fileName.replace(/\.[^.]+$/, '') + '.jpg' : null,
      mimeType: 'image/jpeg',
    };
  } catch (e) {
    logger.warn('pickCroppedImage: crop failed, using original', e);
    return base;
  }
}
