import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, type View } from 'react-native';

export type ViewRef = ComponentRef<typeof View>;

/**
 * How many pixels of the view behind `ref` the on-screen keyboard covers (0 when hidden).
 *
 * Android apps are edge-to-edge on current Expo SDKs, so the window no longer shrinks for the
 * keyboard. Measuring the real overlap in window coordinates (instead of padding by the keyboard
 * height) stays correct under any header, and adds nothing if the system did resize the window.
 */
export function useKeyboardOverlap(ref: RefObject<ViewRef | null>): number {
  const [overlap, setOverlap] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, (e) => {
      ref.current?.measureInWindow((_x, y, _w, h) => {
        const next = Math.max(0, Math.round(y + h - e.endCoordinates.screenY));
        if (next !== last.current) {
          last.current = next;
          setOverlap(next);
        }
      });
    });
    const hide = Keyboard.addListener(hideEvt, () => {
      last.current = 0;
      setOverlap(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [ref]);
  return overlap;
}
