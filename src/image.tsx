import React, { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { imageDefaults, type ImageEngine, type ImageSettings } from '../desktop/image-settings'
import type { ImageText } from '../desktop/image'
import { useLanguage } from './language'
import { localizeMessage } from '../desktop/language'
import { api, Busy } from './shared'

export function useImage(disabled: boolean, onText?: (text: string) => void, quickChat = false) {
  const { t, message } = useLanguage()
  const [image, setImage] = useState<ImageText>()
  const [attachmentId, setAttachmentId] = useState(0)
  const [prefs, setPrefs] = useState<ImageSettings>(imageDefaults)
  const [overrides, override] = useState<Partial<ImageSettings>>({})
  const mode = quickChat ? 'quickChat' : 'translation'
  const engine = overrides[mode] ?? prefs[mode]
  const resolved = engine === 'smart' ? image?.smart : engine
  const jpeg = resolved === 'gpt' ? image?.jpeg : undefined
  const noText = !!image && !jpeg && !image.text
  useEffect(() => {
    if (!image) return
    return api.listen((event) => {
      if (event === 'image-settings')
        void api.imageSettings().then((value) => {
          setPrefs(value)
          override({})
        })
    })
  }, [image])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLButtonElement>(null)

  function clear() {
    setImage(undefined)
    setError('')
  }

  async function scan(files?: FileList) {
    if (busy || disabled) return
    setError('')
    setBusy(true)
    try {
      if (files && files.length !== 1) throw Error('一次只能添加一张图片。')
      const file = files?.[0]
      if (file && file.size > 16 * 1024 * 1024) throw Error('图片不能超过 16 MB。')
      const result = await api.scanImage(
        file ? new Uint8Array(await file.arrayBuffer()) : undefined,
      )
      if (result) {
        setPrefs(await api.imageSettings())
        override({})
        onText?.(result.text)
        setAttachmentId((id) => id + 1)
        setImage(result)
      }
    } catch (e) {
      // A failed replacement must not leave the previous image attached for upload.
      if (image) {
        onText?.('')
        setImage(undefined)
      }
      const reason = (e as Error).message.split('Error: ').pop() || ''
      setError(localizeMessage('en', reason) !== reason ? reason : '图片识别失败，请重试。')
    } finally {
      setBusy(false)
      picker.current?.closest('.imageInput')?.querySelector('textarea')?.focus()
    }
  }
  const handlers: React.HTMLAttributes<HTMLElement> = {
    onPaste(e) {
      if (e.defaultPrevented || !e.clipboardData.files.length) return
      e.preventDefault()
      void scan(e.clipboardData.files)
    },
    onDragOver(e) {
      if (e.dataTransfer.types.includes('Files')) e.preventDefault()
    },
    onDrop(e) {
      if (e.defaultPrevented || !e.dataTransfer.files.length) return
      e.preventDefault()
      void scan(e.dataTransfer.files)
    },
  }
  const button = (
    <button
      ref={picker}
      type="button"
      className="icon imagePicker"
      aria-label={t('添加图片')}
      title={t('添加图片') + ' · ' + t('拖放图片或按 ⌘V 粘贴截图')}
      disabled={busy || disabled}
      onClick={() => void scan()}
    >
      {busy ? <Busy /> : <ImagePlus size={18} />}
    </button>
  )
  const preview = (image || error || busy) && (
    <div className="imagePreview" role="status">
      {image && <img alt="" src={'data:image/png;base64,' + image.thumbnail} />}
      <div className="imageDescription">
        {(busy || error) && <b>{busy ? t('正在识别图片…') : message(error)}</b>}
        {image && !busy && (
          <>
            <select
              aria-label={t('图片处理引擎')}
              disabled={disabled}
              value={engine}
              onChange={(e) => override({ ...overrides, [mode]: e.target.value as ImageEngine })}
            >
              <option value="smart">
                {t('智能选择')} · {image.smart === 'apple' ? 'Apple Vision' : 'GPT Vision'}
              </option>
              <option value="apple">Apple Vision</option>
              <option value="gpt">GPT Vision</option>
            </select>
            <span title={image.text}>
              {jpeg
                ? t('发送时将上传整张图片。')
                : noText
                  ? t('未识别到文字，可使用 GPT Vision 看图。')
                  : t('只发送识别出的文字，不上传原图。')}
            </span>
          </>
        )}
      </div>
      {!busy && (
        <button
          type="button"
          className="icon"
          disabled={disabled}
          title={t('移除图片')}
          aria-label={t('移除图片')}
          onClick={() => {
            if (image) onText?.('')
            clear()
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  )
  return { image, attachmentId, jpeg, noText, busy, handlers, button, preview, clear }
}
