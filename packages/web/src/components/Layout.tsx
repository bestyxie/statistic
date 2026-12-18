import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Agentation } from 'agentation'
import { ImagePreviewProvider } from './mobile/MobileImagePreview'

interface LayoutProps {
  onLogout: () => void
  isSuperAdmin?: boolean
  children: React.ReactNode
}

const navItems = [
  { to: '/', label: '仪表盘' },
  { to: '/shops', label: '店铺管理' },
  { to: '/products', label: '商品管理' },
  { to: '/daily-products', label: '当日刷新' },
  { to: '/album', label: '相册' },
  { to: '/transfer', label: '搬运' },
  { to: '/visitors', label: '访客列表' },
  { to: '/transactions', label: '成交明细' },
  { to: '/suppliers', label: '供应商' },
  { to: '/data-entry', label: '数据录入' },
  { to: '/stats', label: '数据查询' },
  { to: '/settings', label: '凭证设置' },
]

export default function Layout({ onLogout, isSuperAdmin = false, children }: LayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const items = isSuperAdmin ? [...navItems, { to: '/accounts', label: '账号管理' }] : navItems

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Desktop left sidebar */}
      <aside className="hidden sm:flex fixed inset-y-0 left-0 z-20 w-44 flex-col bg-white border-r border-gray-200">
        <div className="flex h-14 shrink-0 items-center px-5 border-b border-gray-100">
          <span className="text-lg font-bold text-gray-800">电商统计</span>
        </div>
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `block px-3 py-2 text-sm font-medium rounded-md transition-colors ${
                  isActive
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="shrink-0 p-3 border-t border-gray-100">
          <button
            onClick={onLogout}
            className="w-full text-left text-sm text-gray-500 hover:text-gray-700 px-3 py-2 rounded-md hover:bg-gray-50"
          >
            退出
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <nav className="sm:hidden bg-white border-b border-gray-200">
        <div className="px-4">
          <div className="flex justify-between h-14">
            <div className="flex items-center">
              <span className="text-lg font-bold text-gray-800">电商统计</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMenuOpen(!menuOpen)}
                className="p-2 rounded-md text-gray-600 hover:bg-gray-100"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  {menuOpen ? (
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  ) : (
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                  )}
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile dropdown menu */}
        {menuOpen && (
          <div className="border-t border-gray-100 bg-white pb-2">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `block px-4 py-2.5 text-sm font-medium ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            <button
              onClick={onLogout}
              className="block w-full text-left px-4 py-2.5 text-sm font-medium text-gray-500 hover:bg-gray-50"
            >
              退出
            </button>
          </div>
        )}
      </nav>

      <main className="sm:pl-44">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          <ImagePreviewProvider>
            {children}
          </ImagePreviewProvider>
        </div>
      </main>

      <Agentation />
    </div>
  )
}
