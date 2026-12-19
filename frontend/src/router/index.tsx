import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { useAuthStore } from '@/store/authStore'
import { metaPixel } from '@/lib/metaPixel'
const AppShell = lazy(() => import('@/components/layout/AppShell'))

// Loading fallback
function PageLoader() {
  return (
    <div className="flex h-screen items-center justify-center bg-slate-50/50">
      <div className="flex flex-col items-center gap-4">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-sm text-slate-500">Cargando...</p>
      </div>
    </div>
  )
}

// Error fallback component
function RootErrorFallback() {
  return (
    <div className="flex h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
      <div className="max-w-md bg-white p-8 rounded-3xl border border-slate-200 shadow-xl space-y-4">
        <div className="p-3 bg-red-100 text-red-600 rounded-2xl w-fit mx-auto">
          <span className="text-3xl">⚠️</span>
        </div>
        <h2 className="text-xl font-black text-slate-900 tracking-tight">Ocurrió un inconveniente inesperado</h2>
        <p className="text-xs text-slate-500">
          La aplicación experimentó un problema temporal al cargar los datos de esta vista.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs rounded-xl shadow-md transition"
        >
          Reintentar Cargar la Página
        </button>
      </div>
    </div>
  )
}

// Protected route wrapper
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  if (!isAuthenticated) return <Navigate to="/login" replace />
  return <>{children}</>
}

// Lazy pages
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'))
const DashboardPage = lazy(() => import('@/pages/DashboardPage'))
const InformesPage = lazy(() => import('@/pages/ventas/InformesPage'))
const VentasPage = lazy(() => import('@/pages/ventas/VentasPage'))
const PedidosTiendaPage = lazy(() => import('@/pages/ventas/PedidosTiendaPage'))
const PosPage = lazy(() => import('@/pages/ventas/PosPage'))
const PedidoDetailPage = lazy(() => import('@/pages/ventas/PedidoDetailPage'))
const NuevoPedidoPage = lazy(() => import('@/pages/ventas/NuevoPedidoPage'))
const ManualShipmentPage = lazy(() => import('@/components/shipping/ShipmentPanel'))
const ClientesPage = lazy(() => import('@/pages/clientes/ClientesPage'))
const CobranzasPage = lazy(() => import('@/pages/clientes/CobranzasPage'))
const ClienteDetailPage = lazy(() => import('@/pages/clientes/ClienteDetailPage'))
const ProductosPage = lazy(() => import('@/pages/productos/ProductosPage'))
const ProduccionPage = lazy(() => import('@/pages/produccion/ProduccionPage'))
const FilamentosPage = lazy(() => import('@/pages/produccion/FilamentosPage'))
const ImpresorasPage = lazy(() => import('@/pages/produccion/ImpresorasPage'))

// Compras
const ProveedoresPage = lazy(() => import('@/pages/compras/ProveedoresPage'))
const ProveedorDetailPage = lazy(() => import('@/pages/compras/ProveedorDetailPage'))
const ComprasPage = lazy(() => import('@/pages/compras/ComprasPage'))
const NuevaCompraPage = lazy(() => import('@/pages/compras/NuevaCompraPage'))

const TiendaPage = lazy(() => import('@/pages/tienda/TiendaPage'))
const ReturnsPage = lazy(() => import('@/pages/tienda/ReturnsPage'))
const TiendaAdminPage = lazy(() => import('@/pages/tienda/TiendaAdminPage'))
const TiendaBuilderPage = lazy(() => import('@/pages/tienda/TiendaBuilderPage'))
const MediaPage = lazy(() => import('@/pages/media/MediaPage'))
const SocialPlannerPage = lazy(() => import('@/pages/media/SocialPlannerPage'))
const VisitasPage = lazy(() => import('@/pages/analytics/VisitasPage'))
const ConfiguracionPage = lazy(() => import('@/pages/configuracion/ConfiguracionPage'))

function RootEntryPage() {
  const hostname = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : ''
  const isTiendaDomain = (hostname === '3ld.com.ar' || hostname === 'www.3ld.com.ar' || hostname.startsWith('tienda.')) && !hostname.includes('sistema')
  if (isTiendaDomain) {
    return (
      <Suspense fallback={<PageLoader />}>
        <TiendaPage homepage />
      </Suspense>
    )
  }
  return (
    <ProtectedRoute>
      <Suspense fallback={<PageLoader />}>
        <AppShell />
      </Suspense>
    </ProtectedRoute>
  )
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <Suspense fallback={<PageLoader />}>
        <LoginPage />
      </Suspense>
    ),
  },
  {
    path: '/tienda',
    element: (
      <Suspense fallback={<PageLoader />}>
        <TiendaPage />
      </Suspense>
    ),
  },
  {
    path: '/',
    errorElement: <RootErrorFallback />,
    element: (
      <Suspense fallback={<PageLoader />}>
        <RootEntryPage />
      </Suspense>
    ),
    children: [
      { path: 'devoluciones', element: <Suspense fallback={<PageLoader />}><ReturnsPage /></Suspense> },
      {
        index: true,
        element: (
          <Suspense fallback={<PageLoader />}>
            <DashboardPage />
          </Suspense>
        ),
      },
      {
        path: 'dashboard',
        element: (
          <Suspense fallback={<PageLoader />}>
            <DashboardPage />
          </Suspense>
        ),
      },
      {
        path: 'pos',
        element: (
          <Suspense fallback={<PageLoader />}>
            <PosPage />
          </Suspense>
        ),
      },
      {
        path: 'pedidos',
        element: (
          <Suspense fallback={<PageLoader />}>
            <VentasPage />
          </Suspense>
        ),
      },
      {
        path: 'pedidos/tienda',
        element: <Suspense fallback={<PageLoader />}><PedidosTiendaPage /></Suspense>,
      },
      {
        path: 'pedidos/nuevo',
        element: (
          <Suspense fallback={<PageLoader />}>
            <NuevoPedidoPage />
          </Suspense>
        ),
      },

      {
        path: 'pedidos/envios/:ref?',
        element: <Suspense fallback={<PageLoader />}><ManualShipmentPage /></Suspense>,
      },
      {
        path: 'pedidos/:id',
        element: (
          <Suspense fallback={<PageLoader />}>
            <PedidoDetailPage />
          </Suspense>
        ),
      },
      {
        path: 'clientes',
        element: (
          <Suspense fallback={<PageLoader />}>
            <ClientesPage />
          </Suspense>
        ),
      },
      {
        path: 'cobranzas',
        element: (
          <Suspense fallback={<PageLoader />}>
            <CobranzasPage />
          </Suspense>
        ),
      },
      {
        path: 'clientes/:id',
        element: (
          <Suspense fallback={<PageLoader />}>
            <ClienteDetailPage />
          </Suspense>
        ),
      },
      {
        path: 'productos',
        element: (
          <Suspense fallback={<PageLoader />}>
            <ProductosPage />
          </Suspense>
        ),
      },
      {
        path: 'produccion',
        element: (
          <Suspense fallback={<PageLoader />}>
            <ProduccionPage />
          </Suspense>
        ),
      },
      {
        path: 'informes/ventas',
        element: <Suspense fallback={<PageLoader />}><InformesPage /></Suspense>,
      },
      {
        path: 'produccion/consolidada',
        element: <Suspense fallback={<PageLoader />}><VentasPage key="produccion" produccion /></Suspense>,
      },
      {
        path: 'produccion/filamentos',
        element: (
          <Suspense fallback={<PageLoader />}>
            <FilamentosPage />
          </Suspense>
        ),
      },
      {
        path: 'produccion/impresoras',
        element: (
          <Suspense fallback={<PageLoader />}>
            <ImpresorasPage />
          </Suspense>
        ),
      },
      {
        path: 'proveedores',
        children: [
          {
            index: true,
            element: (
              <Suspense fallback={<PageLoader />}>
                <ProveedoresPage />
              </Suspense>
            ),
          },
          {
            path: ':id',
            element: (
              <Suspense fallback={<PageLoader />}>
                <ProveedorDetailPage />
              </Suspense>
            ),
          },
        ],
      },
      {
        path: 'compras',
        children: [
          {
            index: true,
            element: (
              <Suspense fallback={<PageLoader />}>
                <ComprasPage />
              </Suspense>
            ),
          },
          {
            path: 'nueva',
            element: (
              <Suspense fallback={<PageLoader />}>
                <NuevaCompraPage />
              </Suspense>
            ),
          },
        ],
      },

      {
        path: 'tienda-admin',
        element: (
          <Suspense fallback={<PageLoader />}>
            <TiendaAdminPage />
          </Suspense>
        ),
      },
      {
        path: 'tienda-builder',
        element: (
          <Suspense fallback={<PageLoader />}>
            <TiendaBuilderPage />
          </Suspense>
        ),
      },
      {
        path: 'multimedia',
        element: (
          <Suspense fallback={<PageLoader />}>
            <MediaPage />
          </Suspense>
        ),
      },
      {
        path: 'redes',
        element: (
          <Suspense fallback={<PageLoader />}>
            <SocialPlannerPage />
          </Suspense>
        ),
      },
      {
        path: 'visitas',
        element: (
          <Suspense fallback={<PageLoader />}>
            <VisitasPage />
          </Suspense>
        ),
      },
      {
        path: 'analytics',
        element: (
          <Suspense fallback={<PageLoader />}>
            <VisitasPage />
          </Suspense>
        ),
      },
      {
        path: 'configuracion',
        element: (
          <Suspense fallback={<PageLoader />}>
            <ConfiguracionPage />
          </Suspense>
        ),
      },
    ],
  },
  {
    path: '/tienda',
    element: (
      <Suspense fallback={<PageLoader />}>
        <TiendaPage />
      </Suspense>
    ),
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
])

// Seguimiento automático de navegación interna SPA en Meta Pixel
router.subscribe((state) => {
  if (typeof window !== 'undefined' && state?.location) {
    metaPixel.pageView(window.location.origin + state.location.pathname + (state.location.search || ''));
  }
});
