import { Screen, T } from '../ui/components';
import { LookPicker } from '../ui/LookPicker';
import { space } from '../ui/theme';

/** Settings → Look. The choice applies at once and stays on this phone. */
export default function LookScreen() {
  return (
    <Screen edges={['bottom']}>
      <T style={{ marginBottom: space.md }}>Tap one to wear it. Only this phone changes; your friends keep theirs. All of them follow your phone’s light or dark mode.</T>
      <LookPicker />
    </Screen>
  );
}
