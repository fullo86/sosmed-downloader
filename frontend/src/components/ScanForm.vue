<script setup lang="ts">
import { ref, watch } from "vue";
import { useReels } from "../stores/reels";
import type { Range } from "../utils/selection";
const s = useReels(),
  profile = ref(""),
  mode = ref<Range["mode"]>("index"),
  first = ref(1),
  last = ref(20),
  start = ref(""),
  end = ref(""),
  links = ref(""),
  file = ref<File>();
watch([mode, first, last, start, end], () => {
  void s.setRange({
    mode: mode.value,
    from: mode.value === "index" ? String(first.value) : start.value,
    to: mode.value === "index" ? String(last.value) : end.value,
  });
}, { immediate: true });
function choose(e: Event) {
  file.value = (e.target as HTMLInputElement).files?.[0];
}
async function submit(retry = false) {
  if (s.locked || s.rangeError) return;
  if (retry && !await s.finishInstagram()) return;
  const data = new FormData();
  Object.entries({
    profile: profile.value,
    mode: mode.value,
    from: mode.value === "index" ? String(first.value) : start.value,
    to: mode.value === "index" ? String(last.value) : end.value,
    links: links.value,
  }).forEach(([k, v]) => data.append(k, v));
  if (file.value) data.append("cookies", file.value);
  s.scan(data);
}
</script>
<template>
  <form class="panel" @submit.prevent="submit()">
    <fieldset :disabled="s.locked">
      <legend>Sumber Reels</legend>
      <label
        >Profil Instagram<input
          v-model.trim="profile"
          required
          placeholder="@username atau URL profil"
      /></label>
      <div class="switch">
        <button
          v-for="opt in [
            ['index', 'Nomor urut'],
            ['date', 'Tanggal unggah'],
          ]"
          :key="opt[0]"
          type="button"
          :aria-pressed="mode === opt[0]"
          @click="mode = opt[0] as Range['mode']"
        >
          {{ opt[1] }}
        </button>
      </div>
      <p class="mt-3 text-xs" role="status">
        Rentang mengubah centang saja, bukan jumlah baris. Setelah scan, perubahan
        diterapkan otomatis tanpa membuka ulang profil.
      </p>
      <p v-if="s.rangeError" class="mt-2 text-xs" role="status">{{ s.rangeError }}</p>
      <div v-if="mode === 'index'" class="pair">
        <label
          >Dari nomor<input
            type="number"
            v-model.number="first"
            min="1"
            required /></label
        ><label
          >Sampai nomor<input
            type="number"
            v-model.number="last"
            :min="first"
            required
        /></label>
      </div>
      <div v-else class="pair">
        <label>Dari tanggal<input type="date" v-model="start" required /></label
        ><label
          >Sampai tanggal<input type="date" v-model="end" :min="start" required
        /></label>
      </div>
      <label
        >Cookies.txt <small>Opsional · Netscape · untuk yt-dlp saja</small
        ><input type="file" accept=".txt" @change="choose"
      /></label>
      <details>
        <summary>Gunakan daftar tautan Reel</summary>
        <label
          >Satu URL per baris, sesuai urutan yang diinginkan<textarea
            v-model.trim="links"
            rows="4"
            placeholder="https://www.instagram.com/reel/…/"
          ></textarea>
        </label>
      </details>
      <button class="primary" type="submit" :disabled="!!s.rangeError || s.instagramOpen">
        {{ s.scanning ? "Memindai…" : "Scan Reels" }}
      </button>
      <section v-if="s.instagramNeeded || s.instagramRetry || s.instagramBusy || s.instagramOpen" class="mt-4">
        <p v-if="s.instagramNeeded" class="warning">
          Instagram meminta login atau verifikasi. Hubungkan sesi browser aplikasi;
          cookies.txt tidak digunakan oleh Playwright.
        </p>
        <p v-if="s.instagramInfo" role="status" aria-live="polite" class="mt-3 text-sm">{{ s.instagramInfo }}</p>
        <p class="mt-3 text-xs">
          Login sendiri di Chromium, lalu klik Coba scan lagi. Jendela login akan
          ditutup agar profil tersimpan sebelum scan. Username profil, rentang,
          dan file cookies yang Anda pilih tetap digunakan.
        </p>
        <button type="button" class="primary mt-3" :disabled="s.instagramOpen" @click="s.connectInstagram">
          {{ s.instagramBusy ? "Menyiapkan browser…" : "Hubungkan Instagram" }}
        </button>
        <button type="button" class="primary mt-3" :disabled="!!s.rangeError" @click="submit(true)">
          Coba scan lagi
        </button>
      </section>
    </fieldset>
  </form>
</template>
