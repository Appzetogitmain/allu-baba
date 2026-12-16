// Indian pincodes with their city or district, state and centre point, for "Fans near you". The list is made from India Post's
// open data by scripts/make-pincodes.js, so nobody's address is ever sent to another service.
import fs from 'node:fs'
import zlib from 'node:zlib'

let list

/** Reads the file the first time a pincode is needed. */
function load() {
  if (list) return list
  const file = zlib.gunzipSync(fs.readFileSync(new URL('../data/pincodes.tsv.gz', import.meta.url))).toString('utf8')
  list = new Map(file.split('\n').map((line) => {
    const [pincode, lat, lng, city, state] = line.split('\t')
    // A few pincodes have no known position. They still fill in the city and state.
    return [pincode, { pincode, city, state, lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null }]
  }))
  return list
}

/** { pincode, city, state, lat, lng }, or null for a pincode that isn't in the list. */
export const findPincode = (pincode) => load().get(pincode) ?? null

/** Distances are only ever shown as one of these bands, so nobody can work out where a member lives. */
export const BANDS = [5, 10, 25, 50, 100, 200]
export const distanceBand = (metres) => BANDS.find((km) => metres <= km * 1000) ?? null
