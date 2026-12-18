import { Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { lazy, Suspense, useState, useEffect } from 'react'
import Layout from './components/Layout'
import ResponsivePage from './components/ResponsivePage'

// 路由级懒加载：各页面按访问动态加载
const Login = lazy(() => import('./pages/Login'))

// Desktop pages
const DesktopDashboard = lazy(() => import('./pages/dashboard/DesktopDashboard'))
const DesktopShops = lazy(() => import('./pages/shops/DesktopShops'))
const DesktopVisitors = lazy(() => import('./pages/visitors/DesktopVisitors'))
const DesktopTransactions = lazy(() => import('./pages/transactions/DesktopTransactions'))
const DesktopRanking = lazy(() => import('./pages/rankings/DesktopRanking'))
const DesktopStats = lazy(() => import('./pages/stats/DesktopStats'))
const DesktopSuppliers = lazy(() => import('./pages/suppliers/DesktopSuppliers'))
// Products desktop still uses original component during migration
const DesktopProducts = lazy(() => import('./pages/Products'))
const DesktopLabelTrend = lazy(() => import('./pages/label-trend/DesktopLabelTrend'))
const DailyProducts = lazy(() => import('./pages/daily-products'))
const Album = lazy(() => import('./pages/album'))
const Transfer = lazy(() => import('./pages/transfer'))
const Accounts = lazy(() => import('./pages/accounts'))
const Settings = lazy(() => import('./pages/settings'))

// Mobile pages
const MobileDashboard = lazy(() => import('./pages/dashboard/MobileDashboard'))
const MobileShops = lazy(() => import('./pages/shops/MobileShops'))
const MobileVisitors = lazy(() => import('./pages/visitors/MobileVisitors'))
const MobileTransactions = lazy(() => import('./pages/transactions/MobileTransactions'))
const MobileRanking = lazy(() => import('./pages/rankings/MobileRanking'))
const MobileStats = lazy(() => import('./pages/stats/MobileStats'))
const MobileSuppliers = lazy(() => import('./pages/suppliers/MobileSuppliers'))
const MobileProducts = lazy(() => import('./pages/products/MobileProducts'))
const MobileLabelTrend = lazy(() => import('./pages/label-trend/MobileLabelTrend'))

import { api, setNavigateToLogin, type MeResponse } from './lib/api'

function PageLoading() {
  return <div className="flex items-center justify-center py-12 text-gray-400">加载中...</div>
}

function AppContent() {
  const navigate = useNavigate()
  const [isLoggedIn, setIsLoggedIn] = useState(!!localStorage.getItem('token'))
  const [checking, setChecking] = useState(true)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [meLoaded, setMeLoaded] = useState(false)

  useEffect(() => {
    setNavigateToLogin(() => {
      setMe(null)
      setMeLoaded(false)
      setIsLoggedIn(false)
      navigate('/login', { replace: true })
    })
  }, [navigate])

  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'token' && !e.newValue) {
        setIsLoggedIn(false)
      }
    }

    const checkToken = () => {
      const token = localStorage.getItem('token')
      if (!token && isLoggedIn) {
        setIsLoggedIn(false)
        navigate('/login', { replace: true })
      }
    }

    window.addEventListener('storage', handleStorageChange)
    const tokenCheckInterval = setInterval(checkToken, 1000)

    return () => {
      window.removeEventListener('storage', handleStorageChange)
      clearInterval(tokenCheckInterval)
    }
  }, [isLoggedIn, navigate])

  useEffect(() => {
    const token = localStorage.getItem('token')
    setIsLoggedIn(!!token)
    setChecking(false)
  }, [])

  useEffect(() => {
    if (!isLoggedIn) return
    let cancelled = false
    api.getMe()
      .then((res) => { if (!cancelled) setMe(res) })
      .catch(() => {})
      .finally(() => { if (!cancelled) setMeLoaded(true) })
    return () => { cancelled = true }
  }, [isLoggedIn])

  if (checking) return <div className="flex items-center justify-center h-screen">加载中...</div>

  if (!isLoggedIn) {
    return (
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/login" element={<Login onLogin={() => setIsLoggedIn(true)} />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    )
  }

  return (
    <Layout isSuperAdmin={!!me?.user.is_super_admin} onLogout={() => { localStorage.removeItem('token'); setMe(null); setMeLoaded(false); setIsLoggedIn(false) }}>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<ResponsivePage desktop={<DesktopDashboard />} mobile={<MobileDashboard />} />} />
          <Route path="/shops" element={<ResponsivePage desktop={<DesktopShops />} mobile={<MobileShops />} />} />
          <Route path="/products" element={<ResponsivePage desktop={<DesktopProducts />} mobile={<MobileProducts />} />} />
          <Route path="/daily-products" element={<DailyProducts />} />
          <Route path="/album" element={<Album />} />
          <Route path="/transfer" element={<Transfer />} />
          <Route path="/label-trend" element={<ResponsivePage desktop={<DesktopLabelTrend />} mobile={<MobileLabelTrend />} />} />
          <Route path="/product-ranking" element={<ResponsivePage desktop={<DesktopRanking />} mobile={<MobileRanking />} />} />
          <Route path="/visitors" element={<ResponsivePage desktop={<DesktopVisitors />} mobile={<MobileVisitors />} />} />
          <Route path="/transactions" element={<ResponsivePage desktop={<DesktopTransactions />} mobile={<MobileTransactions />} />} />
          <Route path="/suppliers" element={<ResponsivePage desktop={<DesktopSuppliers />} mobile={<MobileSuppliers />} />} />
          <Route path="/stats" element={<ResponsivePage desktop={<DesktopStats />} mobile={<MobileStats />} />} />
          <Route path="/settings" element={<Settings />} />
          <Route
            path="/accounts"
            element={!meLoaded ? <div className="text-center py-12 text-gray-400">加载中...</div> : me?.user.is_super_admin ? <Accounts /> : <Navigate to="/" replace />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  )
}

function App() {
  return <AppContent />
}

export default App
