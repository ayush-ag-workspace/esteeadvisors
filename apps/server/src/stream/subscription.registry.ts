/**
 * Two-way index of which client watches which symbol.
 *
 *   clientToSymbols: client -> Set<symbol>   (what this user selected)
 *   symbolToClients: symbol -> Set<client>   (who needs this symbol's updates)
 *
 * The reverse index makes fan-out cost proportional to the actual
 * (changed symbol × subscriber) pairs, not to clients × instruments. Each
 * client has its own set, so one user's selection cannot affect another's.
 *
 * Generic over the client type so it can be unit-tested without real sockets.
 */
export class SubscriptionRegistry<TClient> {
  private readonly clientToSymbols = new Map<TClient, Set<string>>();
  private readonly symbolToClients = new Map<string, Set<TClient>>();

  addClient(client: TClient): void {
    if (!this.clientToSymbols.has(client)) this.clientToSymbols.set(client, new Set());
  }

  /** Removes a client and all its subscriptions. */
  removeClient(client: TClient): void {
    const symbols = this.clientToSymbols.get(client);
    if (!symbols) return;
    for (const symbol of symbols) this.unlink(symbol, client);
    this.clientToSymbols.delete(client);
  }

  /** Subscribes to the given symbols; returns only the ones that are new for this client. */
  subscribe(client: TClient, symbols: Iterable<string>): string[] {
    this.addClient(client);
    const own = this.clientToSymbols.get(client)!;
    const added: string[] = [];
    for (const symbol of symbols) {
      if (own.has(symbol)) continue;
      own.add(symbol);
      let subscribers = this.symbolToClients.get(symbol);
      if (!subscribers) this.symbolToClients.set(symbol, (subscribers = new Set()));
      subscribers.add(client);
      added.push(symbol);
    }
    return added;
  }

  /** Unsubscribes from the given symbols; returns only the ones that were actually removed. */
  unsubscribe(client: TClient, symbols: Iterable<string>): string[] {
    const own = this.clientToSymbols.get(client);
    if (!own) return [];
    const removed: string[] = [];
    for (const symbol of symbols) {
      if (!own.delete(symbol)) continue;
      this.unlink(symbol, client);
      removed.push(symbol);
    }
    return removed;
  }

  symbolsOf(client: TClient): ReadonlySet<string> {
    return this.clientToSymbols.get(client) ?? EMPTY;
  }

  subscribersOf(symbol: string): ReadonlySet<TClient> | undefined {
    return this.symbolToClients.get(symbol);
  }

  get clientCount(): number {
    return this.clientToSymbols.size;
  }

  /** Number of distinct symbols with at least one subscriber. */
  get watchedSymbolCount(): number {
    return this.symbolToClients.size;
  }

  get subscriptionCount(): number {
    let total = 0;
    for (const symbols of this.clientToSymbols.values()) total += symbols.size;
    return total;
  }

  private unlink(symbol: string, client: TClient): void {
    const subscribers = this.symbolToClients.get(symbol);
    if (!subscribers) return;
    subscribers.delete(client);
    if (subscribers.size === 0) this.symbolToClients.delete(symbol);
  }
}

const EMPTY: ReadonlySet<string> = new Set();
