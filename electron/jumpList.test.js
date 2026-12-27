const test = require('node:test')
const assert = require('node:assert')
const { TASKS, userTasks, taskFrom } = require('./jumpList')

test('a command line gives its task, wherever Chromium put it', () => {
  assert.equal(taskFrom(['C:\\app\\Unreleased.exe', '--task=next']), 'next')
  assert.equal(taskFrom(['Unreleased.exe', '--allow-file-access-from-files', '--task=quick-open', 'C:\\Windows']), 'quick-open')
  assert.equal(taskFrom(['Unreleased.exe']), null)
  assert.equal(taskFrom(undefined), null)
})

test('names that are not on the list do nothing', () => {
  for (const arg of ['--task=clear-queue', '--task=', '--task=next;calc', '--task=__proto__', 'task=next', '--TASK=next']) {
    assert.equal(taskFrom(['Unreleased.exe', arg]), null, arg)
  }
})

test('every entry asks for a task the app knows', () => {
  const tasks = userTasks('C:\\app\\Unreleased.exe')
  assert.equal(tasks.length, TASKS.length)
  for (const t of tasks) {
    assert.ok(taskFrom([t.program, t.arguments]), t.title)
    assert.ok(t.title && t.description && t.iconPath)
  }
})
