import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { api } from "../src/api/client";
import { useReels } from "../src/stores/reels";
import { selectRange } from "../src/utils/selection";
import { useSSE, type Row } from "../src/composables/useSSE";

vi.mock("../src/api/client", () => ({
  api: { post: vi.fn(), get: vi.fn() },
  errorStatus: (e: { response?: { status: number } }) => e.response?.status,
  errorText: () => "Permintaan gagal.",
}));
vi.mock("../src/composables/useSSE", () => ({
  useSSE: vi.fn(() => vi.fn()),
}));
const items = Array.from({ length: 75 }, (_, i) => ({
  id: `Code${i + 1}`, title: `Reel ${i + 1}`, url: "", thumbnail: "",
  date: "", duration: null, metadataStatus: "unrequested",
}));
const result = {
  scanId: "session", items, selected: items.slice(0, 20).map((r) => r.id),
  warning: "Hasil mungkin belum lengkap.", complete: false,
  reason: "no_new_items", metadataUnavailable: 0,
};
describe("pilihan pada sesi scan", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });
  it("75 hasil tetap tersedia, rentang 1–20 hanya mencentang 20; ubah kedua batas tanpa API/scan ulang", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: result });
    const s = useReels();
    await s.scan(new FormData());
    expect(s.items).toHaveLength(75);
    expect(s.selected).toHaveLength(20);
    await s.setRange({ mode: "index", from: "20", to: "22" });
    expect(s.items).toHaveLength(75);
    expect(s.selected).toEqual(["Code20", "Code21", "Code22"]);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(s.warning).toContain("belum lengkap");
    expect(s.scanStatus).toBe("Ditemukan 75 Reel. Daftar mungkin belum lengkap.");
  });
  it("226 hasil: pilih semua → 226, kosongkan → 0, hanya Reel 3 dan 5 masuk payload dan SSE", async () => {
    const gallery = Array.from({ length: 226 }, (_, i) => ({ ...items[0], id: `Code${i + 1}` }));
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...result, items: gallery, selected: [] } })
      .mockResolvedValueOnce({ data: { batchId: "selected-batch" } });
    const s = useReels();
    await s.scan(new FormData());
    expect(s.items).toHaveLength(226);
    expect(s.selectedCount).toBe(20);
    expect(s.partiallySelected).toBe(true);
    expect(s.allSelected).toBe(false);
    s.toggleAll();
    expect(s.selectedCount).toBe(226);
    expect(s.selected).toEqual(gallery.map((r) => r.id));
    expect(s.isSelected("Code226")).toBe(true);
    expect(s.allSelected).toBe(true);
    expect(s.partiallySelected).toBe(false);
    s.toggleAll();
    expect(s.selectedCount).toBe(0);
    expect(s.allSelected).toBe(false);
    expect(s.partiallySelected).toBe(false);
    await s.download();
    expect(api.post).toHaveBeenCalledTimes(1);
    s.setSelected("Code3", true);
    s.setSelected("Code5", true);
    s.setSelected("Code5", true);
    s.setSelected("Unknown", true);
    expect(s.selected).toEqual(["Code3", "Code5"]);
    expect(s.selectedCount).toBe(2);
    expect(s.partiallySelected).toBe(true);
    await s.setRange({ mode: "index", from: "1", to: "20" });
    expect(s.selected).toEqual(["Code3", "Code5"]); // Render/rentang sama bukan perubahan pengguna.
    await s.download();
    expect(api.post).toHaveBeenLastCalledWith("/reels/download", {
      scanId: "session", ids: ["Code3", "Code5"],
    });
    expect(vi.mocked(useSSE).mock.calls[0][0]).toBe("selected-batch");
    const payload = vi.mocked(api.post).mock.calls[1][1] as { ids: string[] };
    expect(payload.ids).not.toBe(s.selected); // Snapshot batch, bukan referensi pilihan reaktif.
    s.toggleAll();
    s.setSelected("Code3", false);
    expect(s.selected).toEqual(["Code3", "Code5"]); // Kontrol terkunci selama batch aktif.
    vi.mocked(useSSE).mock.calls[0][1]([
      { id: "Code3", status: "done", percent: 100, speed: "", message: "" },
      { id: "Code5", status: "done", percent: 100, speed: "", message: "" },
    ]);
    expect(s.selected).toEqual(["Code3", "Code5"]);
    await s.setRange({ mode: "index", from: "4", to: "6" });
    expect(s.selected).toEqual(["Code4", "Code5", "Code6"]);
    s.setSelected("Code5", false);
    expect(s.selected).toEqual(["Code4", "Code6"]);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...result, items: gallery, scanId: "new-session" } });
    await s.scan(new FormData());
    expect(s.selected).toEqual(["Code4", "Code5", "Code6"]);
    expect(s.batchId).toBe("");
  });
  it("beralih tanggal mengambil metadata sekali; tanggal kosong tidak otomatis terpilih, tetapi bisa manual", async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: result }).mockResolvedValueOnce({
      data: {
        items: items.map((r, i) => ({
          ...r, date: i === 1 ? "" : i === 0 ? "2026-01-01" : "2026-01-02",
          metadataStatus: i === 1 ? "failed" : "ready",
        })),
        metadataUnavailable: 1,
      },
    });
    const s = useReels();
    await s.scan(new FormData());
    await s.setRange({ mode: "date", from: "2026-01-01", to: "2026-01-02" });
    expect(s.items).toHaveLength(75);
    expect(s.selected).toHaveLength(74);
    expect(s.selected).not.toContain("Code2");
    s.selected.push("Code2");
    expect(s.selected).toContain("Code2");
    await s.setRange({ mode: "index", from: "1", to: "20" });
    await s.setRange({ mode: "date", from: "2026-01-01", to: "2026-01-01" });
    expect(s.selected).toEqual(["Code1"]);
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.post).mock.calls[1][0]).toBe("/reels/scans/session/metadata");
  });
  it("mencegah scan kedua sebelum permintaan pertama selesai", async () => {
    let resolve!: (value: any) => void;
    vi.mocked(api.post).mockReturnValue(new Promise((done) => { resolve = done; }));
    const s = useReels();
    const pending = s.scan(new FormData());
    expect(s.scanning).toBe(true);
    await s.scan(new FormData());
    expect(api.post).toHaveBeenCalledTimes(1);
    resolve({ data: result });
    await pending;
    expect(s.scanning).toBe(false);
  });
  it("rentang invalid tidak memilih item", () => {
    expect(selectRange(items, { mode: "index", from: "20", to: "1" })).toEqual([]);
    expect(selectRange(items, { mode: "date", from: "2026-02-30", to: "2026-03-01" })).toEqual([]);
  });
  it("226 thumbnail melewati scan/store; pratinjau tidak mengganti pilihan manual dan gagal tidak merusak scan", async () => {
    const gallery = Array.from({ length: 226 }, (_, i) => ({
      ...items[i % items.length], id: `Long${i + 1}`, thumbnail: `https://cdn.example/${i + 1}.jpg`,
    }));
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...result, items: gallery } })
      .mockResolvedValueOnce({ data: { id: "Long1", thumbnail: "https://cdn.example/new.jpg" } })
      .mockRejectedValueOnce(new Error("Thumbnail gagal"));
    const s = useReels();
    await s.scan(new FormData());
    expect(s.items).toHaveLength(226);
    expect(s.selected).toEqual(gallery.slice(0, 20).map((r) => r.id));
    expect(s.items[225].thumbnail).toBe("https://cdn.example/226.jpg");
    s.selected = ["Long226"];
    await Promise.all([s.loadThumbnail("Long1"), s.loadThumbnail("Long1"), s.loadThumbnail("Long2")]);
    expect(s.selected).toEqual(["Long226"]);
    expect(s.items[0].thumbnail).toBe("https://cdn.example/new.jpg");
    expect(s.error).toBe("");
    expect(s.previews).toEqual({ Long1: "done", Long2: "done" });
    await s.loadThumbnail("Long2");
    expect(api.post).toHaveBeenCalledTimes(3);
  });
  it("galeri tanggal tersedia saat enrichment masih berjalan", async () => {
    let resolve!: (value: any) => void;
    vi.mocked(api.post).mockResolvedValueOnce({ data: result })
      .mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const s = useReels();
    await s.setRange({ mode: "date", from: "2026-01-01", to: "2026-01-02" });
    const pending = s.scan(new FormData());
    await vi.waitFor(() => expect(s.metadataBusy).toBe(true));
    expect(s.scanning).toBe(false);
    expect(s.items).toHaveLength(75);
    expect(s.selected).toEqual([]);
    resolve({ data: { items, metadataUnavailable: 0 } });
    await pending;
  });
  it("respons thumbnail sesi lama diabaikan", async () => {
    let resolve!: (value: any) => void;
    vi.mocked(api.post).mockResolvedValueOnce({ data: result })
      .mockReturnValueOnce(new Promise((done) => { resolve = done; }))
      .mockResolvedValueOnce({ data: { ...result, scanId: "new-session" } });
    const s = useReels();
    await s.scan(new FormData());
    const pending = s.loadThumbnail("Code1");
    await s.scan(new FormData());
    resolve({ data: { id: "Code1", thumbnail: "https://cdn.example/old.jpg" } });
    await pending;
    expect(s.items[0].thumbnail).toBe("");
    expect(s.previews).toEqual({});
  });
  it("koneksi terputus tetap mengunci antrean; hanya expiry terkonfirmasi yang membuka UI", async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({ data: result })
      .mockResolvedValueOnce({ data: { batchId: "batch" } });
    const s = useReels();
    await s.scan(new FormData());
    await s.download();
    const [, onRows, onState] = vi.mocked(useSSE).mock.calls[0];
    const rows: Row[] = [{ id: "Code1", status: "downloading", percent: 20, speed: "", message: "" }];
    onRows(rows);
    onState("Koneksi progres terputus. Menyambung kembali…");
    expect(s.active).toBe(true);
    expect(s.locked).toBe(true);
    expect(s.batchExpired).toBe(false);
    await s.download();
    expect(api.post).toHaveBeenCalledTimes(2);
    onState("Sesi progres berakhir.");
    expect(s.active).toBe(false);
    expect(s.locked).toBe(false);
    expect(s.batchExpired).toBe(true);
    expect(s.rows).toEqual(rows);
    expect(s.items).toHaveLength(75);
    expect(s.scanId).toBe("session");
  });
  it("unduhan baru setelah expiry mempertahankan scan dan membersihkan status batch lama", async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({ data: result })
      .mockResolvedValueOnce({ data: { batchId: "expired" } })
      .mockResolvedValueOnce({ data: { batchId: "replacement" } });
    const s = useReels();
    await s.scan(new FormData());
    await s.download();
    const cleanup = vi.mocked(useSSE).mock.results[0].value;
    vi.mocked(useSSE).mock.calls[0][2]("Sesi progres berakhir.");
    await s.download();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(s.batchId).toBe("replacement");
    expect(s.batchExpired).toBe(false);
    expect(s.connection).toBe("");
    expect(s.active).toBe(true);
    expect(s.scanId).toBe("session");
    vi.mocked(useSSE).mock.calls[1][1]([
      { id: "Code1", status: "skipped", percent: 100, speed: "", message: "" },
    ]);
    expect(s.active).toBe(false);
    expect(s.locked).toBe(false);
  });
  it("dispose store menutup SSE dan pekerjaan reconnect", async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({ data: result })
      .mockResolvedValueOnce({ data: { batchId: "batch" } });
    const s = useReels();
    await s.scan(new FormData());
    await s.download();
    const cleanup = vi.mocked(useSSE).mock.results[0].value;
    s.$dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
