import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSSE, type Row } from "../src/composables/useSSE";

class FakeSource {
  static instances: FakeSource[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  close = vi.fn();
  constructor(public url: string) {
    FakeSource.instances.push(this);
  }
  message(rows: unknown) {
    this.onmessage?.({ data: JSON.stringify(rows) });
  }
}
const row = (status: Row["status"]): Row => ({
  id: "Code1", status, percent: status === "done" ? 100 : 20, speed: "", message: "",
});
const flush = async () => { await vi.advanceTimersByTimeAsync(0); };

describe("pemulihan SSE", () => {
  let onRows: ReturnType<typeof vi.fn>, onState: ReturnType<typeof vi.fn>;
  let stop: (() => void) | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSource.instances = [];
    vi.stubGlobal("EventSource", FakeSource);
    vi.stubGlobal("fetch", vi.fn());
    onRows = vi.fn();
    onState = vi.fn();
  });
  afterEach(() => {
    stop?.();
    stop = undefined;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  function start() {
    stop = useSSE("batch", onRows, onState);
    return FakeSource.instances[0];
  }
  it("snapshot SSE sukses/final menutup koneksi tanpa probe atau retry", () => {
    const source = start();
    source.onopen?.();
    source.message([row("downloading")]);
    source.message([row("done")]);
    expect(onRows).toHaveBeenLastCalledWith([row("done")]);
    expect(source.close).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenLastCalledWith("");
    expect(fetch).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("gangguan sementara mengambil snapshot lalu membuka SSE baru, bukan menganggap sesi berakhir", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ rows: [row("downloading")] })));
    const first = start();
    first.onerror?.();
    await flush();
    expect(fetch).toHaveBeenCalledWith("/api/progress/batch/snapshot", {
      signal: expect.any(AbortSignal), cache: "no-store",
    });
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(onRows).toHaveBeenLastCalledWith([row("downloading")]);
    expect(onState).toHaveBeenLastCalledWith(expect.stringContaining("Menyambung kembali"));
    await vi.advanceTimersByTimeAsync(1000);
    const second = FakeSource.instances[1];
    expect(second.url).toBe("/api/progress/batch");
    second.onopen?.();
    second.message([row("done")]);
    first.message([row("queued")]);
    expect(onRows).toHaveBeenLastCalledWith([row("done")]);
    expect(onState).toHaveBeenLastCalledWith("");
  });
  it("404 mengakhiri sesi dan retry, tetapi tidak menghapus baris terakhir", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));
    const source = start();
    source.message([row("downloading")]);
    source.onerror?.();
    await flush();
    expect(onState).toHaveBeenLastCalledWith("Sesi progres berakhir.");
    expect(onRows).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSource.instances).toHaveLength(1);
  });
  it("snapshot final saat terputus menyelesaikan progres tanpa membuka SSE lagi", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ rows: [row("skipped"), { ...row("failed"), id: "Code2" }] })));
    start().onerror?.();
    await flush();
    expect(onRows).toHaveBeenCalledTimes(1);
    expect(onState).toHaveBeenLastCalledWith("");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("jaringan gagal dan HTTP 503 tetap retry dengan jeda bertambah", async () => {
    vi.mocked(fetch)
      .mockRejectedValueOnce(new TypeError("Network error"))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    start().onerror?.();
    await flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSource.instances).toHaveLength(2);
    FakeSource.instances[1].onerror?.();
    await flush();
    await vi.advanceTimersByTimeAsync(1999);
    expect(FakeSource.instances).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSource.instances).toHaveLength(3);
    expect(onState).not.toHaveBeenCalledWith("Sesi progres berakhir.");
  });
  it("probe yang macet dibatalkan setelah lima detik lalu retry", async () => {
    vi.mocked(fetch).mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    start().onerror?.();
    await vi.advanceTimersByTimeAsync(5000);
    const signal = vi.mocked(fetch).mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSource.instances).toHaveLength(2);
  });
  it("menutup sesi membatalkan probe dan mengabaikan respons terlambat", async () => {
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValue(new Promise((done) => { resolve = done; }));
    const source = start();
    source.onerror?.();
    stop?.();
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true);
    resolve(new Response(null, { status: 404 }));
    await flush();
    expect(onState).not.toHaveBeenCalledWith("Sesi progres berakhir.");
    expect(onRows).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cleanup membatalkan retry yang menunggu", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("Network error"));
    start().onerror?.();
    await flush();
    stop?.();
    await vi.advanceTimersByTimeAsync(60000);
    expect(FakeSource.instances).toHaveLength(1);
  });
  it("payload SSE/snapshot tidak valid tidak merusak baris terakhir", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ rows: null })));
    const source = start();
    source.message([row("downloading")]);
    source.onmessage?.({ data: "not JSON" });
    await flush();
    expect(onRows).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    FakeSource.instances[1].message([{ ...row("done"), percent: "100" }]);
    expect(onRows).toHaveBeenCalledTimes(1);
  });
});
