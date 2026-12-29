# Local Argon2id benchmark record

## Status and scope

This report records a controlled local benchmark run dated 29 December 2026.
The benchmark compares four fixed Argon2id profiles using the script at
[benchmarkArgon2.ts](../server/scripts/benchmarkArgon2.ts). Profile D is the
provisional development configuration only. These measurements do not select
or approve production parameters.

The benchmark ran on Windows x64 with an Intel i7-13620H, 16 logical CPUs,
16,044.9 MiB total system RAM, Node 22.23.2, and argon2 0.45.3. Power mode and
background workload were not recorded.

## Recorded results

Times are milliseconds. Sequential results are medians and nearest-rank P95
from 20 measured samples per operation and profile.

| Profile | Parameters (`m` KiB, `t`, `p`) | Hash median / P95 | Correct verify median / P95 | Incorrect verify median / P95 |
|---|---|---:|---:|---:|
| A | 19,456 / 2 / 1 | 17.87 / 18.82 | 17.47 / 18.01 | 16.99 / 18.61 |
| B | 32,768 / 3 / 1 | 43.56 / 45.54 | 43.63 / 45.39 | 43.06 / 44.58 |
| C | 65,536 / 3 / 1 | 91.67 / 94.28 | 93.50 / 96.25 | 92.40 / 95.54 |
| D | 65,536 / 3 / 4 | 37.13 / 38.60 | 37.06 / 38.70 | 43.08 / 64.28 |

Concurrent verification reports per-operation latency separately from batch
completion latency. The tables show the supplied medians, nearest-rank P95s,
and aggregate verification operation throughput. Throughput is not API
throughput.

### Concurrency 2

| Profile | Individual median (ms) | Individual P95 (ms) | Batch median (ms) | Batch P95 (ms) | Throughput (operations/s) |
|---|---:|---:|---:|---:|---:|
| A | 19.05 | 21.32 | 19.11 | 21.41 | 101.82 |
| B | 47.12 | 48.85 | 48.14 | 48.93 | 41.69 |
| C | 100.86 | 103.74 | 101.22 | 103.81 | 19.67 |
| D | 72.35 | 75.84 | 72.84 | 75.99 | 27.14 |

### Concurrency 4

| Profile | Individual median (ms) | Individual P95 (ms) | Batch median (ms) | Batch P95 (ms) | Throughput (operations/s) |
|---|---:|---:|---:|---:|---:|
| A | 25.55 | 26.06 | 26.14 | 26.20 | 152.97 |
| B | 60.13 | 62.18 | 62.10 | 63.37 | 64.30 |
| C | 126.36 | 129.35 | 129.12 | 130.58 | 31.11 |
| D | 103.75 | 112.75 | 108.17 | 114.72 | 36.80 |

At concurrency 2, the individual-latency sample count is 10 (five batches x
two operations); at concurrency 4 it is 20. Both levels have five batch
latency samples. With nearest-rank P95, five batch samples give a rank of 5,
so the batch P95 is the maximum of those five observed batch latencies.

## Methodology and operation counts

The four profiles ran sequentially. Hashing, correct verification, and
incorrect verification each used two warmups followed by 20 sequential
measurements per profile. Concurrent verification used two warmup batches and
five measured batches at each concurrency level, 2 and 4. Each concurrent
operation verified the same profile-specific synthetic hash; each batch ran
no more than the selected concurrency. No more than four Argon2 operations
ran simultaneously.

The script uses `performance.now()`. It reports median, nearest-rank P95,
minimum, maximum, sample count, and throughput for sequential groups and
concurrent individual operations. It reports concurrent batch latency
separately. The reported concurrent throughput is based on verification
operations completed over the measured batches.

The 436 Argon2 operations break down as:

- 240 measured sequential operations: 4 profiles x 3 operation types x 20;
- 120 measured concurrent verification operations:
  4 profiles x 5 batches x (2 + 4 operations);
- 24 sequential warmups: 4 profiles x 3 operation types x 2;
- 48 concurrent warmup operations: 4 profiles x 2 warmup batches x
  (2 + 4 operations);
- 4 fixture hashes: one per profile for verification.

The incorrect verification still performs a hash verification; its `false`
result is asserted and not treated as an early-exit timing sample.

## Provisional development configuration and memory estimate

Profile D is the provisional development configuration:

- Argon2id, `memoryCost=65536` KiB, `timeCost=3`, `parallelism=4`;
- `hashLength=32`, version 19;
- automatic 16-byte random salt.

The nominal Argon2 memory estimate at Profile D's memory cost is:

| Simultaneous operations | Nominal Argon2 memory (`65536 KiB` each) |
|---:|---:|
| 1 | 65,536 KiB (64 MiB) |
| 2 | 131,072 KiB (128 MiB) |
| 4 | 262,144 KiB (256 MiB) |
| 8 | 524,288 KiB (512 MiB) |

These are arithmetic estimates, not measured allocations, RSS, or peak-memory
results. The script's process-wide RSS snapshots occur after groups and
batches; they can miss transient peaks and include the Node process and other
overhead.

The recorded process RSS snapshots were:

| Profile | Start (MiB) | Peak observed (MiB) | End (MiB) |
|---|---:|---:|---:|
| A | 62.1 | 62.7 | 62.7 |
| B | 62.7 | 62.9 | 62.9 |
| C | 62.9 | 62.9 | 57.1 |
| D | 57.1 | 57.7 | 57.7 |

“Peak observed” is the largest process RSS snapshot reported by the script,
not a continuous measurement of peak native Argon2 memory consumption. RSS is
process-wide and includes runtime and application overhead; it cannot be
attributed to individual operations.

Argon2 `parallelism` describes lanes within one invocation; request
concurrency is the number of simultaneous invocations. Parallelism does not
multiply the configured `memoryCost`, but it can increase CPU scheduling
pressure. The estimates above multiply the per-operation memory cost by
simultaneous operations and exclude native/runtime overhead. The eight-
operation row is an extrapolation; this benchmark never exceeded four
simultaneous operations.

## Interpretation and limitations

Profile D had lower sequential hashing and correct-verification medians than
Profile C at the same memory and time costs, while using four lanes instead of
one. This is an observation from this run, not evidence that `p=4` will reduce
latency on other hardware or workloads. Its incorrect-verification P95
(64.28 ms) was notably more variable than its median (43.08 ms). With 20
samples, nearest-rank P95 has low resolution and is sensitive to system
scheduling and background load; this observation does not establish a
systematic timing difference between correct and incorrect passwords.

The sample sizes are small: 20 observations for each sequential operation and
five measured batches per concurrency level. Hardware, OS scheduling,
thermal/power state, and workload affect latency and throughput. Power mode
and background workload were not recorded for this run. Throughput is from
the benchmark's direct Argon2 verification calls, not HTTP/API requests or a
production workload.

Profile A's parameters match the minimum Argon2id configuration stated in the
OWASP Password Storage Cheat Sheet. Profile D's memory, time, and parallelism
match RFC 9106 Section 4's second recommended Argon2id profile. These are
reference points only; neither comparison validates production suitability or
claims complete compliance.

Before production approval, benchmark on the actual deployment runtime and
resource limits. Establish a memory and CPU budget for concurrent operations,
bounded work admission, and effective authentication abuse controls. Local
results do not establish safe production concurrency, API capacity, or final
cost parameters.

## Reproduction

From the `server` directory, run:

```powershell
npm run benchmark:argon2
```

The script uses synthetic password inputs and prints measurements to the
console. It does not choose parameters automatically or write result files.
Capture the environment, power mode, background workload, full output, and
RSS observations when recording a future run.

## References

- [RFC 9106, Section 4: Parameter Choice](https://www.rfc-editor.org/rfc/rfc9106.html#section-4)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
