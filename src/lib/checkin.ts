// Gym check-in codes: the membership barcode or QR code scanned at the door, drawn on screen.
// bwip-js draws every format; it's loaded only when a code is shown.
import type { CheckInCode, CheckInFormat } from '../types';

export const CHECKIN_FORMATS: { format: CheckInFormat; label: string; twoD: boolean; hint: string }[] = [
  { format: 'code128', label: 'Barcode (Code 128)', twoD: false, hint: 'The usual gym card barcode: letters and numbers.' },
  { format: 'qrcode', label: 'QR Code', twoD: true, hint: 'A square of dots.' },
  { format: 'code39', label: 'Code 39', twoD: false, hint: 'An older barcode: capitals, numbers, - . $ / + % and spaces.' },
  { format: 'ean13', label: 'EAN-13', twoD: false, hint: '13 digits (12 and the check digit is added).' },
  { format: 'upca', label: 'UPC-A', twoD: false, hint: '12 digits (11 and the check digit is added).' },
  { format: 'interleaved2of5', label: 'ITF (Interleaved 2 of 5)', twoD: false, hint: 'Digits only, an even number of them.' },
  { format: 'rationalizedCodabar', label: 'Codabar', twoD: false, hint: 'Digits and - $ : / . +, often starting and ending with A–D.' },
  { format: 'pdf417', label: 'PDF417', twoD: true, hint: 'A wide stacked barcode, like on a driver’s license.' },
  { format: 'azteccode', label: 'Aztec', twoD: true, hint: 'A square with a bullseye in the middle.' },
  { format: 'datamatrix', label: 'Data Matrix', twoD: true, hint: 'A small square with a solid L along two edges.' },
];
export const CHECKIN_FORMAT = Object.fromEntries(CHECKIN_FORMATS.map((f) => [f.format, f])) as Record<CheckInFormat, (typeof CHECKIN_FORMATS)[number]>;

export const MAX_CHECKIN_LENGTH = 300;

/** A check-in code as stored, or undefined if it isn't one. */
export function readCheckIn(raw: unknown): CheckInCode | undefined {
  const r = raw as Partial<CheckInCode> | null | undefined;
  if (!r || typeof r.value !== 'string' || !r.value.trim() || r.value.length > MAX_CHECKIN_LENGTH) return undefined;
  if (!r.format || !CHECKIN_FORMAT[r.format]) return undefined;
  return { value: r.value, format: r.format };
}

/** The code drawn as an SVG string, black on white. Throws with a readable message when the value doesn't fit the format. */
export async function drawCheckIn(code: CheckInCode): Promise<string> {
  const { toSVG } = await import('bwip-js/browser');
  const f = CHECKIN_FORMAT[code.format];
  const text = code.format === 'code39' ? code.value.toUpperCase() : code.value;
  try {
    return toSVG({
      bcid: code.format,
      text,
      scale: 3,
      ...(f.twoD ? {} : { height: 22, includetext: true, textxalign: 'center' as const, textsize: 11 }),
      ...(code.format === 'ean13' || code.format === 'upca' ? { includecheck: true } : {}),
      paddingwidth: 6,
      paddingheight: 6,
      backgroundcolor: 'FFFFFF',
    });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).replace(/^bwipp\.\w+#?\d*:\s*/, '');
    throw new Error(`That doesn't fit ${f.label}: ${msg}`);
  }
}
