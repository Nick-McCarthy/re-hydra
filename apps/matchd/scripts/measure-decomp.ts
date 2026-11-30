// How many functions of a public matching decomp a matchd image matches.
//
//   node --import tsx apps/matchd/scripts/measure-decomp.ts pokeemerald [--limit N] [--file name.c ...] [--jobs N]
//
// Roadmap Next step 1.1. A matching decomp builds a ROM that equals the
// retail one, so its linked bytes are a known answer. For each C function in
// the decomp this sends matchd the function's whole translation unit (as
// types.h), the decomp's flags for that file, and the function's bytes from
// the built ROM, and counts how many come back matched. A miss on a file
// built with the image's compiler points at the match pipeline (masking,
// relocations, flags); a miss on a file the decomp builds with another
// compiler build shows what that build is needed for.
//
// The decomp is cloned and built inside a Docker volume, not in this checkout.
// Results go to .cache/measure/<profile>.json, and a summary is printed.
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { matchTargets } from "../src/targets/registry.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const seccomp = path.join(root, "docker-yml/matchd-seccomp.json")
const TOKEN = "dev-matchd-token"

/** One C file: its flags, and the compiler build the decomp uses for it. */
type FileRule = {
  readonly flags?: ReadonlyArray<string>
  /** Set when the decomp builds this file with something other than the image's compiler. */
  readonly compiler?: string
}

type Profile = {
  readonly name: string
  readonly target: string
  readonly arch: string
  readonly dockerfile: string
  readonly repo: string
  readonly commit: string
  /** Shell run in the build container, in the checkout, to build the ROM. */
  readonly build: string
  /** Where the built objects, preprocessed units, ROM, and map are. */
  readonly objDir: string
  readonly rom: string
  readonly map: string
  readonly romBase: number
  /** Writes the unit matchd compiles for `src/<stem>.c` to stdout. */
  readonly unit: (stem: string) => string
  readonly flags: ReadonlyArray<string>
  readonly files: Readonly<Record<string, FileRule>>
}

// pret/pokeemerald's Makefile (MODERN=0). CPPFLAGS go to cpp in the build;
// matchd's agbcc driver adds its own -nostdinc -undef -std=gnu89, which a
// preprocessed unit no longer needs.
const pokeemerald: Profile = {
  name: "pokeemerald",
  target: "gba-agbcc",
  arch: "ARM",
  dockerfile: "Dockerfile.agbcc",
  repo: "https://github.com/pret/pokeemerald.git",
  commit: "8cf518839e529eeb2477905ede1df7213ac134b8",
  build: [
    "rm -rf tools/agbcc && cp -r /opt/tools/agbcc tools/agbcc",
    "make -j\"$(nproc)\" KEEP_TEMPS=1 compare"
  ].join(" && "),
  objDir: "build/emerald",
  rom: "pokeemerald.gba",
  map: "pokeemerald.map",
  romBase: 0x08000000,
  // Line markers name the decomp's files, which matchd refuses as includes
  // from outside the job. A submitted function would not carry them.
  unit: (stem) => `tools/preproc/preproc -g build/assets build/emerald/src/${stem}.i charmap.txt | sed '/^# [0-9]/d'`,
  flags: ["-mthumb-interwork", "-Wimplicit", "-Wparentheses", "-Werror", "-O2", "-fhex-asm", "-g"],
  files: {
    "libc.c": { flags: ["-O2"], compiler: "old_agbcc" },
    "m4a.c": { compiler: "old_agbcc" },
    "siirtc.c": { flags: ["-mthumb-interwork"] },
    "agb_flash.c": { flags: ["-O", "-mthumb-interwork"] },
    "agb_flash_1m.c": { flags: ["-O", "-mthumb-interwork"] },
    "agb_flash_mx.c": { flags: ["-O", "-mthumb-interwork"] },
    "record_mixing.c": { flags: ["-mthumb-interwork", "-Wimplicit", "-Wparentheses", "-Werror", "-O2", "-fhex-asm", "-g", "-ffreestanding"] },
    "librfu_intr.c": { flags: ["-O2", "-mthumb-interwork"], compiler: "agbcc_arm" }
  }
}

const profiles: Readonly<Record<string, Profile>> = { pokeemerald }

// --- arguments ---

const args = process.argv.slice(2)
const profile = profiles[args[0] ?? ""]
if (profile === undefined) {
  console.error(`usage: measure-decomp.ts <${Object.keys(profiles).join("|")}> [--limit N] [--file name.c ...] [--jobs N]`)
  process.exit(2)
}
const option = (name: string) => {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}
const limit = Number(option("--limit") ?? Infinity)
const jobs = Number(option("--jobs") ?? 6)
const onlyFiles = args.flatMap((arg, i) => (args[i - 1] === "--file" ? [arg] : []))
/** Leave the matchd container running afterwards, to inspect it. */
const keep = args.includes("--keep")

const target = matchTargets.find((item) => item.id === profile.target)
if (target === undefined) throw new Error(`no matchd target ${profile.target}`)

// --- docker ---

const docker = (argv: ReadonlyArray<string>, input?: string) =>
  execFileSync("docker", argv, { encoding: "utf8", maxBuffer: 256 << 20, input, stdio: ["pipe", "pipe", "pipe"] })

const image = `rehydra-measure-${profile.target}`
const volume = `rehydra-measure-${profile.name}`
const builder = `rehydra-measure-${profile.name}-build`
const runner = `rehydra-measure-${profile.name}-matchd`

const inBuilder = (script: string) => docker(["exec", "-w", "/src", builder, "bash", "-c", script])
const bytesInBuilder = (file: string) =>
  execFileSync("docker", ["exec", "-w", "/src", builder, "cat", file], { maxBuffer: 256 << 20 })

const log = (line: string) => console.error(`[measure] ${line}`)

const stop = (name: string) => {
  try { execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" }) } catch {}
}

// --- build the image and the decomp ---

log(`building image ${image} from apps/matchd/${profile.dockerfile}`)
execFileSync("docker", ["build", "-q", "-t", image, "-f", path.join(root, "apps/matchd", profile.dockerfile), path.join(root, "apps/matchd")], { stdio: ["ignore", "ignore", "inherit"] })

stop(builder)
docker(["run", "-d", "--name", builder, "-v", `${volume}:/src`, "--entrypoint", "sleep", image, "infinity"])

const built = inBuilder(`test -f .measure-built && cat .measure-built || true`).trim()
if (built !== profile.commit) {
  log(`cloning ${profile.repo} at ${profile.commit.slice(0, 12)} and building (several minutes the first time)`)
  inBuilder([
    "set -e",
    "find /src -mindepth 1 -delete",
    "git init -q /src",
    `git remote add origin ${profile.repo}`,
    `git fetch -q --depth 1 origin ${profile.commit}`,
    "git checkout -q --detach FETCH_HEAD"
  ].join("\n"))
  inBuilder("apt-get update -qq && apt-get install -y -qq --no-install-recommends libpng-dev pkg-config > /dev/null")
  const out = inBuilder(`${profile.build} 2>&1 | tail -5`)
  log(out.trim())
  if (!/: OK\s*$/m.test(out)) throw new Error("the decomp did not build a ROM equal to the retail one")
  inBuilder(`echo ${profile.commit} > .measure-built`)
} else {
  log(`${profile.name} at ${profile.commit.slice(0, 12)} already built`)
}

// --- the known answer: each function's linked bytes ---

const rom = bytesInBuilder(profile.rom)

/** Address of each C object's .text in the linked ROM, from the map. */
const textBase = new Map<string, number>()
{
  const lines = inBuilder(`cat ${profile.map}`).split("\n")
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? ""
    if (/^ \.text\s*$/.test(line)) line = ` .text ${lines[++i] ?? ""}`
    // ld runs in the object directory, so the path is `src/<stem>.o`. The
    // section list before the placement repeats each one at address 0.
    const m = /^ \.text\s+0x([0-9a-f]+)\s+0x([0-9a-f]+)\s+(?:\S*\/)?src\/([^/\s]+)\.o$/.exec(line)
    if (m === null || parseInt(m[1]!, 16) === 0) continue
    if (!textBase.has(m[3]!)) textBase.set(m[3]!, parseInt(m[1]!, 16))
  }
}

type Func = { readonly file: string; readonly name: string; readonly address: number; readonly size: number }

const cFiles = inBuilder("ls src/*.c").trim().split("\n").map((f) => path.basename(f))
  .filter((file) => onlyFiles.length === 0 || onlyFiles.includes(file))

const funcs: Array<Func> = []
for (const file of cFiles) {
  const stem = file.replace(/\.c$/, "")
  const base = textBase.get(stem)
  if (base === undefined) continue
  const nm = inBuilder(`${target.tools.nm.fallback} -S --defined-only ${profile.objDir}/src/${stem}.o`)
  for (const line of nm.split("\n")) {
    const m = /^([0-9a-f]+) ([0-9a-f]+) [Tt] (\S+)$/.exec(line.trim())
    if (m === null) continue
    const size = parseInt(m[2]!, 16)
    if (size === 0) continue
    // Thumb function symbols carry bit 0.
    funcs.push({ file, name: m[3]!, address: base + (parseInt(m[1]!, 16) & ~1), size })
  }
}
funcs.sort((a, b) => a.address - b.address)
const chosen = Number.isFinite(limit) ? sample(funcs, limit) : funcs
log(`${funcs.length} functions in ${cFiles.length} C files; measuring ${chosen.length}`)

/** Every n-th function, so a small run still spans the ROM. */
function sample<T>(items: ReadonlyArray<T>, n: number): Array<T> {
  if (n >= items.length) return [...items]
  const step = items.length / n
  return Array.from({ length: n }, (_, i) => items[Math.floor(i * step)]!)
}

/** Functions the decomp writes in assembly (`NAKED` with an asm body). */
const naked = new Set<string>()
const units = new Map<string, string>()
for (const file of new Set(chosen.map((f) => f.file))) {
  const stem = file.replace(/\.c$/, "")
  units.set(file, inBuilder(profile.unit(stem)))
  const source = inBuilder(`cat src/${file}`)
  for (const m of source.matchAll(/\bNAKED\b[^;{]*?\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) naked.add(`${file}:${m[1]}`)
}

// --- ask matchd ---

const port = 3301
stop(runner)
docker([
  "run", "-d", "--name", runner, "-p", `127.0.0.1:${port}:3001`,
  "--security-opt", `seccomp=${seccomp}`, "-e", `MATCHD_TOKEN=${TOKEN}`, image
])
for (let i = 0; i < 60; i++) {
  if (await fetch(`http://127.0.0.1:${port}/v1/health`).then((r) => r.ok, () => false)) break
  await new Promise((resolve) => setTimeout(resolve, 1000))
}

type Outcome = "matched" | "differs" | "compile-failed" | "refused" | "no-response"
type Row = Func & {
  readonly outcome: Outcome
  readonly compiler: string
  readonly naked: boolean
  readonly score?: number
  readonly equalInsns?: number
  readonly originalInsns?: number
  readonly diagnostics?: string
}

const measure = async (func: Func): Promise<Row> => {
  const rule = profile.files[func.file] ?? {}
  const offset = func.address - profile.romBase
  const original = rom.subarray(offset, offset + func.size)
  const base = {
    ...func,
    compiler: rule.compiler ?? target.pin,
    naked: naked.has(`${func.file}:${func.name}`)
  }
  const res = await fetch(`http://127.0.0.1:${port}/v1/jobs`, {
    signal: AbortSignal.timeout(120_000),
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({
      jobId: crypto.randomUUID(),
      arch: profile.arch,
      language: "c",
      toolchain: { compiler: "cc", version: "measure", flags: rule.flags ?? profile.flags, image: target.images[0] },
      // A decomp's NAKED functions are assembly. The count keeps them apart.
      allowInlineAsm: true,
      originalAddress: `0x${func.address.toString(16)}`,
      entrySymbol: func.name,
      originalBytesBase64: Buffer.from(original).toString("base64"),
      sources: [
        { path: "types.h", text: units.get(func.file)! },
        { path: "candidate.c", text: "/* The whole unit is in types.h. */\n" }
      ]
    })
  }).catch((error: unknown) => error instanceof Error ? error : new Error(String(error)))
  // A dropped connection is counted, not fatal: it says matchd itself failed.
  if (res instanceof Error) {
    return { ...base, outcome: "no-response", diagnostics: `${res.message}: ${String(res.cause ?? "")}` }
  }
  const body = await res.json() as {
    matched: boolean; score: number; compilerOk: boolean; diagnostics: string; equalInsns: number; originalInsns: number
  }
  if (!res.ok) return { ...base, outcome: "refused", diagnostics: JSON.stringify(body).slice(0, 2000) }
  const outcome: Outcome = body.matched ? "matched" : !body.compilerOk ? "compile-failed" : "differs"
  return {
    ...base,
    outcome,
    score: body.score,
    equalInsns: body.equalInsns,
    originalInsns: body.originalInsns,
    ...(outcome === "matched" ? {} : { diagnostics: body.diagnostics.slice(0, 4000) })
  }
}

const rows: Array<Row> = []
const started = Date.now()
try {
  let next = 0
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (next < chosen.length) {
      const func = chosen[next++]!
      rows.push(await measure(func))
      if (rows.length % 200 === 0) log(`${rows.length}/${chosen.length}`)
    }
  }))
} finally {
  if (!keep) stop(runner)
  stop(builder)
}
rows.sort((a, b) => a.address - b.address)

// --- report ---

const count = (list: ReadonlyArray<Row>, outcome: Outcome) => list.filter((row) => row.outcome === outcome).length
const line = (label: string, list: ReadonlyArray<Row>) =>
  `${label.padEnd(28)} ${String(list.length).padStart(6)}  matched ${String(count(list, "matched")).padStart(6)}  differs ${String(count(list, "differs")).padStart(5)}  failed ${String(count(list, "compile-failed")).padStart(4)}  refused ${count(list, "refused")}  no response ${count(list, "no-response")}`

const own = rows.filter((row) => row.compiler === target.pin)
console.log(`${profile.name} on ${profile.target} (${image}), ${rows.length} functions in ${((Date.now() - started) / 1000).toFixed(0)} s`)
console.log(line(`built with ${target.pin}, C`, own.filter((row) => !row.naked)))
console.log(line(`built with ${target.pin}, NAKED`, own.filter((row) => row.naked)))
for (const compiler of new Set(rows.map((row) => row.compiler).filter((c) => c !== target.pin))) {
  console.log(line(`built with ${compiler}`, rows.filter((row) => row.compiler === compiler)))
}
const misses = own.filter((row) => row.outcome !== "matched")
if (misses.length > 0) {
  console.log(`\nfirst misses built with ${target.pin}:`)
  for (const row of misses.slice(0, 15)) {
    console.log(`  ${row.file}:${row.name} ${row.outcome} ${row.equalInsns ?? "?"}/${row.originalInsns ?? "?"} ${(row.diagnostics ?? "").split("\n")[0]}`)
  }
}

const outDir = path.join(root, ".cache/measure")
mkdirSync(outDir, { recursive: true })
const outFile = path.join(outDir, `${profile.name}.json`)
writeFileSync(outFile, JSON.stringify({ profile: profile.name, target: profile.target, commit: profile.commit, rows }, null, 2))
console.log(`\nrows: ${path.relative(root, outFile)}`)
