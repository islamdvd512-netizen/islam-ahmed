/** A small least-recently-used map. */
export class LruCache<V> {
  private map = new Map<string, V>();
  constructor(private readonly limit: number) {}

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): V | undefined {
    if (!this.map.has(key)) return undefined;
    const v = this.map.get(key) as V;
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.limit) {
      const oldest = this.map.keys().next().value as string;
      this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }
}

/** FNV-1a, 32 bit, as 8 hex characters. */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Cache key for an image address. Long data URLs are hashed rather than kept whole. */
export function cacheKey(src: string): string {
  if (src.length <= 512) return `u:${src}`;
  return `h:${src.length}:${fnv1a(src)}:${fnv1a(src.slice(-256))}`;
}
