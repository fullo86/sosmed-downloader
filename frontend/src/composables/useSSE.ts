export interface Row {
  id: string;
  status: "queued" | "downloading" | "done" | "skipped" | "failed";
  percent: number;
  speed: string;
  message: string;
}
function validRows(value: unknown): value is Row[] {
  return Array.isArray(value) && value.every((row) =>
    row && typeof row.id === "string" &&
    ["queued", "downloading", "done", "skipped", "failed"].includes(row.status) &&
    typeof row.percent === "number" && Number.isFinite(row.percent) &&
    typeof row.speed === "string" && typeof row.message === "string",
  );
}
export function useSSE(
  id: string,
  onRows: (rows: Row[]) => void,
  onState: (text: string) => void,
) {
  const url = "/api/progress/" + encodeURIComponent(id);
  let source: EventSource | undefined;
  let stopped = false;
  let retryDelay = 1000;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let probeTimer: ReturnType<typeof setTimeout> | undefined;
  let probe: AbortController | undefined;

  function close() {
    stopped = true;
    source?.close();
    clearTimeout(retryTimer);
    clearTimeout(probeTimer);
    probe?.abort();
  }
  function accept(rows: unknown) {
    if (!validRows(rows)) throw new Error("Snapshot progres tidak valid.");
    onRows(rows);
    if (rows.length && rows.every((r) => ["done", "skipped", "failed"].includes(r.status))) {
      close();
      onState("");
    }
  }
  async function recover() {
    const controller = new AbortController();
    probe = controller;
    probeTimer = setTimeout(() => controller.abort(), 5000);
    try {
      // EventSource tidak memberikan status HTTP. Hanya 404 snapshot yang
      // memastikan batch hilang; gangguan jaringan/5xx tetap boleh dicoba ulang.
      const response = await fetch(url + "/snapshot", {
        signal: controller.signal, cache: "no-store",
      });
      if (stopped) return;
      if (response.status === 404) {
        close();
        onState("Sesi progres berakhir.");
        return;
      }
      if (response.ok) {
        const data = await response.json();
        if (!stopped) accept(data.rows);
      }
    } catch {
      // Pertahankan snapshot terakhir selama backend tidak dapat dijangkau.
    } finally {
      clearTimeout(probeTimer);
      probe = undefined;
    }
    if (!stopped) {
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15000);
    }
  }
  function connect() {
    if (stopped) return;
    const current = new EventSource(url);
    source = current;
    const interrupted = () => {
      if (stopped || source !== current) return;
      source = undefined;
      current.close();
      onState("Koneksi progres terputus. Menyambung kembali…");
      void recover();
    };
    current.onopen = () => {
      if (stopped || source !== current) return;
      retryDelay = 1000;
      onState("");
    };
    current.onerror = interrupted;
    current.onmessage = (e) => {
      if (stopped || source !== current) return;
      try {
        accept(JSON.parse(e.data));
      } catch {
        interrupted();
      }
    };
  }
  connect();
  return close;
}
