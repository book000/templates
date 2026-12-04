const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const workflowPath = path.join(
  __dirname,
  '../../.github/workflows/reusable-docker.yml'
)
const workflow = fs.readFileSync(workflowPath, 'utf8')
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

function scriptFor(id) {
  const step = workflow
    .split(/\n      - name: /)
    .find((section) => section.includes(`\n        id: ${id}\n`))
  assert.ok(step, `Missing step ${id}`)
  const script = step.split('\n          script: |\n')[1]
  assert.ok(script, `Missing script in ${id}`)
  return script
    .split('\n')
    .map((line) => line.startsWith('            ') ? line.slice(12) : line)
    .join('\n')
}

function createCore(outputs, logs = []) {
  return {
    setOutput: (key, value) => { outputs[key] = value },
    info: (message) => { logs.push(message) },
    summary: {
      addRaw(text) { logs.push(`summary: ${text}`); return this },
      write: async () => {},
    },
  }
}

async function execute(id, env, options = {}) {
  const {
    eventName = 'pull_request_target',
    ref = 'refs/heads/main',
    exists = false,
    existingObject = { type: 'commit', sha: 'b'.repeat(40) },
    taggedSha = 'b'.repeat(40),
    refs = [],
    createRefStatus,
    refsAfterConflict,
  } = options
  const saved = { ...process.env }
  Object.assign(process.env, env)
  const outputs = {}
  const logs = []
  const calls = []
  let currentRefs = refs
  const context = {
    eventName,
    ref,
    sha: 'b'.repeat(40),
    repo: { owner: 'owner', repo: 'repo' },
  }
  const core = createCore(outputs, logs)
  const github = {
    paginate: async (method, args) => (await method(args)).data,
    rest: {
      git: {
        listMatchingRefs: async (args) => {
          calls.push(['listMatchingRefs', args])
          return { data: currentRefs }
        },
        getRef: async (args) => {
          calls.push(['getRef', args])
          if (!exists) throw { status: 404 }
          return { data: { object: existingObject } }
        },
        getTag: async (args) => {
          calls.push(['getTag', args])
          return { data: { object: { type: 'commit', sha: taggedSha } } }
        },
        createRef: async (args) => {
          calls.push(['createRef', args])
          if (createRefStatus) {
            if (refsAfterConflict) currentRefs = refsAfterConflict
            throw { status: createRefStatus }
          }
        },
      },
    },
  }
  try {
    await new AsyncFunction('github', 'context', 'core', scriptFor(id))(
      github, context, core
    )
    return { outputs, calls, logs }
  } finally {
    process.env = saved
  }
}

const POLL_INTERVAL_MS = 15 * 1000

// jobsFor(run, poll) returns the jobs of an earlier unfinished run at the given poll (1-based).
async function executeWait({ runs, jobsFor = () => [], currentRunNumber = 10 }) {
  const outputs = {}
  const logs = []
  const calls = []
  let now = 0
  let polls = 0
  const savedSetTimeout = global.setTimeout
  const savedNow = Date.now
  global.setTimeout = (callback) => {
    now += POLL_INTERVAL_MS
    callback()
  }
  Date.now = () => now
  const context = {
    runId: 1000,
    repo: { owner: 'owner', repo: 'repo' },
  }
  const github = {
    paginate: async (method, args) => (await method(args)).data,
    rest: {
      actions: {
        getWorkflowRun: async (args) => {
          calls.push(['getWorkflowRun', args])
          return {
            data: {
              workflow_id: 7,
              head_branch: 'main',
              run_number: currentRunNumber,
            },
          }
        },
        listWorkflowRuns: async (args) => {
          polls += 1
          calls.push(['listWorkflowRuns', args])
          return { data: { workflow_runs: runs } }
        },
        listJobsForWorkflowRun: async (args) => {
          calls.push(['listJobsForWorkflowRun', args])
          const run = runs.find((candidate) => candidate.id === args.run_id)
          return { data: jobsFor(run, polls) }
        },
      },
    },
  }
  try {
    await new AsyncFunction(
      'github', 'context', 'core', scriptFor('wait-earlier-runs')
    )(github, context, createCore(outputs, logs))
    return { calls, logs, polls, waitedMs: now }
  } finally {
    global.setTimeout = savedSetTimeout
    Date.now = savedNow
  }
}

const calcJob = (status, conclusion = null) => ({
  name: 'Docker CI / Calculate next version',
  status,
  conclusion,
})

async function testSelectVersion() {
  for (const [calculated, custom, expected] of [
    ['1.2.4-bbbbbbb', '', '1.2.4'],
    ['1.3.0-bbbbbbb', '', '1.3.0'],
    ['2.4.0-bbbbbbb', '2.4.0-bbbbbbb', '2.4.0-bbbbbbb'],
    ['release-candidate', 'release-candidate', 'release-candidate'],
  ]) {
    const result = await execute('select-version', {
      CALCULATED_VERSION: calculated,
      CUSTOM_VERSION: custom,
    })
    assert.equal(result.outputs.version, expected)
  }
  await assert.rejects(
    execute('select-version', {
      CALCULATED_VERSION: '1.2.4', CUSTOM_VERSION: '',
    }),
    /unexpected suffix/
  )
  for (const [calculated, custom, expected] of [
    ['1.2.4-bbbbbbb', '', '1.2.4'],
    ['1.2.4', '', '1.2.4'],
    ['2.4.0-bbbbbbb', '2.4.0-bbbbbbb', '2.4.0-bbbbbbb'],
  ]) {
    const result = await execute(
      'select-version',
      { CALCULATED_VERSION: calculated, CUSTOM_VERSION: custom },
      { eventName: 'push', ref: 'refs/heads/main' }
    )
    assert.equal(result.outputs.version, expected)
  }
  await assert.rejects(
    execute(
      'select-version',
      { CALCULATED_VERSION: '', CUSTOM_VERSION: '' },
      { eventName: 'push' }
    ),
    /Version calculation produced no version/
  )
}

async function testTagVersion() {
  const env = {
    VERSION: '1.2.4',
    TAG: 'v1.2.4',
    CHANGELOG: 'Notes\nMore notes',
    IS_MERGED: 'true',
    CUSTOM_VERSION: '',
    RUN_ATTEMPT: '1',
  }
  const published = await execute('tag-version', env)
  assert.deepEqual(published.outputs, {
    new_version: env.VERSION, new_tag: env.TAG, changelog: env.CHANGELOG,
  })
  assert.deepEqual(
    published.calls.map(([name]) => name),
    ['listMatchingRefs', 'getRef', 'createRef']
  )
  assert.equal(published.calls[2][1].sha, 'b'.repeat(40))
  assert.equal(published.calls[2][1].ref, 'refs/tags/v1.2.4')

  // A re-run (attempt > 1) bypasses the duplicate guard and keeps the re-run rule.
  const rerunEnv = { ...env, RUN_ATTEMPT: '2' }
  const existing = await execute('tag-version', rerunEnv, { exists: true })
  assert.deepEqual(existing.calls.map(([name]) => name), ['getRef'])
  assert.deepEqual(existing.outputs, published.outputs)
  const annotated = await execute('tag-version', rerunEnv, {
    exists: true,
    existingObject: { type: 'tag', sha: 'c'.repeat(40) },
  })
  assert.deepEqual(annotated.calls.map(([name]) => name), ['getRef', 'getTag'])
  assert.equal(annotated.outputs.new_tag, env.TAG)
  const otherCommit = 'd'.repeat(40)
  for (const options of [
    { exists: true, existingObject: { type: 'commit', sha: otherCommit } },
    {
      exists: true,
      existingObject: { type: 'tag', sha: 'c'.repeat(40) },
      taggedSha: otherCommit,
    },
  ]) {
    await assert.rejects(
      execute('tag-version', rerunEnv, options),
      new Error(
        `Tag ${env.TAG} already exists on ${otherCommit}, not on this run's commit ${'b'.repeat(40)}. Another run claimed this version first; re-run this workflow to compute the next version.`
      )
    )
  }
  const dryRun = await execute('tag-version', { ...env, IS_MERGED: 'false' })
  assert.deepEqual(dryRun.calls, [])
  assert.equal(dryRun.outputs.new_tag, env.TAG)
  assert.equal(dryRun.outputs.skip, undefined)

  // Duplicate-release guard: another run already tagged this commit.
  const sameCommit = 'b'.repeat(40)
  const skipExpected = {
    skip: 'true', new_version: '', new_tag: '', changelog: '',
  }
  const lightweight = await execute('tag-version', env, {
    refs: [
      { ref: 'refs/tags/latest', object: { type: 'commit', sha: sameCommit } },
      { ref: 'refs/tags/v1.2.3', object: { type: 'commit', sha: 'e'.repeat(40) } },
      { ref: 'refs/tags/v1.3.0', object: { type: 'commit', sha: sameCommit } },
    ],
  })
  assert.deepEqual(lightweight.outputs, skipExpected)
  assert.deepEqual(lightweight.calls.map(([name]) => name), ['listMatchingRefs'])
  assert.equal(lightweight.calls[0][1].ref, 'tags/')
  assert.ok(
    lightweight.logs.some((line) => line.startsWith('summary: ') && line.includes('v1.3.0')),
    'The skip must be reported in the job summary with the existing tag'
  )
  const annotatedGuard = await execute('tag-version', env, {
    refs: [{ ref: 'refs/tags/1.3.0', object: { type: 'tag', sha: 'c'.repeat(40) } }],
  })
  assert.deepEqual(annotatedGuard.outputs, skipExpected)
  assert.deepEqual(
    annotatedGuard.calls.map(([name]) => name),
    ['listMatchingRefs', 'getTag']
  )
  const unrelatedTags = await execute('tag-version', env, {
    refs: [
      { ref: 'refs/tags/latest', object: { type: 'commit', sha: sameCommit } },
      { ref: 'refs/tags/v1.2.3', object: { type: 'commit', sha: 'e'.repeat(40) } },
    ],
  })
  assert.deepEqual(unrelatedTags.outputs, {
    new_version: env.VERSION, new_tag: env.TAG, changelog: env.CHANGELOG,
  })
  const withCustomVersion = await execute(
    'tag-version',
    { ...env, CUSTOM_VERSION: '1.2.4' },
    { refs: [{ ref: 'refs/tags/v1.3.0', object: { type: 'commit', sha: sameCommit } }] }
  )
  assert.deepEqual(
    withCustomVersion.calls.map(([name]) => name),
    ['getRef', 'createRef']
  )
  const rerunWithTag = await execute('tag-version', rerunEnv, {
    refs: [{ ref: 'refs/tags/v1.3.0', object: { type: 'commit', sha: sameCommit } }],
  })
  assert.deepEqual(
    rerunWithTag.calls.map(([name]) => name),
    ['getRef', 'createRef']
  )

  // Tag creation race: the other run wins between getRef and createRef.
  const raced = await execute('tag-version', env, {
    createRefStatus: 422,
    refsAfterConflict: [
      { ref: 'refs/tags/v1.2.4', object: { type: 'commit', sha: sameCommit } },
    ],
  })
  assert.deepEqual(raced.outputs, skipExpected)
  assert.deepEqual(
    raced.calls.map(([name]) => name),
    ['listMatchingRefs', 'getRef', 'createRef', 'listMatchingRefs']
  )
  await assert.rejects(
    execute('tag-version', env, { createRefStatus: 422 }),
    (error) => error.status === 422
  )
  await assert.rejects(
    execute('tag-version', env, { createRefStatus: 500 }),
    (error) => error.status === 500
  )
}

async function testWaitEarlierRuns() {
  const run = (id, runNumber, status) => ({ id, run_number: runNumber, status })

  const none = await executeWait({
    runs: [run(1000, 10, 'in_progress'), run(9, 9, 'completed'), run(11, 11, 'queued')],
  })
  assert.equal(none.polls, 1)
  assert.deepEqual(
    none.calls.map(([name]) => name),
    ['getWorkflowRun', 'listWorkflowRuns']
  )
  assert.deepEqual(none.calls[1][1], {
    owner: 'owner',
    repo: 'repo',
    workflow_id: 7,
    event: 'push',
    branch: 'main',
    per_page: 100,
  })

  const finishedCalc = await executeWait({
    runs: [run(1000, 10, 'in_progress'), run(9, 9, 'in_progress')],
    jobsFor: () => [calcJob('completed', 'success'), { name: 'Docker CI / Docker build', status: 'in_progress' }],
  })
  assert.equal(finishedCalc.polls, 1)
  assert.deepEqual(finishedCalc.calls[2], [
    'listJobsForWorkflowRun',
    { owner: 'owner', repo: 'repo', run_id: 9, filter: 'latest', per_page: 100 },
  ])

  const failedEarlier = await executeWait({
    runs: [run(1000, 10, 'in_progress'), run(9, 9, 'in_progress')],
    jobsFor: () => [calcJob('completed', 'failure')],
  })
  assert.equal(failedEarlier.polls, 1)

  const slowEarlier = await executeWait({
    runs: [run(1000, 10, 'in_progress'), run(8, 8, 'in_progress'), run(9, 9, 'queued')],
    jobsFor: (target, poll) => {
      if (target.run_number === 8) {
        return [calcJob(poll < 3 ? 'in_progress' : 'completed', 'success')]
      }
      return poll < 2 ? [] : [calcJob('completed', 'success')]
    },
  })
  assert.equal(slowEarlier.polls, 3)
  assert.equal(slowEarlier.waitedMs, 2 * POLL_INTERVAL_MS)
  const jobListCalls = (runId) =>
    slowEarlier.calls.filter(
      ([name, args]) => name === 'listJobsForWorkflowRun' && args.run_id === runId
    ).length
  assert.equal(jobListCalls(8), 3)
  assert.equal(jobListCalls(9), 2, 'A run whose calc job has completed is not queried again')
  assert.deepEqual(
    slowEarlier.logs.filter((line) => line.includes('waiting')),
    [
      'Run #10 is waiting for run(s) 8, 9',
      'Run #10 is waiting for run(s) 8',
    ]
  )

  await assert.rejects(
    executeWait({
      runs: [run(1000, 10, 'in_progress'), run(9, 9, 'in_progress')],
      jobsFor: () => [calcJob('in_progress')],
    }),
    new Error(
      'Timed out after 60 minutes waiting for the "Calculate next version" job of run(s) 9'
    )
  )
}

async function testPinnedSha() {
  const pinned = 'a'.repeat(40)
  const env = {
    VERSION: '1.2.4',
    TAG: 'v1.2.4',
    CHANGELOG: 'Notes\nMore notes',
    IS_MERGED: 'true',
    CUSTOM_VERSION: '',
    RUN_ATTEMPT: '1',
    PINNED_SHA: pinned,
  }
  const pinnedVersion = await execute('select-version', {
    CALCULATED_VERSION: '1.2.4-aaaaaaa',
    CUSTOM_VERSION: '',
    PINNED_SHA: pinned,
  })
  assert.equal(pinnedVersion.outputs.version, '1.2.4')
  await assert.rejects(
    execute('select-version', {
      CALCULATED_VERSION: '1.2.4-bbbbbbb',
      CUSTOM_VERSION: '',
      PINNED_SHA: pinned,
    }),
    /unexpected suffix/
  )
  const published = await execute('tag-version', env)
  assert.deepEqual(published.calls.map(([name]) => name), [
    'listMatchingRefs',
    'getRef',
    'createRef',
  ])
  assert.equal(published.calls[2][1].sha, pinned)
  assert.equal(published.calls[2][1].ref, 'refs/tags/v1.2.4')

  const rerunEnv = { ...env, RUN_ATTEMPT: '2' }
  const existing = await execute('tag-version', rerunEnv, {
    exists: true,
    existingObject: { type: 'commit', sha: pinned },
  })
  assert.deepEqual(existing.calls.map(([name]) => name), ['getRef'])
  await assert.rejects(
    execute('tag-version', rerunEnv, { exists: true }),
    new Error(
      `Tag ${env.TAG} already exists on ${'b'.repeat(40)}, not on this run's commit ${pinned}. Another run claimed this version first; re-run this workflow to compute the next version.`
    )
  )

  const releasedAtPinned = await execute('tag-version', env, {
    refs: [
      { ref: 'refs/tags/v1.3.0', object: { type: 'commit', sha: pinned } },
    ],
  })
  assert.equal(releasedAtPinned.outputs.skip, 'true')
  const releasedAtEventSha = await execute('tag-version', env, {
    refs: [
      { ref: 'refs/tags/v1.3.0', object: { type: 'commit', sha: 'b'.repeat(40) } },
    ],
  })
  assert.equal(
    releasedAtEventSha.outputs.skip,
    undefined,
    'The guard compares tags with the pinned commit, not the event commit'
  )
}

async function main() {
  await testSelectVersion()
  await testTagVersion()
  await testPinnedSha()
  await testWaitEarlierRuns()
  console.log('Version compatibility checks passed')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
