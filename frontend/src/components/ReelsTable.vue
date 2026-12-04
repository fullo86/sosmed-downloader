<script setup lang="ts">
import { useReels } from "../stores/reels";
import ReelCard from "./ReelCard.vue";
const s = useReels();
</script>
<template>
  <section class="panel results-panel">
    <header>
      <h2>Hasil scan</h2>
      <span role="status" aria-live="polite">{{ s.items.length }} Reel ditemukan · {{ s.selectedCount }} terpilih</span>
    </header>
    <div class="gallery-toolbar" role="group" aria-label="Pilihan dan unduhan Reel">
      <label class="gallery-select-all">
        <input
          type="checkbox"
          :checked="s.allSelected"
          :indeterminate="s.partiallySelected"
          :aria-checked="s.partiallySelected ? 'mixed' : s.allSelected"
          aria-label="Pilih semua"
          :disabled="s.locked || !s.items.length"
          @change="s.toggleAll"
        />
        Pilih semua
      </label>
      <button
        type="button"
        class="primary"
        :disabled="s.locked || !s.scanId || !s.selectedCount"
        @click="s.download"
      >Unduh {{ s.selectedCount }} Reel terpilih</button>
    </div>
    <p v-if="s.scanStatus" role="status" aria-live="polite" class="mt-3 text-sm">{{ s.scanStatus }}</p>
    <p v-if="s.metadataBusy" role="status" class="mt-3 text-sm">
      Membaca tanggal melalui yt-dlp (maksimal 2 sekaligus). Profil tidak dipindai ulang…
    </p>
    <p v-if="s.warning" role="alert" class="warning mt-3">{{ s.warning }}</p>
    <p v-if="s.metadataUnavailable" class="warning mt-3">
      Tanggal {{ s.metadataUnavailable }} Reel tidak tersedia. Item tetap bisa dipilih manual,
      tetapi tidak dicentang otomatis oleh rentang tanggal.
    </p>
    <div v-if="!s.items.length" class="empty">
      <b>{{
        s.scanId ? "Tidak ada Reel dalam hasil scan." : "Belum ada hasil scan"
      }}</b>
      <p v-if="!s.scanId">
        Masukkan profil dan rentang untuk menampilkan daftar Reel.
      </p>
    </div>
    <div v-else>
      <div class="reels-grid" aria-label="Galeri hasil scan">
        <ReelCard v-for="(r, i) in s.items" :key="s.scanId + ':' + r.id" :reel="r" :index="i" />
      </div>
    </div>
  </section>
</template>
