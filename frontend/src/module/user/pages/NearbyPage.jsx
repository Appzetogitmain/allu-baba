import { useState } from 'react'
import { GoldCard } from '../components/brand'
import PagedList from '../components/PagedList'
import { PersonRow } from '../components/shared'
import { Avatar, Button, Choices, Empty, Icon, IconButton, Press, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useGet, usePaged, useStartChat } from '../hooks'

// "Fans near you" (the client's request of 16 Dec 2026), from the pincode in each member's address.
// Nobody sees an address: only the city and a rough distance. Matches NearbyScreen.js in the app.

/** On Home: the nearest fans in a row, or a card asking for a pincode. Nothing while there is nobody to show. */
export function NearbyStrip() {
  const { t, user, ready } = useApp()
  const hasPincode = Boolean(ready && user.pincode)
  const fans = useGet('/profiles/nearby?limit=12', { enabled: hasPincode, retry: false }).data?.items ?? []
  if (!ready) return null
  if (!hasPincode) {
    return (
      <Press to="/me/edit" className="nearby-prompt-link">
        <GoldCard className="nearby-prompt">
          <Icon name="map-pin" size={24} color="accent" />
          <span className="flex"><Txt kind="label" color="cream">{t('nearby.title')}</Txt><Txt kind="small" color="muted">{t('nearby.addPincode')}</Txt></span>
          <Icon name="chevron-right" size={18} color="muted" />
        </GoldCard>
      </Press>
    )
  }
  if (!fans.length) return null
  return (
    <section className="home-section">
      <div className="section-head">
        <Icon name="map-pin" size={19} color="cream" />
        <Txt kind="label" color="cream" className="flex" as="h2">{t('nearby.title')}</Txt>
        <Press to="/nearby" className="view-all"><Txt kind="small" color="cream" className="bold">{t('home.viewAll')}</Txt><Icon name="arrow-right" size={16} color="cream" /></Press>
      </div>
      <div className="nearby-strip">
        {fans.map((fan) => (
          <Press key={fan.id} to={`/u/${fan.id}`} className="nearby-fan">
            <span className="nearby-ring"><Avatar person={fan} size={54} /></span>
            <Txt className="nearby-name" color="cream" lines={1}>{fan.display_name}</Txt>
            <Txt className="nearby-distance" color="muted" lines={1}>{t('nearby.within', { n: fan.within_km })}</Txt>
          </Press>
        ))}
      </div>
    </section>
  )
}

export function NearbyPage() {
  const { t, user, pick } = useApp()
  const startChat = useStartChat()
  const [within, setWithin] = useState(50)
  const [who, setWho] = useState('all')
  const result = usePaged('/profiles/nearby', { within, ...(who === 'star' && { same_star: 'true' }) }, { retry: false })
  if (result.error?.code === 'ADDRESS_NEEDED') {
    return <Empty text={t(user?.pincode ? 'nearby.badPincode' : 'nearby.addPincode')}><Button icon="map-pin" title={t('nearby.addAddress')} to="/me/edit" /></Empty>
  }
  return (
    <PagedList result={result} gap={false} empty={t('nearby.empty')} header={
      <div className="nearby-filters">
        <Choices scroll options={[10, 25, 50, 100, 200].map((n) => ({ id: n, name: t('nearby.within', { n }) }))} value={within} onChange={setWithin} />
        {user?.fan_of ? (
          <Choices scroll options={[{ id: 'all', name: t('nearby.everyone') }, { id: 'star', name: t('nearby.sameStar', { star: pick(user.fan_of, 'name') }) }]} value={who} onChange={setWho} />
        ) : null}
        <Txt kind="small" color="muted" className="padded-x">{t('nearby.privacy')}</Txt>
      </div>
    } renderItem={(fan) => (
      <PersonRow person={fan}>
        <span className="nearby-right">
          <Txt kind="small" color="accent">{t('nearby.within', { n: fan.within_km })}</Txt>
          {fan.fan_of ? <Txt className="nearby-distance" color="muted" lines={1}>{pick(fan.fan_of, 'name')}</Txt> : null}
        </span>
        {/* Message straight away: it follows them first if needed (the client's testing sheet, 19 Dec 2026). */}
        <IconButton icon="message-circle" color="accent" label={t('chat.with', { name: fan.display_name })} onClick={() => startChat(fan)} />
      </PersonRow>
    )} />
  )
}
