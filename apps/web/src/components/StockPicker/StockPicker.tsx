import { useMemo } from 'react';
import { useInstruments, useMaxSymbols, useSelection } from '../../data/hooks';
import { setSelection } from '../../data/stores';
import { MultiSelect } from '../MultiSelect/MultiSelect';
import styles from './StockPicker.module.css';

/** Connects the generic MultiSelect to the instrument list and the selection store. */
export function StockPicker() {
  const instruments = useInstruments();
  const selection = useSelection();
  const maxSymbols = useMaxSymbols();
  const options = useMemo(
    () => instruments.map((i) => ({ value: i.symbol, label: i.symbol, description: i.name })),
    [instruments],
  );

  return (
    <section className={styles.bar} aria-label="Stock selection">
      <span className={styles.label} aria-hidden>
        Select Stocks
      </span>
      <MultiSelect
        label="Select stocks"
        options={options}
        value={selection}
        onChange={setSelection}
        maxSelected={maxSymbols}
        placeholder={instruments.length ? 'Choose stocks to watch' : 'Loading stocks…'}
      />
    </section>
  );
}
