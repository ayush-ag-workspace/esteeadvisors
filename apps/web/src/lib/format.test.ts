import { describe, expect, it } from 'vitest';
import { formatPercent, formatPrice, formatSigned, formatVolume } from './format';

describe('format', () => {
  it('matches the reference design', () => {
    expect(formatPrice(1425.6)).toBe('₹ 1,425.60');
    expect(formatPrice(812.4)).toBe('₹ 812.40');
    expect(formatPercent(2.35)).toBe('+2.35%');
    expect(formatPercent(-0.72)).toBe('-0.72%');
    expect(formatVolume(12_500_000)).toBe('12.5M');
    expect(formatVolume(8_700_000)).toBe('8.7M');
  });

  it('handles edge cases', () => {
    expect(formatPercent(0)).toBe('0.00%');
    expect(formatSigned(-13.7)).toBe('-13.70');
    expect(formatPrice(125000)).toBe('₹ 1,25,000.00'); // Indian grouping
    expect(formatVolume(950)).toBe('950');
    expect(formatVolume(2_400_000_000)).toBe('2.4B');
    expect(formatVolume(999_960)).toBe('1.0M');
    expect(formatVolume(999_960_000)).toBe('1.0B');
  });
});
