import type { Response } from 'express';

export interface TimingEntry {
  name: string;
  durationMs: number;
  desc?: string;
}

export class RequestTimer {
  private readonly label: string;
  private readonly startedAt: number;
  private readonly entries: TimingEntry[] = [];

  constructor(label: string) {
    this.label = label;
    this.startedAt = performance.now();
  }

  async time<T>(name: string, fn: () => Promise<T>, desc?: string): Promise<T> {
    const start = performance.now();
    try {
      return await fn();
    } finally {
      this.record(name, performance.now() - start, desc);
    }
  }

  record(name: string, durationMs: number, desc?: string): void {
    this.entries.push({
      name,
      durationMs: Math.max(0, Math.round(durationMs * 10) / 10),
      desc,
    });
  }

  totalMs(): number {
    return Math.round((performance.now() - this.startedAt) * 10) / 10;
  }

  slowest(): TimingEntry | null {
    if (this.entries.length === 0) return null;
    return this.entries.reduce((max, cur) => (cur.durationMs > max.durationMs ? cur : max));
  }

  toHeaderValue(): string {
    const parts = this.entries.map((e) => {
      const base = `${e.name};dur=${e.durationMs}`;
      return e.desc ? `${base};desc="${e.desc.replace(/"/g, '')}"` : base;
    });
    parts.push(`total;dur=${this.totalMs()}`);
    return parts.join(', ');
  }

  applyHeader(res: Response): void {
    if (!res.headersSent) {
      res.setHeader('Server-Timing', this.toHeaderValue());
    }
  }

  summary(): Record<string, unknown> {
    const total = this.totalMs();
    const slowest = this.slowest();
    const steps: Record<string, number> = {};
    for (const e of this.entries) {
      steps[e.name] = e.durationMs;
    }
    return {
      totalMs: total,
      slowestStep: slowest?.name ?? null,
      slowestMs: slowest?.durationMs ?? 0,
      steps,
    };
  }

  log(extra?: string): void {
    const total = this.totalMs();
    const slowest = this.slowest();
    const detail = this.entries.map((e) => `${e.name}=${e.durationMs}ms`).join(' ');
    const slowestTxt = slowest ? ` | slowest=${slowest.name} (${slowest.durationMs}ms)` : '';
    const extraTxt = extra ? ` | ${extra}` : '';
    console.log(`[timing] ${this.label}: ${detail} total=${total}ms${slowestTxt}${extraTxt}`);
  }
}
