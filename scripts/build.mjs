import { mkdir, rm, writeFile } from "node:fs/promises"
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"

await rm("dist", { recursive: true, force: true })
await mkdir("dist", { recursive: true })
await writeFile("dist/index.js", 'export * from "../src/index.ts";\n')

const require = createRequire(import.meta.url)
const tsc = require.resolve("typescript/bin/tsc")
const result = spawnSync(process.execPath, [tsc, "-p", "tsconfig.build.json", "--pretty", "false", "--noCheck"], {
  stdio: "inherit",
})

if (result.error) {
  console.error(`TypeScript build failed to start: ${result.error.message}`)
  process.exit(1)
}

if (result.status !== 0) {
  console.error("TypeScript build failed.")
  process.exit(result.status ?? 1)
}
