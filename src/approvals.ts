import { randomUUID } from "node:crypto";

export interface PendingApproval {
  id: string;
  principal: string;
  tool: string;
  arguments: Record<string, unknown>;
  createdAt: number;
  expiresAt: number;
}
interface Entry {
  request: PendingApproval;
  finish: (allowed: boolean) => void;
}

// An approval is bound to one live request. No reusable approval token is issued.
export class Approvals {
  private readonly pending = new Map<string, Entry>();
  constructor(private readonly ttlMs = 25_000, private readonly limit = 32) {}
  list(): PendingApproval[] {
    return [...this.pending.values()].map(entry => structuredClone(entry.request));
  }
  request(principal: string, tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted || this.pending.size >= this.limit || Buffer.byteLength(JSON.stringify(args)) > 65_536)
      return Promise.resolve(false);
    const id = randomUUID();
    const createdAt = Date.now();
    const request = { id, principal, tool, arguments: structuredClone(args), createdAt, expiresAt: createdAt + this.ttlMs };
    return new Promise(resolve => {
      const finish = (allowed: boolean) => {
        if (!this.pending.delete(id)) return;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        resolve(allowed && !signal.aborted && Date.now() < request.expiresAt);
      };
      const abort = () => finish(false);
      const timer = setTimeout(abort, this.ttlMs);
      this.pending.set(id, { request, finish });
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
  }
  decide(id: string, allowed: boolean): boolean {
    const entry = this.pending.get(id);
    if (!entry || Date.now() >= entry.request.expiresAt) return false;
    entry.finish(allowed);
    return true;
  }
  close(): void {
    for (const entry of this.pending.values()) entry.finish(false);
  }
}
