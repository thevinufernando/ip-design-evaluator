"""Catalogue of every error VeriLab reports: a title, a category and a default fix hint per code.

Runners raise JobError(code, message[, hint]); the message says what happened in this case, the
catalogue gives the stable title/category and the hint when the raiser gives none. The frontend
reads the catalogue (GET /api/errors) so every error card looks and reads the same.
A test checks that every code used in the backend is catalogued.
"""
from __future__ import annotations

CATEGORIES = {
    "input": "Your input",
    "design": "Design availability",
    "board": "FPGA board / cable",
    "tools": "Tools",
    "licence": "Licence",
    "runtime": "Run",
    "internal": "VeriLab",
}

CATALOG: dict[str, dict[str, str]] = {
    # --- input (rejected before anything runs)
    "bad_input": {"title": "Invalid input", "category": "input",
                  "hint": "Enter whole numbers in decimal, e.g. 12345 or -42"},
    "too_large": {"title": "Number too large", "category": "input",
                  "hint": "The multipliers handle operands up to 128 bits (±2^127 signed, < 2^128 unsigned)"},
    "divide_by_zero": {"title": "Division by zero", "category": "input",
                       "hint": "The divisor must not be 0"},
    "bad_matrix": {"title": "Invalid matrix", "category": "input",
                   "hint": "Fill every cell with a whole number that fits the element width"},
    "bad_design": {"title": "Not available for this design", "category": "design", "hint": ""},
    "unknown_kind": {"title": "Unknown live run", "category": "internal", "hint": "Reload the page"},
    # --- design availability
    "no_build": {"title": "No board build fits", "category": "design",
                 "hint": "Use smaller operands, another design, or the simulator (it runs any width)"},
    "not_built": {"title": "Hardware not built yet", "category": "design",
                  "hint": "This block is planned: its designs are not in the design project yet"},
    "source_missing": {"title": "Design-project file missing", "category": "design",
                       "hint": "Check VERILAB_SOURCE_ROOT and that the design project is complete"},
    # --- board / cable
    "no_cable": {"title": "Board not connected", "category": "board",
                 "hint": "Plug the DE0-Nano into a USB port (it is powered over USB)"},
    "chain_broken": {"title": "FPGA not answering", "category": "board",
                     "hint": "Re-plug the USB cable; close other tools using the cable (Programmer, Signal Tap)"},
    "board_error": {"title": "Board problem", "category": "board",
                    "hint": "Open the environment panel for details; re-plug the board and retry"},
    "cable_busy": {"title": "Cable in use", "category": "board",
                   "hint": "Close the Quartus Programmer / Signal Tap / System Console / RiscFree debug session"},
    "program_failed": {"title": "Programming failed", "category": "board",
                       "hint": "See the job log for the Programmer output; re-plug the board and retry"},
    "wrong_design": {"title": "Unexpected design in the FPGA", "category": "board",
                     "hint": "Run again with 'Always reprogram'"},
    "link_failed": {"title": "JTAG link failed", "category": "board",
                    "hint": "Re-plug the board and retry"},
    "link_closed": {"title": "JTAG link lost", "category": "board", "hint": "Re-plug the board and retry"},
    "link_timeout": {"title": "JTAG link timed out", "category": "board", "hint": "Re-plug the board and retry"},
    "link_error": {"title": "JTAG command failed", "category": "board",
                   "hint": "Run again with 'Always reprogram'"},
    "link_protocol": {"title": "JTAG protocol error", "category": "board", "hint": "Re-plug the board and retry"},
    "dut_timeout": {"title": "Design did not finish", "category": "board",
                    "hint": "Run again with 'Always reprogram' to reset the FPGA"},
    "debugger_failed": {"title": "Nios V debugger failed", "category": "board",
                        "hint": "Run again with 'Always reprogram'; close any RiscFree debug session"},
    "nios_run_failed": {"title": "Nios V run failed", "category": "board",
                        "hint": "Run again with 'Always reprogram'; re-plug the board if it persists"},
    "nios_bad_request": {"title": "Nios V program rejected the request", "category": "internal",
                         "hint": "This is a VeriLab bug: the job log has the request"},
    # --- tools / licence
    "tool_missing": {"title": "Tool not found", "category": "tools",
                     "hint": "Check the Quartus / Questa / RiscFree installation (environment panel)"},
    "tool_failed": {"title": "Tool failed", "category": "tools", "hint": "See the job log for the tool output"},
    "compile_failed": {"title": "RTL compilation failed", "category": "tools",
                       "hint": "See the job log for the Questa compiler output"},
    "simulation_failed": {"title": "Simulation failed", "category": "tools",
                          "hint": "See the job log for the Questa output"},
    "nios_build_failed": {"title": "Nios V program build failed", "category": "tools",
                          "hint": "See the job log for the build output"},
    "questa_license": {"title": "Questa licence unavailable", "category": "licence",
                       "hint": "Set SALT_LICENSE_SERVER to your Questa licence file (see the environment panel)"},
    # --- run
    "timeout": {"title": "Timed out", "category": "runtime",
                "hint": "The tool or board did not respond in time; check the board connection and retry"},
    "sim_no_result": {"title": "Simulation gave no result", "category": "runtime",
                      "hint": "The design did not produce a result; see the job log"},
    "sim_unknown": {"title": "Unknown bits in the result", "category": "runtime",
                    "hint": "An X/Z reached the output: an uninitialised path in the RTL"},
    "selftest_failure": {"title": "Self-test failure (requested)", "category": "runtime",
                         "hint": "This is a test of the error card"},
    # --- VeriLab itself
    "internal": {"title": "VeriLab error", "category": "internal",
                 "hint": "This is a VeriLab bug; the job log / server log has the details"},
    "not_found": {"title": "Not found", "category": "internal", "hint": ""},
    "outside_source": {"title": "Outside the design project", "category": "input",
                       "hint": "VeriLab only opens files inside the design project folder"},
}


def describe(code: str) -> dict[str, str]:
    """Title, category and default hint of an error code (unknown codes fall back to 'internal')."""
    e = CATALOG.get(code) or CATALOG["internal"]
    return {"code": code, "title": e["title"], "category": e["category"],
            "category_label": CATEGORIES[e["category"]], "hint": e["hint"]}
