// SPDX-License-Identifier: MIT
// Vitest fails to load every suite ("Cannot read properties of undefined
// (reading 'config')") when its executable is reached through a path whose
// drive letter is lowercase ("c:\\..."), which is how `npx` and `npm run`
// see it from a terminal opened that way. The working directory does not
// matter, only the path of the executable. Resolve the canonical path first.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = realpathSync.native(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
const vitest = realpathSync.native(join(root, 'node_modules', 'vitest', 'vitest.mjs'))
const result = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' })
process.exit(result.status ?? 1)
