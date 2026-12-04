<script setup lang="ts">
import { computed } from "vue";
import { useReels } from "../stores/reels";
const s = useReels();
const ready = computed(
  () =>
    !s.batchExpired &&
    !!s.rows.length &&
    s.rows.every((r) => ["done", "skipped", "failed"].includes(r.status)) &&
    s.rows.some((r) => r.status === "done" || r.status === "skipped"),
);
const names = {
  queued: "Mengantre",
  downloading: "Mengunduh",
  done: "Selesai",
  failed: "Gagal",
  skipped: "Sudah tersedia",
};
</script>
<template>
  <section v-if="s.batchId" class="panel">
    <header>
      <h2>Progres unduhan</h2>
      <a v-if="ready" class="primary" :href="'/api/reels/' + s.batchId + '/zip'"
        >Download semua sebagai ZIP</a
      >
    </header>
    <p v-if="s.active && !s.rows.length" role="status">Menunggu progres unduhan…</p>
    <p role="status">{{ s.connection }}</p>
    <p v-if="s.batchExpired" class="warning">
      Batch sudah kedaluwarsa atau backend dimulai ulang. File MP4 final tetap
      tersimpan di folder unduhan. Mulai unduhan baru dari hasil scan jika sesi
      masih berlaku, atau scan ulang jika sesi juga berakhir.
    </p>
    <article v-for="r in s.rows" :key="r.id">
      <div class="flex justify-between gap-3">
        <b>{{ r.id }}</b
        ><span>{{ names[r.status] }} · {{ r.percent.toFixed(1) }}%</span>
      </div>
      <progress :value="r.percent" max="100"></progress
      ><small>{{ r.speed }} {{ r.message }}</small>
      <a
        v-if="!s.batchExpired && (r.status === 'done' || r.status === 'skipped')"
        class="block text-sm underline"
        :href="`/api/reels/${s.batchId}/files/${r.id}`"
      >Simpan MP4</a>
    </article>
  </section>
</template>
