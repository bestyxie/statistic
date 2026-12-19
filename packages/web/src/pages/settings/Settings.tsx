import { useEffect, useState } from 'react'
import { api, type Credentials } from '../../lib/api'
import { useMessage } from '../../components/ui/useMessage'

type FieldKey = keyof Credentials

const EMPTY: Credentials = {
  yxcapp_holder: '',
  yxcapp_cookie: '',
  aliyizhan_cookie: '',
  aliyizhan_equip_uuid: '',
}

interface FieldProps {
  label: string
  value: string
  draft: string
  editing: boolean
  revealed: boolean
  saving: boolean
  placeholder: string
  onStartEdit: () => void
  onCancel: () => void
  onSave: () => void
  onDraftChange: (value: string) => void
  onToggleReveal: () => void
}

function CredentialField({
  label,
  value,
  draft,
  editing,
  revealed,
  saving,
  placeholder,
  onStartEdit,
  onCancel,
  onSave,
  onDraftChange,
  onToggleReveal,
}: FieldProps) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type={editing && revealed ? 'text' : 'password'}
          value={editing ? draft : value}
          disabled={!editing || saving}
          onChange={(e) => onDraftChange(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={editing ? placeholder : (value ? '' : '未设置')}
          className={`min-w-[200px] flex-1 border rounded-md px-3 py-2 text-sm focus:outline-none ${
            editing
              ? 'border-gray-300 bg-white focus:ring-2 focus:ring-blue-500'
              : 'border-gray-200 bg-gray-50 text-gray-500 cursor-not-allowed'
          }`}
        />
        {editing ? (
          <>
            <button
              onClick={onToggleReveal}
              disabled={saving}
              className="shrink-0 px-3 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40"
            >{revealed ? '隐藏' : '显示'}</button>
            <button
              onClick={onSave}
              disabled={saving}
              className="shrink-0 px-3 py-2 bg-blue-600 text-white rounded-md text-sm hover:bg-blue-700 disabled:opacity-40"
            >{saving ? '保存中...' : '保存'}</button>
            <button
              onClick={onCancel}
              disabled={saving}
              className="shrink-0 px-3 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40"
            >取消</button>
          </>
        ) : (
          <button
            onClick={onStartEdit}
            className="shrink-0 px-3 py-2 border border-blue-600 text-blue-600 rounded-md text-sm hover:bg-blue-50"
          >编辑</button>
        )}
      </div>
    </div>
  )
}

export default function Settings() {
  const message = useMessage()
  const [form, setForm] = useState<Credentials>(EMPTY)
  const [draft, setDraft] = useState<Credentials>(EMPTY)
  const [editing, setEditing] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [revealed, setRevealed] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [savingField, setSavingField] = useState<FieldKey | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api.getCredentials()
      .then((res) => {
        if (cancelled) return
        setForm(res)
        setDraft(res)
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : '加载失败') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const startEdit = (field: FieldKey) => {
    setDraft((prev) => ({ ...prev, [field]: form[field] }))
    setEditing((prev) => ({ ...prev, [field]: true }))
    setRevealed((prev) => ({ ...prev, [field]: false }))
    setError('')
  }

  const cancelEdit = (field: FieldKey) => {
    setDraft((prev) => ({ ...prev, [field]: form[field] }))
    setEditing((prev) => ({ ...prev, [field]: false }))
    setRevealed((prev) => ({ ...prev, [field]: false }))
  }

  const changeDraft = (field: FieldKey, value: string) => {
    setDraft((prev) => ({ ...prev, [field]: value }))
  }

  const toggleReveal = (field: FieldKey) => {
    setRevealed((prev) => ({ ...prev, [field]: !prev[field] }))
  }

  const saveField = async (field: FieldKey) => {
    setSavingField(field)
    setError('')
    try {
      const payload: Partial<Credentials> = { [field]: draft[field] }
      const res = await api.saveCredentials(payload)
      setForm(res.credentials)
      setDraft((prev) => ({ ...prev, [field]: res.credentials[field] }))
      setEditing((prev) => ({ ...prev, [field]: false }))
      setRevealed((prev) => ({ ...prev, [field]: false }))
      message.success('保存成功')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '保存失败'
      setError(msg)
      message.error(msg)
    } finally {
      setSavingField(null)
    }
  }

  if (loading) {
    return <p className="text-center py-12 text-gray-400">加载中...</p>
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">凭证设置</h1>
        <p className="mt-1 text-sm text-gray-500">
          设置当前账号访问第三方接口使用的凭证。敏感信息默认隐藏，点击字段右侧「编辑」修改并单独保存。Cookie 可填完整 <code>JSESSIONID=...</code>，也可只填 JSESSIONID 的值。
        </p>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 p-4 sm:p-6 space-y-6">
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-gray-800">yxcapp.cn（商品 / 标签 / 改价 / 搬运）</h2>
          <CredentialField
            label="上游账号 holder / uid"
            value={form.yxcapp_holder}
            draft={draft.yxcapp_holder}
            editing={!!editing.yxcapp_holder}
            revealed={!!revealed.yxcapp_holder}
            saving={savingField === 'yxcapp_holder'}
            placeholder="请输入 holder"
            onStartEdit={() => startEdit('yxcapp_holder')}
            onCancel={() => cancelEdit('yxcapp_holder')}
            onSave={() => saveField('yxcapp_holder')}
            onDraftChange={(v) => changeDraft('yxcapp_holder', v)}
            onToggleReveal={() => toggleReveal('yxcapp_holder')}
          />
          <CredentialField
            label="Cookie（JSESSIONID）"
            value={form.yxcapp_cookie}
            draft={draft.yxcapp_cookie}
            editing={!!editing.yxcapp_cookie}
            revealed={!!revealed.yxcapp_cookie}
            saving={savingField === 'yxcapp_cookie'}
            placeholder="JSESSIONID=... 或仅填值"
            onStartEdit={() => startEdit('yxcapp_cookie')}
            onCancel={() => cancelEdit('yxcapp_cookie')}
            onSave={() => saveField('yxcapp_cookie')}
            onDraftChange={(v) => changeDraft('yxcapp_cookie', v)}
            onToggleReveal={() => toggleReveal('yxcapp_cookie')}
          />
        </section>

        <section className="space-y-4 border-t border-gray-100 pt-5">
          <h2 className="text-base font-semibold text-gray-800">gz.aliyizhan.com（访客数据导入）</h2>
          <CredentialField
            label="Cookie（JSESSIONID）"
            value={form.aliyizhan_cookie}
            draft={draft.aliyizhan_cookie}
            editing={!!editing.aliyizhan_cookie}
            revealed={!!revealed.aliyizhan_cookie}
            saving={savingField === 'aliyizhan_cookie'}
            placeholder="JSESSIONID=... 或仅填值"
            onStartEdit={() => startEdit('aliyizhan_cookie')}
            onCancel={() => cancelEdit('aliyizhan_cookie')}
            onSave={() => saveField('aliyizhan_cookie')}
            onDraftChange={(v) => changeDraft('aliyizhan_cookie', v)}
            onToggleReveal={() => toggleReveal('aliyizhan_cookie')}
          />
          <CredentialField
            label="equipUUID"
            value={form.aliyizhan_equip_uuid}
            draft={draft.aliyizhan_equip_uuid}
            editing={!!editing.aliyizhan_equip_uuid}
            revealed={!!revealed.aliyizhan_equip_uuid}
            saving={savingField === 'aliyizhan_equip_uuid'}
            placeholder="请输入 equipUUID"
            onStartEdit={() => startEdit('aliyizhan_equip_uuid')}
            onCancel={() => cancelEdit('aliyizhan_equip_uuid')}
            onSave={() => saveField('aliyizhan_equip_uuid')}
            onDraftChange={(v) => changeDraft('aliyizhan_equip_uuid', v)}
            onToggleReveal={() => toggleReveal('aliyizhan_equip_uuid')}
          />
        </section>

        {error && <p className="text-sm text-red-500">{error}</p>}
      </div>
    </div>
  )
}
