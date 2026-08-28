/**
 * Persian number and money formatting.
 *
 * Money is stored in Rial and shown in Toman. `formatToman` is the only place that divides
 * by ten — if you find yourself writing `/ 10` anywhere else, use this instead.
 */

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function toPersianDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/**
 * Persian and Arabic-Indic digits back to Latin.
 *
 * Every free-text input runs through this before parsing: people type phone numbers and
 * amounts with whichever keyboard they have, and `Number("۱۲")` is `NaN`.
 */
export function normalizeDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)) // Persian
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // Arabic-Indic
    .replace(/[٫٬]/g, (d) => (d === "٫" ? "." : ","));
}

/** Grouped Persian numerals, e.g. ۱٬۲۳۴٬۵۶۷. */
export function formatNumber(value: number): string {
  return toPersianDigits(new Intl.NumberFormat("en-US").format(value)).replace(/,/g, "٬");
}

export function rialToToman(amountRial: number): number {
  return Math.round(amountRial / 10);
}

export function tomanToRial(amountToman: number): number {
  return Math.round(amountToman * 10);
}

/** The canonical way to show a stored Rial amount to a user. */
export function formatToman(amountRial: number): string {
  return `${formatNumber(rialToToman(amountRial))} تومان`;
}

/** "۳ جلسه" — Persian has no plural inflection here, so this is just digits plus a noun. */
export function formatCount(value: number, noun: string): string {
  return `${formatNumber(value)} ${noun}`;
}
