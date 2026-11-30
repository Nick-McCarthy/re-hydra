# Compilers a match needs

A match needs the compiler build that made the game: the same compiler, version, and flags, and for some consoles the same assembler. This page lists, per console, the compilers its games were most likely built with, the versions in circulation, and where the decomp community gets them. It is the technical half of roadmap Next step 1 ([roadmap.md](roadmap.md#1-compilers-that-can-match)). Whether re-hydra may run each one is a separate question, which the owner is researching; nothing here says a compiler is cleared to use.

Researched 2026-11-28. Versions are the names in the [decomp.me compiler list](https://github.com/decompme/compilers/blob/main/values.yaml) (`values.yaml`) unless a row says otherwise. That list is what decomp.me builds and publishes, so it is the best single record of which versions matching projects needed. It has no entries for PS3, PS4, PS5, Genesis, or 64-bit Windows.

How to read the tables:

- **Base** is what the compiler is built from. *GCC* and *LLVM* rows are patched open-source compilers; *proprietary* rows are closed binaries. A GCC-based SDK compiler shipped as a binary is still marked GCC, because its source was GPL even when only the binary circulates.
- **Where** names the community source: a rebuild from source, a recompiled or wrapped original binary, or a decomp.me package.
- **Used by** gives an example where one was found. "Not checked" means the version is in the list but this research did not find which games need it.
- **Today** compares it with the image re-hydra runs now ([roadmap.md](roadmap.md#compilers)).

Static recompilation projects (N64Recomp, PS2Recomp, and similar) translate the original machine code and never compile the game's source, so they are not a source of compilers.

## Measured against a decomp

Roadmap step 1.1. `apps/matchd/scripts/measure-decomp.ts` builds a public matching decomp, then sends each of its C functions to matchd with the decomp's flags and compares it with the bytes of the built ROM (how to run it is in [apps/matchd/README.md](../apps/matchd/README.md#measuring-against-a-decomp)).

| Image | Decomp | Functions | Matched | Measured |
| --- | --- | --- | --- | --- |
| `gba-agbcc` | [pret/pokeemerald](https://github.com/pret/pokeemerald) at `8cf51883`, whose build equals the retail ROM | 15,648 the decomp builds with `agbcc` | 15,647. The one miss is `sGFRomHeader`, the ROM header: data in `.text`, not a function | 2026-11-29 |

The same run, for files the decomp builds with other `agbcc` builds:

- `m4a.c` (`old_agbcc`): 44 of 71 match with `agbcc`. The rest need `old_agbcc`.
- `librfu_intr.c` (`agbcc_arm`, ARM code): 0 of 10 match. It needs `agbcc_arm`.

The first runs found four matchd bugs, fixed before these numbers:

- objdump prints a run of zero bytes as `...`, so a literal-pool word that is 0 until relocated dropped out of the function. About a third of GBA functions failed. matchd now runs `objdump -z`.
- node was PID 1 in every matchd image and never reaped the children `bwrap` leaves. Each zombie kept its user namespace, and every compile failed after about 6,000 jobs. The images now run `tini` as PID 1.
- A file with both `X` and a helper `_X` lost `X`: the size lookup took both names and gave up.
- A function declared with `__attribute__((alias))`, or an assembly function with a label inside it, was cut short or not found, because objdump labels each address with one name.

GameCube (`gamecube-mwcc`) has no known answer yet. The matching GameCube decomps build from the retail DOL, which is not public, and the other reference, the real Metrowerks compiler, waits on the licensing answer.

## Common tools

| Tool | What it is | Where |
| --- | --- | --- |
| decomp.me compiler packages | Build scripts for every compiler decomp.me runs, published as images to ghcr.io | [decompme/compilers](https://github.com/decompme/compilers) |
| `wibo` | Runs a Windows command-line compiler on Linux without Wine. Most Metrowerks, MSVC, armcc, and SHC setups use it or Wine | Used by decomp.me; its DLL support files are under `platforms/common/wibo_dlls` in decompme/compilers |
| `ido-static-recomp` | IDO 5.3 and 7.1 statically recompiled into native Linux and macOS programs | [decompals/ido-static-recomp](https://github.com/decompals/ido-static-recomp) |
| `old-gcc` | GCC 2.5.7 to 2.95 rebuilt from source for MIPS, with PSY-Q-patched variants | [decompals/old-gcc](https://github.com/decompals/old-gcc) |
| `maspsx` | Rewrites GCC's assembly output so GNU `as` builds what Sony's `aspsx` would. Needed with PS1 GCC, and some PS2 | [mkst/maspsx](https://github.com/mkst/maspsx) |

## Nintendo

### Nintendo 64

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| SGI IDO | Proprietary | `ido5.3`, `ido7.1`; rarer `ido4.1`, `ido5.2`, `ido6.0`, `ido5.3_cfront` (C++), `ido5.3_mipspro6.2`, `mips_pro_744` | Most first-party and many third-party games | `ido-static-recomp`; decomp.me `n64` | Missing |
| KMC GCC | GCC | `gcc2.7.2kmc` | Games built with the GCC option in Nintendo's SDK | [decompals/mips-gcc-2.7.2](https://github.com/decompals/mips-gcc-2.7.2) (rebuilt to match KMC output); decomp.me | Missing. Stock GCC 2.8.1 is a different compiler |
| SN Systems GCC (SN64) | GCC | `gcc2.7.2sn0001`, `sn0004`, `sn0006`, `gcc2.7.2snew`, `gcc2.8.1sn` | Games built with SN's N64 tools | decomp.me | Missing |
| Other GCC | GCC | `gcc2.8.1pm`, `egcs_1.1.2-4`, `egcs_1.1.2-4c`, `gcc4.4.0-mips64-elf` | Not checked | decomp.me | `n64-gcc` is stock GNU 2.8.1, near but not equal to `gcc2.8.1pm` |

### Game Boy Advance

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| agbcc | GCC | `agbcc`, `old_agbcc`, `agbccpp` (C++), `agbcc-fe8j` (Fire Emblem: The Sacred Stones, Japan) | Games built with Nintendo's SDK compiler; pret's Pokémon decomps match with it | [pret/agbcc](https://github.com/pret/agbcc) builds `agbcc` and `old_agbcc`; decomp.me `gba` | `gba-agbcc` (pret commit da598c1d). Matches 15,647 of 15,648 pokeemerald functions ([measured](#measured-against-a-decomp)) |
| GCC 2.96 | GCC | `gcc2.96` | Not checked | decomp.me | Missing |
| ARM SDT / ADS (`armcc`) | Proprietary | Not in the decomp.me list | Third-party games built with ARM's tools | No community package found | Missing |

### Nintendo DS

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Metrowerks CodeWarrior for DS (`mwccarm`) | Proprietary | 2.0 (`mwcc_20_56` to `mwcc_20_87`), 3.0 (`mwcc_30_114` to `mwcc_30_139`), 4.0 (`mwcc_40_1018` to `mwcc_40_1051`) | Most games, ARM9 code | decomp.me `nds_arm9`, run with `wibo` | Missing. `ds-gcc` is modern GCC |

ARM7 code mostly came prebuilt with Nintendo's SDK. There is no separate ARM7 entry.

### Nintendo 3DS

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| ARM Compiler (`armcc`) | Proprietary | 4.0 (`armcc_40_771` to `armcc_40_902`), 4.1 (`armcc_41_561` to `armcc_41_1454`), 5.04 (`armcc_504_82`) | Most games | decomp.me `n3ds` | Missing. `3ds-gcc` is modern GCC |

### GameCube

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Metrowerks CodeWarrior (`mwcceppc`) | Proprietary | 1.x/2.x builds (`mwcc_233_144`, `mwcc_233_159`, `mwcc_233_163`, `mwcc_233_163n`, `mwcc_233_163e`, `mwcc_242_53`, `mwcc_242_81`, `mwcc_247_92` to `mwcc_247_108`), and 4.1/4.2 builds used late in the console's life (`mwcc_41_51213` to `mwcc_42_60422`) | Most games | decomp.me `gc_wii`, run with `wibo` | `gamecube-mwcc` is mwcc-rs, a reimplementation. Not measured: no public known answer ([why](#measured-against-a-decomp)) |
| SN Systems ProDG | GCC | `prodg_35`, `prodg_35_b140`, `prodg_37`, `prodg_381`, `prodg_393` | Some third-party games | decomp.me | Missing |

### Wii

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Metrowerks CodeWarrior | Proprietary | 4.2/4.3 builds (`mwcc_42_127`, `mwcc_42_140`, `mwcc_42_142`, `mwcc_43_145` to `mwcc_43_213`); early titles used GameCube builds | Most games | decomp.me `gc_wii`, run with `wibo` | Same image as GameCube |

### Wii U

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Green Hills MULTI (`ghs`) | Proprietary | `ghs5.3.22` | The Cafe SDK compiler; most games | decomp.me `wiiu` | Missing. `wiiu-gcc` is the wrong compiler family |

### Switch

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Clang | LLVM | `clang-3.9.1`, `clang-4.0.1`, `clang-8.0.0`, `clang-9.0.0`, matched to the SDK version the game used | The Breath of the Wild decomp matches with upstream Clang 4.0.1 and no SDK compiler; Super Mario Odyssey's setup uses 3.9.1 and 4.0.1 | Upstream releases from [LLVM](https://releases.llvm.org/); decomp.me `switch` | `switch-clang` is Debian's current Clang. Needs pinned old releases |

## Sony

### PlayStation

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| GCC rebuilds, with `maspsx` | GCC | `gcc2.5.7` to `gcc2.95.2`, each as `-psx` (PSY-Q patches) and `-mipsel` (stock). For example, Vib-Ribbon uses 2.5.7 and Brave Fencer Musashi uses 2.7.2 with `aspsx` 2.56 behaviour | Every PSY-Q game: `ccpsx` was GCC | `old-gcc` releases and `maspsx`; decomp.me `ps1` | Missing. `ps1-gcc` is modern GCC |
| PSY-Q SDK (`ccpsx`, `aspsx`) | GCC, shipped as binaries | `psyq3.3` to `psyq4.6`, `psyq_263_221` | The original binaries, for checking a rebuild | decomp.me `ps1` | Missing |
| `gcc2.7.2-cdk` | GCC | One build | Not checked | decomp.me | Missing |

### PlayStation 2

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| EE GCC (Sony) | GCC | `ee-gcc2.9-990721`, `ee-gcc2.9-991111` (and `a`, `b-r4`, `-01`, `-01-dtls13010`), `ee-gcc2.96`, `ee-gcc3.2-030210-beta2`, `ee-gcc3.2-030926`, `ee-gcc3.2-040921` | Many games; the CrystalOSD decomp of the PS2 system menu uses 2.9-991111 | decomp.me `ps2` | Missing. `ps2-gcc` is modern GCC |
| EE GCC (SN Systems ProDG) | GCC | `ee-gcc2.95.2-273a`, `-274`, `ee-gcc2.95.3-107`, `-114`, `-136` | Ratchet & Clank's decomp uses 2.95.2 (SN build 2.73a) | decomp.me; [AngheloAlf/SN-Systems-ProDG_for_PS2_3.01](https://github.com/AngheloAlf/SN-Systems-ProDG_for_PS2_3.01) | Missing |
| Metrowerks CodeWarrior for PS2 | Proprietary | `mwcps2-2.3-991202` to `mwcps2-3.0.1b210-060308` (about 30 builds) | Many third-party games | decomp.me, run with `wibo` | Missing |
| IOP GCC | GCC | `iop-gcc2.8.1`, `iop-gcc2.95.2-102` | Code for the I/O processor, not the main CPU | decomp.me | Out of scope today, like VU code |

### PSP

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Sony PSP GCC | GCC | `psp-gcc-1.3.1`, `psp-gcc-1.7.1` (SDK versions) | Games built with Sony's GCC | decomp.me `psp` | Missing. `psp-gcc` is pspdev GCC 15 |
| SN Systems SNC | Proprietary | `pspsnc_1.2.7503.0` | Games built with SN's tools | decomp.me | Missing |
| Metrowerks CodeWarrior for PSP | Proprietary | `mwccpsp_3.0.1_121` to `mwccpsp_3.0.1_219` | Some third-party games | decomp.me, run with `wibo` | Missing |

### PlayStation 3

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| SN Systems SNC (PPU) | Proprietary | Unknown | Most games | No community package found | Missing |
| Sony PPU GCC | GCC | Unknown | Some games | No community package found | `ps3-gcc` is modern GCC |

No public matching PS3 decomp was found. Treat PS3 as unsupported until one exists.

### PlayStation 4 and PlayStation 5

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Orbis Clang (PS4), Prospero Clang (PS5) | LLVM | Unknown | All games | No community package found | `ps4-clang` is Debian's current Clang; PS5 not registered |

Both are LLVM-based, so a pinned upstream Clang might come close, as it does for Switch. That is untested.

## Microsoft and PC

### Windows (32-bit) and the original Xbox

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Microsoft Visual C++ | Proprietary | `msvc4.0`, `msvc4.1`, `msvc4.2`, `msvc6.0` to `msvc6.6`, `msvc7.0`, `msvc7.1`, `msvc8.0`, `msvc8.0p`, `msvc8.0sp1` | Windows games by era; the Xbox SDK was built on Visual C++ 7.x. The LEGO Island decomp uses 4.20 | decomp.me `win32`, run with `wibo` | `xbox-i386` is Clang with an MSVC target, a different compiler |
| Intel C++ | Proprietary | `icc5.0.1-010525z` | A few PC games | decomp.me | Missing |

Xbox matching decomps exist for Halo and Jet Set Radio Future; their setups name MSVC without a pinned version in what was found.

### Xbox 360

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Microsoft Visual C++ for PowerPC | Proprietary | `msvc_ppc_14.00.2110`, `msvc_ppc_16.00.11886.00` | The Xbox 360 SDK compiler | decomp.me `xbox360`, run with `wibo` | Not registered. This is the source the roadmap row was missing |

### Windows (64-bit), Xbox One and Series

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Microsoft Visual C++ (2005 and later) | Proprietary | Per game | All | Not in the decomp.me list. Current and some older Visual Studio versions come from Microsoft | `msvc-x64` is Clang with an MSVC target |

## Sega

### Saturn

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Cygnus GCC (Sega's SDK) | GCC | `cygnus-2.7-96Q3`, `cygnus-2.7-96Q3-native` | Games built with Sega's GCC | decomp.me `saturn` | Missing. `saturn-gcc` is modern GCC |
| Hitachi SHC | Proprietary | Not in the decomp.me Saturn list | Some games | No community package found | Missing |

### Dreamcast

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Hitachi SHC | Proprietary | 5.0 (`shc-v5.0r10` to `shc-v5.0r32`), 5.1 (`shc-v5.1r01` to `shc-v5.1r13`) | Most games; the Sonic Adventure decomp uses a decomp.me compiler package | decomp.me `dreamcast`, run with `wibo` | Missing. `dc-gcc` is modern GCC |

Windows CE games used Microsoft's SH-4 compiler instead; none was found.

### Genesis / Mega Drive

| Compiler | Base | Versions | Used by | Where | Today |
| --- | --- | --- | --- | --- | --- |
| Various 68000 C compilers (SN Systems, Sierra, GCC 1.x/2.x) | Mixed | Unknown | The few games written in C; most are assembly | No community package found | `genesis-gcc` is modern GCC |

No matching decomp of a Genesis C game was found; Sonic CD's (Sega CD) is the nearest. Treat Genesis as assembly-first.
