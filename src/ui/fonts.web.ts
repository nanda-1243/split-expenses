import { loadAsync } from 'expo-font';

export const loadFonts = (): Promise<void> =>
  loadAsync({
    'RozhaOne-Regular': require('../../assets/fonts/RozhaOne-Regular.ttf'),
    'Mukta-Regular': require('../../assets/fonts/Mukta-Regular.ttf'),
    'Mukta-SemiBold': require('../../assets/fonts/Mukta-SemiBold.ttf'),
    'Mukta-Bold': require('../../assets/fonts/Mukta-Bold.ttf'),
    'AnekLatin-Medium': require('../../assets/fonts/AnekLatin-Medium.ttf'),
    'AnekLatin-Bold': require('../../assets/fonts/AnekLatin-Bold.ttf'),
    'AnekLatinCondensed-Bold': require('../../assets/fonts/AnekLatinCondensed-Bold.ttf'),
    'AnekLatinCondensed-ExtraBold': require('../../assets/fonts/AnekLatinCondensed-ExtraBold.ttf'),
    'FamiljenGrotesk-Regular': require('../../assets/fonts/FamiljenGrotesk-Regular.ttf'),
    'FamiljenGrotesk-SemiBold': require('../../assets/fonts/FamiljenGrotesk-SemiBold.ttf'),
    'FamiljenGrotesk-Bold': require('../../assets/fonts/FamiljenGrotesk-Bold.ttf'),
  });
