import { Header } from './components/Header/Header';
import { MarketTable } from './components/MarketTable/MarketTable';
import { StockPicker } from './components/StockPicker/StockPicker';
import styles from './App.module.css';

export function App() {
  return (
    <main className={styles.page}>
      <Header />
      <StockPicker />
      <MarketTable />
    </main>
  );
}
