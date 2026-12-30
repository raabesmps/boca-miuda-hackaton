<script setup lang="ts">
// Engine Inspector. Development and technical builds only (D191). Read-only (D192).
import { computed, ref } from 'vue'
import { current, tick } from './hook'
import { exportJson, filterEvents, snapshotOf } from './snapshot'

const resident = ref('')
const type = ref('')
// Re-read on every game update. Nothing here can write back.
const snap = computed(() => {
  void tick.value
  const e = current()
  return e ? snapshotOf(e) : null
})
const events = computed(() => (snap.value ? filterEvents(snap.value.events, { resident: resident.value, type: type.value }) : []))

function download(): void {
  if (!snap.value) return
  const blob = new Blob([exportJson(snap.value, { resident: resident.value, type: type.value })], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'engine-snapshot.json'
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <details class="inspector" data-testid="engine-inspector">
    <summary>Engine Inspector (development only)</summary>
    <div v-if="snap">
      <p>Period {{ snap.period }} · actions left {{ snap.budget }} · place {{ snap.place }} · scenario {{ snap.scenario }}</p>

      <h3>Trust, cooperation and memory</h3>
      <table v-for="r in snap.residents" :key="r.id">
        <caption>
          {{ r.id }}: trust {{ r.trust }}, technical block {{ r.technicalBlock ? 'yes' : 'no' }}, confirmed
          {{ r.confirmedFacts.join(', ') || 'none' }}, observed {{ r.observations.length }}
        </caption>
        <thead>
          <tr>
            <th scope="col">Report</th><th scope="col">Topic</th><th scope="col">Claim</th><th scope="col">Kind</th>
            <th scope="col">Status</th><th scope="col">Mode</th><th scope="col">From</th><th scope="col">Said origin</th>
            <th scope="col">Root</th><th scope="col">Parent</th><th scope="col">Period</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="b in r.beliefs" :key="b.reportId">
            <td>{{ b.reportId }}</td><td>{{ b.topic }}</td><td>{{ b.claim || '-' }}</td><td>{{ b.kind }}/{{ b.nature }}</td>
            <td>{{ b.status }}</td><td>{{ b.mode }}</td><td>{{ b.informant }}</td><td>{{ b.claimedOrigin ?? '-' }}</td>
            <td>{{ b.rootId }}</td><td>{{ b.parentId ?? '-' }}</td><td>{{ b.receivedPeriod }}</td>
          </tr>
        </tbody>
      </table>

      <h3>Variants, retentions, corrections, transmissions</h3>
      <ul>
        <li v-for="(v, topic) in snap.variants" :key="topic">variants {{ topic }}: {{ v.join(', ') }}</li>
        <li v-for="x in snap.retentions" :key="x.key">retention {{ x.key }} {{ x.released ? '(released)' : '(held)' }}</li>
        <li v-for="c in snap.corrections" :key="c">correction {{ c }}</li>
        <li v-for="t in snap.transmissions" :key="t">passed {{ t }}</li>
      </ul>

      <h3>Event log</h3>
      <p>
        <label>Resident <input v-model="resident" type="text" /></label>
        <label>Event type <input v-model="type" type="text" /></label>
        <button type="button" @click="download">Export this view as JSON</button>
      </p>
      <p>{{ events.length }} of {{ snap.events.length }} events</p>
      <ol>
        <li v-for="e in events" :key="e.seq">#{{ e.seq }} (batch {{ e.batch }}) {{ e.type }} {{ e.detail }}</li>
      </ol>
    </div>
  </details>
</template>

<style scoped>
.inspector { margin: 1rem; padding: 0.5rem; border: 2px dashed currentColor; font: 13px/1.4 monospace; }
.inspector table { border-collapse: collapse; margin-bottom: 0.75rem; }
.inspector th, .inspector td { border: 1px solid currentColor; padding: 0 0.25rem; text-align: left; }
.inspector input { margin: 0 0.5rem 0 0.25rem; }
</style>
