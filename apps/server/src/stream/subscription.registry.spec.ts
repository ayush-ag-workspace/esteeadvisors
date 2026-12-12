import { SubscriptionRegistry } from './subscription.registry';

describe('SubscriptionRegistry', () => {
  it('tracks subscriptions per client and returns only new / removed symbols', () => {
    const r = new SubscriptionRegistry<string>();
    expect(r.subscribe('a', ['TCS', 'INFY'])).toEqual(['TCS', 'INFY']);
    expect(r.subscribe('a', ['TCS', 'SBIN'])).toEqual(['SBIN']);
    expect([...r.symbolsOf('a')]).toEqual(['TCS', 'INFY', 'SBIN']);
    expect(r.unsubscribe('a', ['INFY', 'ITC'])).toEqual(['INFY']);
    expect([...r.symbolsOf('a')]).toEqual(['TCS', 'SBIN']);
  });

  it('keeps clients isolated from each other', () => {
    const r = new SubscriptionRegistry<string>();
    r.subscribe('a', ['TCS', 'INFY']);
    r.subscribe('b', ['TCS']);
    r.unsubscribe('b', ['TCS']);
    expect([...r.symbolsOf('a')]).toEqual(['TCS', 'INFY']);
    expect([...(r.subscribersOf('TCS') ?? [])]).toEqual(['a']);
  });

  it('cleans the reverse index when the last subscriber leaves or disconnects', () => {
    const r = new SubscriptionRegistry<string>();
    r.subscribe('a', ['TCS']);
    r.subscribe('b', ['TCS', 'ITC']);
    r.removeClient('b');
    expect(r.subscribersOf('ITC')).toBeUndefined();
    expect([...(r.subscribersOf('TCS') ?? [])]).toEqual(['a']);
    r.unsubscribe('a', ['TCS']);
    expect(r.subscribersOf('TCS')).toBeUndefined();
    expect(r.watchedSymbolCount).toBe(0);
    expect(r.clientCount).toBe(1);
  });
});
