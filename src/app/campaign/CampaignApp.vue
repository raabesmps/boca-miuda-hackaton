<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Campaign } from '../../campaign'
import { LOCALES, setLocale, type Locale } from '../i18n'
import EndingScreen from './EndingScreen.vue'
import NotebookPanel from './NotebookPanel.vue'
import PlayScreen from './PlayScreen.vue'
import ReviewScreen from './ReviewScreen.vue'
import { useTx } from './texts'
import { useCampaign } from './useCampaign'

const props = defineProps<{ campaign: Campaign }>()
const { t, locale } = useI18n()
const { tx, hasTx } = useTx(props.campaign)
const s = useCampaign(props.campaign)
const { view, status, screen } = s

const tab = ref<'investigate' | 'notebook'>('investigate')
const confirmRestart = ref(false)
const main = ref<HTMLElement | null>(null)

watch(screen, async () => {
  confirmRestart.value = false
  tab.value = 'investigate'
  await nextTick()
  main.value?.focus()
})

const closedForReview = computed(() => view.value.closed === true && !view.value.final)
const resumeLine = computed(() => {
  void s.tick.value
  const v = view.value
  if (v.final) return t('camp.resumeEnded')
  if (v.closed) return t('camp.resumeReview')
  return t('camp.resume', { day: t(`camp.day.${Math.floor(v.period / 3)}`), part: t(`camp.part.${v.period % 3}`), place: tx(`place.${v.place}`), n: v.budget })
})
const readonly = computed(() => status.value === 'readonly' || status.value === 'conflict')
function doRestart(): void {
  s.restart()
  confirmRestart.value = false
}
/** D210. The official opening is shown when the package has one; the mechanics are explained either way. */
const opening = computed(() => (hasTx('intro.opening') ? tx('intro.opening').split('\n') : []))
const hints = ['1', '2', '3', '4', '5', '6']
</script>

<template>
  <main data-testid="campaign">
    <header>
      <h1 ref="main" tabindex="-1">{{ t('camp.title') }}</h1>
      <div class="row" role="group" :aria-label="t('lang.label')">
        <button v-for="l in LOCALES" :key="l" type="button" :aria-pressed="locale === l" :class="{ primary: locale === l }" @click="setLocale(l as Locale)">
          {{ t(`lang.${l}`) }}
        </button>
        <button v-if="screen !== 'menu'" type="button" @click="s.backToMenu()">{{ t('camp.toMenu') }}</button>
      </div>
    </header>

    <div v-if="status !== 'saved'" class="banner" role="alert">
      <strong>{{ t(`save.${status}`) }}</strong>
      <div class="muted">{{ t('save.limits') }}</div>
    </div>
    <p v-else class="muted" role="status">{{ t('save.saved') }}</p>

    <!-- E5.1. Menu -->
    <section v-if="screen === 'menu'" aria-labelledby="h-menu" data-testid="menu">
      <h2 id="h-menu">{{ t('camp.menu') }}</h2>
      <p v-if="s.unreadable.value" class="banner" role="alert">{{ t('camp.unreadable') }}</p>
      <p v-if="s.hasSave.value" data-testid="resume-line">{{ resumeLine }}</p>
      <div class="row">
        <button v-if="s.hasSave.value" type="button" class="primary" @click="s.resume()">{{ view.final ? t('camp.seeEnding') : t('camp.continueGame') }}</button>
        <button v-if="!s.hasSave.value" type="button" class="primary" :disabled="s.unreadable.value || readonly" @click="s.start()">{{ t('camp.newGame') }}</button>
        <button v-else type="button" :disabled="readonly" @click="confirmRestart = true">{{ t('camp.restart') }}</button>
      </div>
      <div v-if="confirmRestart" class="confirm" role="alertdialog" aria-modal="false" :aria-label="t('camp.restart')">
        <p>{{ t('camp.restartConfirm') }}</p>
        <div class="row">
          <button type="button" class="primary" data-testid="restart-yes" @click="doRestart()">{{ t('camp.confirm') }}</button>
          <button type="button" @click="confirmRestart = false">{{ t('camp.cancel') }}</button>
        </div>
      </div>
      <p v-if="s.message.value === 'restartFailed'" class="banner" role="alert">{{ t('camp.restartFailed') }}</p>
    </section>

    <!-- E5.1. Introduction -->
    <section v-else-if="screen === 'intro'" aria-labelledby="h-intro" data-testid="intro">
      <h2 id="h-intro">{{ t('camp.intro') }}</h2>
      <div v-if="opening.length" class="story"><p v-for="(p, i) in opening" :key="i">{{ p }}</p></div>
      <h3>{{ t('camp.howTo') }}</h3>
      <ul><li v-for="h in hints" :key="h">{{ t(`camp.hint.${h}`) }}</li></ul>
      <button type="button" class="primary" @click="s.enterPlay()">{{ t('camp.begin') }}</button>
    </section>

    <!-- E5.2 - E5.4 -->
    <template v-else-if="screen === 'play'">
      <details class="help">
        <summary>{{ t('camp.howTo') }}</summary>
        <ul><li v-for="h in hints" :key="h">{{ t(`camp.hint.${h}`) }}</li></ul>
      </details>
      <div class="row" role="tablist" :aria-label="t('camp.sections')">
        <button id="tab-inv" type="button" role="tab" :aria-selected="tab === 'investigate'" aria-controls="panel" :class="{ primary: tab === 'investigate' }" @click="tab = 'investigate'">
          {{ closedForReview ? t('camp.review') : t('camp.investigate') }}
        </button>
        <button id="tab-nb" type="button" role="tab" :aria-selected="tab === 'notebook'" aria-controls="panel" :class="{ primary: tab === 'notebook' }" @click="tab = 'notebook'">{{ t('camp.notebook') }}</button>
      </div>
      <div id="panel" role="tabpanel" :aria-labelledby="tab === 'investigate' ? 'tab-inv' : 'tab-nb'">
        <NotebookPanel v-if="tab === 'notebook'" :s="s" />
        <!-- Kept mounted while the notebook is read, so a half-made choice or an open remark is not lost. -->
        <ReviewScreen v-if="closedForReview" v-show="tab === 'investigate'" :s="s" />
        <PlayScreen v-else v-show="tab === 'investigate'" :s="s" />
      </div>
    </template>

    <EndingScreen v-else-if="screen === 'ending'" :s="s" />
  </main>
</template>
