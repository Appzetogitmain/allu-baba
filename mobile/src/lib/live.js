import { useNavigation } from '@react-navigation/native';

/**
 * Opens a live channel inside the app: in its own player when it has a stream (the client's request of 14 Dec 2026),
 * otherwise its website in the app's reader, so nothing opens in another window (testing sheet, 19 Dec 2026).
 */
export function useOpenLive() {
  const navigation = useNavigation();
  return item =>
    item.stream_url
      ? navigation.navigate('LivePlayer', { item })
      : navigation.navigate('Epaper', { paper: { id: item.id, name: item.name, epaper_url: item.url, has_headlines: false } });
}
