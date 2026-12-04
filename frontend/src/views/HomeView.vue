<script setup lang="ts">
import ScanForm from "../components/ScanForm.vue";
import ReelsTable from "../components/ReelsTable.vue";
import DownloadProgress from "../components/DownloadProgress.vue";
import { useReels } from "../stores/reels";
const store = useReels();
</script>
<template>
  <nav>
    <div>
      <strong class="brand">◩ &nbsp;Reelrange</strong><span>Studio lokal</span>
    </div>
  </nav>
  <main>
    <h1>Arsip Reels<span>.</span></h1>
    <p class="intro">Pilih rentang, tinjau Reel, lalu unduh arsip MP4 Anda.</p>
    <aside>
      Hanya untuk konten milik sendiri atau yang sudah mendapat izin pemilik.
    </aside>
    <div class="layout">
      <ScanForm />
      <div class="min-w-0 space-y-5">
        <p v-if="store.error" role="alert" class="error">{{ store.error }}</p>
        <ReelsTable /><DownloadProgress />
      </div>
    </div>
  </main>
</template>
