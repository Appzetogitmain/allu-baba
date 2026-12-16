// Makes src/data/pincodes.tsv.gz from India Post's "All India Pincode Directory" (data.gov.in, Government Open Data
// License - India), a CSV with one row for each post office. Run it again when India Post publishes a newer list:
//   node scripts/make-pincodes.js directory.csv
import fs from 'node:fs'
import zlib from 'node:zlib'

const rows = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean).map((line) => [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)/g)].map((m) => (m[1] ?? m[2]).trim()))
const head = rows.shift()
const at = (name) => head.indexOf(name)
const [PIN, DISTRICT, STATE, LAT, LNG] = ['Pincode', 'District', 'StateName', 'Latitude', 'Longitude'].map(at)

const km = (a, b) => {
  const rad = Math.PI / 180
  const x = (b[1] - a[1]) * rad * Math.cos(((a[0] + b[0]) / 2) * rad), y = (b[0] - a[0]) * rad
  return Math.hypot(x, y) * 6371
}
/** The point nearest to all the others, so a few wrong positions don't move it. */
const middle = (points) => {
  const sample = points.length > 200 ? points.filter((_, i) => i % Math.ceil(points.length / 200) === 0) : points
  let best = null
  for (const p of sample) {
    const sum = sample.reduce((total, q) => total + Math.min(km(p, q), 300), 0)
    if (!best || sum < best[0]) best = [sum, p]
  }
  return best?.[1] ?? null
}
const most = (list) => Object.entries(list.reduce((all, x) => ({ ...all, [x]: (all[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0][0]
const SMALL = new Set(['and', 'of'])
const proper = (text) => text.toLowerCase().replace(/[a-z]+/g, (w) => (SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)))

const pins = new Map()
for (const r of rows) {
  // Codes from 900000 are the army's own post, with no fixed place.
  if (!/^[1-8]\d{5}$/.test(r[PIN] ?? '')) continue
  const entry = pins.get(r[PIN]) ?? pins.set(r[PIN], { points: [], districts: [], states: [] }).get(r[PIN])
  const point = [Number(r[LAT]), Number(r[LNG])]
  if (point[0] > 6 && point[0] < 38 && point[1] > 68 && point[1] < 98) {
    entry.points.push(point)
  }
  if (r[DISTRICT] && r[DISTRICT] !== 'NA') entry.districts.push(r[DISTRICT])
  if (r[STATE] && r[STATE] !== 'NA') entry.states.push(r[STATE])
}
// Pincodes that share their first three digits are in the same sorting district, so they can check each other.
const areas = new Map()
for (const [pin, x] of pins) (areas.get(pin.slice(0, 3)) ?? areas.set(pin.slice(0, 3), []).get(pin.slice(0, 3))).push(...x.points)

// Some offices' decimal positions were once read as degrees, minutes and seconds: 17.4415 became 17°44'15", or 17.7375.
const unmixed = (v) => { const d = Math.floor(v), m = Math.floor((v - d) * 60 + 1e-6), sec = ((v - d) * 60 - m) * 60; return d + m / 100 + sec / 10000 }
/** An office's position, put right when that brings it clearly closer to the rest of its sorting district. */
const corrected = (p, { centre, spread }) => {
  const fixed = [unmixed(p[0]), unmixed(p[1])]
  return km(p, centre) > Math.max(15, spread * 1.5) && km(fixed, centre) < km(p, centre) * 0.7 ? fixed : p
}
/** The middle of a sorting district, and how far half of its offices are from it. */
const measure = (points) => {
  const centre = middle(points)
  return centre && { centre, spread: points.map((p) => km(p, centre)).sort((x, y) => x - y)[points.length >> 1] }
}
// Measured twice, because the first middle still has the wrong positions in it.
for (const [area, points] of areas) {
  const first = measure(points)
  areas.set(area, first && measure(points.map((p) => corrected(p, first))))
}

// People in these cities give the city, not the postal district around it.
const CITIES = { 110: 'New Delhi', 400: 'Mumbai', 500: 'Hyderabad', 560: 'Bengaluru', 600: 'Chennai', 700: 'Kolkata' }
const SPELLINGS = { Visakhapatanam: 'Visakhapatnam' }

const lines = []
let placed = 0
for (const [pin, x] of [...pins].sort()) {
  if (!x.districts.length || !x.states.length) continue
  const area = areas.get(pin.slice(0, 3))
  // Anything still far outside the district is wrong in a way that can't be put right.
  const best = area && middle(x.points.map((p) => corrected(p, area)).filter((p) => km(p, area.centre) < Math.max(30, area.spread * 4)))
  // Otherwise the middle of a small sorting district, such as a city, is close enough.
  const spot = best ?? (area?.spread < 25 ? area.centre : null)
  const district = proper(most(x.districts))
  if (spot) placed += 1
  lines.push([pin, spot ? spot[0].toFixed(3) : '', spot ? spot[1].toFixed(3) : '', CITIES[pin.slice(0, 3)] ?? SPELLINGS[district] ?? district, proper(most(x.states))].join('\t'))
}
fs.writeFileSync(new URL('../src/data/pincodes.tsv.gz', import.meta.url), zlib.gzipSync(lines.join('\n'), { level: 9 }))
console.log(`${lines.length} pincodes, ${placed} with a position`)
