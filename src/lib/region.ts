// First-run unit defaults by where the device is. Most of the world uses metric (GLOBAL); the
// OVERRIDES table lists only the countries that differ, and only the units that differ.
//
// Where: the device's time zone says where it is better than its language does (plenty of
// phones outside the U.S. are set to American English), so that's checked first. Only the zones
// of override countries are listed; any other real zone means GLOBAL. With no useful zone, the
// language's region (en-GB → GB) decides.

export type BodyWeightUnit = 'kg' | 'lbs' | 'st';

export interface UnitDefaults {
  /** Lifting weights. */
  weightUnit: 'kg' | 'lbs';
  /** Body weight and lean mass. */
  bodyWeightUnit: BodyWeightUnit;
  distanceUnit: 'km' | 'mi';
  /** Body measurements. */
  lengthUnit: 'cm' | 'in';
  /** Water. */
  volumeUnit: 'ml' | 'floz';
}

export const GLOBAL: UnitDefaults = { weightUnit: 'kg', bodyWeightUnit: 'kg', distanceUnit: 'km', lengthUnit: 'cm', volumeUnit: 'ml' };

const US_CUSTOMARY: Partial<UnitDefaults> = { weightUnit: 'lbs', bodyWeightUnit: 'lbs', distanceUnit: 'mi', lengthUnit: 'in', volumeUnit: 'floz' };
/** UK: stone for body weight, miles on the road, inches for waists; gym plates are kg, drinks mL. */
const BRITISH: Partial<UnitDefaults> = { bodyWeightUnit: 'st', distanceUnit: 'mi', lengthUnit: 'in' };
/** Miles on the road, pounds for body weight and at the gym (U.S. equipment), inches; drinks mL. */
const CARIBBEAN_US: Partial<UnitDefaults> = { weightUnit: 'lbs', bodyWeightUnit: 'lbs', distanceUnit: 'mi', lengthUnit: 'in' };

/** By ISO 3166 country code: only what differs from GLOBAL. */
export const OVERRIDES: Record<string, Partial<UnitDefaults>> = {
  // U.S. customary: the U.S., its territories, the Compact states and Liberia.
  US: US_CUSTOMARY, PR: US_CUSTOMARY, VI: US_CUSTOMARY, GU: US_CUSTOMARY, MP: US_CUSTOMARY, AS: US_CUSTOMARY, UM: US_CUSTOMARY,
  PW: US_CUSTOMARY, FM: US_CUSTOMARY, MH: US_CUSTOMARY, LR: US_CUSTOMARY,
  // The UK, the Crown Dependencies, and UK territories that drive in miles.
  GB: BRITISH, JE: BRITISH, GG: BRITISH, IM: BRITISH, FK: BRITISH, SH: BRITISH,
  // Ireland: metric roads since 2005, but body weight in stone.
  IE: { bodyWeightUnit: 'st' },
  // Canada: metric on paper, but pounds for body weight and gym plates, and inches for the body.
  CA: { weightUnit: 'lbs', bodyWeightUnit: 'lbs', lengthUnit: 'in' },
  // The Caribbean: miles on the road; pounds too where U.S. ties are strongest.
  BS: CARIBBEAN_US, BZ: CARIBBEAN_US, KY: CARIBBEAN_US, TC: CARIBBEAN_US, VG: CARIBBEAN_US,
  AG: { distanceUnit: 'mi' }, AI: { distanceUnit: 'mi' }, DM: { distanceUnit: 'mi' }, GD: { distanceUnit: 'mi' },
  KN: { distanceUnit: 'mi' }, LC: { distanceUnit: 'mi' }, MS: { distanceUnit: 'mi' }, VC: { distanceUnit: 'mi' },
};

/** IANA zones of the override countries (canonical names and the old aliases browsers still report). */
const ZONES: [RegExp, string][] = [
  [/^(America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Indianapolis|Louisville|Fort_Wayne|Knox_IN|Shiprock|Atka|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)|Pacific\/Honolulu|US\/.+|Navajo)$/, 'US'],
  [/^America\/Puerto_Rico$/, 'PR'],
  [/^America\/(St_Thomas|Virgin)$/, 'VI'],
  [/^Pacific\/Guam$/, 'GU'],
  [/^Pacific\/Saipan$/, 'MP'],
  [/^Pacific\/(Pago_Pago|Samoa)$/, 'AS'],
  [/^Pacific\/(Midway|Wake|Johnston)$/, 'UM'],
  [/^Pacific\/Palau$/, 'PW'],
  [/^Pacific\/(Chuuk|Truk|Yap|Pohnpei|Ponape|Kosrae)$/, 'FM'],
  [/^(Pacific\/(Majuro|Kwajalein)|Kwajalein)$/, 'MH'],
  [/^Africa\/Monrovia$/, 'LR'],
  [/^(Europe\/(London|Belfast)|GB|GB-Eire)$/, 'GB'],
  [/^Europe\/Jersey$/, 'JE'],
  [/^Europe\/Guernsey$/, 'GG'],
  [/^Europe\/Isle_of_Man$/, 'IM'],
  [/^Atlantic\/Stanley$/, 'FK'],
  [/^Atlantic\/St_Helena$/, 'SH'],
  [/^(Europe\/Dublin|Eire)$/, 'IE'],
  [
    /^(America\/(St_Johns|Halifax|Glace_Bay|Moncton|Goose_Bay|Toronto|Montreal|Nipigon|Thunder_Bay|Iqaluit|Pangnirtung|Atikokan|Coral_Harbour|Winnipeg|Rainy_River|Resolute|Rankin_Inlet|Regina|Swift_Current|Edmonton|Yellowknife|Cambridge_Bay|Inuvik|Creston|Dawson_Creek|Fort_Nelson|Whitehorse|Dawson|Vancouver|Blanc-Sablon)|Canada\/.+)$/,
    'CA',
  ],
  [/^America\/Nassau$/, 'BS'],
  [/^America\/Belize$/, 'BZ'],
  [/^America\/Cayman$/, 'KY'],
  [/^America\/Grand_Turk$/, 'TC'],
  [/^America\/Tortola$/, 'VG'],
  [/^America\/Antigua$/, 'AG'],
  [/^America\/Anguilla$/, 'AI'],
  [/^America\/Dominica$/, 'DM'],
  [/^America\/Grenada$/, 'GD'],
  [/^America\/St_Kitts$/, 'KN'],
  [/^America\/St_Lucia$/, 'LC'],
  [/^America\/Montserrat$/, 'MS'],
  [/^America\/St_Vincent$/, 'VC'],
];

const useful = (tz: string | undefined): tz is string => !!tz && !/^(Etc\/)?(UTC|GMT|UCT|Universal|Zulu)([+-]\d+)?$/.test(tz) && tz !== 'Etc/Unknown';

/**
 * The country the units should follow: an override country, or null for GLOBAL. A real time zone
 * decides on its own; with none, the first language that names a region.
 */
export function unitCountry(timeZone: string | undefined, languages: readonly string[]): string | null {
  if (useful(timeZone)) return ZONES.find(([re]) => re.test(timeZone))?.[1] ?? null;
  const tag = languages.find((l) => /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.test(l));
  const cc = tag?.match(/^[a-z]{2,3}[-_]([A-Za-z]{2})\b/)?.[1].toUpperCase();
  return cc && OVERRIDES[cc] ? cc : null;
}

/** Whether the device is in the U.S. (its territories count). */
export const inUS = (timeZone: string | undefined, languages: readonly string[]) => {
  const c = unitCountry(timeZone, languages);
  return c != null && OVERRIDES[c] === US_CUSTOMARY;
};

export function unitDefaults(timeZone: string | undefined, languages: readonly string[]): UnitDefaults {
  const c = unitCountry(timeZone, languages);
  return { ...GLOBAL, ...(c ? OVERRIDES[c] : {}) };
}

/** For this device. */
export function deviceUnitDefaults(): UnitDefaults {
  let tz: string | undefined;
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    tz = undefined;
  }
  const langs = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
  return unitDefaults(tz, langs);
}
