import { useCallback, useEffect, useState } from 'react'
import { api, type AccountListItem } from '../../lib/api'
import Modal from '../../components/ui/Modal'
import { useMessage } from '../../components/ui/useMessage'

type ModalState =
  | { mode: 'create' }
  | { mode: 'rename'; account: AccountListItem }
  | { mode: 'reset'; account: AccountListItem }
  | null

export default function Accounts() {
  const message = useMessage()
  const [accounts, setAccounts] = useState<AccountListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<ModalState>(null)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(() => {
    api.getAccounts()
      .then((res) => {
        setAccounts(res)
        setError('')
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const openCreate = () => {
    setName('')
    setUsername('')
    setPassword('')
    setFormError('')
    setModal({ mode: 'create' })
  }

  const openRename = (account: AccountListItem) => {
    setName(account.name)
    setFormError('')
    setModal({ mode: 'rename', account })
  }

  const openReset = (account: AccountListItem) => {
    setPassword('')
    setFormError('')
    setModal({ mode: 'reset', account })
  }

  const closeModal = () => {
    if (!submitting) setModal(null)
  }

  const submit = async () => {
    if (!modal) return
    setSubmitting(true)
    setFormError('')
    try {
      if (modal.mode === 'create') {
        await api.createAccount({ name, username, password })
        message.success('账号创建成功')
      } else if (modal.mode === 'rename') {
        await api.updateAccount(modal.account.id, name)
        message.success('账号名已更新')
      } else {
        await api.resetAccountPassword(modal.account.id, password)
        message.success('密码已重置')
      }
      setModal(null)
      setLoading(true)
      load()
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setSubmitting(false)
    }
  }

  const toggleDisabled = async (account: AccountListItem) => {
    try {
      await api.toggleAccountDisabled(account.id)
      message.success(account.disabled ? '账号已启用' : '账号已停用')
      setLoading(true)
      load()
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '操作失败')
    }
  }

  const canSubmit = modal?.mode === 'create'
    ? name.trim() !== '' && username.trim() !== '' && password !== ''
    : modal?.mode === 'rename'
      ? name.trim() !== ''
      : password !== ''

  const title = modal?.mode === 'create' ? '新建账号' : modal?.mode === 'rename' ? '修改账号名' : '重置密码'

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">账号管理</h1>
        <button onClick={openCreate} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-sm">
          新建账号
        </button>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        {loading ? (
          <p className="text-center py-12 text-gray-400">加载中...</p>
        ) : error ? (
          <p className="text-center py-12 text-red-500">{error}</p>
        ) : accounts.length === 0 ? (
          <p className="text-center py-12 text-gray-400">暂无账号</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left py-3 px-5 text-gray-500 font-medium">账号名</th>
                  <th className="text-left py-3 px-5 text-gray-500 font-medium">登录用户名</th>
                  <th className="text-left py-3 px-5 text-gray-500 font-medium">状态</th>
                  <th className="text-left py-3 px-5 text-gray-500 font-medium">创建时间</th>
                  <th className="text-right py-3 px-5 text-gray-500 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-3 px-5 font-medium text-gray-800">
                      {a.name}
                      {a.is_super_admin ? (
                        <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-600">超级管理员</span>
                      ) : null}
                    </td>
                    <td className="py-3 px-5 text-gray-600">{a.username || '-'}</td>
                    <td className="py-3 px-5">
                      <span className={`rounded-full px-2 py-0.5 text-xs ${a.disabled ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
                        {a.disabled ? '已停用' : '正常'}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-gray-500 whitespace-nowrap">{a.created_at}</td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button onClick={() => openRename(a)} className="text-blue-600 hover:text-blue-800 mr-3">改名</button>
                      <button onClick={() => openReset(a)} className="text-orange-600 hover:text-orange-800 mr-3">重置密码</button>
                      {!a.is_super_admin && (
                        <button onClick={() => toggleDisabled(a)} className={a.disabled ? 'text-green-600 hover:text-green-800' : 'text-red-600 hover:text-red-800'}>
                          {a.disabled ? '启用' : '停用'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && (
        <Modal open onClose={closeModal} size="sm" disableClose>
          <div className="p-5">
            <h3 className="text-base font-bold text-gray-800 mb-4">{title}</h3>
            <div className="space-y-3">
              {(modal.mode === 'create' || modal.mode === 'rename') && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">账号名</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={submitting}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
              {modal.mode === 'create' && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">登录用户名</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
              {(modal.mode === 'create' || modal.mode === 'reset') && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    {modal.mode === 'create' ? '初始密码' : '新密码'}
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}
            </div>
            {formError && <p className="text-xs text-red-500 mt-2">{formError}</p>}
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={closeModal} disabled={submitting}
                className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40">取 消</button>
              <button onClick={submit} disabled={!canSubmit || submitting}
                className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed">
                {submitting ? '处理中...' : '确 定'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
