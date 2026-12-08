// A size-bounded LRU map: decoded planes are evicted oldest-first once their
// summed byte size passes the budget.

export class Lru<V> {
  private items = new Map<string, { value: V; size: number }>();
  private used = 0;

  constructor(
    readonly budget: number,
    private sizeOf: (v: V) => number,
  ) {}

  get(key: string): V | undefined {
    const hit = this.items.get(key);
    if (!hit) return undefined;
    this.items.delete(key);
    this.items.set(key, hit);
    return hit.value;
  }

  has(key: string): boolean {
    return this.items.has(key);
  }

  set(key: string, value: V): void {
    const old = this.items.get(key);
    if (old) {
      this.used -= old.size;
      this.items.delete(key);
    }
    const size = this.sizeOf(value);
    this.items.set(key, { value, size });
    this.used += size;
    for (const [k, item] of this.items) {
      if (this.used <= this.budget || this.items.size <= 1) break;
      this.items.delete(k);
      this.used -= item.size;
    }
  }

  get bytes(): number {
    return this.used;
  }

  get size(): number {
    return this.items.size;
  }
}
