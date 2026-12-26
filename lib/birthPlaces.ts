// Birth timezone options for the "For You" Vedic gemstone reading.
//
// The reading calculates the Moon's sidereal position (Janma Rashi) from the
// exact UTC instant of birth. All of India shares a single clock (IST, UTC+5:30),
// so within India the city itself never changes the Moon sign — only whether the
// birth happened inside India or in another timezone abroad actually matters.

export const INDIA_UTC_OFFSET_MINUTES = 330;

// Plain UTC offsets rather than named zones so historical daylight-saving
// ambiguity does not silently shift someone's birth time.
export interface UtcOffsetOption {
  label: string;
  minutes: number;
}

export const UTC_OFFSET_OPTIONS: readonly UtcOffsetOption[] = [
  { label: 'UTC-08:00 — US Pacific', minutes: -480 },
  { label: 'UTC-07:00 — US Mountain', minutes: -420 },
  { label: 'UTC-06:00 — US Central', minutes: -360 },
  { label: 'UTC-05:00 — US Eastern', minutes: -300 },
  { label: 'UTC-04:00 — Atlantic, Caribbean', minutes: -240 },
  { label: 'UTC-03:00 — Brazil, Argentina', minutes: -180 },
  { label: 'UTC+00:00 — UK, Ireland, Portugal', minutes: 0 },
  { label: 'UTC+01:00 — Central Europe, West Africa', minutes: 60 },
  { label: 'UTC+02:00 — Eastern Europe, South Africa', minutes: 120 },
  { label: 'UTC+03:00 — East Africa, Saudi Arabia', minutes: 180 },
  { label: 'UTC+04:00 — UAE, Oman, Mauritius', minutes: 240 },
  { label: 'UTC+05:00 — Pakistan, Uzbekistan', minutes: 300 },
  { label: 'UTC+05:45 — Nepal', minutes: 345 },
  { label: 'UTC+06:00 — Bangladesh, Bhutan', minutes: 360 },
  { label: 'UTC+07:00 — Thailand, Vietnam, Indonesia (W)', minutes: 420 },
  { label: 'UTC+08:00 — Singapore, Malaysia, Hong Kong', minutes: 480 },
  { label: 'UTC+09:00 — Japan, Korea', minutes: 540 },
  { label: 'UTC+10:00 — Australia (East)', minutes: 600 },
  { label: 'UTC+12:00 — New Zealand', minutes: 720 },
];
