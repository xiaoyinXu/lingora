import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sourceLanguage, translationTarget } from '../build/translation.js'
import { quickTarget } from '../build/quick.js'
import { classify } from '../build/selection.js'

const samples = {
  en: [
    'Could you review the 需求文档 and share your feedback by Friday?',
    'The deadline is 明天',
    '「重要」Please read this before opening the file.',
    'Use the 保存 button to keep your changes.',
    'I love北京',
    'What does 破釜沉舟 mean?',
    'Please review 这份文档',
    'Do you have time for a quick chat?（有空吗）',
    'The word `诚信` means integrity.',
    'Please translate this paragraph.\n注：保留格式',
  ],
  zh: [
    '请看这个 API',
    '我想学 TypeScript 和 JavaScript。',
    '这个 pull request 能不能帮忙 review 一下？',
    '这个 API 执行失败，HTTP 500。',
    '请打开 https://example.org/how/to/use/the/api 查看说明。',
    '请发邮件到 test.the.website@example.org',
    '请运行 `npm run check -- --watch`',
    '如何理解 integrity？',
    'OpenAI 的 Codex SDK 怎么用？',
    '我在用 ChatGPT',
  ],
}
for (const [language, lines] of Object.entries(samples)) {
  test(
    'mixed text uses the same ' + language + ' source in selection, quick search and translator',
    () => {
      const target = language === 'en' ? 'zh' : 'en'
      for (const line of lines) {
        assert.equal(sourceLanguage(line), language, line)
        assert.equal(translationTarget(line), target, line)
        assert.equal(quickTarget(line), target, line)
        assert.equal(quickTarget(line, true), target, line)
        assert.deepEqual(classify(line), { kind: language, text: line }, line)
      }
    },
  )
}
test('plain text and dictionary queries keep their original routing', () => {
  assert.equal(translationTarget('hello'), 'zh')
  assert.equal(translationTarget('你好！'), 'en')
  assert.equal(quickTarget('figure out'), 'phrase')
  assert.equal(classify('hello').kind, 'word')
  assert.equal(classify('123'), undefined)
})
