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

const RUN_ID = 4242
const TAG_OBJECT_SHA = 'f'.repeat(40)

// tags: tags returned by listTags (peeled commit SHA); refObjects: git ref object per tag name
// (a tag in `tags` without an entry is a lightweight tag); tagMessages: annotated tag message per tag object SHA.
async function execute(id, env, options = {}) {
  const {
    eventName = 'pull_request_target',
    ref = 'refs/heads/main',
    exists = false,
    existingObject = { type: 'commit', sha: 'b'.repeat(40) },
    taggedSha = 'b'.repeat(40),
    tags = [],
    refObjects = {},
    tagMessages = {},
    createRefStatus,
    tagsAfterConflict,
  } = options
  const saved = { ...process.env }
  Object.assign(process.env, env)
  const outputs = {}
  const logs = []
  const calls = []
  let currentTags = tags
  const context = {
    eventName,
    ref,
    sha: 'b'.repeat(40),
    runId: RUN_ID,
    repo: { owner: 'owner', repo: 'repo' },
  }
  const core = createCore(outputs, logs)
  const github = {
    paginate: async (method, args) => (await method(args)).data,
    rest: {
      repos: {
        listTags: async (args) => {
          calls.push(['listTags', args])
          return { data: currentTags }
        },
      },
      git: {
        getRef: async (args) => {
          calls.push(['getRef', args])
          const name = args.ref.replace(/^tags\//, '')
          const listed = currentTags.find((tag) => tag.name === name)
          if (listed) {
            const object = refObjects[name] || { type: 'commit', sha: listed.commit.sha }
            if (object === 'missing') throw { status: 404 }
            return { data: { object } }
          }
          if (!exists) throw { status: 404 }
          return { data: { object: existingObject } }
        },
        getTag: async (args) => {
          calls.push(['getTag', args])
          return {
            data: {
              message: tagMessages[args.tag_sha],
              object: { type: 'commit', sha: taggedSha },
            },
          }
        },
        createTag: async (args) => {
          calls.push(['createTag', args])
          return { data: { sha: TAG_OBJECT_SHA } }
        },
        createRef: async (args) => {
          calls.push(['createRef', args])
          if (createRefStatus) {
            if (tagsAfterConflict) currentTags = tagsAfterConflict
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
const CALLER_WITH_ONE_CALL = [
  'jobs:',
  '  docker-ci:',
  '    uses: book000/templates/.github/workflows/reusable-docker.yml@master',
  '',
].join('\n')

// runs may be a function of the 1-based poll number.
// jobsFor(run, poll) returns the jobs of an earlier unfinished run at the given poll.
// fileFor(run) returns the caller file text of a run or throws.
async function executeWait({
  runs,
  jobsFor = () => [],
  fileFor = () => CALLER_WITH_ONE_CALL,
  currentRunNumber = 10,
}) {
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
  const runsAt = () => (typeof runs === 'function' ? runs(polls) : runs)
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
          return { data: { workflow_runs: runsAt() } }
        },
        listJobsForWorkflowRun: async (args) => {
          calls.push(['listJobsForWorkflowRun', args])
          const run = runsAt().find((candidate) => candidate.id === args.run_id)
          return { data: jobsFor(run, polls) }
        },
      },
      repos: {
        getContent: async (args) => {
          calls.push(['getContent', args])
          const run = runsAt().find((candidate) => candidate.head_sha === args.ref)
          const text = fileFor(run)
          return {
            data: {
              type: 'file',
              encoding: 'base64',
              content: Buffer.from(text, 'utf8').toString('base64'),
            },
          }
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

const callNames = (result) => result.calls.map(([name]) => name)

async function testTagVersion() {
  const sameCommit = 'b'.repeat(40)
  const env = {
    VERSION: '1.2.4',
    TAG: 'v1.2.4',
    CHANGELOG: 'Notes\nMore notes',
    IS_MERGED: 'true',
    CUSTOM_VERSION: '',
    RUN_ATTEMPT: '1',
  }
  const proceeded = {
    new_version: env.VERSION, new_tag: env.TAG, changelog: env.CHANGELOG,
  }
  const published = await execute('tag-version', env)
  assert.deepEqual(published.outputs, proceeded)
  assert.deepEqual(callNames(published), [
    'listTags', 'getRef', 'createTag', 'createRef',
  ])
  assert.deepEqual(published.calls[0][1], { owner: 'owner', repo: 'repo', per_page: 100 })
  assert.deepEqual(published.calls[2][1], {
    owner: 'owner',
    repo: 'repo',
    tag: 'v1.2.4',
    message: `docker-run:${RUN_ID}`,
    object: sameCommit,
    type: 'commit',
  })
  assert.deepEqual(published.calls[3][1], {
    owner: 'owner', repo: 'repo', ref: 'refs/tags/v1.2.4', sha: TAG_OBJECT_SHA,
  })

  // A re-run (attempt > 1) bypasses the duplicate guard and keeps the re-run rule.
  const rerunEnv = { ...env, RUN_ATTEMPT: '2' }
  const existing = await execute('tag-version', rerunEnv, { exists: true })
  assert.deepEqual(callNames(existing), ['getRef'])
  assert.deepEqual(existing.outputs, proceeded)
  const annotated = await execute('tag-version', rerunEnv, {
    exists: true,
    existingObject: { type: 'tag', sha: 'c'.repeat(40) },
  })
  assert.deepEqual(callNames(annotated), ['getRef', 'getTag'])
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
        `Tag ${env.TAG} already exists on ${otherCommit}, not on this run's commit ${sameCommit}. Another run claimed this version first; re-run this workflow to compute the next version.`
      )
    )
  }
  const dryRun = await execute('tag-version', { ...env, IS_MERGED: 'false' })
  assert.deepEqual(dryRun.calls, [])
  assert.equal(dryRun.outputs.new_tag, env.TAG)
  assert.equal(dryRun.outputs.skip, undefined)

  // Duplicate-release guard: another run already tagged this commit.
  const skipExpected = {
    skip: 'true', new_version: '', new_tag: '', changelog: '',
  }
  const lightweight = await execute('tag-version', env, {
    tags: [
      { name: 'latest', commit: { sha: sameCommit } },
      { name: 'v1.2.3', commit: { sha: 'e'.repeat(40) } },
      { name: 'v1.3.0', commit: { sha: sameCommit } },
    ],
  })
  assert.deepEqual(lightweight.outputs, skipExpected)
  assert.deepEqual(callNames(lightweight), ['listTags', 'getRef'])
  assert.equal(lightweight.calls[1][1].ref, 'tags/v1.3.0')
  assert.ok(
    lightweight.logs.some((line) => line.startsWith('summary: ') && line.includes('v1.3.0')),
    'The skip must be reported in the job summary with the existing tag'
  )
  const otherRun = await execute('tag-version', env, {
    tags: [{ name: '1.3.0', commit: { sha: sameCommit } }],
    refObjects: { '1.3.0': { type: 'tag', sha: 'c'.repeat(40) } },
    tagMessages: { ['c'.repeat(40)]: 'docker-run:1' },
  })
  assert.deepEqual(otherRun.outputs, skipExpected)
  assert.deepEqual(callNames(otherRun), ['listTags', 'getRef', 'getTag'])
  assert.equal(otherRun.calls[2][1].tag_sha, 'c'.repeat(40))
  const unrelatedTags = await execute('tag-version', env, {
    tags: [
      { name: 'latest', commit: { sha: sameCommit } },
      { name: 'v1.2.3', commit: { sha: 'e'.repeat(40) } },
    ],
  })
  assert.deepEqual(unrelatedTags.outputs, proceeded)
  assert.deepEqual(callNames(unrelatedTags), [
    'listTags', 'getRef', 'createTag', 'createRef',
  ])

  // A tag of the same workflow run (a sibling job) is not a duplicate.
  const ownTag = {
    tags: [{ name: 'v1.3.0', commit: { sha: sameCommit } }],
    refObjects: { 'v1.3.0': { type: 'tag', sha: 'c'.repeat(40) } },
    tagMessages: { ['c'.repeat(40)]: `docker-run:${RUN_ID}` },
  }
  const sibling = await execute('tag-version', env, ownTag)
  assert.deepEqual(sibling.outputs, proceeded)
  assert.deepEqual(callNames(sibling), [
    'listTags', 'getRef', 'getTag', 'getRef', 'createTag', 'createRef',
  ])
  const siblingAndOther = await execute('tag-version', env, {
    tags: [
      { name: 'v1.3.0', commit: { sha: sameCommit } },
      { name: 'v1.3.1', commit: { sha: sameCommit } },
    ],
    refObjects: ownTag.refObjects,
    tagMessages: ownTag.tagMessages,
  })
  assert.deepEqual(siblingAndOther.outputs, skipExpected)
  assert.ok(
    siblingAndOther.logs.some((line) => line.startsWith('summary: ') && line.includes('v1.3.1')),
    'A tag of another run is found even when a sibling tag exists on the commit'
  )

  const withCustomVersion = await execute(
    'tag-version',
    { ...env, CUSTOM_VERSION: '1.2.4' },
    { tags: [{ name: 'v1.3.0', commit: { sha: sameCommit } }] }
  )
  assert.deepEqual(callNames(withCustomVersion), [
    'getRef', 'createTag', 'createRef',
  ])
  const rerunWithTag = await execute('tag-version', rerunEnv, {
    tags: [{ name: 'v1.3.0', commit: { sha: sameCommit } }],
  })
  assert.deepEqual(callNames(rerunWithTag), ['getRef', 'createTag', 'createRef'])

  // Tag creation race: the other run wins between getRef and createRef.
  const raced = await execute('tag-version', env, {
    createRefStatus: 422,
    tagsAfterConflict: [{ name: 'v1.2.4', commit: { sha: sameCommit } }],
  })
  assert.deepEqual(raced.outputs, skipExpected)
  assert.deepEqual(callNames(raced), [
    'listTags', 'getRef', 'createTag', 'createRef', 'listTags', 'getRef',
  ])
  await assert.rejects(
    execute('tag-version', env, {
      createRefStatus: 422,
      tagsAfterConflict: ownTag.tags,
      refObjects: ownTag.refObjects,
      tagMessages: ownTag.tagMessages,
    }),
    (error) => error.status === 422
  )
  await assert.rejects(
    execute('tag-version', env, { createRefStatus: 422 }),
    (error) => error.status === 422
  )
  await assert.rejects(
    execute('tag-version', env, { createRefStatus: 500 }),
    (error) => error.status === 500
  )
  await assert.rejects(
    execute('tag-version', env, {
      tags: [{ name: 'v1.3.0', commit: { sha: sameCommit } }],
      refObjects: { 'v1.3.0': 'missing' },
    }),
    (error) => error.status === 404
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
  assert.deepEqual(callNames(published), [
    'listTags', 'getRef', 'createTag', 'createRef',
  ])
  assert.equal(published.calls[2][1].object, pinned)
  assert.equal(published.calls[3][1].ref, 'refs/tags/v1.2.4')
  assert.equal(published.calls[3][1].sha, TAG_OBJECT_SHA)

  const rerunEnv = { ...env, RUN_ATTEMPT: '2' }
  const existing = await execute('tag-version', rerunEnv, {
    exists: true,
    existingObject: { type: 'commit', sha: pinned },
  })
  assert.deepEqual(callNames(existing), ['getRef'])
  await assert.rejects(
    execute('tag-version', rerunEnv, { exists: true }),
    new Error(
      `Tag ${env.TAG} already exists on ${'b'.repeat(40)}, not on this run's commit ${pinned}. Another run claimed this version first; re-run this workflow to compute the next version.`
    )
  )

  const releasedAtPinned = await execute('tag-version', env, {
    tags: [{ name: 'v1.3.0', commit: { sha: pinned } }],
  })
  assert.equal(releasedAtPinned.outputs.skip, 'true')
  const releasedAtEventSha = await execute('tag-version', env, {
    tags: [{ name: 'v1.3.0', commit: { sha: 'b'.repeat(40) } }],
  })
  assert.equal(
    releasedAtEventSha.outputs.skip,
    undefined,
    'The guard compares tags with the pinned commit, not the event commit'
  )
}

async function testWaitEarlierRuns() {
  const run = (id, runNumber, status) => ({
    id,
    run_number: runNumber,
    status,
    path: '.github/workflows/docker.yml',
    head_sha: `sha-${id}`,
  })
  const callerWith = (lines) => ['jobs:', ...lines, ''].join('\n')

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
  assert.deepEqual(
    finishedCalc.calls.filter(([name]) => name === 'listJobsForWorkflowRun'),
    [[
      'listJobsForWorkflowRun',
      { owner: 'owner', repo: 'repo', run_id: 9, filter: 'latest', per_page: 100 },
    ]]
  )
  assert.deepEqual(
    finishedCalc.calls.filter(([name]) => name === 'getContent'),
    [[
      'getContent',
      { owner: 'owner', repo: 'repo', path: '.github/workflows/docker.yml', ref: 'sha-9' },
    ]]
  )
  assert.deepEqual(
    finishedCalc.logs.filter((line) => line.includes('expects')),
    ['Run #9 expects 1 Calculate next version job(s)']
  )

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
  const callsFor = (result, name, runId) =>
    result.calls.filter(
      ([callName, args]) =>
        callName === name && (args.run_id === runId || args.ref === `sha-${runId}`)
    ).length
  assert.equal(callsFor(slowEarlier, 'listJobsForWorkflowRun', 8), 3)
  assert.equal(
    callsFor(slowEarlier, 'listJobsForWorkflowRun', 9),
    2,
    'A run whose calc jobs have completed is not queried again'
  )
  assert.equal(callsFor(slowEarlier, 'getContent', 8), 1, 'The caller file is read once per run')
  assert.equal(callsFor(slowEarlier, 'getContent', 9), 1, 'The caller file is read once per run')
  assert.deepEqual(
    slowEarlier.logs.filter((line) => line.includes('waiting')),
    [
      'Run #10 is waiting for run(s) 8, 9',
      'Run #10 is waiting for run(s) 8',
    ]
  )

  // A caller with three calls of the reusable workflow: wait for three calc jobs.
  const threeCalls = callerWith([
    '  a:',
    '    uses: ./.github/workflows/reusable-docker.yml',
    '  b:',
    '    uses: book000/templates/.github/workflows/reusable-docker.yml@master',
    '  c:',
    '    uses: "book000/templates/.github/workflows/reusable-docker.yml@master" # pinned by Renovate',
    '  # uses: book000/templates/.github/workflows/reusable-docker.yml@master',
    '  d:',
    '    uses: book000/templates/.github/workflows/my-reusable-docker.yml@master',
  ])
  const chained = await executeWait({
    runs: [run(1000, 10, 'in_progress'), run(9, 9, 'in_progress')],
    fileFor: () => threeCalls,
    jobsFor: (_target, poll) => {
      if (poll === 1) return [calcJob('completed', 'success')]
      if (poll === 2) return [calcJob('completed', 'success'), calcJob('completed', 'success')]
      if (poll === 3) {
        return [calcJob('completed', 'success'), calcJob('completed', 'success'), calcJob('in_progress')]
      }
      return [calcJob('completed', 'success'), calcJob('completed', 'success'), calcJob('completed', 'failure')]
    },
  })
  assert.equal(chained.polls, 4)
  assert.deepEqual(
    chained.logs.filter((line) => line.includes('expects')),
    ['Run #9 expects 3 Calculate next version job(s)']
  )
  assert.equal(callsFor(chained, 'getContent', 9), 1)

  // The caller file cannot be used: wait for the whole earlier run.
  const unknownLog =
    'Run #9 expects an unknown number of Calculate next version jobs; waiting for the whole run'
  for (const fileFor of [
    () => { throw { status: 404 } },
    () => callerWith(['  a:', '    uses: actions/checkout@v7']),
  ]) {
    const whole = await executeWait({
      runs: (poll) => [run(1000, 10, 'in_progress'), run(9, 9, poll < 3 ? 'in_progress' : 'completed')],
      fileFor,
      jobsFor: () => [calcJob('completed', 'success')],
    })
    assert.equal(whole.polls, 3)
    assert.deepEqual(whole.logs.filter((line) => line.includes('expects')), [unknownLog])
    assert.equal(callsFor(whole, 'getContent', 9), 1)
  }

  // A path with a ref suffix is read without the suffix.
  const suffixed = await executeWait({
    runs: [
      run(1000, 10, 'in_progress'),
      { ...run(9, 9, 'in_progress'), path: '.github/workflows/docker.yml@refs/heads/main' },
    ],
    jobsFor: () => [calcJob('completed', 'success')],
  })
  assert.equal(
    suffixed.calls.find(([name]) => name === 'getContent')[1].path,
    '.github/workflows/docker.yml'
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
