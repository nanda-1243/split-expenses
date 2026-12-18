// App entry. Install on-device logging first, so anything that goes wrong while the app's
// modules load is recorded; then hand over to expo-router.
import { installLogger } from './src/lib/logger';

installLogger();

require('expo-router/entry');
