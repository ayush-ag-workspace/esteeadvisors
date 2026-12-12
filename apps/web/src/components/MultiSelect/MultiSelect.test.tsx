import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MultiSelect, type MultiSelectOption } from './MultiSelect';

const OPTIONS: MultiSelectOption[] = [
  { value: 'HDFCBANK', label: 'HDFCBANK', description: 'HDFC Bank' },
  { value: 'TCS', label: 'TCS', description: 'Tata Consultancy Services' },
  { value: 'ICICIBANK', label: 'ICICIBANK', description: 'ICICI Bank' },
  { value: 'INFY', label: 'INFY', description: 'Infosys' },
  { value: 'SBIN', label: 'SBIN', description: 'State Bank of India' },
];

let latest: string[] = [];
function Harness({ initial = [] as string[], max = Infinity }) {
  const [value, setValue] = useState<string[]>(initial);
  latest = value;
  return <MultiSelect label="Select stocks" options={OPTIONS} value={value} onChange={setValue} maxSelected={max} />;
}

const open = () => fireEvent.click(screen.getByRole('button', { name: /Select stocks:/ }));

beforeAll(() => {
  // jsdom has no matchMedia
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList);
});
afterEach(cleanup);

describe('MultiSelect: Select all / Clear all', () => {
  it('selects every option, keeping existing ones first', () => {
    render(<Harness initial={['INFY']} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(latest).toEqual(['INFY', 'HDFCBANK', 'TCS', 'ICICIBANK', 'SBIN']);
    expect((screen.getByRole('button', { name: 'Select all' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('with a search, selects only the matches', () => {
    render(<Harness />);
    open();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'bank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Select matches' }));
    expect(latest).toEqual(['HDFCBANK', 'ICICIBANK', 'SBIN']);
  });

  it('respects the selection limit', () => {
    render(<Harness initial={['TCS']} max={3} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(latest).toHaveLength(3);
    expect(screen.getByText('Limit of 3 reached')).toBeTruthy();
  });

  it('closes on Escape after Select all, even though the button disabled itself', () => {
    render(<Harness />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.keyDown(document.body, { key: 'Escape' }); // focus may have fallen back to <body>
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape from inside the popover', () => {
    render(<Harness />);
    open();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Clear all' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('clears everything', () => {
    render(<Harness initial={['TCS', 'INFY']} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(latest).toEqual([]);
    expect((screen.getByRole('button', { name: 'Clear all' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
