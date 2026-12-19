import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { accents, resolvePreferences, validRate, type Pronunciation, type Voices } from './voice.js'

export function parseVoices(list: string) {
  const options: Voices = { en_US: [], en_GB: [] }
  const chinese: string[] = []
  for (const line of list.split('\n')) {
    const match = line.match(/^\s*(.+?)\s+(en_US|en_GB|zh_CN)\s+#/)
    if (!match) continue
    const [, name, locale] = match
    const group = locale === 'zh_CN' ? chinese : options[locale as keyof Voices]
    if (group.includes(name)) continue
    if (['Samantha', 'Daniel', 'Tingting'].includes(name)) group.unshift(name)
    else group.push(name)
  }
  return { options, chinese: chinese[0] }
}

export function validate(options: Voices, settings: Pronunciation) {
  if (
    !settings ||
    !accents.includes(settings.accent) ||
    !validRate(settings.rate) ||
    !options[settings.accent].includes(settings.voices?.[settings.accent])
  )
    throw Error('音色或语速不可用，请重新选择。')
  return resolvePreferences(options, settings)
}

export function speechParts(text: string, prefs: Pronunciation, chinese?: string) {
  if (typeof text !== 'string' || !text.trim() || text.length > 20000) throw Error('没有可朗读的内容。')
  // Send learning material through stdin only. Ignore embedded speech control sequences.
  const lines = text
    .replaceAll('[[', ' ')
    .replaceAll(']]', ' ')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  return lines.map((line) => {
    const voice = /^[^A-Za-z\p{Script=Han}]*\p{Script=Han}/u.test(line)
      ? chinese
      : prefs.voices[prefs.accent]
    if (!voice) throw Error('请先在 macOS 中安装对应语言的系统语音。')
    return { voice, rate: Math.round(165 * prefs.rate), text: line }
  })
}

export class MacSpeech {
  private catalog?: ReturnType<typeof parseVoices>
  private process?: ChildProcess
  private version = 0
  constructor(private testFolder?: string) {}
  async voices(refresh = false) {
    if (!this.catalog || refresh) {
      const { stdout } = await promisify(execFile)('/usr/bin/say', ['-v', '?'], { timeout: 10000 })
      this.catalog = parseVoices(stdout)
    }
    return this.catalog
  }
  stop() {
    this.version++
    this.process?.kill()
    this.process = undefined
  }
  async speak(text: string, saved?: Pronunciation, preview = false) {
    this.stop()
    const version = this.version
    const { options, chinese } = await this.voices()
    const prefs = preview ? validate(options, saved!) : resolvePreferences(options, saved)
    for (const part of speechParts(text, prefs, chinese)) {
      if (version !== this.version) return
      const args = ['-v', part.voice, '-r', String(part.rate)]
      // Test runs synthesize to disk without ever turning on the speaker.
      if (this.testFolder) args.push('-o', join(this.testFolder, 'speech-' + version + '.aiff'))
      await new Promise<void>((resolve, reject) => {
        const child = spawn('/usr/bin/say', args, { stdio: ['pipe', 'ignore', 'ignore'] })
        this.process = child
        child.stdin.on('error', () => {}) // cancellation can close the pipe before the write completes
        child.once('error', reject)
        child.once('close', (code) => {
          if (this.process === child) this.process = undefined
          if (code === 0 || version !== this.version) resolve()
          else reject(Error('朗读失败，请在发音设置中更换系统音色。'))
        })
        child.stdin.end(part.text)
      })
    }
  }
}
