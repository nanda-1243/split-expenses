/** Pictures bundled with the app: Metro gives what React Native's Image takes. */
declare module '*.jpg' {
  const source: import('react-native').ImageSourcePropType;
  export default source;
}
