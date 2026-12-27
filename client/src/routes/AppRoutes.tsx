import { Route, Routes } from 'react-router-dom'
import { SiteLayout } from '../components/layout/SiteLayout'
import { ComingSoonPage } from '../pages/ComingSoonPage'
import { LandingPage } from '../pages/LandingPage'
import { NotFoundPage } from '../pages/NotFoundPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route index element={<LandingPage />} />
        <Route path="login" element={<ComingSoonPage title="Login" />} />
        <Route path="register" element={<ComingSoonPage title="Registration" />} />
        <Route path="dashboard" element={<ComingSoonPage title="Dashboard" />} />
        <Route path="privacy" element={<ComingSoonPage title="Privacy" />} />
        <Route path="terms" element={<ComingSoonPage title="Terms" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
