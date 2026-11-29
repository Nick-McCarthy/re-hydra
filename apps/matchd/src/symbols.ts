type NmRow = {
  readonly addr: string
  readonly size: number | undefined
  readonly kind: string
  readonly name: string
}

const SIZED_NM = /^([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+([A-Za-z])\s+(.+)$/
const PLAIN_NM = /^([0-9a-fA-F]+)?\s+([A-Za-z])\s+(.+)$/

const parseNm = (dump: string): Array<NmRow> => {
  const rows: Array<NmRow> = []
  for (const line of dump.split(/\r?\n/)) {
    const sized = SIZED_NM.exec(line.trim())
    if (sized !== null && sized[3] !== undefined && sized[4] !== undefined) {
      if (sized[3] !== "T" && sized[3] !== "t" && sized[3] !== "D" && sized[3] !== "d") continue
      const size = Number.parseInt(sized[2] ?? "", 16)
      rows.push({
        addr: sized[1] ?? "",
        size: Number.isFinite(size) ? size : undefined,
        kind: sized[3],
        name: sized[4].trim()
      })
      continue
    }
    const match = PLAIN_NM.exec(line.trim())
    if (match === null || match[2] === undefined || match[3] === undefined) {
      continue
    }
    if (match[2] !== "T" && match[2] !== "t" && match[2] !== "D" && match[2] !== "d") continue
    rows.push({
      addr: match[1] ?? "",
      size: undefined,
      kind: match[2],
      name: match[3].trim()
    })
  }
  return rows
}

/** Byte length of one text symbol from `nm -S`.
 * ELFv1 PowerPC stores the function symbol in `.opd`, so `nm` prints `D`.
 * That size is still the `.text` extent, including the traceback after `blr`.
 */
export const symbolSize = (nmDump: string, name: string): number | undefined => {
  const rows = parseNm(nmDump)
  // The exact name wins. `_name` is the i386 COFF and sh-elf form, and C code
  // often has both `name` and a helper `_name` in one file.
  for (const candidate of [name, `_${name}`]) {
    const hits = rows.filter((row) => row.name === candidate)
    if (hits.length === 1) return hits[0]?.size
    if (hits.length > 1) return undefined
  }
  return undefined
}

/**
 * Other names for the same function: symbols at the same address with the
 * same size, such as `__attribute__((alias))`. objdump labels an address with
 * one name only, so the disassembly may show an alias instead.
 */
export const symbolAliases = (nmDump: string, name: string): ReadonlyArray<string> => {
  const rows = parseNm(nmDump)
  const own = rows.find((row) => row.name === name) ?? rows.find((row) => row.name === `_${name}`)
  if (own === undefined || own.size === undefined) return []
  return rows
    .filter((row) => row.name !== own.name && row.addr === own.addr && row.size === own.size && row.kind.toLowerCase() === own.kind.toLowerCase())
    .map((row) => row.name)
}

const baseName = (demangled: string): string => demangled.replace(/\(.*$/, "").trim()

/**
 * Pick the object-file symbol for a chunk name.
 * C symbols match directly. C++ symbols may be Itanium-mangled; `nm -C`
 * output is paired with plain `nm` by line order.
 */
export const resolveEntrySymbol = (
  mangledNm: string,
  demangledNm: string,
  entry: string
): string | undefined => {
  const mangled = parseNm(mangledNm)
  const demangled = parseNm(demangledNm)
  const pairs = mangled.map((row, index) => ({
    mangled: row.name,
    demangled: demangled[index]?.name ?? row.name
  }))

  const hits = pairs.filter((pair) =>
    pair.mangled === entry ||
    pair.mangled === `_${entry}` ||
    pair.demangled === entry ||
    baseName(pair.demangled) === entry
  )
  if (hits.length === 0) return undefined
  const exact = hits.find((pair) => pair.mangled === entry || pair.mangled === `_${entry}`)
  if (exact !== undefined) return exact.mangled
  if (hits.length === 1) return hits[0]?.mangled
  return undefined
}

export const safeSymbol = (symbol: string): boolean =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(symbol)
