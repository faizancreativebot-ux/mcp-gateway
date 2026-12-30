import { randomUUID } from "node:crypto";
export type Pending = { id: string; principal: string; tool: string; arguments: unknown; expiresAt: number };
export class Approvals {
  private pending = new Map<string, { view: Pending; finish: (allow: boolean) => void }>();
  private closed = false;
  constructor(private readonly ttlMs = 20000, private readonly max = 100) {}
  request(principal: string, tool: string, args: unknown, signal: AbortSignal): Promise<boolean> {
    if (this.closed || signal.aborted || this.pending.size >= this.max) return Promise.resolve(false);
    const id = randomUUID();
    const view: Pending = { id, principal, tool, arguments: structuredClone(args), expiresAt: Date.now() + this.ttlMs };
    return new Promise(resolve => {
      const finish = (allow: boolean) => {
        this.pending.delete(id);
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        resolve(allow && !signal.aborted && Date.now() < view.expiresAt);
      };
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, this.ttlMs);
      this.pending.set(id, { view, finish });
      signal.addEventListener("abort", cancel, { once: true });
      if (signal.aborted) cancel();
    });
  }
  list(): Pending[] { return [...this.pending.values()].map(x => structuredClone(x.view)); }
  decide(id: string, allow: boolean): boolean {
    const row = this.pending.get(id);
    if (!row) return false;
    if (Date.now() >= row.view.expiresAt) { row.finish(false); return false; }
    row.finish(allow);
    return true;
  }
  close() { this.closed = true; for (const row of this.pending.values()) row.finish(false); }
}
