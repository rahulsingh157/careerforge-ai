import { cpus, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import type { HashOptions } from 'argon2'

type Profile = Readonly<{
  id: string
  memoryCost: number
  timeCost: number
  parallelism: number
}>

type SequentialMeasurements = Readonly<{
  latenciesMs: readonly number[]
  elapsedMs: number
}>

type ConcurrentBatch = Readonly<{
  latencyMs: number
  operationLatenciesMs: readonly number[]
}>

const profiles: readonly Profile[] = [
  { id: 'A', memoryCost: 19_456, timeCost: 2, parallelism: 1 },
  { id: 'B', memoryCost: 32_768, timeCost: 3, parallelism: 1 },
  { id: 'C', memoryCost: 65_536, timeCost: 3, parallelism: 1 },
  { id: 'D', memoryCost: 65_536, timeCost: 3, parallelism: 4 },
]

const concurrencyLevels = [2, 4] as const
const warmupsPerOperation = 2
const sequentialSamples = 20
const warmupBatchesPerConcurrency = 2
const measuredBatchesPerConcurrency = 5
const hashLength = 32
const argon2Version = 19
const benchmarkPassword = 'CareerForge synthetic Argon2 benchmark password'
const incorrectBenchmarkPassword =
  'CareerForge incorrect synthetic Argon2 benchmark password'

function ensure(condition: boolean): void {
  if (!condition) {
    throw new Error('Argon2 benchmark assertion failed')
  }
}

function createHashOptions(
  profile: Profile,
  argon2id: NonNullable<HashOptions['type']>,
): HashOptions {
  return {
    memoryCost: profile.memoryCost,
    timeCost: profile.timeCost,
    parallelism: profile.parallelism,
    type: argon2id,
    hashLength,
    version: argon2Version,
  }
}

async function measureSequential(
  operation: () => Promise<void>,
): Promise<SequentialMeasurements> {
  for (let index = 0; index < warmupsPerOperation; index++) {
    await operation()
  }

  const latenciesMs: number[] = []
  const startedAt = performance.now()

  for (let index = 0; index < sequentialSamples; index++) {
    const sampleStartedAt = performance.now()
    await operation()
    latenciesMs.push(performance.now() - sampleStartedAt)
  }

  return {
    latenciesMs,
    elapsedMs: performance.now() - startedAt,
  }
}

async function measureConcurrentBatch(
  argon2: typeof import('argon2'),
  encodedHash: string,
  concurrency: number,
): Promise<ConcurrentBatch> {
  const batchStartedAt = performance.now()
  const operationLatenciesMs = await Promise.all(
    Array.from({ length: concurrency }, async () => {
      const operationStartedAt = performance.now()
      const matches = await argon2.verify(encodedHash, benchmarkPassword)
      const latencyMs = performance.now() - operationStartedAt
      ensure(matches)
      return latencyMs
    }),
  )

  return {
    latencyMs: performance.now() - batchStartedAt,
    operationLatenciesMs,
  }
}

function summarize(latenciesMs: readonly number[]) {
  if (latenciesMs.length === 0) {
    throw new Error('Argon2 benchmark produced no measurements')
  }

  const sorted = [...latenciesMs].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const lowerMiddle = sorted[middle - 1]
  const upperMiddle = sorted[middle]
  const p95Index = Math.ceil(0.95 * sorted.length) - 1
  const p95 = sorted[p95Index]
  const minimum = sorted[0]
  const maximum = sorted[sorted.length - 1]

  if (
    lowerMiddle === undefined ||
    upperMiddle === undefined ||
    p95 === undefined ||
    minimum === undefined ||
    maximum === undefined
  ) {
    throw new Error('Argon2 benchmark could not summarize measurements')
  }

  return {
    medianMs: sorted.length % 2 === 0
      ? (lowerMiddle + upperMiddle) / 2
      : upperMiddle,
    p95Ms: p95,
    minimumMs: minimum,
    maximumMs: maximum,
    sampleCount: sorted.length,
  }
}

function printSummary(
  label: string,
  latenciesMs: readonly number[],
  elapsedMs: number,
  throughputCount: number,
  throughputUnit: 'operations/s' | 'batches/s',
): void {
  if (elapsedMs <= 0) {
    throw new Error('Argon2 benchmark elapsed time was not positive')
  }

  const result = summarize(latenciesMs)
  const throughput = throughputCount / (elapsedMs / 1_000)
  console.log(
    `  ${label}: samples=${result.sampleCount}, ` +
      `median=${result.medianMs.toFixed(2)} ms, ` +
      `P95(nearest-rank)=${result.p95Ms.toFixed(2)} ms, ` +
      `min=${result.minimumMs.toFixed(2)} ms, ` +
      `max=${result.maximumMs.toFixed(2)} ms, ` +
      `throughput=${throughput.toFixed(2)} ${throughputUnit}`,
  )
}

function mebibytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

async function benchmarkProfile(
  argon2: typeof import('argon2'),
  profile: Profile,
): Promise<void> {
  const initialRss = process.memoryUsage().rss
  let peakObservedRss = initialRss
  const observeRss = (): void => {
    peakObservedRss = Math.max(peakObservedRss, process.memoryUsage().rss)
  }
  const options = createHashOptions(profile, argon2.argon2id)

  console.log(
    `\nProfile ${profile.id}: memoryCost=${profile.memoryCost} KiB, ` +
      `timeCost=${profile.timeCost}, parallelism=${profile.parallelism}`,
  )

  console.log(
    `  Hashing: ${warmupsPerOperation} warmups, ` +
      `${sequentialSamples} sequential samples`,
  )
  const hashing = await measureSequential(async () => {
    const encodedHash = await argon2.hash(benchmarkPassword, options)
    ensure(encodedHash.length > 0)
  })
  printSummary(
    'hash latency',
    hashing.latenciesMs,
    hashing.elapsedMs,
    hashing.latenciesMs.length,
    'operations/s',
  )
  observeRss()

  const encodedHash = await argon2.hash(benchmarkPassword, options)
  ensure(encodedHash.length > 0)
  observeRss()

  console.log(
    `  Correct verification: ${warmupsPerOperation} warmups, ` +
      `${sequentialSamples} sequential samples`,
  )
  const correctVerification = await measureSequential(async () => {
    const matches = await argon2.verify(encodedHash, benchmarkPassword)
    ensure(matches)
  })
  printSummary(
    'correct verification latency',
    correctVerification.latenciesMs,
    correctVerification.elapsedMs,
    correctVerification.latenciesMs.length,
    'operations/s',
  )
  observeRss()

  console.log(
    `  Incorrect verification: ${warmupsPerOperation} warmups, ` +
      `${sequentialSamples} sequential samples`,
  )
  const incorrectVerification = await measureSequential(async () => {
    const matches = await argon2.verify(
      encodedHash,
      incorrectBenchmarkPassword,
    )
    ensure(!matches)
  })
  printSummary(
    'incorrect verification latency',
    incorrectVerification.latenciesMs,
    incorrectVerification.elapsedMs,
    incorrectVerification.latenciesMs.length,
    'operations/s',
  )
  observeRss()

  for (const concurrency of concurrencyLevels) {
    console.log(
      `  Concurrent correct verification at ${concurrency}: ` +
        `${warmupBatchesPerConcurrency} warmup batches, ` +
        `${measuredBatchesPerConcurrency} measured batches`,
    )

    for (
      let index = 0;
      index < warmupBatchesPerConcurrency;
      index++
    ) {
      await measureConcurrentBatch(argon2, encodedHash, concurrency)
      observeRss()
    }

    const batchLatenciesMs: number[] = []
    const operationLatenciesMs: number[] = []
    const groupStartedAt = performance.now()

    for (let index = 0; index < measuredBatchesPerConcurrency; index++) {
      const batch = await measureConcurrentBatch(
        argon2,
        encodedHash,
        concurrency,
      )
      batchLatenciesMs.push(batch.latencyMs)
      operationLatenciesMs.push(...batch.operationLatenciesMs)
      observeRss()
    }

    const groupElapsedMs = performance.now() - groupStartedAt
    printSummary(
      `individual concurrent verification latency (concurrency ${concurrency})`,
      operationLatenciesMs,
      groupElapsedMs,
      operationLatenciesMs.length,
      'operations/s',
    )
    printSummary(
      `concurrent batch latency (concurrency ${concurrency})`,
      batchLatenciesMs,
      groupElapsedMs,
      batchLatenciesMs.length,
      'batches/s',
    )
  }

  observeRss()
  const endRss = process.memoryUsage().rss
  peakObservedRss = Math.max(peakObservedRss, endRss)
  console.log(
    `  Process RSS observations: start=${mebibytes(initialRss)}, ` +
      `peak observed=${mebibytes(peakObservedRss)}, ` +
      `end=${mebibytes(endRss)}`,
  )
  console.log(
    '  RSS values are process-wide snapshots after groups and batches, ' +
      'not per-operation or guaranteed peak-memory measurements.',
  )
}

async function main(): Promise<void> {
  const argon2 = await import('argon2')
  const cpuInfo = cpus()
  const operationsPerProfile =
    1 +
    3 * (warmupsPerOperation + sequentialSamples) +
    concurrencyLevels.reduce(
      (total, concurrency) =>
        total +
        (warmupBatchesPerConcurrency + measuredBatchesPerConcurrency) *
          concurrency,
      0,
    )

  console.log(
    `System: Node ${process.version}; ${process.platform}/${process.arch}; ` +
      `CPU=${cpuInfo[0]?.model ?? 'Unavailable'}; ` +
      `logical CPUs=${cpuInfo.length}; ` +
      `total RAM=${mebibytes(totalmem())}`,
  )
  console.log(
    `Plan: ${profiles.length} sequential profiles; ` +
      `${operationsPerProfile * profiles.length} estimated Argon2 operations ` +
      `including warmups and one verification fixture hash per profile; ` +
      'maximum simultaneous operations=4.',
  )
  console.log(
    `Fixed hash options: Argon2id, hashLength=${hashLength}, ` +
      `version=${argon2Version}, automatic random salt.`,
  )
  console.log('No automatic parameter selection is performed.')

  for (const profile of profiles) {
    await benchmarkProfile(argon2, profile)
  }
}

void main().catch(() => {
  console.error(
    'Argon2 benchmark failed; raw error details were suppressed.',
  )
  process.exitCode = 1
})
