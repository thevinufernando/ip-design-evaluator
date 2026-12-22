# VeriLab

Interactive, localhost web app for evaluating the arithmetic IP blocks of the
[IP Design Analysis](https://github.com/thevinufernando/ip-design-analysis) project: integer
multipliers, integer dividers and matrix multipliers on a Terasic DE0-Nano (Cyclone IV E EP4CE22).

- **Live**: enter operands (or matrices) and compute them now, in a Questa simulation of the RTL, on the
  FPGA board over the USB-Blaster, and in software on the project's Nios V/m soft CPU. Results are checked
  against Python's exact arithmetic and compared with the stored measurements.
- **Stored**: the project's evaluation (cost, timing, board measurements, measured delays, software
  baseline) as interactive charts and tables, step-through models of every architecture, and the
  project's reports rendered with their figures.

Every number is read from the design project at runtime and every result is marked **LIVE** (computed
now), **STORED** (from the project's result files, with their commit) or **MOCK** (emulated, see below).
VeriLab reads the design project by path and never modifies it.

## The page

| Section | What it shows |
|---|---|
| Overview | the block, its designs and how much was verified |
| Live Lab | one live run on the board, in Questa (with the waveform) or on the Nios V |
| Compare | the same operands on several designs and targets at once, as a race |
| Design Explorer | how each architecture works: report text, RTL, a cycle-by-cycle model |
| Analysis | area, Fmax, latency, throughput, Pareto front, speed-ups, design options, measured delay |
| Reports | the project's READMEs and reports with figures; print / save as PDF |
| Verification | simulation, board and software checks per project, and the errors found |

The header lights show whether the design project, Questa, the board and the Nios V toolchain are ready;
click them for details and fix hints. The Activity drawer lists every run with its steps and log.

## Requirements

- Windows, Python 3.13, Node.js 20+
- The design project (default `D:\Projects\ip_design_analysis`)
- For live runs:
  - Quartus Prime Lite 25.1std with Questa Altera Starter (licensed) and RiscFree (Nios V toolchain),
    default location `D:\Quartus_Prime_Lite`
  - a DE0-Nano on USB with the USB-Blaster driver
  - the board bitstreams already built in the design project (`<project>/output_files/board/*.sof`);
    VeriLab never builds bitstreams
- Microsoft Edge for the end-to-end browser test

## Setup

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\pip install -r backend\requirements.txt
cd frontend; npm install; cd ..
```

## Run

```powershell
.\start.ps1           # development: open http://localhost:5173 (backend on :8000, reloads on change)
.\start.ps1 -Prod     # build once and serve everything at http://localhost:8000
.\start.ps1 -Mock     # mock-board mode (combine with -Prod if wanted): no DE0-Nano needed
```

Close the Quartus Programmer and other JTAG tools before live board or Nios V runs: the cable can only be
used by one program at a time (the board light says which program holds it).

### Mock-board mode

`-Mock` (or `VERILAB_MOCK_BOARD=1`) lets you work without the board. Board runs go through the same
code and bench register protocol, answered by an emulator: exact results, with the latency and interval
of the stored board measurement of the same bitstream. Nios V runs return exact results with the stored
cycle counts. These results are marked **MOCK** and a banner shows the mode. Questa simulations stay real.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `VERILAB_SOURCE_ROOT` | `D:\Projects\ip_design_analysis` | the design project |
| `VERILAB_ALTERA_ROOT` | `D:\Quartus_Prime_Lite` (or the parent of `QUARTUS_ROOTDIR`) | Quartus / Questa / RiscFree installation |
| `VERILAB_JTAG_CABLE` | `USB-Blaster [USB-0]` | the JTAG cable to use |
| `VERILAB_RUNTIME_DIR` | `runtime\` | VeriLab's own outputs: compiled simulations, Nios builds, job records, logs |
| `VERILAB_MOCK_BOARD` | off | mock-board mode (see above) |

The Questa licence is taken from `SALT_LICENSE_SERVER` / `LM_LICENSE_FILE` as set for Quartus.

## Tests

```powershell
cd backend
.venv\Scripts\python -m pytest                          # data, analysis facts, plans, errors, mock board (no hardware)
$env:VERILAB_HW_TESTS="1"; .venv\Scripts\python -m pytest tests\test_hardware.py -v   # real board, Questa and Nios V (~4 min)

cd ..\frontend
npm run build                                           # type check + production build
npm run e2e                                             # browser test of every section of every block (app running on :8000)
$env:E2E_LIVE="1"; npm run e2e                          # + live runs on board, Questa and Nios V for each block
```

- The backend tests check the analysis facts against the project's reports (the HANDOFF headline values
  for the multiplier, the analysis reports of the divider and the matrix multiplier) and the verification
  totals against the reports' coverage tables.
- The end-to-end test uses the installed Edge (`VERILAB_URL` for another address). It saves screenshots and
  a printed report to `runtime\e2e\` and exits with 1 if any check fails.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Board light red: "USB-Blaster not detected" | plug the DE0-Nano in (it is powered over USB) and re-check |
| Board light amber: "in use by …" | close that program (Quartus Programmer, SignalTap, a Nios terminal) |
| Simulator light red: licence | set `SALT_LICENSE_SERVER` to the Questa licence file and restart VeriLab |
| "No board bitstream … holds these operands" | the operands need a configuration that was not built; the hint names the largest build, or use the simulator |
| A board run fails after another tool used the board | press Run again with "Always reprogram" |

## License

This project is licensed under the [MIT License](LICENSE).
