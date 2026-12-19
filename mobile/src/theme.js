// Black and gold, as in the designs the client sent on 2 Dec 2026: a dark theatre with gold for actions,
// gold glows around cards, and poster red for alerts and celebrations.
// The website uses these same values (module/user/index.jsx turns them into CSS variables).
/** Gradients, drawn by React Native itself. The website uses the same ones in user.css. */
const shine = 'radial-gradient(circle at 85% 10%, rgba(255, 255, 255, 0.28), transparent 70%)';
const tile = (from, to) => `${shine}, linear-gradient(135deg, ${from}, ${to})`;
export const gradients = {
  gold: 'linear-gradient(160deg, #FFE08A 0%, #F6B93B 45%, #D48A12 100%)',
  banner: 'linear-gradient(135deg, #4A1A80, #140A22)',
  tv: tile('#8B3DFF', '#3B1A9E'),
  radio: tile('#2E6BFF', '#0D2C8F'),
  news: tile('#F2353D', '#8A0B14'),
  movienews: tile('#3DBE4B', '#105F1C'),
  videos: tile('#FFA22E', '#B6530A'),
  movies: tile('#B23BE6', '#5A127F'),
  ott: tile('#1E9FD6', '#0B4F7D'),
  jobs: tile('#18B5A5', '#0A5E56'),
  membership: tile('#E2A21B', '#7A4A06'),
  cricket: tile('#1971C2', '#0B2E59'),
  papers: tile('#C2410C', '#5F1E06'),
  referral: tile('#D6336C', '#6E0F33'),
  rooms: tile('#7048E8', '#2B1773'),
  fotd: tile('#F08C00', '#7A3A00'),
  market: tile('#0CA678', '#04533A'),
};

const dark = {
  page: '#0B0805', // theatre black
  surface: '#16110B', // raised areas and cards
  raised: '#241B10', // pressed and nested areas, empty pictures
  line: '#2E2416',
  border: '#5C4724', // dim gold edges
  ink: '#F6F0E6', // body text
  cream: '#FFF3D6', // headings
  muted: '#A99C86',
  accent: '#F5B83A', // gold
  accentLight: '#FFE08A',
  accentDeep: '#D48A12',
  onAccent: '#1A1206',
  accentSoft: '#3B2B10',
  glow: 'rgba(245, 184, 58, 0.45)',
  heart: '#FF3D6E',
  red: '#F0432B', // poster red: alerts and celebrations
  onRed: '#FFF3D6',
  good: '#4CD07D',
  wait: '#FFCF5C',
  waitSoft: '#3A2E14',
  bad: '#FF8A7A',
  badSoft: '#3D1C22',
  shade: 'rgba(11, 8, 5, 0.7)',
  bar: '#0D0905', // the tab bar
  premium: '#1A1208', // membership and premium cards
  onImage: '#FFF3D6', // text on photos and coloured tiles, light in both themes
  cardNavy: '#14213D', // live score cards
  cardBlue: '#121A33', // booking site cards
};

// The light theme (the user asked for one on 19 Dec 2026): cream paper with darker gold, so text stays readable.
const light = {
  page: '#F7F2E8',
  surface: '#FFFFFF',
  raised: '#EFE6D4',
  line: '#E4D8C2',
  border: '#D3B26E',
  ink: '#211A10',
  cream: '#1A1206', // headings: dark on the light theme
  muted: '#6B6150',
  accent: '#B87A00',
  accentLight: '#F4C04E',
  accentDeep: '#8F5A00',
  onAccent: '#1A1206',
  accentSoft: '#F7E9C8',
  glow: 'rgba(184, 122, 0, 0.28)',
  heart: '#E8174F',
  red: '#D7361F',
  onRed: '#FFFFFF',
  good: '#1C8A49',
  wait: '#8A6000',
  waitSoft: '#FBF0D3',
  bad: '#C0392B',
  badSoft: '#FBE4E0',
  shade: 'rgba(11, 8, 5, 0.55)',
  bar: '#FFFFFF',
  premium: '#FFF6E0',
  onImage: '#FFF3D6',
  cardNavy: '#FFFFFF',
  cardBlue: '#FFFFFF',
};

export const palettes = { dark, light };

/**
 * The colours in use. Styles read them once, when their file loads, so the app picks the theme before
 * loading its screens (see src/Root.js) and starts its screens again when the member changes it.
 */
export const colors = { ...dark };
export let themeMode = 'dark';
export function applyTheme(mode) {
  themeMode = mode === 'light' ? 'light' : 'dark';
  Object.assign(colors, palettes[themeMode]);
}


// Bold colours for pictures that are missing. Each item always gets the same one.
export const posterColors = [
  ['#F0432B', '#FFF3D6'],
  ['#F5B83A', '#1A1206'],
  ['#1E8C7E', '#FFF3D6'],
  ['#8A5A12', '#FFF3D6'],
  ['#2F5BD8', '#FFF3D6'],
  ['#E86A2C', '#1A1206'],
];

// Headings use these font files on both the app and the website. Telugu text uses the Telugu one.
export const fonts = { display: 'AnybodyDisplay', displayTelugu: 'AnekTeluguDisplay', script: 'KaushanScript' };

/** The gold glow around cards and the chosen picture. React Native draws it with boxShadow, the website with box-shadow. */
export const glow = { soft: '0px 0px 10px rgba(245, 184, 58, 0.28)', strong: '0px 0px 16px rgba(245, 184, 58, 0.55)' };

// Telugu letters are tall, so lines need about 1.5 times the text size.
export const type = {
  display: { fontSize: 34, lineHeight: 46 },
  title: { fontSize: 24, lineHeight: 35 },
  heading: { fontSize: 18, lineHeight: 27 },
  label: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24 },
  small: { fontSize: 14, lineHeight: 21 },
};
export const displayKinds = ['display', 'title', 'heading'];

/** Picks a lasting colour for a missing picture. */
export function posterColor(seed = '') {
  let hash = 0;
  for (const char of String(seed)) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return posterColors[hash % posterColors.length];
}
