import { mkdir, rm, writeFile } from "node:fs/promises"
import { spawnSync } from "node:child_process"

await rm("dist", { recursive: true, force: true })
await mkdir("dist", { recursive: true })
await writeFile("dist/index.js", 'export * from "../src/index.ts";\n')

const tsc = process.platform === "win32" ? "npx.cmd" : "npx"
const result = spawnSync(tsc, ["tsc", "-p", "tsconfig.build.json", "--pretty", "false", "--noCheck"], {
  stdio: "inherit",
  shell: process.platform === "win32",
})

if (result.error) {
  console.error(`TypeScript build failed to start: ${result.error.message}`)
  process.exit(1)
}

if (result.status !== 0) {
  console.error("TypeScript build failed.")
  process.exit(result.status ?? 1)
}
