import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { api } from "../src/api/client";
import { useReels } from "../src/stores/reels";

vi.mock("../src/api/client", () => ({
  api: { post: vi.fn(), get: vi.fn() },
  errorText: () => "Instagram meminta login atau verifikasi.",
  errorStatus: (e: { response?: { status: number } }) => e.response?.status,
}));
const open = { state: "open", profileAvailable: true, message: "Login sendiri di browser, lalu coba scan lagi." };
const idle = { state: "idle", profileAvailable: true, message: "Jendela ditutup. Coba scan lagi." };
const result = {
  scanId: "same-session", complete: false, reason: "no_new_items", warning: "Hasil parsial",
  metadataUnavailable: 0, selected: ["Code1", "Code2"],
  items: [1, 2, 3].map((i) => ({
    id: `Code${i}`, title: `Code${i}`, url: "", thumbnail: "", date: "", duration: null,
    metadataStatus: "unrequested",
  })),
};
describe("hubungkan Instagram", () => {
  let s: ReturnType<typeof useReels>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    setActivePinia(createPinia());
    s = useReels();
  });
  afterEach(() => {
    s.$dispose();
    vi.useRealTimers();
  });
  it("401 menampilkan tindakan login, bukan membuka browser otomatis", async () => {
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status: 401 } });
    await s.scan(new FormData());
    expect(s.instagramNeeded).toBe(true);
    expect(s.instagramRetry).toBe(true);
    expect(s.scanStatus).toContain("Hubungkan Instagram");
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(s.locked).toBe(false);
  });
  it("buka browser → pengguna menutup → finish → scan memakai range yang tetap sama", async () => {
    vi.mocked(api.post)
      .mockRejectedValueOnce({ response: { status: 401 } })
      .mockResolvedValueOnce({ data: open })
      .mockResolvedValueOnce({ data: idle })
      .mockResolvedValueOnce({ data: result });
    vi.mocked(api.get).mockResolvedValueOnce({ data: idle });
    await s.setRange({ mode: "index", from: "2", to: "3" });
    const form = new FormData();
    form.set("profile", "@sample_user");
    form.set("mode", "index");
    form.set("from", "2");
    form.set("to", "3");
    await s.scan(form);
    await s.connectInstagram();
    expect(s.instagramOpen).toBe(true);
    expect(s.instagramInfo).toContain("Login sendiri");
    await vi.advanceTimersByTimeAsync(2000);
    expect(s.instagramOpen).toBe(false);
    expect(s.instagramRetry).toBe(true);
    expect(await s.finishInstagram()).toBe(true);
    await s.scan(form);
    expect(s.scanId).toBe("same-session");
    expect(s.selected).toEqual(["Code2", "Code3"]);
    expect(s.instagramNeeded).toBe(false);
    expect(s.instagramRetry).toBe(false);
    await s.setRange({ mode: "index", from: "1", to: "2" });
    expect(s.selected).toEqual(["Code1", "Code2"]);
    expect(api.post).toHaveBeenCalledTimes(4);
    expect(vi.mocked(api.post).mock.calls.map((call) => call[0])).toEqual([
      "/reels/scan", "/instagram/connect", "/instagram/finish", "/reels/scan",
    ]);
  });
  it("verifikasi sesudah hasil parsial menampilkan kembali tombol dan mempertahankan item", async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...result, reason: "login_required" } });
    await s.scan(new FormData());
    expect(s.items).toHaveLength(3);
    expect(s.instagramNeeded).toBe(true);
    expect(s.instagramRetry).toBe(true);
  });
  it("429 tidak membuka browser atau mencoba ulang otomatis", async () => {
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status: 429 } });
    await s.scan(new FormData());
    expect(s.instagramNeeded).toBe(false);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.get).not.toHaveBeenCalled();
  });
  it("dua klik connect tidak membuka dua jendela dan disposal membatalkan polling", async () => {
    let resolve!: (value: { data: typeof open }) => void;
    vi.mocked(api.post).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    const pending = s.connectInstagram();
    expect(s.locked).toBe(true);
    await s.connectInstagram();
    expect(api.post).toHaveBeenCalledTimes(1);
    resolve({ data: open });
    await pending;
    s.$dispose();
    await vi.advanceTimersByTimeAsync(10000);
    expect(api.get).not.toHaveBeenCalled();
  });
  it("gagal finish/konflik profil tidak memulai scan baru", async () => {
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status: 409 } });
    expect(await s.finishInstagram()).toBe(false);
    expect(s.locked).toBe(false);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.post).mock.calls[0][0]).toBe("/instagram/finish");
  });
});
