import { db } from './index.js'

// The client's testing sheet (19 Dec 2026): clubs are split into Movies and Cricket, and Telugu and Hindi. Hero shows ten
// heroes of each language as sub-groups. Cricket has batsmen, bowlers, fielders, captains and the IPL teams.
// Stars start without a photo: admins add photos they have the right to use.

const HEROES = {
  te: [['Allu Arjun', 'అల్లు అర్జున్'], ['Chiranjeevi', 'చిరంజీవి'], ['Nagarjuna', 'నాగార్జున'], ['Mahesh Babu', 'మహేష్ బాబు'], ['Prabhas', 'ప్రభాస్'],
    ['Jr NTR', 'జూనియర్ ఎన్టీఆర్'], ['Ram Charan', 'రామ్ చరణ్'], ['Pawan Kalyan', 'పవన్ కళ్యాణ్'], ['Venkatesh', 'వెంకటేష్'], ['Balakrishna', 'బాలకృష్ణ']],
  hi: [['Shah Rukh Khan', 'షారుఖ్ ఖాన్'], ['Salman Khan', 'సల్మాన్ ఖాన్'], ['Aamir Khan', 'ఆమిర్ ఖాన్'], ['Hrithik Roshan', 'హృతిక్ రోషన్'],
    ['Ranbir Kapoor', 'రణబీర్ కపూర్'], ['Akshay Kumar', 'అక్షయ్ కుమార్'], ['Ajay Devgn', 'అజయ్ దేవగన్'], ['Ranveer Singh', 'రణవీర్ సింగ్'],
    ['Amitabh Bachchan', 'అమితాబ్ బచ్చన్'], ['Kartik Aaryan', 'కార్తీక్ ఆర్యన్']],
}
export const CRICKET_CATEGORIES = [
  ['batsman', 'Batsmen', 'బ్యాట్స్‌మెన్', 'बल्लेबाज़', 'Runs and Records'],
  ['bowler', 'Bowlers', 'బౌలర్లు', 'गेंदबाज़', 'Pace and Spin'],
  ['fielder', 'Fielders', 'ఫీల్డర్లు', 'फ़ील्डर', 'Catches Win Matches'],
  ['captain', 'Captains', 'కెప్టెన్లు', 'कप्तान', 'Leading from the Front'],
  ['ipl', 'IPL Teams', 'ఐపీఎల్ జట్లు', 'आईपीएल टीमें', 'Your IPL Team'],
]
const CRICKETERS = [
  ['captain', 'MS Dhoni', 'ఎంఎస్ ధోనీ'], ['captain', 'Rohit Sharma', 'రోహిత్ శర్మ'], ['captain', 'Suryakumar Yadav', 'సూర్యకుమార్ యాదవ్'],
  ['batsman', 'Virat Kohli', 'విరాట్ కోహ్లీ'], ['batsman', 'Shubman Gill', 'శుభ్‌మన్ గిల్'], ['batsman', 'KL Rahul', 'కేఎల్ రాహుల్'],
  ['batsman', 'Yashasvi Jaiswal', 'యశస్వి జైస్వాల్'], ['batsman', 'Rishabh Pant', 'రిషభ్ పంత్'],
  ['bowler', 'Jasprit Bumrah', 'జస్‌ప్రీత్ బుమ్రా'], ['bowler', 'Mohammed Siraj', 'మహమ్మద్ సిరాజ్'], ['bowler', 'Kuldeep Yadav', 'కుల్దీప్ యాదవ్'],
  ['bowler', 'Arshdeep Singh', 'అర్ష్‌దీప్ సింగ్'],
  ['fielder', 'Ravindra Jadeja', 'రవీంద్ర జడేజా'], ['fielder', 'Hardik Pandya', 'హార్దిక్ పాండ్యా'], ['fielder', 'Axar Patel', 'అక్షర్ పటేల్'],
]
const IPL_TEAMS = [['csk', 'Chennai Super Kings'], ['mi', 'Mumbai Indians'], ['rcb', 'Royal Challengers Bengaluru'], ['kkr', 'Kolkata Knight Riders'],
  ['srh', 'Sunrisers Hyderabad'], ['dc', 'Delhi Capitals'], ['pbks', 'Punjab Kings'], ['rr', 'Rajasthan Royals'], ['gt', 'Gujarat Titans'],
  ['lsg', 'Lucknow Super Giants']]

const sameName = (name) => ({ $expr: { $eq: [{ $toLower: '$name' }, name.toLowerCase()] } })

export async function moviesAndCricket() {
  const now = new Date()
  const admin = (await db.one('user_roles', { role: 'super_admin' }))?.user_id ?? null
  // Every category and club so far is about movies. Movie Lovers becomes Movies.
  await db.updateMany('club_categories', { field: { $exists: false } }, { $set: { field: 'movies' } })
  await db.update('club_categories', { key: 'movie_lovers' }, { $set: { name: 'Movies', name_te: 'సినిమాలు', name_hi: 'फ़िल्में' } })
  const last = await db.find('club_categories', {}, { sort: { sort_order: -1 }, limit: 1 })
  let order = (last[0]?.sort_order ?? 0) + 1
  const category = {}
  for (const [key, name, nameTe, nameHi, tagline] of CRICKET_CATEGORIES) {
    category[key] = await db.one('club_categories', { key }) ?? await db.insert('club_categories', {
      key, name, name_te: nameTe, name_hi: nameHi, tagline, profession: key === 'ipl' ? null : 'cricketer', role: key === 'ipl' ? null : key,
      field: 'cricket', banner_media_id: null, club_id: null, sort_order: order++, is_active: true,
    })
  }
  const hero = await db.one('club_categories', { key: 'hero' })

  // A star's language comes from their films: Hindi if they only act in Hindi films, otherwise Telugu.
  for (const person of await db.find('celebrities', { industry: { $exists: false } })) {
    const films = await db.distinct('movie_cast', 'movie_id', { celebrity_id: person.id })
    const languages = await db.distinct('movies', 'language', { id: { $in: films } })
    const industry = languages.includes('hi') && !languages.includes('te') ? 'hi' : 'te'
    await db.update('celebrities', { id: person.id }, { $set: { industry } })
  }

  const club = async (name, fields) => {
    const existing = await db.one('fan_clubs', { name_key: name.toLowerCase() })
    if (existing) return existing
    const { about, ...rest } = fields
    return db.insert('fan_clubs', {
      name, name_key: name.toLowerCase(), description: `The fan club for everyone who loves ${about}. Share posts, cheer together and meet other fans.`,
      rules: 'Be respectful. Celebrate, don’t attack other fans.', category: rest.celebrity_id ? 'celebrity' : 'topic', movie_id: null,
      cover_media_id: null, visibility: 'public', status: 'approved', review_reason: null, reviewed_by: admin, reviewed_at: now, created_by: admin, ...rest,
    })
  }
  const star = async (name, nameTe, profession, extra) => {
    const found = await db.one('celebrities', sameName(name))
    if (found) {
      await db.update('celebrities', { id: found.id }, { $set: extra })
      return found
    }
    return db.insert('celebrities', {
      name, name_te: nameTe, profession, bio: '', photo_media_id: null, image_rights: '', is_active: true, industry: null, role: null, ...extra,
    })
  }
  const official = async (person, categoryId, field, language) => {
    const own = await db.one('fan_clubs', { celebrity_id: person.id, is_official: true })
    if (own) return db.update('fan_clubs', { id: own.id }, { $set: { category_id: categoryId, field, language } })
    return club(`${person.name} Fans`, { about: person.name, celebrity_id: person.id, is_official: true, official_key: person.id, category_id: categoryId, field, language })
  }
  // Each cricket category gets its own club, like the movie ones.
  for (const key of Object.keys(category)) {
    if (category[key].club_id) continue
    const own = await club(`${category[key].name} Fans Club`, { about: category[key].name.toLowerCase(), celebrity_id: null, is_official: false, category_id: category[key].id, field: 'cricket', language: null })
    await db.update('club_categories', { id: category[key].id }, { $set: { club_id: own.id } })
  }
  for (const [language, list] of Object.entries(HEROES)) {
    for (const [name, nameTe] of list) await official(await star(name, nameTe, 'actor', { industry: language }), hero?.id ?? null, 'movies', language)
  }
  for (const [role, name, nameTe] of CRICKETERS) {
    await official(await star(name, nameTe, 'cricketer', { industry: null, role }), category[role].id, 'cricket', null)
  }
  for (const [code, name] of IPL_TEAMS) {
    if (!(await db.exists('fan_clubs', { official_key: `ipl:${code}` }))) {
      await club(`${name} Fans`, { about: name, celebrity_id: null, is_official: true, official_key: `ipl:${code}`, category_id: category.ipl.id, field: 'cricket', language: null })
    }
  }

  // The other clubs: cricket if their category is, and the language of their star.
  const cricket = new Set((await db.find('club_categories', { field: 'cricket' })).map((c) => c.id))
  for (const c of await db.find('fan_clubs', { field: { $exists: false } })) {
    const person = c.celebrity_id && await db.one('celebrities', { id: c.celebrity_id })
    await db.update('fan_clubs', { id: c.id }, { $set: { field: cricket.has(c.category_id) ? 'cricket' : 'movies', language: person?.industry ?? null } })
  }
}
