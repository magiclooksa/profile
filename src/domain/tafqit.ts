/** Amounts in Arabic words (تفقيط) for vouchers: 1250.5 → "فقط ألف ومائتان وخمسون ريالاً سعودياً وخمسون هللة لا غير". */

const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
const TEENS = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

/** 0–999 in words. */
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]!);
  if (rest >= 10 && rest < 20) parts.push(TEENS[rest - 10]!);
  else if (rest) {
    const o = rest % 10;
    const t = Math.floor(rest / 10);
    parts.push([o ? ONES[o]! : '', t ? TENS[t]! : ''].filter(Boolean).join(' و'));
  }
  return parts.join(' و');
}

/** A count followed by a scale word, with the usual Arabic forms (ألف، ألفان، ثلاثة آلاف، أحد عشر ألفاً…). */
function scaled(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  const words = below1000(n).replace(/مائتان$/, 'مائتا');
  const last2 = n % 100;
  if (last2 >= 3 && last2 <= 10) return `${words} ${few}`;
  return `${words} ${many}`;
}

/** Whole numbers up to 999,999,999,999 in words. */
export function numberToWords(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return 'صفر';
  const billions = Math.floor(n / 1e9); n %= 1e9;
  const millions = Math.floor(n / 1e6); n %= 1e6;
  const thousands = Math.floor(n / 1e3); n %= 1e3;
  const parts: string[] = [];
  if (billions) parts.push(scaled(billions, 'مليار', 'ملياران', 'مليارات', 'مليار'));
  if (millions) parts.push(scaled(millions, 'مليون', 'مليونان', 'ملايين', 'مليون'));
  if (thousands) parts.push(scaled(thousands, 'ألف', 'ألفان', 'آلاف', 'ألف'));
  if (n) parts.push(below1000(n));
  return parts.join(' و');
}

/** "فقط ... ريالاً سعودياً ... هللة لا غير". */
export function amountInWords(amount: number): string {
  const total = Math.round(Math.abs(amount) * 100);
  const riyals = Math.floor(total / 100);
  const halalas = total % 100;
  const parts: string[] = [];
  if (riyals || !halalas) parts.push(`${numberToWords(riyals)} ${riyals >= 3 && riyals <= 10 ? 'ريالات سعودية' : 'ريال سعودي'}`);
  if (halalas) parts.push(`${numberToWords(halalas)} ${halalas >= 3 && halalas <= 10 ? 'هللات' : 'هللة'}`);
  return `فقط ${parts.join(' و')} لا غير`;
}
