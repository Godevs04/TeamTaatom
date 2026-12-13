import { Dimensions, Platform } from 'react-native';

type Measurable = {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void
  ) => void;
};

type Scrollable = {
  scrollTo: (opts: { y: number; animated?: boolean }) => void;
};

/** Scroll a composer field so it sits above the software keyboard. */
export function scrollInputAboveKeyboard(
  scrollRef: { current: Scrollable | null },
  input: unknown,
  keyboardHeight: number,
  currentScrollY: number,
  extraBottomInset = 0
) {
  const measurable = input as Measurable | null | undefined;
  if (!measurable?.measureInWindow || !scrollRef.current) return;
  const delay = Platform.OS === 'ios' ? 70 : 140;
  requestAnimationFrame(() => {
    setTimeout(() => {
      measurable.measureInWindow?.((_x, y, _w, h) => {
        const screenH = Dimensions.get('window').height;
        const uncovered = screenH - Math.max(keyboardHeight, 0) - 24 - extraBottomInset;
        const overflow = y + h - uncovered;
        if (overflow > 4) {
          scrollRef.current?.scrollTo({
            y: Math.max(0, currentScrollY + overflow),
            animated: true,
          });
        }
      });
    }, delay);
  });
}
