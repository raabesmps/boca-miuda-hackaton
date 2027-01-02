<script setup lang="ts">
// D195. With an authorized campaign the normal experience is the campaign. Without one (public development, CI) the
// technical rehearsal remains, exactly as it was.
import RehearsalApp from './RehearsalApp.vue'
import CampaignApp from './campaign/CampaignApp.vue'
import { authorizedCampaign } from '../campaign/runtime'

const campaign = authorizedCampaign()
</script>

<template>
  <CampaignApp v-if="campaign" :campaign="campaign" />
  <RehearsalApp v-else />
</template>
