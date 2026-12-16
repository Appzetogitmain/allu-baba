import { Avatar, Press, Txt } from './ui'

/**
 * Gold cards, each with a logo, a name and a short line, as in the client's OTT platforms picture.
 * Used for OTT platforms, film news websites and newspapers. items: [{ id, name, logo_url, detail }].
 * target(item) returns { to } or { href }. Matches LogoGrid.js in the app.
 */
export default function LogoGrid({ items, target }) {
  return (
    <div className="ott-cells">
      {items.map((item) => (
        <Press key={item.id} {...target(item)} className="ott-card">
          <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={44} />
          <span className="flex">
            <Txt className="logo-name" color="cream" lines={item.detail ? 1 : 2}>{item.name}</Txt>
            {item.detail ? <Txt className="ott-tagline" color="muted" lines={1}>{item.detail}</Txt> : null}
          </span>
        </Press>
      ))}
    </div>
  )
}
