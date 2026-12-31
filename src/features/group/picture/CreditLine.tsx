/** Who took the photo behind the picture, and its licence: each opens its page. */
import { Linking, Pressable, View } from 'react-native';
import { T } from '../../../ui/components';
import { space, useTheme } from '../../../ui/theme';
import type { PhotoCredit } from './scenes/photos';

export function CreditLine({ credit }: { credit: PhotoCredit }) {
  const t = useTheme();
  const link = (label: string, url: string) => (
    <Pressable accessibilityRole="link" accessibilityLabel={label} hitSlop={8} onPress={() => void Linking.openURL(url)} style={{ flexShrink: 1, minHeight: 32, justifyContent: 'center' }}>
      <T variant="small" color={t.primary}>
        {label}
      </T>
    </Pressable>
  );
  return (
    <View style={{ marginTop: space.sm, flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg }}>
      {link(`Photo by ${credit.by}`, credit.page)}
      {link(credit.licence, credit.licencePage)}
    </View>
  );
}
