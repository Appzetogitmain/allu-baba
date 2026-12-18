import { useRoute } from '@react-navigation/native';
import React, { useEffect } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import PagedList from '../components/PagedList';
import PostCard, { setPlaying, usePlaying } from '../components/PostCard';
import { YouTubeFrame } from '../components/YouTubeFrame';
import { BrandIcon } from '../components/brand';
import { Button, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { usePaged } from '../hooks';
import { openLink } from '../lib/links';
import { youtubeThumb } from '../lib/video';
import { colors } from '../theme';

const renderPost = ({ item }) => <PostCard post={item} card />;

/**
 * Plays a trailer, movie video or cricket highlight inside the app, as the client asked. The video stays at the top
 * and fan posts carry on below it (the client's request of 18 Dec 2026): posts about the movie, or the latest posts.
 * Videos in posts play in the post instead. Some videos can only be played on YouTube, so there is a button for that.
 */
export function PlayerScreen() {
  const { t, language } = useApp();
  const { id, title, movieId } = useRoute().params;
  const { width } = useWindowDimensions();
  const height = Math.round((width * 9) / 16);
  const key = `player:${id}`;
  const active = usePlaying(key);
  // This video plays on arrival. Playing a video in one of the posts below stops it, and a tap starts it again.
  useEffect(() => {
    setPlaying(key);
    return () => setPlaying(null);
  }, [key]);

  const about = usePaged('/posts', { feed: 'latest', movie_id: movieId }, { enabled: Boolean(movieId) });
  const latest = usePaged('/posts', { feed: 'latest', language });
  // A movie nobody has posted about yet shows the latest posts instead.
  const own = Boolean(movieId) && !(about.isSuccess && about.items.length === 0);
  const posts = own ? about : latest;

  return (
    <View style={s.page}>
      {active ? (
        <YouTubeFrame id={id} style={{ height }} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('player.resume')} onPress={() => setPlaying(key)} style={[s.paused, { height }]}>
          <Image source={{ uri: youtubeThumb(id) }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <BrandIcon name="youtube" size={56} />
        </Pressable>
      )}
      <PagedList
        result={posts}
        renderItem={renderPost}
        empty={t('movies.noPosts')}
        header={
          <View style={s.header}>
            {title ? (
              <Txt kind="label" color={colors.cream}>
                {title}
              </Txt>
            ) : null}
            <Button kind="secondary" icon="external-link" title={t('player.openYouTube')} onPress={() => openLink(`https://www.youtube.com/watch?v=${id}`, t('error.link'))} />
            <Txt kind="heading" accessibilityRole="header" style={s.heading}>
              {t(own ? 'player.moviePosts' : 'player.fanPosts')}
            </Txt>
          </View>
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  paused: { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4, gap: 12 },
  heading: { marginTop: 8 },
});
