/* ============================================================================
 * verilab_main.c - VeriLab's live Nios V/m multiplication / division program
 * ----------------------------------------------------------------------------
 * Linked with the design project's unchanged routines, on the design project's
 * Nios V/m system (niosv_baseline.sof): the measured code is the code of the
 * stored software baseline.
 *   default         : multiply routines, nios-v_software_baseline/sw/src/mul_sw.c
 *   -DVL_BENCH_DIV  : divide routines,   nios-v_software_baseline/sw/src_div/div_sw.c
 *                     (result {r, q} in res[], the hardware dividers' layout)
 *
 * No JTAG UART: the PC talks to this program through 'verilab_mbox' in RAM,
 * using the debugger (ash-riscv-gdb-server + riscv32-unknown-elf-gdb):
 *   1. GDB loads the ELF and stops at main() - after the C start-up code has
 *      cleared .bss - and writes the request into verilab_mbox;
 *   2. the program times mul_nop (calibration) and every requested routine
 *      with the design project's method (interrupts off, 50 MHz fabric cycle
 *      counter read through the 'cycles' PIO before and after the call);
 *   3. it calls verilab_done(), where GDB has a breakpoint, and GDB reads the
 *      results back from verilab_mbox.
 * Net cycles = raw - median(calibration), computed on the PC exactly as the
 * design project's run_sw.py does.
 * ==========================================================================*/
#include <stdint.h>
#include "system.h"
#include "sys/alt_irq.h"
#ifdef VL_BENCH_DIV
#include "div_sw.h"
typedef div_fn vl_fn;
#define VL_NOP div_nop
#else
#include "mul_sw.h"
typedef mul_fn vl_fn;
#define VL_NOP mul_nop
#endif

#define VL_MAGIC    0x56E1AB01u   /* "VeriLab", version 1 */
#define VL_NCAL     16
#define VL_MAXREP   16
#define VL_MAXROUT  2

enum { VL_IDLE = 0, VL_DONE = 1, VL_BAD_REQUEST = 2 };

typedef struct {
    uint32_t magic;                       /* set by the program: VL_MAGIC          */
    uint32_t status;                      /* VL_IDLE / VL_DONE / VL_BAD_REQUEST    */
    /* request (written by the PC at the main() breakpoint) */
    uint32_t n_routines;                  /* 1..VL_MAXROUT                         */
    uint32_t routine[VL_MAXROUT];         /* index into routines[] below           */
    uint32_t repeat;                      /* timed calls per routine, 1..VL_MAXREP */
    uint32_t a[4], b[4];                  /* operands, little-endian 32-bit words  */
    /* results */
    uint32_t cal[VL_NCAL];                /* raw cycles around mul_nop             */
    uint32_t cyc[VL_MAXROUT][VL_MAXREP];  /* raw cycles around each timed call     */
    uint32_t p[VL_MAXROUT][8];            /* result of the last call               */
} vl_mbox_t;

volatile vl_mbox_t verilab_mbox;

/* index order is the PC's routine table (verilab/live/nios.py ROUTINES) */
static const vl_fn routines[] = {
#ifdef VL_BENCH_DIV
    sd_u8, sd_s8, sd_u16, sd_s16, sd_u32, sd_s32, sd_u64, sd_s64, sd_u128, sd_s128,
#else
    sa_u8, sa_s8, sa_u16, sa_s16, sa_u32, sa_s32, sa_u64, sa_s64, sa_u128, sa_s128,
#endif
    c_u8,  c_s8,  c_u16,  c_s16,  c_u32,  c_s32,  c_u64,  c_s64,  c_u128,  c_s128,
};
#define N_ROUTINES (sizeof routines / sizeof routines[0])

static inline uint32_t read_cycles(void)
{
    return *(volatile uint32_t *)CYCLES_BASE;
}

/* the design project's timed_call (main.c), unchanged */
static uint32_t timed_call(vl_fn fn, const uint32_t *a, const uint32_t *b, uint32_t *p)
{
    alt_irq_context ctx = alt_irq_disable_all();
    uint32_t t0 = read_cycles();
    fn(a, b, p);
    uint32_t t1 = read_cycles();
    alt_irq_enable_all(ctx);
    return t1 - t0;                      /* modulo 2^32: wrap-safe */
}

/* GDB breakpoint: the results in verilab_mbox are complete */
__attribute__((noinline)) void verilab_done(void)
{
    __asm__ volatile ("" ::: "memory");
}

int main(void)
{
    volatile vl_mbox_t *m = &verilab_mbox;
    uint32_t a[4], b[4], p[8];

    m->magic = VL_MAGIC;
    m->status = VL_IDLE;

    uint32_t nr = m->n_routines, rep = m->repeat;
    int ok = nr >= 1 && nr <= VL_MAXROUT && rep >= 1 && rep <= VL_MAXREP;
    for (uint32_t r = 0; ok && r < nr; r++)
        ok = m->routine[r] < N_ROUTINES;

    if (ok) {
        for (int i = 0; i < 4; i++) { a[i] = m->a[i]; b[i] = m->b[i]; }

        for (int i = 0; i < VL_NCAL; i++)
            m->cal[i] = timed_call(VL_NOP, a, b, p);

        for (uint32_t r = 0; r < nr; r++) {
            vl_fn fn = routines[m->routine[r]];
            for (uint32_t k = 0; k < rep; k++) {
                for (int i = 0; i < 8; i++) p[i] = 0xDEADBEEFu;   /* catch missing writes */
                m->cyc[r][k] = timed_call(fn, a, b, p);
            }
            for (int i = 0; i < 8; i++) m->p[r][i] = p[i];
        }
        m->status = VL_DONE;
    } else {
        m->status = VL_BAD_REQUEST;
    }

    verilab_done();
    for (;;) { }
    return 0;
}
