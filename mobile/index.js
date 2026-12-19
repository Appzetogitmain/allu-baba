/**
 * @format
 */

import { AppRegistry } from 'react-native';
import { name as appName } from './app.json';
import Root from './src/Root';
import { setUpBackgroundPush } from './src/lib/push';

setUpBackgroundPush();
AppRegistry.registerComponent(appName, () => Root);
