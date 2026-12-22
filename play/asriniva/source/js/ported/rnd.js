/* NetHack 5.0	rnd.c	$NHDT-Date: 1596498205 2020/08/03 23:43:25 $  $NHDT-Branch: NetHack-3.7 $:$NHDT-Revision: 1.30 $ */

/*      Copyright (c) 2004 by Robert Patrick Rankin               */

/* NetHack may be freely redistributed.  See license for details. */

/* Suppress rng logging macros inside this file -- we define the real
   functions here, and add logging directly in each function body.
   Internal calls (e.g. rnz calling rn2) inherit the outer caller's
   context because the macros don't fire inside rnd.c. */

import { C } from '../c-runtime/context.js';
import { isaac64_init, isaac64_next_uint64 } from '../isaac64.js';

/* JavaScript translation of the effective recorder-patched rnd.c. All twenty
 * active function boundaries remain unchanged. Per-game C.rndState owns the
 * original static logger fields and rnglist; its fn values are C function
 * pointer identities, while ISAAC contexts are ordinary JavaScript state.
 * Local calls below bypass C caller macros, retaining inherited annotations.
 * uint64_t seed/modulo values and long arithmetic use BigInt, with explicit
 * int32 return conversions and C integer division. Local logging arrays use
 * Uint8Array; native formatting bindings scope their temporary C storage per
 * call, so logging loops do not accumulate C stack allocations. The inactive
 * non-ISAAC alternatives remain unported C, explicitly commented out below.
 */

// #define RNGLOG_IN_RND_C
// #include "hack.h"

/*
 * PRNG call logging infrastructure.
 * When NETHACK_RNGLOG is set, every rn2/rnd/rnl/d/rne/rnz call is logged
 * with: call#, function(args) = result @ caller_func(file:line)
 *
 * The caller_func, file:line come from rng_log_set_caller(), invoked
 * by the macros in hack.h before calling the real function.
 *
 * Caller context propagation: the context is NOT cleared after logging.
 * This means internal rn2 calls from wrapper functions (rnz, rne, rnl)
 * inherit the ORIGINAL caller's file:line annotation.  For example,
 * if start_corpse_timeout at mkobj.c:1409 calls rnz(25), the internal
 * rn2(1000), rn2(4), rn2(2) calls all log with "@ mkobj.c:1409".
 * The wrapper result (rnz, rne, rnl) also logs with the same annotation.
 *
 * Context is overwritten by the next macro expansion (each external call
 * sets fresh context), so there is no stale-context problem.
 */

// static FILE *rng_logfile = NULL;
// static boolean rng_log_disp = FALSE;
// static int rng_call_count = 0;
// static const char *rng_caller_file = NULL;
// static int rng_caller_line = 0;
// static const char *rng_caller_func = NULL;

export function rng_log_init()
{
    const state = C.rndState;
    const logpath = C.getenv("NETHACK_RNGLOG");
    const disp = C.getenv("NETHACK_RNGLOG_DISP");

    if (logpath && C.HEAP8[logpath]) {
        state.rng_logfile = C.fopen(logpath, "w");
        if (state.rng_logfile)
            C.setvbuf(state.rng_logfile, 0, C._IOLBF, 0); /* line-buffered */
    }
    state.rng_log_disp = (disp && C.HEAP8[disp] && C.HEAP8[disp] != 48) ? 1 : 0;
}

export function rng_log_enabled()
{
    const state = C.rndState;
    return state.rng_logfile ? 1 : 0;
}

export function rng_log_set_caller(file, line, func)
{
    const state = C.rndState;
    state.rng_caller_file = file;
    state.rng_caller_line = line;
    state.rng_caller_func = func;
}

export function rng_log_get_call_count()
{
    const state = C.rndState;
    return state.rng_call_count;
}

function rng_log_write(func, args, result)
{
    const state = C.rndState;
    if (!state.rng_logfile)
        return;
    state.rng_call_count = (state.rng_call_count + 1) | 0;
    if (state.observeDraw) return state.observeDraw(func, args, result);
    if (state.rng_caller_file) {
        if (state.rng_caller_func) {
            C.fprintf(state.rng_logfile, "%d %s(%s) = %d @ %s(%s:%d)\n",
                    state.rng_call_count, func, args, result,
                    state.rng_caller_func, state.rng_caller_file, state.rng_caller_line);
        } else {
            C.fprintf(state.rng_logfile, "%d %s(%s) = %d @ %s:%d\n",
                    state.rng_call_count, func, args, result,
                    state.rng_caller_file, state.rng_caller_line);
        }
        /* Do NOT clear rng_caller_file here -- let internal calls from
           wrapper functions (rnz, rne, rnl) inherit the same context. */
    } else {
        C.fprintf(state.rng_logfile, "%d %s(%s) = %d\n",
                state.rng_call_count, func, args, result);
    }
}

// #ifdef USE_ISAAC64
// #include "isaac64.h"

// staticfn int whichrng(int (*fn)(int));
// staticfn int RND(int);
// staticfn void set_random(unsigned long, int (*)(int));

// #if 0
// static isaac64_ctx rng_state;
// #endif

// struct rnglist_t {
//     int (*fn)(int);
//     boolean init;
//     isaac64_ctx rng_state;
// };

// enum { CORE = 0, DISP = 1 };

// static struct rnglist_t rnglist[] = {
//     { rn2, FALSE, { 0 } },
/* CORE */

//     { rn2_on_display_rng, FALSE, { 0 } },
/* DISP */

// };

function whichrng(fn)
{
    const state = C.rndState;
    let i;

    for (i = 0; i < state.rnglist.length; ++i)
        if (state.rnglist[i].fn == fn)
            return i;
    return -1;
}

export function init_isaac64(seed, fn)
{
    const state = C.rndState;
    const new_rng_state = new Uint8Array(C.ULONG_SIZE);
    let i;
    let rngindx = whichrng(fn);

    if (rngindx < 0)
        C.panicBadRng();

    for (i = 0; i < C.ULONG_SIZE; i++) {
        new_rng_state[i] = Number(seed & 0xFFn);
        seed >>= 8n;
    }
    // The frozen JS initializer returns its context rather than filling a C pointer.
    state.rnglist[rngindx].rng_state = isaac64_init(new_rng_state);
}

function RND(x)
{
    const state = C.rndState;
    return Number(BigInt.asIntN(32, isaac64_next_uint64(state.rnglist[C.CORE].rng_state) % BigInt.asUintN(64, BigInt(x))));
}

/* 0 <= rn2(x) < x, but on a different sequence from the "main" rn2;
   used in cases where the answer doesn't affect gameplay and we don't
   want to give users easy control over the main RNG sequence. */

export function rn2_on_display_rng(x)
{
    const state = C.rndState;
    let result = Number(BigInt.asIntN(32, isaac64_next_uint64(state.rnglist[C.DISP].rng_state) % BigInt.asUintN(64, BigInt(x))));

    if (state.rng_logfile && state.rng_log_disp) {
        state.rng_call_count = (state.rng_call_count + 1) | 0;
        C.fprintf(state.rng_logfile, "%d ~drn2(%d) = %d", state.rng_call_count, x, result);
        if (state.rng_caller_file) {
            if (state.rng_caller_func) {
                C.fprintf(state.rng_logfile, " @ %s(%s:%d)",
                        state.rng_caller_func, state.rng_caller_file, state.rng_caller_line);
            } else {
                C.fprintf(state.rng_logfile, " @ %s:%d",
                        state.rng_caller_file, state.rng_caller_line);
            }
        }
        C.fputc(10, state.rng_logfile);
    }
    return result;
}

// #else
/* USE_ISAAC64 */

/* "Rand()"s definition is determined by [OS]conf.h */

// #if defined(UNIX) || defined(RANDOM)
// #define RND(x) ((int) (Rand() % (long) (x)))
// #else
/* Good luck: the bottom order bits are cyclic. */

// #define RND(x) ((int) ((Rand() >> 3) % (x)))
// #endif
// int
// rn2_on_display_rng(int x)
// {
//     static unsigned seed = 1;
//     seed *= 2739110765;
//     return (int) ((seed >> 16) % (unsigned) x);
// }
// #endif
/* USE_ISAAC64 */

/* 0 <= rn2(x) < x */

export function rn2(x)
{
    const state = C.rndState;
    let result;
    if (C.DEVELOPMENT) {
        if (x <= 0) {
            C.impossible("rn2(%d) attempted", x);
            return 0;
        }
    }
    result = RND(x);
    if (state.rng_logfile) {
        const buf = new Uint8Array(32);
        C.snprintf(buf, buf.length, "%d", x);
        rng_log_write("rn2", buf, result);
    }
    return result;
}

/* 0 <= rnl(x) < x; sometimes subtracting Luck;
   good luck approaches 0, bad luck approaches (x-1) */

export function rnl(x)
{
    const state = C.rndState;
    let i, adjustment;
    /* Internal rn2 call inherits caller context from the rnl macro --
       no save/clear needed. */

    if (C.DEVELOPMENT) {
        if (x <= 0) {
            C.impossible("rnl(%d) attempted", x);
            return 0;
        }
    }

    adjustment = C.Luck;
    if (x <= 15) {
        /* for small ranges, use Luck/3 (rounded away from 0);
           also guard against architecture-specific differences
           of integer division involving negative values */
        adjustment = Math.trunc((Math.abs(adjustment) + 1) / 3) * C.sgn(adjustment);
        /*
         *       11..13 ->  4
         *        8..10 ->  3
         *        5.. 7 ->  2
         *        2.. 4 ->  1
         *       -1,0,1 ->  0 (no adjustment)
         *       -4..-2 -> -1
         *       -7..-5 -> -2
         *      -10..-8 -> -3
         *      -13..-11-> -4
         */
    }

    i = RND(x);
    if (adjustment && rn2(37 + Math.abs(adjustment))) {
        i = (i - adjustment) | 0;
        if (i < 0)
            i = 0;
        else if (i >= x)
            i = x - 1;
    }
    if (state.rng_logfile) {
        const buf = new Uint8Array(32);
        C.snprintf(buf, buf.length, "%d", x);
        rng_log_write("rnl", buf, i);
    }
    return i;
}

/* 1 <= rnd(x) <= x */

export function rnd(x)
{
    const state = C.rndState;
    let result;
    if (C.DEVELOPMENT) {
        if (x <= 0) {
            C.impossible("rnd(%d) attempted", x);
            return 1;
        }
    }
    result = (RND(x) + 1) | 0;
    if (state.rng_logfile) {
        const buf = new Uint8Array(32);
        C.snprintf(buf, buf.length, "%d", x);
        rng_log_write("rnd", buf, result);
    }
    return result;
}

export function rnd_on_display_rng(x)
{
    return (rn2_on_display_rng(x) + 1) | 0;
}

/* d(N,X) == NdX == dX+dX+...+dX N times; n <= d(n,x) <= (n*x) */

export function d(n, x)
{
    const state = C.rndState;
    let tmp = n;
    let orig_n = n;

    if (C.DEVELOPMENT) {
        if (x < 0 || n < 0 || (x == 0 && n != 0)) {
            C.impossible("d(%d,%d) attempted", n, x);
            return 1;
        }
    }
    while (n--)
        tmp = (tmp + RND(x)) | 0;
    if (state.rng_logfile) {
        const buf = new Uint8Array(64);
        C.snprintf(buf, buf.length, "%d,%d", orig_n, x);
        rng_log_write("d", buf, tmp);
    }
    return tmp; /* Alea iacta est. -- J.C. */
}

/* 1 <= rne(x) <= max(u.ulevel/3,5) */

export function rne(x)
{
    const state = C.rndState;
    let tmp, utmp;
    /* Internal rn2 calls inherit caller context from the rne macro --
       no save/clear needed. */

    utmp = (C.u.ulevel < 15) ? 5 : Math.trunc(C.u.ulevel / 3);
    tmp = 1;
    while (tmp < utmp && !rn2(x))
        tmp++;
    if (state.rng_logfile) {
        const buf = new Uint8Array(32);
        C.snprintf(buf, buf.length, "%d", x);
        rng_log_write("rne", buf, tmp);
    }
    return tmp;

    /* was:
     *  tmp = 1;
     *  while (!rn2(x))
     *    tmp++;
     *  return min(tmp, (u.ulevel < 15) ? 5 : u.ulevel / 3);
     * which is clearer but less efficient and stands a vanishingly
     * small chance of overflowing tmp
     */
}

/* rnz: everyone's favorite! */

export function rnz(i)
{
    const state = C.rndState;
    let x = BigInt(i);
    let tmp = 1000n;
    /* Internal rn2/rne calls inherit caller context from the rnz macro --
       no save/clear needed. */

    tmp += BigInt(rn2(1000));
    tmp *= BigInt(rne(4));
    if (rn2(2)) {
        x *= tmp;
        x /= 1000n;
    } else {
        x *= 1000n;
        x /= tmp;
    }
    if (state.rng_logfile) {
        const buf = new Uint8Array(32);
        C.snprintf(buf, buf.length, "%d", i);
        rng_log_write("rnz", buf, Number(BigInt.asIntN(32, x)));
    }
    return Number(BigInt.asIntN(32, x));
}

/* Sets the seed for the random number generator */

// #ifdef USE_ISAAC64

function set_random(seed, fn)
{
    init_isaac64(seed, fn);
}

// #else
/* USE_ISAAC64 */

/*ARGSUSED*/

// staticfn void
// set_random(unsigned long seed,
//            int (*fn)(int) UNUSED)
// {
/*
     * The types are different enough here that sweeping the different
     * routine names into one via #defines is even more confusing.
     */

// # ifdef RANDOM
/* srandom() from sys/share/random.c */

//     srandom((unsigned int) seed);
// # else
// #  if defined(__APPLE__) || defined(BSD) || defined(LINUX) \
//     || defined(ULTRIX) || defined(CYGWIN32)
/* system srandom() */

// #   if defined(BSD) && !defined(POSIX_TYPES) && defined(SUNOS4)
//     (void)
// #   endif
//         srandom((int) seed);
// #  else
// #   ifdef UNIX
/* system srand48() */

//     srand48((long) seed);
// #   else
/* poor quality system routine */

//     srand((int) seed);
// #   endif
// #  endif
// # endif
// }
// #endif
/* USE_ISAAC64 */

/* An appropriate version of this must always be provided in
   port-specific code somewhere. It returns a number suitable
   as seed for the random number generator */

// extern unsigned long sys_random_seed(void);

/*
 * Initializes the random number generator.
 * Only call once.
 */

export function init_random(fn)
{
    set_random(C.sys_random_seed(), fn);
}

/* Reshuffles the random number generator. */

export function reseed_random(fn)
{
   /* only reseed if we are certain that the seed generation is unguessable
    * by the players. */
    if (C.has_strong_rngseed)
        init_random(fn);
}

/* randomize the given list of numbers  0 <= i < count */

export function shuffle_int_array(indices, count)
{
    let i, iswap, temp;

    for (i = count - 1; i > 0; i--) {
        if ((iswap = rn2(i + 1)) == i)
            continue;
        temp = indices[i];
        indices[i] = indices[iswap];
        indices[iswap] = temp;
    }
}

/*rnd.c*/
