// SPDX-License-Identifier: MIT
// On Windows, starting Vitest from a path with a lowercase drive letter
// ("c:\...") loads two copies of the runner and every suite fails to load.
// Start it from the upper-case form of the same folder instead.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const upperDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase())

const root = upperDrive(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs')
const result = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' })
process.exit(result.status ?? 1)
