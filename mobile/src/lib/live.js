import { useNavigation } from '@react-navigation/native';
import { useApp } from '../context/AppContext';
import { openLink } from './links';

/**
 * Opens a live channel: in the app's own player when it has a stream (the client's request of 14 Dec 2026),
 * otherwise on the channel's website.
 */
export function useOpenLive() {
  const { t } = useApp();
  const navigation = useNavigation();
  return item => (item.stream_url ? navigation.navigate('LivePlayer', { item }) : openLink(item.url, t('error.link')));
}
