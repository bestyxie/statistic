import { useEffect, useState } from 'react'
import { api, type Credentials } from '../../lib/api'
import { useMessage } from '../../components/ui/useMessage'

const EMPTY: Credentials = {
  yxcapp_holder: '',
  yxcapp_cookie: '',
  aliyizhan_cookie: '',
  aliyizhan_equip_uuid: '',
}

export default function Settings() {
  const message = useMessage()
  const [form, setForm] = useState<Credentials>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api.getCredentials()
      .then((res) => { if (!cancelled) setForm(res) })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : '加载失败') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const update = (key: keyof Credentials, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      await api.saveCredentials(form)
      message.success('凭证已保存')
      const fresh = await api.getCredentials()
      setForm(fresh)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '保存失败'
      setError(msg)
      message.error(msg)
    } finally {
      setSaving(false)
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
          设置当前账号访问第三方接口使用的凭证；留空时使用系统默认凭证。Cookie 可填完整 <code>JSESSIONID=...</code>，也可只填 JSESSIONID 的值。
        </p>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 p-4 sm:p-6 space-y-6">
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-gray-800">yxcapp.cn（商品 / 标签 / 改价 / 搬运）</h2>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">上游账号 holder / uid</label>
            <input
              type="text"
              value={form.yxcapp_holder}
              onChange={(e) => update('yxcapp_holder', e.target.value)}
              disabled={saving}
              autoComplete="off"
              spellCheck={false}
              placeholder="留空使用系统默认 holder"
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Cookie（JSESSIONID）</label>
            <input
              type="text"
              value={form.yxcapp_cookie}
              onChange={(e) => update('yxcapp_cookie', e.target.value)}
              disabled={saving}
              autoComplete="off"
              spellCheck={false}
              placeholder="JSESSIONID=... 或仅填值；留空使用系统默认"
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </section>

        <section className="space-y-3 border-t border-gray-100 pt-5">
          <h2 className="text-base font-semibold text-gray-800">gz.aliyizhan.com（访客数据导入）</h2>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Cookie（JSESSIONID）</label>
            <input
              type="text"
              value={form.aliyizhan_cookie}
              onChange={(e) => update('aliyizhan_cookie', e.target.value)}
              disabled={saving}
              autoComplete="off"
              spellCheck={false}
              placeholder="JSESSIONID=... 或仅填值；留空使用系统默认"
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">equipUUID</label>
            <input
              type="text"
              value={form.aliyizhan_equip_uuid}
              onChange={(e) => update('aliyizhan_equip_uuid', e.target.value)}
              disabled={saving}
              autoComplete="off"
              spellCheck={false}
              placeholder="留空使用系统默认 equipUUID"
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </section>

        {error && <p className="text-sm text-red-500">{error}</p>}

        <div className="flex justify-end">
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {saving ? '保存中...' : '保 存'}
          </button>
        </div>
      </div>
    </div>
  )
}
