import { defineStore } from "pinia";
import { computed, onScopeDispose, ref } from "vue";
import { api, errorStatus, errorText } from "../api/client";
import { useSSE, type Row } from "../composables/useSSE";
import { selectRange, validRange, type Range } from "../utils/selection";
export interface Reel {
  id: string;
  title: string;
  thumbnail: string;
  url: string;
  date: string;
  duration: number | null;
  metadataStatus?: "unrequested" | "ready" | "failed";
}
interface InstagramStatus {
  state: "idle" | "opening" | "open" | "closing" | "scanning";
  message: string;
  profileAvailable: boolean;
}
export const useReels = defineStore("reels", () => {
  const items = ref<Reel[]>([]),
    selected = ref<string[]>([]),
    rows = ref<Row[]>([]);
  const scanId = ref(""),
    batchId = ref(""),
    busy = ref(false),
    error = ref(""),
    connection = ref(""),
    batchExpired = ref(false),
    active = ref(false);
  const scanning = ref(false),
    metadataBusy = ref(false),
    warning = ref(""),
    scanStatus = ref(""),
    metadataUnavailable = ref(0),
    range = ref<Range>({ mode: "index", from: "1", to: "20" });
  const previews = ref<Record<string, "loading" | "done">>({});
  const instagramNeeded = ref(false),
    instagramRetry = ref(false),
    instagramBusy = ref(false),
    instagramOpen = ref(false),
    instagramInfo = ref("");
  const locked = computed(() => busy.value || active.value || metadataBusy.value || instagramBusy.value);
  const rangeError = computed(() => validRange(range.value) ? "" : "Isi rentang awal dan akhir yang valid (inklusif).");
  // Satu-satunya state pilihan adalah selected; seluruh tampilan diturunkan darinya.
  const selectedIds = computed(() => new Set(selected.value));
  const selectedCount = computed(() => selected.value.length);
  const allSelected = computed(() =>
    items.value.length > 0 && items.value.every((r) => selectedIds.value.has(r.id)),
  );
  const partiallySelected = computed(() => selectedCount.value > 0 && !allSelected.value);
  let close: (() => void) | undefined;
  let instagramTimer: ReturnType<typeof setTimeout> | undefined;
  let instagramProbe: AbortController | undefined;
  let instagramVersion = 0;
  let disposed = false;
  function stopInstagramPoll() {
    instagramVersion++;
    clearTimeout(instagramTimer);
    instagramProbe?.abort();
  }
  onScopeDispose(() => {
    disposed = true;
    close?.();
    stopInstagramPoll();
  });
  function instagramStatus(status: InstagramStatus) {
    instagramOpen.value = ["opening", "open", "closing"].includes(status.state);
    instagramInfo.value = status.message;
  }
  function pollInstagram(version: number) {
    if (disposed || version !== instagramVersion || !instagramOpen.value) return;
    instagramTimer = setTimeout(async () => {
      const probe = new AbortController();
      instagramProbe = probe;
      try {
        const { data } = await api.get<InstagramStatus>("/instagram/status", { signal: probe.signal, timeout: 5000 });
        if (!disposed && version === instagramVersion) instagramStatus(data);
      } catch {
        if (!disposed && version === instagramVersion)
          instagramInfo.value = "Status browser belum dapat dibaca. Periksa backend; Anda tetap dapat mencoba scan lagi.";
      } finally {
        if (instagramProbe === probe) instagramProbe = undefined;
      }
      pollInstagram(version);
    }, 2000);
  }
  async function connectInstagram() {
    if (locked.value || instagramOpen.value) return;
    stopInstagramPoll();
    instagramBusy.value = true;
    error.value = "";
    instagramInfo.value = "Membuka Chromium. Login dan verifikasi hanya di jendela Instagram…";
    try {
      const { data } = await api.post<InstagramStatus>("/instagram/connect");
      if (disposed) return;
      instagramRetry.value = true;
      instagramStatus(data);
      pollInstagram(instagramVersion);
    } catch (e) {
      error.value = errorText(e);
      instagramInfo.value = "Browser belum berhasil dihubungkan. Periksa pesan kesalahan lalu coba lagi.";
    } finally {
      instagramBusy.value = false;
    }
  }
  async function finishInstagram() {
    if (locked.value) return false;
    stopInstagramPoll();
    instagramBusy.value = true;
    error.value = "";
    try {
      const { data } = await api.post<InstagramStatus>("/instagram/finish");
      if (disposed) return false;
      instagramStatus(data);
      return true;
    } catch (e) {
      error.value = errorText(e);
      pollInstagram(instagramVersion);
      return false;
    } finally {
      instagramBusy.value = false;
    }
  }
  function applyRange() {
    selected.value = selectRange(items.value, range.value);
  }
  function isSelected(id: string) {
    return selectedIds.value.has(id);
  }
  function setSelected(id: string, checked: boolean) {
    if (locked.value || !items.value.some((r) => r.id === id)) return;
    if (checked && !isSelected(id)) selected.value = [...selected.value, id];
    if (!checked) selected.value = selected.value.filter((value) => value !== id);
  }
  function toggleAll() {
    if (locked.value) return;
    // Gunakan semua hasil sesi, bukan kartu yang kebetulan terlihat di viewport.
    selected.value = allSelected.value ? [] : items.value.map((r) => r.id);
  }
  async function setRange(value: Range) {
    if (value.mode === range.value.mode && value.from === range.value.from && value.to === range.value.to) return;
    range.value = { ...value };
    applyRange();
    if (value.mode === "date") await loadDates();
  }
  async function loadDates() {
    if (!scanId.value || locked.value || !items.value.some((r) => r.metadataStatus === "unrequested")) return;
    metadataBusy.value = true;
    error.value = "";
    try {
      const { data } = await api.post(`/reels/scans/${scanId.value}/metadata`);
      items.value = data.items;
      metadataUnavailable.value = data.metadataUnavailable;
      applyRange();
    } catch (e) {
      error.value = errorText(e);
    } finally {
      metadataBusy.value = false;
    }
  }
  async function loadThumbnail(id: string) {
    if (!scanId.value || previews.value[id] || !items.value.some((r) => r.id === id)) return;
    const session = scanId.value;
    previews.value[id] = "loading";
    try {
      const { data } = await api.post(`/reels/scans/${session}/items/${encodeURIComponent(id)}/thumbnail`);
      if (disposed || scanId.value !== session) return;
      const item = items.value.find((r) => r.id === data.id && r.id === id);
      // Jangan ganti seluruh items/selected: pilihan manual harus tetap utuh.
      if (item && /^https:\/\//i.test(data.thumbnail || "")) item.thumbnail = data.thumbnail;
    } catch {
      // Placeholder tetap tersedia; kegagalan pratinjau bukan kegagalan scan.
    } finally {
      if (!disposed && scanId.value === session) previews.value[id] = "done";
    }
  }
  async function scan(data: FormData) {
    if (locked.value) return;
    busy.value = true;
    scanning.value = true;
    scanStatus.value = String(data.get("links") || "").trim()
      ? "Memuat daftar tautan manual" + (data.get("mode") === "date" ? " dan membaca tanggal melalui yt-dlp…" : "…")
      : data.get("mode") === "date"
      ? "Memindai grid publik dengan Chromium, lalu membaca tanggal melalui yt-dlp…"
      : "Memindai grid publik dengan Chromium dan menggulir daftar Reel…";
    warning.value = "";
    metadataUnavailable.value = 0;
    error.value = "";
    connection.value = "";
    batchExpired.value = false;
    close?.();
    scanId.value = "";
    batchId.value = "";
    rows.value = [];
    items.value = [];
    selected.value = [];
    previews.value = {};
    try {
      // Tampilkan grid dahulu; enrichment tanggal berlangsung sesudah respons scan.
      data.set("deferMetadata", "true");
      const { data: r } = await api.post("/reels/scan", data);
      items.value = r.items;
      scanId.value = r.scanId;
      warning.value = r.warning;
      instagramNeeded.value = r.reason === "login_required";
      instagramRetry.value = instagramNeeded.value;
      metadataUnavailable.value = r.metadataUnavailable;
      scanStatus.value = r.complete
        ? (r.reason === "empty" ? "Profil publik terkonfirmasi kosong." : "Scan selesai; akhir daftar publik terkonfirmasi.")
        : r.reason === "manual" ? "Daftar manual dimuat."
        : `Ditemukan ${r.items.length} Reel. Daftar mungkin belum lengkap.`;
      applyRange();
    } catch (e) {
      error.value = errorText(e);
      instagramNeeded.value = errorStatus(e) === 401;
      instagramRetry.value = instagramNeeded.value;
      scanStatus.value = instagramNeeded.value
        ? "Instagram meminta login atau verifikasi. Hubungkan Instagram, lalu coba scan lagi."
        : "Scan gagal.";
    } finally {
      busy.value = false;
      scanning.value = false;
    }
    if (range.value.mode === "date") await loadDates();
  }
  async function download() {
    if (locked.value || !scanId.value || !selected.value.length) return;
    const payload = { scanId: scanId.value, ids: [...selected.value] };
    busy.value = true;
    error.value = "";
    connection.value = "";
    try {
      const { data } = await api.post("/reels/download", payload);
      close?.();
      batchId.value = data.batchId;
      batchExpired.value = false;
      rows.value = [];
      active.value = true;
      close = useSSE(
        data.batchId,
        (r) => {
          rows.value = r;
          active.value = r.some((x) =>
            ["queued", "downloading"].includes(x.status),
          );
        },
        (text) => {
          connection.value = text;
          if (text === "Sesi progres berakhir.") {
            active.value = false;
            batchExpired.value = true;
          }
        },
      );
    } catch (e) {
      error.value = errorText(e);
    } finally {
      busy.value = false;
    }
  }
  return {
    items,
    selected,
    selectedCount,
    allSelected,
    partiallySelected,
    isSelected,
    setSelected,
    toggleAll,
    rows,
    scanId,
    batchId,
    busy,
    active,
    locked,
    error,
    connection,
    batchExpired,
    scanning,
    metadataBusy,
    warning,
    scanStatus,
    metadataUnavailable,
    previews,
    loadThumbnail,
    instagramNeeded,
    instagramRetry,
    instagramBusy,
    instagramOpen,
    instagramInfo,
    connectInstagram,
    finishInstagram,
    rangeError,
    setRange,
    scan,
    download,
  };
});
