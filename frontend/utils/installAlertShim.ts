import { Alert, type AlertButton, type AlertOptions } from 'react-native';
import { enqueueDialog, isDialogHostMounted } from './dialogStore';

let installed = false;

/**
 * Routes every `Alert.alert(...)` in the app (screens, hooks, services — ~270 call sites) to the
 * in-app dialog instead of the stock iOS/Android popup. Same signature, same button handlers.
 * Falls back to the native popup if the dialog host is not mounted (very early boot / crash UI).
 */
export function installAlertShim(): void {
  if (installed) return;
  installed = true;
  const nativeAlert = Alert.alert.bind(Alert);

  Alert.alert = (title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) => {
    if (!isDialogHostMounted()) {
      nativeAlert(title, message, buttons, options);
      return;
    }
    const list = (buttons && buttons.length ? buttons : [{ text: 'OK' }]).map((b) => ({
      text: b.text || 'OK',
      style: b.style === 'cancel' || b.style === 'destructive' ? b.style : ('default' as const),
      onPress: b.onPress as ((value?: string) => void) | undefined,
    }));
    enqueueDialog({
      title: String(title ?? ''),
      message: message == null ? undefined : String(message),
      buttons: list,
      cancelable: !!options?.cancelable,
      onDismiss: options?.onDismiss,
    });
  };
}
