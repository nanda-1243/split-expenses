/** The files of the photos that come with the app (scenes/photos.ts), for React Native to show. */
import type { ImageSourcePropType } from 'react-native';
import coffee from '../../../../assets/photos/coffee.jpg';
import galaxies from '../../../../assets/photos/galaxies.jpg';
import stones from '../../../../assets/photos/stones.jpg';
import tower from '../../../../assets/photos/tower.jpg';
import { BUNDLED } from './scenes/photos';

const FILES: Record<string, ImageSourcePropType> = { [`${BUNDLED}tower`]: tower, [`${BUNDLED}coffee`]: coffee, [`${BUNDLED}stones`]: stones, [`${BUNDLED}galaxies`]: galaxies };

/** What to load for a photo's address: the file in the app, or the one at that address on the phone. */
export const photoSource = (address: string): ImageSourcePropType => FILES[address] ?? { uri: address };
