import { useState } from 'react';
import { useConnectionStatus, useServerSecond } from '../../data/hooks';
import { marketSocket } from '../../data/marketSocket';
import { formatDate, formatTime } from '../../lib/format';
import styles from './Header.module.css';

/** Each part subscribes to its own small store, so a tick re-renders the clock at most, never the table. */
export function Header() {
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <Logo />
        <h1 className={styles.title}>Market Watch</h1>
      </div>
      <div className={styles.meta}>
        <LiveStatus />
        <span className={styles.divider} aria-hidden />
        <ServerClock />
        <RefreshButton />
      </div>
    </header>
  );
}

const STATUS_TEXT = { live: 'Live', connecting: 'Connecting', reconnecting: 'Reconnecting' } as const;

function LiveStatus() {
  const status = useConnectionStatus();
  return (
    <span className={styles.status} role="status" aria-live="polite">
      <span className={`${styles.dot} ${styles[status]}`} aria-hidden />
      <span className={styles.statusText}>{STATUS_TEXT[status]}</span>
    </span>
  );
}

function ServerClock() {
  const second = useServerSecond();
  if (second === null) return <span className={styles.clock}>--:--:--</span>;
  const ts = second * 1000;
  return (
    <time className={styles.clock} dateTime={new Date(ts).toISOString()} title="Time of the latest market update">
      <span className={styles.date}>{formatDate(ts)}</span>
      <span className={styles.time}>{formatTime(ts)}</span>
    </time>
  );
}

function RefreshButton() {
  const [spinning, setSpinning] = useState(false);
  return (
    <button
      type="button"
      className={`${styles.refresh} ${spinning ? styles.spinning : ''}`}
      aria-label="Refresh market data"
      title="Refresh"
      onClick={() => {
        marketSocket.resync();
        setSpinning(true);
      }}
      onAnimationEnd={() => setSpinning(false)}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M20 12a8 8 0 1 1-2.34-5.66"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path d="M20.5 3.5v5h-5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function Logo() {
  return (
    <svg className={styles.logo} width="32" height="32" viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="mw-logo" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#5a6ff8" />
          <stop offset="1" stopColor="#7d8dff" />
        </linearGradient>
      </defs>
      <rect x="2" y="21" width="6" height="9" rx="1" fill="url(#mw-logo)" />
      <rect x="11" y="17" width="6" height="13" rx="1" fill="url(#mw-logo)" />
      <rect x="20" y="13" width="6" height="17" rx="1" fill="url(#mw-logo)" />
      <path d="M2.5 15.5 10.5 8.5l5 3.6L27 3.5" stroke="url(#mw-logo)" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21.2 2.6h6.4V9" stroke="url(#mw-logo)" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
