# VeriLab

Interactive, localhost web app for evaluating the arithmetic IP blocks of the
[IP Design Analysis](https://github.com/thevinufernando/ip-design-analysis) project
(integer multipliers, dividers and matrix multipliers on a Terasic DE0-Nano / Cyclone IV E).

- **Live**: enter operands and compute them in a Questa simulation, on the FPGA board over the
  USB-Blaster, and in software on a Nios V/m soft CPU.
- **Stored**: the pre-computed evaluation (cost, timing, board measurements, measured delays,
  software baseline) drawn as interactive charts and tables from the project's result files.

The app reads the design project by path and never modifies it.

## Requirements
- Node.js 20+ and Python 3.13
- For live runs: Quartus Prime Lite 25.1std, Questa Altera Starter (licensed), RiscFree (Nios V
  toolchain), a DE0-Nano with the USB-Blaster driver
- The design project checked out (default `D:\Projects\ip_design_analysis`, override with `VERILAB_SOURCE_ROOT`)

## Setup
```powershell
python -m venv backend\.venv
backend\.venv\Scripts\pip install -r backend\requirements.txt
cd frontend; npm install; cd ..
```

## Run
```powershell
.\start.ps1         # development: open http://localhost:5173
.\start.ps1 -Prod   # build once and serve everything at http://localhost:8000
```

## License

This project is licensed under the [MIT License](LICENSE).
