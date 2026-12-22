/* ============================================================================
 * verilab_mat.c - VeriLab's live Nios V/m matrix-multiplication program
 * ----------------------------------------------------------------------------
 * Linked with the design project's unchanged routines
 * (nios-v_software_baseline/sw/src_mat/mat_sw.c) on its Nios V/m system: the
 * measured code is the code of the stored software baseline.
 *
 * Same RAM-mailbox protocol as verilab_main.c (no JTAG UART): GDB stops at
 * main(), writes the request into 'verilab_mbox', the program times the
 * requested routines with the design project's method (interrupts off, the
 * 50 MHz 'cycles' counter read around the call, as main.c of src_mat) and
 * calls verilab_done(), where GDB reads the results back.
 * Calibration: mm_nop (optimised routines) and mmn_nop (straightforward ones),
 * as the design project's benchmark; net = raw - median, computed on the PC.
 * Elements are W-bit patterns (row-major), converted to the routine's element
 * type before the call; results are returned as 64-bit values (32-bit results
 * of the 8-bit optimised routines sign-extended when signed, as main.c does).
 * ==========================================================================*/
#include <stdint.h>
#include "system.h"
#include "sys/alt_irq.h"
#include "mat_sw.h"

#define VL_MAGIC    0x56E1AB03u   /* "VeriLab", matrix mailbox */
#define VL_NCAL     16
#define VL_MAXREP   16
#define VL_MAXROUT  2
#define VL_MAXE     49            /* 7 x 7 */

enum { VL_IDLE = 0, VL_DONE = 1, VL_BAD_REQUEST = 2 };

typedef struct {
    uint32_t magic;                          /* set by the program: VL_MAGIC          */
    uint32_t status;                         /* VL_IDLE / VL_DONE / VL_BAD_REQUEST    */
    /* request (written by the PC at the main() breakpoint) */
    uint32_t n_routines;                     /* 1..VL_MAXROUT                         */
    uint32_t routine[VL_MAXROUT];            /* index into routines[] below           */
    uint32_t repeat;                         /* timed calls per routine, 1..VL_MAXREP */
    uint32_t n, w, sgn;                      /* matrix size, element width, signed    */
    uint32_t a[VL_MAXE], b[VL_MAXE];         /* W-bit element patterns, row-major     */
    /* results */
    uint32_t cal[VL_NCAL];                   /* raw cycles around mm_nop              */
    uint32_t caln[VL_NCAL];                  /* raw cycles around mmn_nop             */
    uint32_t cyc[VL_MAXROUT][VL_MAXREP];     /* raw cycles around each timed call     */
    uint32_t c[VL_MAXROUT][2 * VL_MAXE];     /* C of the last call, 64-bit (lo, hi)   */
} vl_mbox_t;

volatile vl_mbox_t verilab_mbox;

/* index order is the PC's routine table (verilab/live/nios.py MAT_ROUTINES):
 * 0..11 optimised mm_<s><W>_<N>, 12..15 straightforward mmn_<s><W> (N at run time) */
typedef struct { mm_fn fn; int n, w, sgn; } opt_t;
static const opt_t opt[] = {
    { mm_u8_3, 3, 8, 0 },  { mm_s8_3, 3, 8, 1 },  { mm_u16_3, 3, 16, 0 }, { mm_s16_3, 3, 16, 1 },
    { mm_u8_5, 5, 8, 0 },  { mm_s8_5, 5, 8, 1 },  { mm_u16_5, 5, 16, 0 }, { mm_s16_5, 5, 16, 1 },
    { mm_u8_7, 7, 8, 0 },  { mm_s8_7, 7, 8, 1 },  { mm_u16_7, 7, 16, 0 }, { mm_s16_7, 7, 16, 1 },
};
typedef struct { mmn_fn fn; int w, sgn; } naive_t;
static const naive_t naive[] = { { mmn_u8, 8, 0 }, { mmn_s8, 8, 1 }, { mmn_u16, 16, 0 }, { mmn_s16, 16, 1 } };
#define N_OPT   (sizeof opt / sizeof opt[0])
#define N_ROUT  (N_OPT + sizeof naive / sizeof naive[0])

static inline uint32_t read_cycles(void)
{
    return *(volatile uint32_t *)CYCLES_BASE;
}

/* the design project's timed calls (src_mat/main.c), unchanged */
static uint32_t timed_opt(mm_fn fn, const void *a, const void *b, void *c)
{
    alt_irq_context ctx = alt_irq_disable_all();
    uint32_t t0 = read_cycles();
    fn(a, b, c);
    uint32_t t1 = read_cycles();
    alt_irq_enable_all(ctx);
    return t1 - t0;
}

static uint32_t timed_naive(mmn_fn fn, int n, const void *a, const void *b, int64_t *c)
{
    alt_irq_context ctx = alt_irq_disable_all();
    uint32_t t0 = read_cycles();
    fn(n, a, b, c);
    uint32_t t1 = read_cycles();
    alt_irq_enable_all(ctx);
    return t1 - t0;
}

/* GDB breakpoint: the results in verilab_mbox are complete */
__attribute__((noinline)) void verilab_done(void)
{
    __asm__ volatile ("" ::: "memory");
}

static uint8_t  a8[VL_MAXE], b8[VL_MAXE];
static uint16_t a16[VL_MAXE], b16[VL_MAXE];
static int64_t  c64[VL_MAXE];
static uint32_t c32[VL_MAXE];

int main(void)
{
    volatile vl_mbox_t *m = &verilab_mbox;
    m->magic = VL_MAGIC;
    m->status = VL_IDLE;

    const uint32_t nr = m->n_routines, rep = m->repeat, n = m->n, w = m->w, sgn = m->sgn;
    int ok = nr >= 1 && nr <= VL_MAXROUT && rep >= 1 && rep <= VL_MAXREP
             && (n == 3 || n == 5 || n == 7) && (w == 8 || w == 16) && sgn <= 1;
    for (uint32_t r = 0; ok && r < nr; r++) {
        const uint32_t i = m->routine[r];
        if (i >= N_ROUT) ok = 0;
        else if (i < N_OPT) ok = opt[i].n == (int)n && opt[i].w == (int)w && opt[i].sgn == (int)sgn;
        else ok = naive[i - N_OPT].w == (int)w && naive[i - N_OPT].sgn == (int)sgn;
    }

    if (ok) {
        const int nn = (int)(n * n);
        for (int x = 0; x < nn; x++) {
            a8[x] = (uint8_t)m->a[x];   b8[x] = (uint8_t)m->b[x];
            a16[x] = (uint16_t)m->a[x]; b16[x] = (uint16_t)m->b[x];
        }
        const void *pa = (w == 8) ? (const void *)a8 : (const void *)a16;
        const void *pb = (w == 8) ? (const void *)b8 : (const void *)b16;

        for (int i = 0; i < VL_NCAL; i++) {
            m->cal[i]  = timed_opt(mm_nop, a8, b8, c32);
            m->caln[i] = timed_naive(mmn_nop, 3, a8, b8, c64);
        }

        for (uint32_t r = 0; r < nr; r++) {
            const uint32_t i = m->routine[r];
            for (uint32_t k = 0; k < rep; k++) {
                for (int x = 0; x < nn; x++) {           /* catch missing writes */
                    c64[x] = (int64_t)0x5A5A5A5A5A5A5A5Aull;
                    c32[x] = 0x5A5A5A5Au;
                }
                m->cyc[r][k] = (i < N_OPT)
                    ? timed_opt(opt[i].fn, pa, pb, (w == 8) ? (void *)c32 : (void *)c64)
                    : timed_naive(naive[i - N_OPT].fn, (int)n, pa, pb, c64);
            }
            for (int x = 0; x < nn; x++) {
                uint64_t v;
                if (i < N_OPT && w == 8)                   /* 32-bit results: sign-extend if signed */
                    v = sgn ? (uint64_t)(int64_t)(int32_t)c32[x] : (uint64_t)c32[x];
                else
                    v = (uint64_t)c64[x];
                m->c[r][2 * x]     = (uint32_t)v;
                m->c[r][2 * x + 1] = (uint32_t)(v >> 32);
            }
        }
        m->status = VL_DONE;
    } else {
        m->status = VL_BAD_REQUEST;
    }

    verilab_done();
    for (;;) { }
    return 0;
}
