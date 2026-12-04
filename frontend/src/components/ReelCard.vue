<script setup lang="ts">
import { computed, ref } from "vue";
import { useReels, type Reel } from "../stores/reels";

const props = defineProps<{ reel: Reel; index: number }>();
const s = useReels();
const failed = ref<string[]>([]);
const image = computed(() =>
  /^https:\/\//i.test(props.reel.thumbnail || "") && !failed.value.includes(props.reel.thumbnail)
    ? props.reel.thumbnail : "",
);
function imageError() {
  if (image.value) failed.value.push(image.value);
}
function select(event: Event) {
  s.setSelected(props.reel.id, (event.target as HTMLInputElement).checked);
}
</script>
<template>
  <article class="reel-card" :class="{ 'is-selected': s.isSelected(reel.id) }" :data-reel-id="reel.id">
    <div class="reel-cover">
      <a
        class="reel-preview"
        :href="reel.url"
        target="_blank"
        rel="noopener noreferrer"
        :aria-label="`Buka Reel ${index + 1} di Instagram`"
      >
        <img
          v-if="image"
          :src="image"
          :alt="reel.title"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          width="270"
          height="480"
          @error="imageError"
        />
        <span v-else class="reel-placeholder">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <path d="m10 8 6 4-6 4V8Z" />
          </svg>
          <span>Pratinjau tidak tersedia</span>
          <span class="reel-open">Buka Reel ↗</span>
        </span>
      </a>
      <span class="reel-number" aria-label="Nomor urut">{{ index + 1 }}</span>
      <!-- Checkbox adalah saudara tautan, tidak pernah berada di dalam anchor. -->
      <label class="reel-select" @click.stop>
        <input
          type="checkbox"
          :value="reel.id"
          :checked="s.isSelected(reel.id)"
          @change="select"
          :aria-label="`Pilih Reel ${index + 1}`"
          :disabled="s.locked"
        />
        <span class="sr-only">Pilih Reel {{ index + 1 }}</span>
      </label>
    </div>
    <div class="reel-caption">
      <p class="reel-title" :title="reel.title">{{ reel.title === reel.id ? `Reel ${index + 1}` : reel.title }}</p>
      <p class="reel-details">
        <span>{{ reel.date || "Tidak tersedia" }}</span>
        <span v-if="reel.duration !== null">{{ Math.round(reel.duration) }} dtk</span>
      </p>
      <button
        v-if="!image && !s.previews[reel.id]"
        type="button"
        class="preview-fetch"
        @click="s.loadThumbnail(reel.id)"
      >Ambil pratinjau</button>
      <p v-else-if="!image && s.previews[reel.id] === 'loading'" class="preview-status" role="status">
        Mengambil pratinjau…
      </p>
    </div>
  </article>
</template>
