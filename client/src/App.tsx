import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import './App.css'
import { useAuth } from './auth.tsx'
import { Layout } from './components/Layout.tsx'
import { RequireRole } from './components/RequireRole.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { MenuPage } from './pages/MenuPage.tsx'
import { CashierPage } from './pages/CashierPage.tsx'
import { KitchenPage } from './pages/KitchenPage.tsx'
import { StaffPage } from './pages/StaffPage.tsx'
import { TablesPage } from './pages/TablesPage.tsx'

// The summary page uses a big chart library, so it's only downloaded when opened
// ("lazy loading"). The other pages stay small and fast.
const SummaryPage = lazy(() => import('./pages/SummaryPage.tsx').then((m) => ({ default: m.SummaryPage })))

// After login, send each person to their own start page.
function HomeRedirect() {
  const { staff } = useAuth()
  if (staff?.role === 'CASHIER') return <Navigate to="/cashier" replace />
  if (staff?.role === 'KITCHEN') return <Navigate to="/kitchen" replace />
  return <Navigate to="/admin/staff" replace />
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Everything below needs a login. roles={[]} means admins only. */}
      <Route
        element={
          <RequireRole roles={['CASHIER', 'KITCHEN']}>
            <Layout />
          </RequireRole>
        }
      >
        <Route index element={<HomeRedirect />} />
        <Route
          path="cashier"
          element={
            <RequireRole roles={['CASHIER']}>
              <CashierPage />
            </RequireRole>
          }
        />
        <Route
          path="kitchen"
          element={
            <RequireRole roles={['KITCHEN']}>
              <KitchenPage />
            </RequireRole>
          }
        />
        <Route
          path="tables"
          element={
            <RequireRole roles={['CASHIER']}>
              <TablesPage />
            </RequireRole>
          }
        />
        <Route
          path="menu"
          element={
            <RequireRole roles={['CASHIER', 'KITCHEN']}>
              <MenuPage />
            </RequireRole>
          }
        />
        <Route
          path="summary"
          element={
            <RequireRole roles={['CASHIER']}>
              <Suspense fallback={<p>Loading…</p>}>
                <SummaryPage />
              </Suspense>
            </RequireRole>
          }
        />
        <Route
          path="admin/staff"
          element={
            <RequireRole roles={[]}>
              <StaffPage />
            </RequireRole>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
