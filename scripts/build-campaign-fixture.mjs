// SPDX-License-Identifier: MIT
// Builds the interface with the SYNTHETIC campaign (neutral ids, placeholder text) into its own folder, so the
// interface journeys can run in CI, where the private package does not exist.
import { spawnSync } from 'node:child_process'

const r = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-campaign', '--emptyOutDir'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, BOCA_CAMPAIGN_PACKAGE: 'tests/fixtures/synthetic-campaign/index.mjs' },
})
process.exit(r.status ?? 1)
