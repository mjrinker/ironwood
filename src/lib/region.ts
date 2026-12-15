// First-run defaults that depend on where the person is. Units default to imperial in the U.S.
// The device's time zone says where it is better than its language does (plenty of phones
// outside the U.S. are set to American English), so that's checked first.

/** IANA zones in the 50 states (plus the old US/* aliases). */
const US_ZONE =
  /^(America\/(New_York|Detroit|Chicago|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Menominee|Indianapolis|Louisville|Fort_Wayne|Knox_IN|Shiprock|Atka|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)|Pacific\/Honolulu|US\/.+)$/;

/** Whether the device is in the U.S.: by its time zone, or (with no useful zone) its language's region. */
export function inUS(timeZone: string | undefined, languages: readonly string[]): boolean {
  if (timeZone && timeZone !== 'UTC' && timeZone !== 'Etc/UTC') return US_ZONE.test(timeZone);
  const tag = languages.find((l) => /^[a-z]{2,3}-[A-Za-z]{2}\b/.test(l));
  return !!tag && /^[a-z]{2,3}-US\b/i.test(tag);
}

export interface UnitDefaults {
  weightUnit: 'kg' | 'lbs';
  distanceUnit: 'km' | 'mi';
  lengthUnit: 'cm' | 'in';
  volumeUnit: 'ml' | 'floz';
}

export function unitDefaults(timeZone: string | undefined, languages: readonly string[]): UnitDefaults {
  return inUS(timeZone, languages) ? { weightUnit: 'lbs', distanceUnit: 'mi', lengthUnit: 'in', volumeUnit: 'floz' } : { weightUnit: 'kg', distanceUnit: 'km', lengthUnit: 'cm', volumeUnit: 'ml' };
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
