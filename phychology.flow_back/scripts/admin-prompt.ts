import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline'
import { Readable, Writable } from 'node:stream'
import { AdminCommandError } from '../src/modules/admin/admin.types.js'

type TerminalInput = Readable & { isTTY?: boolean }
type TerminalOutput = Writable & { isTTY?: boolean }

export async function promptAdmin(
  create: boolean, input: TerminalInput = stdin, output: TerminalOutput = stdout,
) {
  if (!input.isTTY || !output.isTTY) throw new AdminCommandError('Запустите команду в интерактивном терминале.')
  // Never echo buffered or pasted input, including data arriving between prompts.
  const muted = new Writable({ write(_chunk, _encoding, done) { done() } })
  const rl = createInterface({ input, output: muted, terminal: true, historySize: 0 })
  const lines = rl[Symbol.asyncIterator]()
  let cancelled = false
  rl.on('SIGINT', () => { cancelled = true; rl.close() })

  async function ask(label: string) {
    output.write(label + ' (ввод скрыт) > ')
    try {
      const line = await lines.next()
      if (line.done || cancelled) throw new AdminCommandError('Ввод отменён.')
      return line.value
    } finally {
      output.write('\n')
    }
  }

  try {
    const displayName = create ? await ask('Имя администратора') : undefined
    const email = await ask('Email')
    const password = await ask('Пароль')
    const confirmation = await ask('Повторите пароль')
    if (password !== confirmation) throw new AdminCommandError('Пароли не совпадают.')
    return { email, password, displayName }
  } finally {
    rl.close()
    muted.end()
  }
}
