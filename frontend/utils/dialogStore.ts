/**
 * Tiny queue behind the in-app dialog. Anything (React or not) can enqueue; <AppDialogHost />
 * renders one at a time. Replaces the native iOS/Android Alert popup everywhere.
 */

export type DialogButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: (value?: string) => void | Promise<void>;
};

export type DialogConfig = {
  id: number;
  title: string;
  message?: string;
  buttons: DialogButton[];
  /** Backdrop tap / Android back closes it (and runs the cancel button). Native default: false. */
  cancelable: boolean;
  onDismiss?: () => void;
};

type Listener = () => void;

let seq = 0;
let current: DialogConfig | null = null;
const queue: DialogConfig[] = [];
const listeners = new Set<Listener>();
let hostMounted = 0;

const emit = () => listeners.forEach((l) => l());

export function subscribeDialogs(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getCurrentDialog(): DialogConfig | null {
  return current;
}

export function setDialogHostMounted(mounted: boolean): void {
  hostMounted = Math.max(0, hostMounted + (mounted ? 1 : -1));
}

export function isDialogHostMounted(): boolean {
  return hostMounted > 0;
}

export function enqueueDialog(cfg: Omit<DialogConfig, 'id'>): void {
  const next: DialogConfig = { ...cfg, id: ++seq };
  if (current) queue.push(next);
  else current = next;
  emit();
}

/** Close the visible dialog and show the next queued one (if any). */
export function resolveDialog(id: number): void {
  if (!current || current.id !== id) return;
  current = queue.shift() || null;
  emit();
}
