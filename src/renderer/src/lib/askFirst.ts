// "Are you sure?" in the app's own dialog (components/AskFirst.tsx).
//
//   if (!(await askFirst({ title: 'Delete your comment?', action: 'Delete', danger: true }))) return
//
// Not window.confirm: that is a bare Windows message box, it stops every
// animation and timer in the window while it's up, and in Electron the text
// fields sometimes stop taking the keyboard once it closes.
//
// Imports nothing, so a window with no dialog host (and the command-line
// player, which shares the terminal's code) falls back to window.confirm.

export interface Question {
  /** The question itself, short: `Delete "Mix"?` */
  title: string
  /** What happens if they say yes. A blank line starts a new paragraph. */
  text?: string
  /** The button that goes ahead, named after what it does: Delete, Leave, Replace. */
  action: string
  /** The other one; Cancel unless it reads better as something else. */
  cancel?: string
  /** Red, for what can't be undone or takes something away. */
  danger?: boolean
}

export interface Asked extends Question {
  id: number
  answer: (yes: boolean) => void
}

let nextId = 1
let asked: Asked[] = []
const listeners = new Set<() => void>()
const emit = (): void => { for (const fn of [...listeners]) fn() }

/** Resolves true when they go ahead. A second question waits for the first; the
 *  same one asked again while it's still up (a double click) is a no. */
export function askFirst(q: Question): Promise<boolean> {
  if (!listeners.size) return Promise.resolve(window.confirm(q.text ? `${q.title}\n\n${q.text}` : q.title))
  if (asked.some((a) => a.title === q.title && a.text === q.text)) return Promise.resolve(false)
  return new Promise((resolve) => {
    const id = nextId++
    const answer = (yes: boolean): void => {
      if (!asked.some((a) => a.id === id)) return
      asked = asked.filter((a) => a.id !== id)
      emit()
      resolve(yes)
    }
    asked = [...asked, { ...q, id, answer }]
    emit()
  })
}

/** The question on screen, for the host. */
export function currentQuestion(): Asked | null {
  return asked[0] ?? null
}

export function subscribeQuestions(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
