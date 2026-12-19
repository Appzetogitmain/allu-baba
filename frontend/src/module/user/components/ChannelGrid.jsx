import { useApp } from '../context/appContext'
import { liveTarget } from '../utils'
import { Avatar, Press, Txt } from './ui'

/** Live TV, Live News and Live Radio, three to a row (the client's testing sheet, 19 Dec 2026). Matches the app. */
export default function ChannelGrid({ items }) {
  const { t } = useApp()
  return (
    <div className="channel-grid">
      {items.map((item) => {
        const open = Boolean(item.url || item.stream_url)
        return (
          <Press key={item.id} {...liveTarget(item)} disabled={!open} label={open ? item.name : `${item.name}, ${t('live.noLink')}`} className={open ? 'live-tile' : 'live-tile live-off'}>
            <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={54} />
            <Txt className="live-name" color="cream" lines={2}>{item.name}</Txt>
            {open ? <span className="live-badge"><span className="live-dot" />{t('discover.live')}</span> : <Txt className="live-soon" color="muted" lines={1}>{t('live.soon')}</Txt>}
          </Press>
        )
      })}
    </div>
  )
}
