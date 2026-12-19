import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '../build/store.js'
import { MacSpeech, parseVoices, speechParts, validate } from '../build/speech.js'
import { defaults, resolvePreferences } from '../build/voice.js'

const { options } = parseVoices(
  'Kathy   en_US   # hello\nBad News    en_US # hello\nDaniel en_GB  # hello\nSamantha  en_US # hello\nJacques fr_FR # salut',
)
const prefs = defaults(options)
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lingora-speech-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('voice enumeration handles spaces and falls back after a Mac migration', () => {
  assert.deepEqual(options, { en_US: ['Samantha', 'Kathy', 'Bad News'], en_GB: ['Daniel'] })
  assert.deepEqual(
    resolvePreferences(options, {
      accent: 'en_GB',
      voices: { en_US: 'Kathy', en_GB: 'missing' },
      rate: 1.25,
    }),
    { accent: 'en_GB', voices: { en_US: 'Kathy', en_GB: 'Daniel' }, rate: 1.25 },
  )
  assert.equal(defaults({ en_US: [], en_GB: ['Daniel'] }).accent, 'en_GB')
  for (const rate of [0.49, 1.51, NaN, '1']) assert.throws(() => validate(options, { ...prefs, rate }))
  assert.throws(() => validate(options, { ...prefs, voices: { en_US: 'Daniel' } }))
})
test('speech voice and speed are applied to both words and sentences, Chinese lines stay Chinese', () => {
  const parts = speechParts(
    'Language\nCan I help you?\n中文解释',
    { ...prefs, accent: 'en_GB', rate: 0.8 },
    'Tingting',
  )
  assert.deepEqual(
    parts.map((v) => [v.voice, v.rate]),
    [
      ['Daniel', 132],
      ['Daniel', 132],
      ['Tingting', 132],
    ],
  )
  assert.throws(() => speechParts('', prefs))
})
test('pronunciation settings survive SQLite reopen without creating learning history', (t) => {
  const file = join(folder(t), 'lingora.db')
  const config = { ...prefs, voices: { ...prefs.voices, en_US: 'Kathy' }, accent: 'en_GB', rate: 1.1 }
  let store = new Store(file, 'resources/dictionary.db')
  store.writePronunciation(config)
  store.close()
  store = new Store(file, 'resources/dictionary.db')
  assert.deepEqual(store.readPronunciation(), config)
  assert.equal(store.state().events.length, 0)
  store.close()
})
test(
  'macOS synthesizes both accents to files and slower speech lasts longer',
  { skip: process.platform !== 'darwin' },
  async (t) => {
    const dir = folder(t)
    const speech = new MacSpeech(dir)
    const { options: installed } = await speech.voices()
    const config = defaults(installed)
    const sentence = 'Could you bring me a glass of water?'
    const lengths = []
    for (const [accent, rate, text] of [
      ['en_US', 1, 'serendipity'],
      ['en_GB', 0.7, sentence],
      ['en_GB', 1.4, sentence],
    ]) {
      await speech.speak(text, { ...config, accent, rate }, true)
      const file = readdirSync(dir).sort().at(-1)
      const audio = readFileSync(join(dir, file))
      assert.ok(audio.length > 4000 && audio.subarray(1000).some((b) => b !== 0))
      lengths.push(audio.length)
      console.log(config.voices[accent], rate, audio.length, 'bytes')
    }
    assert.ok(lengths[1] > lengths[2] * 1.2)
  },
)
