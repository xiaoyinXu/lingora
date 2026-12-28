import { smartEngine } from './image-settings.js'
import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export type ImageText = {
  text: string
  thumbnail: string
  jpeg: Uint8Array
  smart: 'apple' | 'gpt'
}
const helper = fileURLToPath(new URL('./LingoraOCR', import.meta.url))
const limit = 16 * 1024 * 1024

// Only a path chosen by the main process's native dialog is accepted here.
export async function chosenImage(path: string) {
  const info = await stat(path)
  if (!info.isFile()) throw Error('无法读取图片，请换一张图片。')
  if (info.size > limit) throw Error('图片不能超过 16 MB。')
  return readFile(path)
}

export async function readImage(bytes: Uint8Array): Promise<ImageText> {
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength)
    throw Error('无法读取图片，请换一张图片。')
  if (bytes.byteLength > limit) throw Error('图片不能超过 16 MB。')
  return new Promise((resolve, reject) => {
    const child = execFile(
      helper,
      [],
      { timeout: 30000, maxBuffer: 24 * 1024 * 1024 },
      (error, output) => {
        if (!error) {
          try {
            const { text, thumbnail, regions, jpeg } = JSON.parse(output)
            resolve({
              text,
              thumbnail,
              smart: smartEngine(regions),
              jpeg: Buffer.from(jpeg, 'base64'),
            })
            return
          } catch {
            // Never return raw helper errors or image contents to an error banner.
          }
        }
        const reason = error?.code
        reject(
          Error(
            reason === 2
              ? '无法读取图片，请换一张图片。'
              : reason === 3
                ? '未识别到文字，请换一张更清晰的图片。'
                : reason === 4
                  ? '图片文字超过 5000 字符，请分段截图。'
                  : '图片识别失败，请重试。',
          ),
        )
      },
    )
    // An early helper exit is reported by the completion callback.
    child.stdin!.on('error', () => {}).end(bytes)
  })
}
