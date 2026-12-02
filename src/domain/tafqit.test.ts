import { describe, expect, it } from 'vitest';
import { amountInWords, numberToWords } from './tafqit';

describe('Arabic amounts in words', () => {
  it.each([
    [0, 'صفر'],
    [1, 'واحد'],
    [11, 'أحد عشر'],
    [25, 'خمسة وعشرون'],
    [100, 'مائة'],
    [250, 'مائتان وخمسون'],
    [1000, 'ألف'],
    [2000, 'ألفان'],
    [3000, 'ثلاثة آلاف'],
    [15000, 'خمسة عشر ألف'],
    [200000, 'مائتا ألف'],
    [1250, 'ألف ومائتان وخمسون'],
    [2_500_000, 'مليونان وخمسمائة ألف'],
    [105_300, 'مائة وخمسة آلاف وثلاثمائة'],
  ])('%d → %s', (n, words) => {
    expect(numberToWords(n)).toBe(words);
  });

  it('writes riyals and halalas', () => {
    expect(amountInWords(1250.5)).toBe('فقط ألف ومائتان وخمسون ريال سعودي وخمسون هللة لا غير');
    expect(amountInWords(5)).toBe('فقط خمسة ريالات سعودية لا غير');
    expect(amountInWords(0.25)).toBe('فقط خمسة وعشرون هللة لا غير');
    expect(amountInWords(0)).toBe('فقط صفر ريال سعودي لا غير');
  });
});
