import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { useMemberOnly } from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';

/**
 * Opens a chat with someone. Fans can write to anyone they follow or who follows them (the client's testing sheet,
 * 19 Dec 2026), so this follows them first when neither follows the other.
 */
export function useStartChat() {
  const { t } = useApp();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  const queryClient = useQueryClient();
  return person =>
    memberOnly(async () => {
      try {
        const chat = await api.get(`/chats/with/${person.id}`);
        if (!chat.can_write) {
          await api.put(`/follows/${person.id}`);
          queryClient.invalidateQueries({ predicate: q => typeof q.queryKey[1] === 'string' && /^\/(profiles|chats)/.test(q.queryKey[1]) });
          const again = await api.get(`/chats/with/${person.id}`);
          if (!again.can_write) return Alert.alert(t('chat.waitFollow', { name: person.display_name }));
        }
        navigation.navigate('Chat', { id: person.id, name: person.display_name });
      } catch {
        Alert.alert(t('error.generic'));
      }
    });
}
