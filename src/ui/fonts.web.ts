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
    'EBGaramond-Medium': require('../../assets/fonts/EBGaramond-Medium.ttf'),
    'EBGaramond-Regular': require('../../assets/fonts/EBGaramond-Regular.ttf'),
    'EBGaramond-SemiBold': require('../../assets/fonts/EBGaramond-SemiBold.ttf'),
    'IBMPlexSans-Medium': require('../../assets/fonts/IBMPlexSans-Medium.ttf'),
    'IBMPlexSans-Regular': require('../../assets/fonts/IBMPlexSans-Regular.ttf'),
    'IBMPlexSans-SemiBold': require('../../assets/fonts/IBMPlexSans-SemiBold.ttf'),
    'Nunito-Light': require('../../assets/fonts/Nunito-Light.ttf'),
    'Nunito-Regular': require('../../assets/fonts/Nunito-Regular.ttf'),
    'Nunito-SemiBold': require('../../assets/fonts/Nunito-SemiBold.ttf'),
    'WorkSans-Light': require('../../assets/fonts/WorkSans-Light.ttf'),
    'WorkSans-Medium': require('../../assets/fonts/WorkSans-Medium.ttf'),
    'WorkSans-Regular': require('../../assets/fonts/WorkSans-Regular.ttf'),
  });
