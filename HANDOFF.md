# Handoff: IP Design Analysis → IP Design Evaluator (web app)

This file gives a Claude Code session working in `D:\Projects\ip_design_evaluator` the context of
the hardware project it visualises. It was written at the end of the multiplier phase (2026-12-17)
by the session that built the designs. Read it first; open the referenced files when you need
detail.

## 1. The source project

| Item | Value |
|---|---|
| Path | `D:\Projects\ip_design_analysis` (**read-only for this app: never edit, build or commit there**) |
| Git | branch `main`, remote `git@github.com:thevinufernando/ip-design-analysis.git`, MIT license |
| Goal | Design several architectures of arithmetic IP blocks, verify them, and compare **performance** (latency, throughput, Fmax) and **cost** (logic elements, registers, memory) in simulation, static timing analysis **and on a real FPGA**, against a software baseline on a soft CPU |
| Board | Terasic DE0-Nano: Cyclone IV E `EP4CE22F17C6N`, 22,320 LEs, 66 M9K RAM blocks, 50 MHz clock |
| Tools | Quartus Prime Lite 25.1std, Questa Altera Starter 2025.2, Platform Designer, RiscFree 25.1std (RISC-V GCC 13.2), Python 3.13 + matplotlib |
| HDL | SystemVerilog; the RTL never uses `*`, so no DSP blocks are inferred |
| Audience of the app | Evaluating instructors: the app must explain the designs and show the measured results faithfully |

| IP block | Status | Location |
|---|---|---|
| Integer multiplier (8–128 bit, signed/unsigned) | **Phase 1 complete**: 9 hardware architectures + software baseline + cross-design analysis | `multiplier/`, `nios-v_software_baseline/` |
| Integer divider (8–128 bit) | Next (not started) | `divider/` (planned) |
| Matrix multiplier (3×3, 5×5, 7×7) | Later | `matrix_multiplier/` (planned) |
| More multipliers (Booth, pipelined, DSP-based) | Later | `multiplier/` |

**Design the app so that new blocks and designs can be added by data**, not by rewriting pages: the
divider will produce the same kinds of files (sweep CSV, board results, reports, figures).

## 2. Documents to read (in this order)

| File (relative to the source path) | Content |
|---|---|
| `README.md` | Project overview, Designs table, repository structure, all build commands |
| `multiplier/README.md` | High-level picture of the multiplier block (architectures, interface, evaluation flow) |
| `multiplier/analysis/ANALYSIS_REPORT.md` | **Cross-design comparison**: all tables, definitions, conclusions, Pareto fronts, recommendations |
| `multiplier/<design>/report/REPORT.md` | Per-design evaluation (algorithm, verification, cost, timing, board, measured delay) |
| `nios-v_software_baseline/report/REPORT.md` | Software multiply on Nios V/m, compiler `*` vs hardware |
| `CLAUDE.md` (gitignored, local only) | Working notes of the hardware sessions: conventions, register map, tool gotchas |

## 3. The designs

| Key | Design | Folder (`multiplier/…`) | Principle | Latency at 50 MHz | Area |
|---|---|---|---|---|---|
| `sa` | Shift-and-add, combinational | `shift_and_add_core` (`rtl/same_width/`, `rtl/mixed_width/`) | One ripple-carry adder per multiplier bit, chained; same-width and WA×WB versions | 2–7 cycles | ≈ 2.0 W² LEs |
| `v1` | Sequential v1 (textbook) | `sequential_multiplier` (`rtl/v1_textbook/`) | One bit per cycle, 2W-bit adder, shifting multiplicand | W + 1 | ≈ 5W + 20 |
| `v2` | Sequential v2 (single adder) | `sequential_multiplier` (`rtl/v2_single_adder/`) | One bit per cycle, one (W+1)-bit adder, product register shifts right | W + 1 | ≈ 3W + 20 |
| `r2`, `r4`, `r8` | Sequential radix-2^k | `sequential_multiplier` (`rtl/v3_radix/`) | k = 2, 4, 8 bits per cycle with k chained adders | ⌈W/k⌉ + 1 | ≈ (2k+1) W |
| `arr` | Array (carry-save) | `array_multiplier` (`rtl/array_mult_core.sv`) | W rows of full adders, carries passed diagonally, one final carry-chain adder; modified Baugh-Wooley for signed | 2–4 | ≈ 3.0 W² |
| `wal` | Wallace tree | `tree_multiplier` (`rtl/tree_mult_core.sv`, `TREE=0`) | Same partial products, column-wise reduction in log-depth stages (greedy) | 2–3 | ≈ 2.8 W² |
| `dad` | Dadda tree | `tree_multiplier` (`TREE=1`) | Minimal adders per stage, targets 2, 3, 4, 6, 9, 13, 19, 28, 42, 63, … | 2 | ≈ 2.7 W² |
| `c_sw` | Software: compiler `*` | `nios-v_software_baseline/` | C `*` on Nios V/m (RV32I, no multiply instruction) → libgcc shift-and-add loop | 128–14,226 cycles | Nios system 5,324 LEs + 38 M9K |
| `sa_sw` | Software: hand-written shift-and-add | same | The sequential v2 algorithm in C, multi-word | 182–15,228 cycles | same |

Common to all hardware designs: handshake interface `in_valid/in_ready, a, b → out_valid/out_ready, p`
(full-width product); signed and unsigned per operand; mixed widths WA × WB. All designs except
the trees offer an **operand swap** (the narrower operand becomes the multiplier).

Not built yet: 128-bit trees (not compiled: would not fit), pipelined designs, Booth, DSP blocks.

## 4. How the results were produced

| Stage | Tool | What it measures | Output |
|---|---|---|---|
| Simulation | Questa, self-checking testbenches vs a `*` golden model; 8×8 exhaustive, corner cases + random above | Functional correctness for every width pair and sign combination | `results/sim_summary.csv` |
| Cost/timing sweep | Quartus, **analysis revision** = design between input and output registers, data pins virtual | Post-fit LEs, registers, worst-case Fmax (slow corner 85 °C), logic levels | `results/quartus_sweep.csv` |
| On-board bench | Custom bench on the FPGA (vector RAMs + cycle counters) reached from the PC over USB-Blaster/Virtual JTAG | Every product checked against Python's exact integer; latency and initiation interval in cycles at 50 MHz | `results/board_results.csv`, `results/board/<cfg>.json`, `results/board_builds.csv` |
| Delay probe (combinational designs) | PLL with a runtime phase-shifted capture clock, 156.25 ps steps | Real propagation delay: smallest error-free launch-to-capture window, and the fraction of transitions still settling at each delay | `results/delay_results.csv`, `results/delay/<cfg>.json` |
| Software baseline | Nios V/m system + C benchmark, fabric cycle counter, interrupts off | Cycles per product (net of call overhead), every product checked | `nios-v_software_baseline/results/*.csv` |

Verification totals: 832 simulation configurations, 128,521 products checked on the board
(127,561 hardware + 960 software), 35 delay probes, **0 errors**.

## 5. Data catalogue (what the app should read)

### 5.1 The merged table: `multiplier/analysis/summary.csv` (start here)

One row per design and width (W × W, unsigned), generated by `multiplier/analysis/make_analysis.py`.

| Column | Meaning |
|---|---|
| `design`, `label`, `kind` | Key from Section 3, display name, `comb` / `seq` / `sw` |
| `width` | W (8, 16, 32, 64, 128) |
| `fit` | 1 = fits the device; 0 = does not fit (then `le` is the synthesis estimate and timing columns are empty) |
| `le`, `le_pct`, `registers` | Post-fit logic elements, % of 22,320, registers (analysis revision) |
| `fmax_mhz`, `logic_levels` | Worst-case Fmax (slow 85 °C) and logic levels on the critical path |
| `board_latency_cycles`, `board_ii_cycles` | Latency / initiation interval at 50 MHz on the board (software: mean cycles) |
| `board_source` | `board` = measured; `formula` = sequential ⌈W/k⌉ + 1, not run at that width (**show it as derived**) |
| `board_mops` | 50 MHz / II, million products per second on the board |
| `meets_50mhz` | 1 if Fmax ≥ 50 MHz (combinational: fits in one 20 ns period) |
| `measured_window_ns`, `sta_window_ns` | Measured error-free window and the STA prediction for the same placement (combinational, 8–64 bit) |
| `latency_ns`, `throughput_mops` | **At the design's own Fmax.** Latency: combinational 1 / Fmax, sequential ⌈W/k⌉ / Fmax. Throughput: combinational Fmax, sequential Fmax / (⌈W/k⌉ + 1). Software at the Nios system's 70.2 MHz |
| `area_time_le_ns`, `mops_per_kle` | LEs × latency_ns (lower is better); throughput per 1,000 LEs |
| `speedup_vs_c_board`, `speedup_vs_c_time` | Hardware speed-up over the compiler `*` (same 50 MHz clock / each at own clock) |

### 5.2 Per-design files: `multiplier/<design>/results/`

| File | Content | Notes |
|---|---|---|
| `quartus_sweep.csv` | One row per analysis configuration; `config` holds `KEY=VALUE;…` parameters (e.g. `WA=32;WB=32;A_SIGNED=0;B_SIGNED=0;TREE=1`) | Includes mixed widths, signed, design options (`ARCH`, `FINAL_ADDER`, `AUTO_SWAP`, `VARIANT`, `BITS_PER_CYCLE`); `status` = `ok` / `fit_failed` |
| `board_results.csv` | One row per board configuration: `name`, vectors, errors, `wa`, `wb`, signs, latency, II, throughput | Names like `dad_32x32_uu`, `v2_8x64_us_noswap` (`uu/ss/su/us` = signs of A/B) |
| `board/<name>.json` | Full board record: `config`, `dut` (as reported by the FPGA), latency, bursts (`n`, `burst_cycles`, `first_latency`, `stall_cycles`) | |
| `board_builds.csv` | Cost and timing of each board build (DUT + bench), slack, probe STA windows | |
| `delay_results.csv` | Per probe: `window_core_ns`, `logic_delay_ns`, `window_50pct_ns`, `window_90pct_ns`, STA windows at three corners, `measured_vs_slow85_pct` | `shift_and_add_core`, `array_multiplier`, `tree_multiplier` |
| `delay/<probe>.json` | **Settling curve**: `coarse` (2.5 ns steps) and `fine` (0.156 ns steps) maps `"<ns>": {err, ref_err, n}` = vectors still wrong at that capture time; `failing_bits` masks | Plot `err / n` vs ns: share of results not yet settled |
| `sim_summary.csv` | `testbench`, `params`, `status`, `vectors`, `errors` | |

`shift_and_add_core` also has `quartus_sweep_mixed.csv` (mixed-width sweep).

### 5.3 Software baseline: `nios-v_software_baseline/results/`

| File | Content |
|---|---|
| `sw_baseline.csv` | Per routine (`c_u8` … `c_s128`, `sa_u8` … `sa_s128`): `net_min/mean/max` cycles, µs per product, products/s, errors |
| `sw_raw.csv` | Every measured product: operands, product, expected, ok, raw and net cycles (8 corner cases + 40 random per routine) |
| `sw_vs_hw.csv` | Software vs each hardware design per width and signedness (speed-up, throughput, area ratios) |

### 5.4 Figures (SVG, static, matplotlib)

| Folder | Figures |
|---|---|
| `multiplier/analysis/figures/` | `area_vs_width`, `fmax_vs_width`, `latency_vs_width`, `throughput_vs_width`, `area_time`, `pareto_32_64`, `measured_delay` |
| `multiplier/shift_and_add_core/report/figures/` | `area_vs_width`, `delay_vs_sta`, `settling_curves` |
| `multiplier/sequential_multiplier/report/figures/` | `area_vs_width`, `fmax_vs_width`, `area_latency_tradeoff`, `efficiency_vs_width` |
| `multiplier/array_multiplier/report/figures/` | `area_vs_width`, `fmax_vs_width`, `delay_vs_sta`, `measured_vs_shift_add`, `settling_curves` |
| `multiplier/tree_multiplier/report/figures/` | `area_vs_width`, `fmax_vs_width`, `measured_delay`, `delay_vs_sta`, `settling_curves` |
| `nios-v_software_baseline/report/figures/` | `sw_cycles`, `latency_vs_c`, `speedup_vs_c`, `area_throughput` |

The app should draw its **own interactive charts from the CSV/JSON data**; the SVGs are the
reference for what each chart shows. Colour convention used in all figures (keep it for
consistency): sequential v2 `#257de0`, radix-256 `#f47230`, shift-and-add `#00b894`, array
`#f2a600`, Dadda `#ee7fac`, software `#191919`, other/reference `#8a8a8a`.

## 6. Material for visualising the designs themselves

| Source | Use in the app |
|---|---|
| RTL (`multiplier/*/rtl/**/*.sv`) | Heavily commented; show code next to the explanation of each architecture |
| `multiplier/tree_multiplier/scripts/tree_schedule.py` | Python model of the Wallace/Dadda reduction. `python tree_schedule.py 8 8` prints the column heights after every stage for both trees (plus stage, full/half-adder and final-adder counts); `--table` prints those counts for 8–128 bit; `--signed` adds the Baugh-Wooley constant. Ideal input for an **animated dot diagram** |
| Algorithm descriptions in each `REPORT.md` (section "Design under test") | Text for the explanation pages |
| Quartus RTL Viewer schematics | Not exported yet; the user can export images from the Quartus GUI if wanted |
| `nios-v_software_baseline/sw/src/mul_sw.c` | The software routines (libgcc behaviour explained in the software report §4.2) |

Ideas that fit the data (not decided; agree with the user first): step-through simulators of the
shift-and-add / sequential algorithms (cycle by cycle, using the same algorithm as the RTL),
tree-reduction animation from `tree_schedule.py`, an interactive Pareto explorer (area vs latency,
width selector), settling-curve viewer from `delay/*.json`, software-vs-hardware race (cycles),
design-option toggles (signed, operand swap, final adder) backed by `quartus_sweep.csv`.

## 7. Rules for faithful presentation

- **Use the committed numbers; do not recompute or re-derive them.** If a value is not in the data,
  say so rather than estimating. The reports were cross-checked against the data.
- **Read the data from the source project** (or from a JSON exported from it by a script), never
  copy numbers by hand, so the app stays in sync when the divider results arrive.
- Mark derived values: `board_source = formula`, `fit = 0` (synthesis estimate),
  128-bit radix-256 misses 50 MHz timing (`meets_50mhz = 0`), 128-bit trees were not compiled.
- Two performance views exist and must be labelled: **on the board at 50 MHz** (cycles) and **at
  each design's own Fmax** (ns, million products/s). Definitions in `ANALYSIS_REPORT.md` §3.
- Fmax is the worst-case STA value; measured delays are 58–73 % of it. Do not present STA as
  "measured".
- Software comparison: the primary reference is the **compiler `*`** (user decision); the
  hand-written routine is secondary. 64/128-bit compiler `*` is word-wise C (no wider C type on RV32).
- Signed/unsigned and mixed-width effects are in the per-design reports and `ANALYSIS_REPORT.md` §11.

## 8. Headline results (sanity checks: the app must show the same values)

| Fact | Value | Source |
|---|---|---|
| Fastest design | Dadda tree: 64×64 measured 16.7 ns, 2 cycles at 50 MHz up to 64 bit | `summary.csv` |
| Smallest design | Sequential v2: 40 / 66 / 115 / 212 / 405 LEs for 8–128 bit | `summary.csv` |
| 128-bit combinational | Does not fit: shift-and-add 33,023, array 48,815 LEs (device 22,320) | `summary.csv` |
| Dominated designs | Array and Wallace (Dadda is smaller and faster at every width) | `ANALYSIS_REPORT.md` §9 |
| Software vs hardware | Compiler `*` 128–14,226 cycles; hardware 13–1,829× faster at 50 MHz | `summary.csv`, software report |
| STA vs measured | Measured delay = 58–73 % of slow-corner STA | `delay_results.csv` |
| Nios V/m system | 5,324 LEs, 2,952 registers, 38 M9K, 70.2 MHz | software report §5.2 |

## 9. Suggested `CLAUDE.md` for this web-app folder

```markdown
# IP Design Evaluator (web app)
Interactive presentation of the hardware project in D:\Projects\ip_design_analysis.
- That path is READ-ONLY: read its files and data, never edit, build or commit there.
- Context: @HANDOFF.md
- Data: read multiplier/analysis/summary.csv and the results/ folders (see HANDOFF.md §5);
  never hard-code measured numbers.
```

Start the session with read access to the source project:
`claude --add-dir D:\Projects\ip_design_analysis` (or `/add-dir` inside a running session).
