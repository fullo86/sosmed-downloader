import { Injectable, NotFoundException } from "@nestjs/common";
import { BehaviorSubject, map } from "rxjs";
import { randomUUID } from "node:crypto";
import { Progress } from "../common/utils";
@Injectable()
export class ProgressService {
  private batches = new Map<
    string,
    { stream: BehaviorSubject<Progress[]>; files: Map<string, string> }
  >();
  create(ids: string[]) {
    const id = randomUUID();
    const rows: Progress[] = ids.map((id) => ({
      id,
      status: "queued",
      percent: 0,
      speed: "",
      message: "",
    }));
    this.batches.set(id, {
      stream: new BehaviorSubject(rows),
      files: new Map(),
    });
    return id;
  }
  get(id: string) {
    const batch = this.batches.get(id);
    if (!batch) throw new NotFoundException("Batch tidak ditemukan.");
    return batch;
  }
  update(id: string, item: string, patch: Partial<Progress>) {
    const { stream } = this.get(id);
    stream.next(
      stream.value.map((row) => (row.id === item ? { ...row, ...patch } : row)),
    );
  }
  observe(id: string) {
    return this.get(id).stream.pipe(map((data) => ({ data })));
  }
  expire(id: string) {
    setTimeout(() => {
      this.batches.get(id)?.stream.complete();
      this.batches.delete(id);
    }, 3600000).unref();
  }
}
