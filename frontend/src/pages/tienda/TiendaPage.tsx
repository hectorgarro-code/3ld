import { flushSync } from 'react-dom';
import { LOCAL_COVERAGE, requiresPersonalization, personalizationSummary } from '@/lib/storePurchase';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ShoppingCart,
  Search,
  Plus,
  X,
  Truck,
  CreditCard,
  MessageCircle,
  Layers,
  ChevronLeft,
  ChevronRight,
  Filter,
  Sparkles,
  Package,
  Trash2,
  ArrowRight,
  ShieldCheck,
  Zap,
  MapPin,
  ExternalLink,
  Store,
  Menu,
  Star,
  Share2,
  Printer,
  Download,
  Headset,
  Loader2
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useCartStore, type CartItem } from '@/store/cartStore';
import { finishCheckout, getCheckoutKey } from '@/lib/checkout-attempt'
import api from '@/lib/api';
import { optimizeImagesForPrint } from '@/lib/imageOptimization';
import { CustomerShareModal } from '@/components/tienda/CustomerShareModal';
import { ProductStoreDetailModal } from '@/components/tienda/ProductStoreDetailModal';
import { getThumbnailUrl } from '@/lib/utils';
import { DeliveryEstimate } from '@/components/tienda/DeliveryEstimate';
import { FreeShippingProgress } from '@/components/tienda/FreeShippingProgress';
import { WhatsAppOrderReview } from '@/components/tienda/WhatsAppOrderReview';
import type { DeliveryData } from '@/components/shipping/DeliveryFields';
import { PROVINCIAS_CORREO_ARG } from '@/lib/correoArgentino';
import { LOCAL_FREE_SHIPPING_THRESHOLD } from '@/lib/freeShipping';
import { getKitFigureCount, formatWhatsAppCartLine } from '@/lib/productKit';
const TiendaStoriesModal = React.lazy(() => import('@/components/tienda/TiendaStoriesModal').then(m => ({ default: m.TiendaStoriesModal })));
import {
  trackPageView,
  trackViewProduct,
  trackAddToCart,
  trackWhatsAppClick,
  trackQuoteClick,
  trackEvent,
  getCheckoutAnalyticsIdentity,
} from '@/lib/analyticsTracker';
import { metaPixel } from '@/lib/metaPixel';
import { ecommerceTracking } from '@/lib/ecommerceTracking';

export type { CartItem };

export interface Category {
  id: string;
  name: string;
  icon: string;
  image?: string | null;
  subcategories: string[];
  category_ids?: number[];
  subcategory_ids?: Record<string, number[]>;
  es_destacada?: boolean;
  productos_count?: number;
}

export interface StoreProduct {
  id: string | number;
  title: string;
  category: string;
  tipo?: string;
  subcategory?: string;
  subcategoria?: string;
  secondaryCategory?: string;
  categoria_id?: number | string | null;
  categoria_secundaria_id?: number | string | null;
  price: number;
  oldPrice?: number | null;
  stock_actual?: number | string;
  stockStatus: 'ready' | 'custom' | string;
  image: string;
  images?: string[];
  colors?: (string | { name: string; hex: string })[];
  figuras_por_kit?: number | null;
  piezas?: { id: string; producto_id?: number | string; nombre: string; precio: number; precio_costo?: number; precio_original?: number; cantidad?: number; medidas?: string; imagen_url?: string }[];
  precios_cantidad?: { cantidad: number; precio: number }[] | string;
  description: string;
  weightGrams?: number;
  size?: string;
  es_destacado?: boolean | number;
  seo_title?: string;
  seo_description?: string;
}

export const isProductInStock = (p?: { stockStatus?: string; stock_actual?: number | string } | null): boolean => {
  if (!p) return false;
  if (p.stock_actual !== undefined && p.stock_actual !== null && Number(p.stock_actual) <= 0) {
    return false;
  }
  return p.stockStatus === 'ready';
};

const INITIAL_CATEGORIES: Category[] = [
  { id: 'all', name: 'Todo el Catálogo', icon: '✨', subcategories: [] },
  { id: 'cortantes', name: 'Cortantes & Repostería', icon: '🍪', subcategories: ['Todos', 'Navidad', 'Pokémon', 'Cumpleaños', 'Disney', 'Animales'] },
  { id: 'ceramica', name: 'Herramientas Cerámica', icon: '🏺', subcategories: ['Todos', 'Sellos con mango', 'Texturizadores', 'Desbastadores'] },
  { id: 'didacticos', name: 'Didácticos Montessori', icon: '🧩', subcategories: ['Todos', 'STEAM', 'Motricidad Fina', 'Rutinas Visuales'] },
  { id: 'moldes', name: 'Moldes & Macetas', icon: '🪴', subcategories: ['Todos', 'Macetas Geométricas', 'Moldes Yeso/Cemento'] },
  { id: 'figuras', name: 'Figuras & Dummy 13', icon: '🤖', subcategories: ['Todos', 'Universo Dummy 13', 'Articulados'] },
  { id: 'personalizados', name: 'Llaveros & Logos', icon: '🏷️', subcategories: ['Todos', 'Comercios', 'Eventos', 'Vinchas'] }
];

const INITIAL_PRODUCTS: StoreProduct[] = [
  {
    id: 'p-1',
    title: 'Cortante para galletitas NERF',
    category: 'cortantes',
    subcategory: 'Cumpleaños',
    price: 8000,
    oldPrice: null,
    stockStatus: 'ready',
    image: 'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?w=500&auto=format&fit=crop&q=60',
    description: 'Cortante y marcador con filo biselado de 0.8mm para cortes precisos en masa, fondant o porcelana fría.',
    weightGrams: 45,
    size: '8.5 x 4.5 cm'
  },
  {
    id: 'p-2',
    title: 'Kit Cortadores Navideños (Set x5)',
    category: 'cortantes',
    subcategory: 'Navidad',
    price: 9999,
    oldPrice: 12000,
    stockStatus: 'ready',
    image: 'https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=500&auto=format&fit=crop&q=60',
    description: 'Incluye Árbol, Bota navideña, Muñeco de nieve, Estrella y Galleta de jengibre en caja de presentación.',
    weightGrams: 180,
    size: '7 a 9 cm c/u'
  },
  {
    id: 'p-3',
    title: 'Sello Texturizador Floral para Arcilla',
    category: 'ceramica',
    subcategory: 'Texturizadores',
    price: 4500,
    oldPrice: null,
    stockStatus: 'ready',
    image: 'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=500&auto=format&fit=crop&q=60',
    description: 'Mango ergonómico antiadherente. Crea relieves detallados en piezas de cerámica antes del bizcochado.',
    weightGrams: 60,
    size: '6 x 6 cm'
  },
  {
    id: 'p-4',
    title: 'Juego Didáctico de Motricidad Fina',
    category: 'didacticos',
    subcategory: 'Motricidad Fina',
    price: 14500,
    oldPrice: 16500,
    stockStatus: 'custom',
    image: 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?w=500&auto=format&fit=crop&q=60',
    description: 'Tablero encastrable con piezas ergonómicas libres de aristas cortantes. Fomenta el agarre tipo pinza.',
    weightGrams: 320,
    size: '20 x 15 cm'
  },
  {
    id: 'p-5',
    title: 'Figura Articulada Universo Dummy 13',
    category: 'figuras',
    subcategory: 'Universo Dummy 13',
    price: 12000,
    oldPrice: null,
    stockStatus: 'ready',
    image: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=500&auto=format&fit=crop&q=60',
    description: '100% articulada con esqueleto resistente en PETG y coraza en PLA. Incluye set de 3 pares de manos intercambiables.',
    weightGrams: 90,
    size: '14 cm alto'
  },
  {
    id: 'p-6',
    title: 'Molde 2 Piezas Maceta Geométrica',
    category: 'moldes',
    subcategory: 'Macetas Geométricas',
    price: 11500,
    oldPrice: null,
    stockStatus: 'custom',
    image: 'https://images.unsplash.com/photo-1485955900006-10f4d324d411?w=500&auto=format&fit=crop&q=60',
    description: 'Molde con guías de encastre rápido para colado de cemento y yeso. No requiere desmoldantes abrasivos.',
    weightGrams: 280,
    size: '10 cm diám x 9 cm'
  }
];

const AVAILABLE_COLORS = [
  { name: 'Negro Mate', hex: '#1e293b' },
  { name: 'Blanco Puro', hex: '#f8fafc' },
  { name: 'Rojo Carmesí', hex: '#ef4444' },
  { name: 'Azul Cyan 3LD', hex: '#06b6d4' },
  { name: 'Dorado Seda', hex: '#eab308' },
  { name: 'Verde Pastel', hex: '#10b981' }
];


const hasValidSize = (size?: string | null) => {
  if (!size) return false;
  const s = String(size).trim().toLowerCase();
  if (!s || s === '0' || s === '0x0' || s === '0x0x0' || s === '0 x 0 x 0' || s === '0 x 0' || s === '0.0 x 0.0 x 0.0') return false;
  return true;
};

const CATALOG_BATCH_SIZE = 24;

const StorefrontHome = React.lazy(() => import('@/components/tienda/StorefrontHome'));

export default function TiendaPage({ homepage = false }: { homepage?: boolean }) {
  const [opensOnHome] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return homepage && !['categoria', 'subcategoria', 'buscar', 'producto'].some(key => params.has(key));
  });
  // Data Fetching con React Query y caché instantáneo en LocalStorage
  const { data: products = [], isLoading: isLoadingProducts } = useQuery<StoreProduct[]>({
    queryKey: ['tienda-productos-publicos'],
    queryFn: async () => {
      const res = await api.get('/tienda/productos');
      const list = (res.data?.success && Array.isArray(res.data.data)) ? res.data.data : [];
      try {
        localStorage.setItem('3ld_cached_products', JSON.stringify(list));
      } catch {}
      return list;
    },
    initialData: () => {
      try {
        const cached = localStorage.getItem('3ld_cached_products');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
      return undefined;
    },
    initialDataUpdatedAt: 0,
    staleTime: 1000 * 10, // 10s para frescura inmediata
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  const { data: rawCategories = [] } = useQuery({
    queryKey: ['tienda-categorias-publicas'],
    queryFn: async () => {
      const res = await api.get('/tienda/categorias');
      const list = (res.data?.data && Array.isArray(res.data.data)) ? res.data.data : [];
      try {
        localStorage.setItem('3ld_cached_categories', JSON.stringify(list));
      } catch {}
      return list;
    },
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const categories = useMemo<Category[]>(() => {
    const allCat: Category = { id: 'all', name: 'Todo el Catálogo', icon: '✨', subcategories: [] };
    const loadedProducts = products;

    if (rawCategories && rawCategories.length > 0) {
      const dynamicCats = rawCategories
        .map((c: any) => {
          const catName = c.nombre || c.name || '';
          const count = Number(c.productos_count) || 0;
          return {
            id: catName,
            name: catName,
            icon: c.icono || c.icon || '✨',
            image: c.image || c.imagen_url || c.imagen || null,
            subcategories: c.subcategories || [],
            category_ids: c.category_ids,
            subcategory_ids: c.subcategory_ids,
            es_destacada: Boolean(c.es_destacada),
            productos_count: count
          };
        })
        .filter((category: Category) => (category.productos_count ?? 0) > 0);

      // Asegurar que las categorías destacadas siempre queden al principio de la lista
      dynamicCats.sort((a: Category, b: Category) => {
        if (a.es_destacada && !b.es_destacada) return -1;
        if (!a.es_destacada && b.es_destacada) return 1;
        return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
      });
      return [allCat, ...dynamicCats];
    }

    if (loadedProducts.length > 0) {
      const uniqueCats = Array.from(new Set(loadedProducts.map((p: any) => p.category).filter(Boolean))) as string[];
      const dynamicCats = uniqueCats.map((catName) => {
        const firstWithImg = loadedProducts.find((p: any) => p.category === catName && (p.image || (p.images && p.images[0])));
        return {
          id: catName,
          name: catName,
          icon: '📦',
          image: firstWithImg?.image || (firstWithImg?.images && firstWithImg.images[0]) || null,
          subcategories: [],
          es_destacada: false,
          productos_count: loadedProducts.filter((p: any) => p.category === catName).length
        };
      });
      return [allCat, ...dynamicCats];
    }

    return [allCat];
  }, [rawCategories, products]);

  const { cart, addToCart: storeAddToCart, updateCartQty, removeCartItem, clearCart, applyQuote } = useCartStore();

  // Navigation & Filtering
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedSubcategory, setSelectedSubcategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const showHome = opensOnHome && !searchQuery.trim();
  const startShopping = () => {
    if (!opensOnHome && /^(?:(?:www\.)?3ld\.com\.ar$|tienda\.)/i.test(window.location.hostname)) {
      window.location.assign('/');
      return;
    }
    setSelectedCategory('all');
    setSelectedSubcategory('all');
    setSearchQuery('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const updateStoreSearch = (value: string) => {
    if (showHome && value.trim()) window.scrollTo({ top: 0 });
    setSearchQuery(value);
  };
  const [stockFilter, setStockFilter] = useState('all'); // all, ready, custom
  const [catalogBatch, setCatalogBatch] = useState({ filterKey: '', limit: CATALOG_BATCH_SIZE });
  const [sortOption, setSortOption] = useState('featured');

  // Modals & Notifications
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isWhatsAppReviewOpen, setIsWhatsAppReviewOpen] = useState(false);
  const [whatsAppNotes, setWhatsAppNotes] = useState(() => {
    try {
      return cart.length > 0 ? (localStorage.getItem('3ld_whatsapp_order_notes') || '').slice(0, 500) : '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    if (cart.length === 0) setWhatsAppNotes('');
    try {
      if (cart.length > 0 && whatsAppNotes) {
        localStorage.setItem('3ld_whatsapp_order_notes', whatsAppNotes);
      } else {
        localStorage.removeItem('3ld_whatsapp_order_notes');
      }
    } catch {
      // El pedido sigue funcionando si el navegador no permite guardar el borrador.
    }
  }, [cart.length, whatsAppNotes]);
  const [isStoriesOpen, setIsStoriesOpen] = useState(false);
  const [favorites, setFavorites] = useState<(string | number)[]>(() => {
    try {
      const saved = localStorage.getItem('3ld_tienda_favoritos');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const toggleFavorite = (productId: string | number) => {
    setFavorites((prev) => {
      const exists = prev.includes(productId);
      const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      try {
        localStorage.setItem('3ld_tienda_favoritos', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const [activeProductModal, setActiveProductModal] = useState<StoreProduct | null>(null);
  const [socialShareProduct, setSocialShareProduct] = useState<StoreProduct | null>(null);
  const [modalActiveImage, setModalActiveImage] = useState<string | null>(null);
  const [isQuoteModalOpen, setIsQuoteModalOpen] = useState(false);
  const [isMobileCatMenuOpen, setIsMobileCatMenuOpen] = useState(false);
  const [modalSelectedColor, setModalSelectedColor] = useState('');
  const [modalSelectedPiezas, setModalSelectedPiezas] = useState<Record<string, boolean>>({});
  const [toastMessage, setToastMessage] = useState<{ text: string; type: string } | null>(null);

  useEffect(() => {
    if (activeProductModal && activeProductModal.piezas && activeProductModal.piezas.length > 0) {
      const initialMap: Record<string, boolean> = {};
      // Por defecto tildar solo la primera pieza para evitar distorsionar el precio total
      const first = activeProductModal.piezas[0];
      if (first) {
        initialMap[first.id || first.nombre] = true;
      }
      setModalSelectedPiezas(initialMap);
    } else {
      setModalSelectedPiezas({});
    }
  }, [activeProductModal]);

  useEffect(() => {
    if (activeProductModal && products.length > 0) {
      const refreshed = products.find((p) => String(p.id) === String(activeProductModal.id));
      if (refreshed && JSON.stringify(refreshed.piezas) !== JSON.stringify(activeProductModal.piezas)) {
        setActiveProductModal(refreshed);
      }
    }
  }, [products]);

  const calculatedModalPrice = useMemo(() => {
    if (!activeProductModal) return 0;
    if (activeProductModal.piezas && activeProductModal.piezas.length > 0) {
      const selectedList = activeProductModal.piezas.filter(p => modalSelectedPiezas[p.id || p.nombre]);
      if (selectedList.length > 0) {
        return selectedList.reduce((sum, p) => sum + (Number(p.precio) || 0), 0);
      }
      return 0;
    }
    return activeProductModal.price;
  }, [activeProductModal, modalSelectedPiezas]);

  const openProductModal = (product: StoreProduct) => {
    setActiveProductModal(product);
    setModalActiveImage(product.image);
    trackViewProduct(product);

    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.get('producto') !== String(product.id)) {
      currentUrl.searchParams.set('producto', String(product.id));
      window.history.pushState(
        { modal: 'producto', id: product.id },
        '',
        currentUrl.pathname + currentUrl.search + currentUrl.hash
      );
    }
  };

  const closeProductModal = () => {
    setActiveProductModal(null);
    setModalActiveImage(null);
    setModalSelectedColor('');

    if (window.history.state?.modal === 'producto') {
      window.history.back();
    } else {
      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.has('producto')) {
        currentUrl.searchParams.delete('producto');
        const newSearch = currentUrl.searchParams.toString();
        window.history.replaceState(
          window.history.state,
          '',
          currentUrl.pathname + (newSearch ? `?${newSearch}` : '') + currentUrl.hash
        );
      }
    }
  };

  // Shipping & Delivery Method
  const [deliveryMethod, setDeliveryMethod] = useState<'pickup' | 'shipping'>(() => {
    try {
      return cart.length > 0 && localStorage.getItem('3ld_delivery_method') === 'shipping' ? 'shipping' : 'pickup';
    } catch {
      return 'pickup';
    }
  });
  useEffect(() => {
    if (cart.length === 0) setDeliveryMethod('pickup');
    try {
      if (cart.length > 0) {
        localStorage.setItem('3ld_delivery_method', deliveryMethod);
      } else {
        localStorage.removeItem('3ld_delivery_method');
      }
    } catch {
      // La selección sigue disponible aunque no se pueda guardar en este navegador.
    }
  }, [cart.length, deliveryMethod]);
  const localDeliveryPostalCodes = ['7104','7105','7106','7107','7108','7109','7111','7112','7113'];
  const [postalCode, setPostalCode] = useState(() => {
    try {
      return cart.length > 0 ? (localStorage.getItem('3ld_delivery_postal_code') || '').slice(0, 10) : '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    if (cart.length === 0) setPostalCode('');
    try {
      if (cart.length > 0 && postalCode.trim()) {
        localStorage.setItem('3ld_delivery_postal_code', postalCode.trim());
      } else {
        localStorage.removeItem('3ld_delivery_postal_code');
      }
    } catch {
      // El cálculo manual sigue disponible sin almacenamiento local.
    }
  }, [cart.length, postalCode]);
  type CheckoutShipping = {
    cost: number;
    service: string;
    provider: 'pickup' | 'local' | 'correo';
    expires_at?: number;
    days_min?: number;
    days_max?: number;
  };
  const destination = postalCode.trim();
  const validPostalCode = /^[0-9]{4}$/.test(destination);
  const isLocalDestination = localDeliveryPostalCodes.includes(destination);
  const [correoEnabled, setCorreoEnabled] = useState(false);
  const [preferCorreo, setPreferCorreo] = useState(false);
  const shippingProvider = isLocalDestination && !preferCorreo ? 'local' : 'correo';
  const isOutsideDeliveryArea = validPostalCode && !isLocalDestination && !correoEnabled;
  const checkoutItems = useMemo(() => cart.map(item => ({
    id: item.id,
    quantity: item.qty,
    color: item.color,
    selected_piece_ids: item.selectedPieceIds || [],
  })), [cart]);
  const personalizationNotes = cart.map(personalizationSummary).filter(Boolean).join('\n');
  const hasPendingPersonalization = cart.some(item => requiresPersonalization(item.title) && !item.personalizedName);
  const quoteProductShipping = async (postalCode: string, selection: typeof checkoutItems | (typeof checkoutItems)[number]) => {
    const provider = localDeliveryPostalCodes.includes(postalCode) ? 'local' : 'correo';
    if (provider === 'correo' && !correoEnabled) throw new Error('Envío fuera de cobertura. Podés consultar por WhatsApp.');
    const { data } = await api.post('/tienda/checkout/cotizar', {
      items: Array.isArray(selection) ? selection : [selection],
      envio: { method: 'shipping', provider, postal_code: postalCode },
    });
    return data.data.shipping as CheckoutShipping;
  };
  const shippingKey = JSON.stringify([destination, shippingProvider, checkoutItems]);
  const [postalQuote, setPostalQuote] = useState<{ key: string; rate: CheckoutShipping } | null>(null);
  const [isCalculatingShipping, setIsCalculatingShipping] = useState(false);
  const [shippingError, setShippingError] = useState<{ key: string; message: string } | null>(null);
  useEffect(() => {
    api.get('/tienda/envios/mi-correo')
      .then(({ data }) => setCorreoEnabled(data.data?.configured === true))
      .catch(() => {});
  }, []);

  // Mercado Pago States & Comprobante
  const [isMpEnabled, setIsMpEnabled] = useState(false);
  const [isProcessingMp, setIsProcessingMp] = useState(false);
  const checkoutInProgress = useRef(false);
  const [isBuyerModalOpen, setIsBuyerModalOpen] = useState(false);
  const [buyerInfo, setBuyerInfo] = useState({
    nombre: '',
    email: '',
    telefono: '',
    direccion: '',
    notas: '',
  });
  const [paymentSuccessModal, setPaymentSuccessModal] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<any | null>(null);
  const [isLoadingReceipt, setIsLoadingReceipt] = useState(false);

  const showToast = (msg: string, type = 'info') => {
    setToastMessage({ text: msg, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleOpenReceipt = async (pedidoNum: string) => {
    setIsLoadingReceipt(true);
    try {
      let receiptToken = '';
      try { receiptToken = sessionStorage.getItem(`3ld_receipt_${pedidoNum}`) || ''; } catch { /* almacenamiento restringido */ }
      if (!receiptToken) {
        showToast('Para ver este comprobante, volvé desde el mismo navegador donde iniciaste el pago. También podés consultar al taller.', 'info');
        return;
      }
      const res = await api.get(`/tienda/pedido/${encodeURIComponent(pedidoNum)}`, {
        headers: { 'X-Receipt-Token': receiptToken },
      });
      if (res.data?.success && res.data?.data) {
        setReceiptOrder(res.data.data);
        if (res.data.data.mercadopago_status === 'approved') {
          setPaymentSuccessModal(res.data.data.numero || res.data.data.numero_pedido);
          try {
            const orderNumber = res.data.data.numero || res.data.data.numero_pedido;
            const attemptKey = '3ld_checkout_pedido_' + orderNumber;
            finishCheckout(sessionStorage.getItem(attemptKey) || undefined);
            sessionStorage.removeItem(attemptKey);
          } catch { /* El comprobante sigue disponible sin guardar el intento. */ }
          clearCart();
          if (new URLSearchParams(window.location.search).has('mp_status')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
        } else {
          showToast('Tu pago todavía está pendiente de confirmación. Podés consultar el comprobante más tarde.', 'info');
        }
        metaPixel.purchase(res.data.data);
        ecommerceTracking.purchase(res.data.data);
      } else {
        showToast('No se pudo cargar el detalle del comprobante', 'error');
      }
    } catch {
      showToast('Error al obtener comprobante', 'error');
    } finally {
      setIsLoadingReceipt(false);
    }
  };

  const handleDownloadReceiptTxt = (order: any) => {
    if (!order) return;
    const border = '='.repeat(48);
    const dash = '-'.repeat(48);
    let content = `${border}\r\n            3LD IMPRESIÓN 3D\r\n     COMPROBANTE DE PEDIDO & PAGO\r\n${border}\r\n\r\n`;
    content += `Orden de Pedido: #${order.numero || order.numero_pedido}\r\n`;
    content += `Fecha: ${order.fecha ? new Date(order.fecha).toLocaleString('es-AR') : new Date().toLocaleString('es-AR')}\r\n`;
    content += `Estado de Pago: ${order.mercadopago_status === 'approved' ? 'ACREDITADO (Mercado Pago)' : 'PENDIENTE DE CONFIRMACIÓN'}\r\n\r\n`;
    content += `DATOS DEL CLIENTE:\r\n`;
    content += `• Nombre: ${order.cliente?.nombre || 'Consumidor Final'}\r\n`;
    if (order.cliente?.telefono) content += `• Teléfono: ${order.cliente.telefono}\r\n`;
    if (order.cliente?.email) content += `• Email: ${order.cliente.email}\r\n`;
    if (order.cliente?.direccion) content += `• Dirección: ${order.cliente.direccion}\r\n`;
    content += `\r\nFORMA DE ENTREGA:\r\n`;
    content += `• Tipo: ${order.entrega_tipo || 'Retiro en Taller'}\r\n`;
    if (order.entrega_direccion) content += `• Destino: ${order.entrega_direccion}\r\n`;
    content += `\r\n${dash}\r\nDETALLE DE PRODUCTOS:\r\n${dash}\r\n`;
    order.items?.forEach((it: any) => {
      content += `x${it.cantidad || 1} ${it.descripcion}\r\n`;
      content += `   Unit: $${Number(it.precio_unit || 0).toLocaleString('es-AR')} | Subtotal: $${Number(it.subtotal || 0).toLocaleString('es-AR')}\r\n`;
    });
    content += `\r\n${dash}\r\n`;
    content += `Subtotal: $${Number(order.subtotal || 0).toLocaleString('es-AR')}\r\n`;
    content += `Envío: ${Number(order.costo_envio || 0) === 0 ? 'GRATIS' : '$' + Number(order.costo_envio).toLocaleString('es-AR')}\r\n`;
    content += `TOTAL ABONADO: $${Number(order.total || 0).toLocaleString('es-AR')}\r\n`;
    content += `${border}\r\n\r\n`;
    content += `Taller 3LD: Salta 3169, San Bernardo del Tuyú\r\n`;
    content += `WhatsApp: +54 9 2257 51-2597\r\n`;
    content += `Web: https://3ld.com.ar\r\n`;
    content += `¡Muchas gracias por tu compra!\r\n`;

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Comprobante-3LD-${order.numero || order.numero_pedido || 'Pedido'}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('¡Comprobante guardado en tus descargas!', 'success');
  };

  useEffect(() => {
    api.get('/tienda/mercadopago/status')
      .then((res) => {
        if (res.data?.success && res.data?.data?.enabled) {
          setIsMpEnabled(true);
        }
      })
      .catch(() => {});

    // Capturar retorno de Checkout Pro
    const params = new URLSearchParams(window.location.search);
    const mpStatus = params.get('mp_status');
    const pedidoNum = params.get('pedido') || params.get('pedido_id');

    if (mpStatus === 'approved') {
      // El parametro de retorno no demuestra pago: se consulta el estado del servidor.
      setPaymentSuccessModal(null);
      if (pedidoNum && pedidoNum !== 'OK') {
        handleOpenReceipt(pedidoNum);
      }
    } else if (mpStatus === 'failure') {
      showToast('El pago no pudo procesarse en Mercado Pago. Podés reintentar o abonar por WhatsApp.', 'error');
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    } else if (mpStatus === 'pending') {
      showToast('Tu pago está pendiente de acreditación. En cuanto se confirme comenzaremos tu pedido.', 'info');
      if (pedidoNum && pedidoNum !== 'OK') handleOpenReceipt(pedidoNum);
    }
  }, []);

  const handleMercadoPagoCheckout = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (cart.length === 0 || checkoutInProgress.current) return;
    if (deliveryMethod === 'shipping' && (!shippingQuote || (shippingQuote.expiresAt && shippingQuote.expiresAt <= Date.now() / 1000))) {
      setIsBuyerModalOpen(false);
      setIsCartOpen(true);
      showToast('Calculá el envío antes de continuar con el pago.', 'info');
      return;
    }

    if (!buyerInfo.nombre.trim() || !buyerInfo.telefono.trim()) {
      setIsBuyerModalOpen(true);
      return;
    }

    if (deliveryMethod === 'shipping' && !buyerInfo.direccion.trim()) {
      setIsBuyerModalOpen(true);
      showToast('Por favor completá la dirección de entrega', 'info');
      return;
    }

    checkoutInProgress.current = true;
    let attemptKey: string | undefined;
    setIsProcessingMp(true);
    try {
      const verifiedShipping = deliveryMethod === 'pickup'
        ? { method: 'pickup', direccion: 'Salta 3169, San Bernardo del Tuyú' }
        : { method: 'shipping', provider: shippingProvider, postal_code: destination, direccion: buyerInfo.direccion };
      const quotation = await api.post('/tienda/checkout/cotizar', { items: checkoutItems, envio: verifiedShipping });
      const quote = quotation.data?.data;
      if (!quote || !quotation.data?.success) throw new Error('No se pudo confirmar el importe.');
      const shownTotal = cartSubtotal + (deliveryMethod === 'shipping' ? (shippingQuote?.price || 0) : 0);
      if ((deliveryMethod === 'shipping' && shippingQuote?.serviceName !== quote.shipping.service)
        || Math.round(shownTotal * 100) !== Math.round(Number(quote.total) * 100)
        || cart.some((item, index) => Math.round(item.price * 100) !== Math.round(Number(quote.items[index]?.unit_price) * 100))) {
        applyQuote(quote.items.map((item: { unit_price: number }) => Number(item.unit_price)));
        if (quote.shipping.provider === 'correo') setPostalQuote({ key: shippingKey, rate: quote.shipping });
        showToast('Actualizamos los precios y el envío. Revisá el total y volvé a confirmar el pago.', 'info');
        return;
      }
      const draft = {
        items: checkoutItems,
        envio: verifiedShipping,
        expected_total: quote.total,
        comprador: {
          nombre: buyerInfo.nombre.trim(), telefono: buyerInfo.telefono.trim(),
          email: buyerInfo.email.trim(), direccion: buyerInfo.direccion.trim(),
        },
        notas: [personalizationNotes, buyerInfo.notas.trim()].filter(Boolean).join('\n'),
      };
      attemptKey = await getCheckoutKey(draft);
      const res = await api.post('/tienda/mercadopago/crear-preferencia', {
        ...draft, analytics: getCheckoutAnalyticsIdentity(),
      }, { headers: { 'X-Checkout-Key': attemptKey } });

      const payment = res.data?.data;
      if (res.data?.success && payment?.numero_pedido) {
        try {
          sessionStorage.setItem('3ld_checkout_pedido_' + payment.numero_pedido, attemptKey);
          sessionStorage.setItem(`3ld_receipt_${payment.numero_pedido}`, payment.receipt_token || '');
          sessionStorage.setItem(`3ld_receipt_${payment.pedido_id}`, payment.receipt_token || '');
        } catch { /* El pago sigue disponible aunque el navegador no pueda guardar el comprobante. */ }
        if (!payment.init_point) {
          if (['approved', 'pending', 'in_process', 'authorized'].includes(payment.estado_pago)) {
            await handleOpenReceipt(payment.numero_pedido);
          } else {
            showToast('Este pago requiere revisión. Consultanos con el número de pedido ' + payment.numero_pedido + '.', 'info');
          }
          return;
        }
        ecommerceTracking.beginCheckout(cart, cartSubtotal);
        metaPixel.initiateCheckout(
          cart,
          cartSubtotal + (deliveryMethod === 'shipping' ? (shippingQuote?.price || 0) : 0)
        );
        window.location.href = payment.init_point;
      } else {
        trackEvent({ tipo: 'pago_error', metadata: { etapa: 'preferencia' } });
        showToast(res.data?.message || 'Error al iniciar pago en Mercado Pago', 'error');
      }
    } catch (err: any) {
      trackEvent({ tipo: 'pago_error', metadata: { etapa: 'checkout' } });
      if (err?.response?.data?.errors?.code === 'reserva_vencida') {
        finishCheckout(attemptKey);
        setIsBuyerModalOpen(false);
        setIsCartOpen(true);
      }
      if (err?.response?.status === 409 && err?.response?.data?.message?.includes('El precio cambió')) {
        setPostalQuote(null);
        setIsBuyerModalOpen(false);
        setIsCartOpen(true);
      }
      showToast(err?.response?.data?.message || 'Error al conectar con Mercado Pago', 'error');
    } finally {
      checkoutInProgress.current = false;
      setIsProcessingMp(false);
    }
  };

  // Sync URL search params on load (category, subcategory, search, product)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const catParam = params.get('categoria');
    const subcatParam = params.get('subcategoria');
    const searchParam = params.get('buscar');
    const prodParam = params.get('producto');

    if (catParam) setSelectedCategory(catParam);
    if (subcatParam) setSelectedSubcategory(subcatParam);
    if (searchParam) setSearchQuery(searchParam);

    if (prodParam && products.length > 0) {
      const found = products.find((p) => String(p.id) === String(prodParam));
      if (found) {
        setActiveProductModal(found);
        setModalActiveImage(found.image);
        trackViewProduct(found);

        // Si se abrió directamente por link (?producto=), crear entrada de historial base
        // para que al presionar "Atrás" en el celular vuelva al inicio de la tienda en lugar de salir de la web
        if (window.history.state?.modal !== 'producto') {
          const baseParams = new URLSearchParams(window.location.search);
          baseParams.delete('producto');
          const baseSearchStr = baseParams.toString();
          const baseUrl = window.location.pathname + (baseSearchStr ? `?${baseSearchStr}` : '') + window.location.hash;
          const fullCurrentUrl = window.location.pathname + window.location.search + window.location.hash;

          window.history.replaceState({ modal: 'store' }, '', baseUrl);
          window.history.pushState({ modal: 'producto', id: found.id }, '', fullCurrentUrl);
        }
      }
    }
  }, [products]);

  // Registrar PageView al montar la página sin bloquear
  useEffect(() => {
    trackPageView();
  }, []);

  // Escuchar el botón "Atrás" del celular / navegador para cerrar el modal y volver a la tienda
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const prodParam = params.get('producto');

      if (prodParam && products.length > 0) {
        const found = products.find((p) => String(p.id) === String(prodParam));
        if (found) {
          setActiveProductModal(found);
          setModalActiveImage(found.image);
          return;
        }
      }

      // Si ya no hay parámetro de producto en la URL, cerrar el modal
      setActiveProductModal(null);
      setModalActiveImage(null);
      setModalSelectedColor('');
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [products]);

  // Cerrar modal al presionar Escape en teclado físico
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeProductModal) {
        closeProductModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeProductModal]);

  // Schema.org Structured Data (JSON-LD) para indexación de catálogo en Google
  useEffect(() => {
    if (!products || products.length === 0) return;
    const scriptId = 'jsonld-tienda-items';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      document.head.appendChild(script);
    }
    const schemaData = {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: products.slice(0, 30).map((p, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        item: {
          '@type': 'Product',
          name: p.title,
          description: p.description,
          image: p.image,
          offers: {
            '@type': 'Offer',
            price: p.price,
            priceCurrency: 'ARS',
            availability: Number(p.stock_actual) > 0 || p.stockStatus === 'custom'
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
            seller: {
              '@type': 'Organization',
              name: '3LD Impresión 3D'
            }
          }
        }
      }))
    };
    script.textContent = JSON.stringify(schemaData);
    return () => {
      const existing = document.getElementById(scriptId);
      if (existing) existing.remove();
    };
  }, [products]);

  // Actualización dinámica de SEO (Title, Meta Description, OpenGraph, JSON-LD) al ver un producto
  useEffect(() => {
    const defaultTitle = '3LD | Cortantes de Repostería, Mates y Diseños en Impresión 3D';
    const defaultDesc = 'Tienda oficial de 3LD. Diseños exclusivos en impresión 3D: cortantes para galletitas, repostería, mates térmicos, herramientas para cerámica y regalos originales. Envíos a todo el país.';
    const defaultImage = 'https://3ld.com.ar/logo.png';

    if (activeProductModal) {
      const prodTitle = activeProductModal.seo_title || `${activeProductModal.title} | 3LD`;
      const prodDesc = activeProductModal.seo_description || activeProductModal.description || defaultDesc;
      document.title = prodTitle;

      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) metaDesc.setAttribute('content', prodDesc);

      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', prodTitle);

      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', prodDesc);

      const ogImage = document.querySelector('meta[property="og:image"]');
      if (ogImage && activeProductModal.image) {
        ogImage.setAttribute('content', activeProductModal.image.startsWith('http') ? activeProductModal.image : `https://3ld.com.ar${activeProductModal.image}`);
      }

      const scriptId = 'jsonld-single-product';
      let script = document.getElementById(scriptId) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.type = 'application/ld+json';
        document.head.appendChild(script);
      }
      script.textContent = JSON.stringify({
        '@context': 'https://schema.org/',
        '@type': 'Product',
        name: activeProductModal.title,
        image: activeProductModal.images && activeProductModal.images.length > 0 ? activeProductModal.images : [activeProductModal.image],
        description: prodDesc,
        sku: `3LD-${activeProductModal.id}`,
        brand: {
          '@type': 'Brand',
          name: '3LD'
        },
        offers: {
          '@type': 'Offer',
          url: `https://3ld.com.ar/?producto=${activeProductModal.id}`,
          priceCurrency: 'ARS',
          price: activeProductModal.price,
          availability: Number(activeProductModal.stock_actual) > 0 || activeProductModal.stockStatus === 'custom'
            ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          seller: {
            '@type': 'Organization',
            name: '3LD Impresión 3D'
          }
        }
      });
    } else {
      document.title = defaultTitle;
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) metaDesc.setAttribute('content', defaultDesc);
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', defaultTitle);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', defaultDesc);
      const ogImage = document.querySelector('meta[property="og:image"]');
      if (ogImage) ogImage.setAttribute('content', defaultImage);

      const singleScript = document.getElementById('jsonld-single-product');
      if (singleScript) singleScript.remove();
    }
  }, [activeProductModal]);

  const handleShareCatalog = () => {
    const url = new URL(window.location.href);
    if (selectedCategory !== 'all') url.searchParams.set('categoria', selectedCategory);
    else url.searchParams.delete('categoria');

    if (selectedSubcategory !== 'all') url.searchParams.set('subcategoria', selectedSubcategory);
    else url.searchParams.delete('subcategoria');

    if (searchQuery.trim()) url.searchParams.set('buscar', searchQuery.trim());
    else url.searchParams.delete('buscar');

    url.searchParams.delete('producto');

    const shareUrl = url.toString();
    const catName = currentCategoryData?.name || selectedCategory;
    const shareTitle = selectedCategory !== 'all' ? `Catálogo 3LD - ${catName}` : 'Catálogo de Productos 3LD';

    if (typeof navigator !== 'undefined' && navigator.share) {
      navigator.share({ title: shareTitle, url: shareUrl }).catch(() => {});
    } else {
      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
          showToast('¡Enlace del catálogo copiado al portapapeles!', 'success');
        }).catch(() => {});
        copied = true;
      }
      if (!copied) {
        try {
          const ta = document.createElement('textarea');
          ta.value = shareUrl;
          ta.style.position = 'fixed';
          ta.style.left = '-999999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          showToast('¡Enlace del catálogo copiado al portapapeles!', 'success');
        } catch {
          showToast('Enlace: ' + shareUrl, 'info');
        }
      }
    }
  };

  const handleShareProduct = (e: React.MouseEvent | null, product: StoreProduct) => {
    if (e) e.stopPropagation();
    setSocialShareProduct(product);
  };

  const [isPreparingCatalog, setIsPreparingCatalog] = useState(false);
  const [catalogThumbnails, setCatalogThumbnails] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    const clearPrintCatalog = () => setCatalogThumbnails(null);
    window.addEventListener('afterprint', clearPrintCatalog);
    return () => window.removeEventListener('afterprint', clearPrintCatalog);
  }, []);

  const handlePrintCatalog = async () => {
    setIsPreparingCatalog(true);
    let thumbnails: Record<string, string> = {};
    try {
      thumbnails = await optimizeImagesForPrint(filteredProducts.map(product => product.image), 320, 0.75);
    } catch (err) {
      console.error('Error optimizando catálogo para PDF:', err);
    }
    setIsPreparingCatalog(false);
    flushSync(() => setCatalogThumbnails(thumbnails));
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  };

  const getAdvisorWhatsAppUrl = () => {
    const phone = '5492257512597';
    let text = '¡Hola! Quisiera comunicarme con un asesor de 3LD.\n\n';

    if (activeProductModal) {
      text += `👀 *Producto que estoy viendo:*\n`;
      text += `• ${activeProductModal.title}\n`;
      text += `• Precio: $${activeProductModal.price.toLocaleString('es-AR')}\n`;
      if (activeProductModal.category) {
        text += `• Categoría: ${activeProductModal.category}${activeProductModal.subcategory ? ` / ${activeProductModal.subcategory}` : ''}\n`;
      }
      if (modalSelectedColor) {
        text += `• Color seleccionado: ${modalSelectedColor}\n`;
      }
      if (activeProductModal.size && hasValidSize(activeProductModal.size)) {
        text += `• Medidas: ${activeProductModal.size}\n`;
      }
      text += `• Enlace directo: https://3ld.com.ar/?producto=${activeProductModal.id}`;
    } else if (isCartOpen && cart.length > 0) {
      const totalCart = cart.reduce((acc, item) => acc + item.price * item.qty, 0);
      text += `🛒 *Estoy revisando mi carrito con ${cart.length} producto(s)* (Total: $${totalCart.toLocaleString('es-AR')}):\n`;
      cart.forEach((item) => {
        text += `• ${item.title} x${item.qty}${item.color ? ` (Color: ${item.color})` : ''}\n`;
      });
    } else if (isQuoteModalOpen) {
      text += `📐 *Estoy en la sección de cotización de archivos 3D / piezas personalizadas.*`;
    } else {
      const currentCatObj = categories.find((c) => c.id === selectedCategory);
      const catName = currentCatObj ? currentCatObj.name : selectedCategory;
      const filters: string[] = [];

      if (selectedCategory && selectedCategory !== 'all') {
        filters.push(`Categoría: ${catName}`);
      }
      if (selectedSubcategory && selectedSubcategory !== 'all') {
        filters.push(`Subcategoría: ${selectedSubcategory}`);
      }
      if (searchQuery.trim()) {
        filters.push(`Búsqueda: "${searchQuery.trim()}"`);
      }

      if (filters.length > 0) {
        text += `🔍 *Estoy explorando en la tienda:*\n• ${filters.join('\n• ')}\n`;
      } else {
        text += `🛍️ *Estoy explorando el catálogo general de la tienda.*\n`;
      }
      text += `• Enlace: ${window.location.href}`;
    }

    return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  };

  const addToCart = (product: StoreProduct & { personalizedName?: string }, qty = 1, color = 'Negro Mate') => {
    if (requiresPersonalization(product.title) && !product.personalizedName?.trim()) {
      openProductModal(product);
      return;
    }
    storeAddToCart(product, qty, color);
    trackAddToCart(product, qty);
    showToast(`¡"${product.title}" agregado al carrito!`, 'success');
  };

  const cartSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  }, [cart]);

  const cartItemsCount = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.qty, 0);
  }, [cart]);

  const freeShippingThreshold = LOCAL_FREE_SHIPPING_THRESHOLD;
  const cartSignature = useRef('');
  const cartWasOpen = useRef(false);
  useEffect(() => {
    const signature = JSON.stringify(cart.map(item => [item.id, item.color, item.qty, item.price, item.selectedPieceIds]));
    if (signature === cartSignature.current) return;
    const hadCart = cartSignature.current !== '' && cartSignature.current !== '[]';
    cartSignature.current = signature;
    if (cartItemsCount > 0 || hadCart) trackEvent({ tipo: 'carrito_estado', metadata: { version: 1, articulos: cartItemsCount, valor: cartSubtotal } });
  }, [cart, cartItemsCount, cartSubtotal]);
  useEffect(() => {
    if (isCartOpen && !cartWasOpen.current && cartItemsCount > 0) trackEvent({ tipo: 'carrito_abierto' });
    cartWasOpen.current = isCartOpen;
  }, [isCartOpen, cartItemsCount]);

  const isFreeLocalShipping = cartSubtotal >= freeShippingThreshold;
  const liveRate = postalQuote?.key === shippingKey && (postalQuote.rate.expires_at ?? 0) > Date.now() / 1000
    ? postalQuote.rate
    : null;
  const shippingQuote = deliveryMethod !== 'shipping' || !validPostalCode ? null : shippingProvider === 'local'
    ? { serviceName: 'Envío Local La Costa / San Bernardo', price: isFreeLocalShipping ? 0 : 2500, estimatedDays: null, expiresAt: null }
    : liveRate ? {
      serviceName: liveRate.service,
      price: liveRate.cost,
      estimatedDays: liveRate.days_min && liveRate.days_max
        ? `${liveRate.days_min} a ${liveRate.days_max} días hábiles desde el despacho`
        : null,
      expiresAt: liveRate.expires_at,
    } : null;

  const mobileFeaturedCategories = useMemo(() => {
    const nonAll = categories.filter((c) => c.id !== 'all' && (c.productos_count ?? 0) > 0);
    const destacadas = nonAll.filter((c) => c.es_destacada);
    if (destacadas.length >= 3) {
      return destacadas.slice(0, 3);
    }
    const rest = nonAll.filter((c) => !c.es_destacada);
    return [...destacadas, ...rest].slice(0, 3);
  }, [categories]);

  const currentCategoryData = useMemo(() => {
    return categories.find((c) => c.id === selectedCategory || c.name === selectedCategory) || categories[0] || INITIAL_CATEGORIES[0];
  }, [categories, selectedCategory]);

  const filteredProducts = useMemo(() => {
    const categoryIds = new Set(currentCategoryData.category_ids);
    const selectedSubcategoryIds = currentCategoryData.subcategory_ids?.[selectedSubcategory];
    const subcategoryIds = new Set(Array.isArray(selectedSubcategoryIds) ? selectedSubcategoryIds : []);
    return products
      .filter((p) => {
        const productCategoryIds = [Number(p.categoria_id), Number(p.categoria_secundaria_id)];
        const productSubcategory = p.subcategory || p.subcategoria || '';
        const pSubcategories = productSubcategory
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

        if (selectedCategory !== 'all') {
          const catIdLower = selectedCategory.toLowerCase();
          const catNameLower = (currentCategoryData?.name || '').toLowerCase();
          const subcatsLower = (currentCategoryData?.subcategories || []).map((s) => s.toLowerCase());

          const catMatch = (p.category || '').toLowerCase() === catIdLower
                        || (p.category || '').toLowerCase() === catNameLower
                        || (p.secondaryCategory || '').toLowerCase() === catIdLower
                        || (p.secondaryCategory || '').toLowerCase() === catNameLower
                        || subcatsLower.includes((p.category || '').toLowerCase())
                        || subcatsLower.includes((p.secondaryCategory || '').toLowerCase())
                        || pSubcategories.includes(catIdLower)
                        || pSubcategories.includes(catNameLower);
          const matchesCategory = categoryIds.size > 0 && productCategoryIds.some(Boolean)
            ? productCategoryIds.some((id) => categoryIds.has(id))
            : catMatch;
          if (!matchesCategory) return false;
        }
        if (selectedSubcategory !== 'all') {
          const subcatLower = selectedSubcategory.toLowerCase();
          const matchesSubcategoryId = subcategoryIds.size > 0 && productCategoryIds.some(Boolean)
            ? productCategoryIds.some((id) => subcategoryIds.has(id))
            : (p.category || '').toLowerCase() === subcatLower || (p.secondaryCategory || '').toLowerCase() === subcatLower;
          const subMatch = matchesSubcategoryId || productSubcategory.toLowerCase() === subcatLower || pSubcategories.includes(subcatLower);
          if (!subMatch) return false;
        }
        if (stockFilter === 'ready' && !isProductInStock(p)) return false;
        if (stockFilter === 'custom' && isProductInStock(p)) return false;
        if (stockFilter !== 'all' && stockFilter !== 'ready' && stockFilter !== 'custom' && p.stockStatus !== stockFilter) return false;
        if (searchQuery.trim()) {
          const query = searchQuery.trim().toLowerCase();
          const inTitle = (p.title || '').toLowerCase().includes(query);
          const inDesc = (p.description || '').toLowerCase().includes(query);
          const inCat = (p.category || '').toLowerCase().includes(query);
          const inSub = pSubcategories.some((s) => s.includes(query)) || productSubcategory.toLowerCase().includes(query);
          if (!inTitle && !inDesc && !inCat && !inSub) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortOption === 'price-asc') return a.price - b.price;
        if (sortOption === 'price-desc') return b.price - a.price;
        if (sortOption === 'name-asc') return (a.title || '').localeCompare(b.title || '');
        return 0;
      });
  }, [products, selectedCategory, currentCategoryData, selectedSubcategory, stockFilter, searchQuery, sortOption]);
  const catalogFilterKey = JSON.stringify([selectedCategory, selectedSubcategory, stockFilter, searchQuery, sortOption]);
  const visibleProductLimit = catalogBatch.filterKey === catalogFilterKey ? catalogBatch.limit : CATALOG_BATCH_SIZE;

  const getCategoryDisplayName = (catKey: string) => {
    if (!catKey) return '';
    const safeCatKey = String(catKey).toLowerCase();
    const found = categories.find(
      (c) => (c.id || '').toLowerCase() === safeCatKey || (c.name || '').toLowerCase() === safeCatKey
    );
    return found ? (found.icon ? `${found.icon} ${found.name}` : found.name) : catKey;
  };

  const printCategoriesGrouped = useMemo(() => {
    const catMap = new Map<string, StoreProduct[]>();

    filteredProducts.forEach((p) => {
      const catKey = p.category || 'Otros';
      if (!catMap.has(catKey)) {
        catMap.set(catKey, []);
      }
      catMap.get(catKey)!.push(p);
    });

    const hasMultiple = catMap.size > 1;
    if (!hasMultiple) {
      return {
        hasMultiple: false,
        groups: [{ categoryKey: '', categoryName: '', products: filteredProducts }]
      };
    }

    const sortedKeys = Array.from(catMap.keys()).sort((a, b) => {
      const nameA = getCategoryDisplayName(a).toLowerCase();
      const nameB = getCategoryDisplayName(b).toLowerCase();
      return nameA.localeCompare(nameB, 'es', { sensitivity: 'base' });
    });

    const groups = sortedKeys.map((key) => {
      const prods = [...catMap.get(key)!].sort((a, b) => {
        const subA = (a.subcategory || '').toLowerCase();
        const subB = (b.subcategory || '').toLowerCase();
        const subCmp = subA.localeCompare(subB, 'es', { sensitivity: 'base' });
        if (subCmp !== 0) return subCmp;
        return (a.title || '').localeCompare(b.title || '', 'es', { sensitivity: 'base' });
      });

      return {
        categoryKey: key,
        categoryName: getCategoryDisplayName(key),
        products: prods
      };
    });

    return {
      hasMultiple: true,
      groups
    };
  }, [filteredProducts, categories]);

  const handleCalculateShipping = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validPostalCode) {
      showToast('Ingresá los cuatro dígitos del código postal de destino.', 'info');
      return;
    }
    if (shippingProvider !== 'correo' || !correoEnabled || cart.length === 0) return;
    setIsCalculatingShipping(true);
    setPostalQuote(null);
    setShippingError(null);
    try {
      const { data } = await api.post('/tienda/checkout/cotizar', {
        items: checkoutItems,
        envio: { method: 'shipping', provider: 'correo', postal_code: destination },
      });
      setPostalQuote({ key: shippingKey, rate: data.data.shipping });
    } catch (error: unknown) {
      const requestError = error as { response?: { data?: { message?: string } } };
      setShippingError({ key: shippingKey, message: requestError.response?.data?.message || 'No pudimos cotizar el envío. Volvé a intentar.' });
    } finally {
      setIsCalculatingShipping(false);
    }
  };

  const handleWhatsAppCheckout = async (deliveryData: DeliveryData | null) => {
    if (cart.length === 0) return;
    const whatsappTab = window.open('about:blank', '_blank');
    if (whatsappTab) whatsappTab.opener = null;
    const delivery = deliveryData ? { ...deliveryData, postal_code: deliveryData.postal_code.trim().toUpperCase() } : null;
    let deliveryRef = '';
    if (delivery) {
      try {
        const { data } = await api.post('/tienda/envios/borrador-whatsapp', delivery, { timeout: 4500 });
        deliveryRef = data.data.ref;
      } catch {
        // The address remains in the WhatsApp message if a reference could not be generated.
      }
    }
    trackEvent({ tipo: 'pedido_whatsapp', metadata: { articulos: cartItemsCount, valor: cartSubtotal } });
    metaPixel.initiateCheckout(
      cart,
      cartSubtotal + (deliveryMethod === 'shipping' ? (shippingQuote?.price || 0) : 0)
    );
    const phone = '5492257512597';
    let text = `¡Hola 3LD! Quiero encargar el siguiente pedido desde la tienda:\n\n`;

    cart.forEach((item) => {
      const personalization = personalizationSummary(item);
      if (personalization) text += personalization + '\n';
      text += formatWhatsAppCartLine({ ...item, figuras_por_kit: products.find(p => String(p.id) === String(item.id))?.figuras_por_kit ?? item.figuras_por_kit });
    });

    text += `\n*Subtotal:* $${cartSubtotal.toLocaleString('es-AR')}\n`;
    if (deliveryMethod === 'pickup') {
      text += `*Entrega:* Retiro en Taller (Salta 3169, San Bernardo del Tuyú - ¡GRATIS!)\n`;
      text += `*TOTAL FINAL:* $${cartSubtotal.toLocaleString('es-AR')}\n`;
    } else if (shippingQuote) {
      text += `*Envío (${shippingQuote.serviceName}):* ${shippingQuote.price === 0 ? '¡GRATIS!' : '$' + shippingQuote.price.toLocaleString('es-AR')}\n`;
      text += `*CP Destino:* ${delivery?.postal_code || postalCode || 'A coordinar'}\n`;
      text += `*TOTAL FINAL:* $${(cartSubtotal + (shippingQuote.price || 0)).toLocaleString('es-AR')}\n`;
    } else {
      text += `*Envío:* A coordinar entrega a domicilio (CP: ${delivery?.postal_code || postalCode || 'A confirmar'})\n`;
      text += `*TOTAL ESTIMADO:* $${cartSubtotal.toLocaleString('es-AR')}\n`;
    }

    if (delivery) {
      const province = PROVINCIAS_CORREO_ARG.find(item => item.codigo === delivery.province)?.nombre || delivery.province;
      const address = [
        delivery.street.trim() + ' ' + delivery.number.trim(),
        delivery.floor.trim() ? 'piso ' + delivery.floor.trim() : '',
        delivery.apartment.trim() ? 'depto. ' + delivery.apartment.trim() : '',
      ].filter(Boolean).join(', ');
      text += '\n*Datos de entrega*\n';
      text += 'Destinatario: ' + delivery.name.trim() + '\n';
      text += 'Domicilio: ' + address + ' · ' + delivery.city.trim() + ', ' + province + ' · CP ' + delivery.postal_code + '\n';
      text += 'Email: ' + delivery.email.trim() + '\nCelular: ' + delivery.phone.trim() + '\n';
      if (delivery.reference.trim()) text += 'Referencia de entrega: ' + delivery.reference.trim() + '\n';
      if (deliveryRef) text += 'Referencia de envío 3LD: ' + deliveryRef + '\n';
    }
    if (whatsAppNotes.trim()) text += `\n*Observaciones del pedido:*\n${whatsAppNotes.trim()}\n`;
    text += `\n¿Tienen disponibilidad para coordinar? ¡Muchas gracias!`;
    const link = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(text);
    if (whatsappTab && !whatsappTab.closed) whatsappTab.location.replace(link);
    else window.location.assign(link);
  };

  const modalImages = (activeProductModal?.images && activeProductModal.images.length > 0)
    ? activeProductModal.images
    : (activeProductModal?.image ? [activeProductModal.image] : []);
  const currentDisplayImage = modalActiveImage || modalImages[0] || activeProductModal?.image || '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col antialiased selection:bg-cyan-500 selection:text-white pb-20 md:pb-10">
      {/* Web Store View (Hidden during window.print()) */}
      <div className="print:hidden flex flex-col flex-1">
        {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 animate-bounce transition-all">
          <div
            className={`px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 text-sm font-semibold border ${
              toastMessage.type === 'success'
                ? 'bg-slate-900 text-emerald-400 border-emerald-500/40'
                : 'bg-slate-900 text-cyan-300 border-cyan-500/40'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{toastMessage.text}</span>
            <button onClick={() => setToastMessage(null)} className="p-1 hover:text-white rounded-lg ml-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Top Notification Bar */}
      <div className={`${showHome ? "bg-[#332359]" : "bg-gradient-to-r from-[#6B66C8] via-[#5752B3] to-[#6B66C8] border-b border-[#5752B3]"} text-white text-[11px] sm:text-xs py-2 px-4 text-center font-bold tracking-wide flex items-center justify-center gap-2`}>
        {!showHome && <span className="w-2.5 h-2.5 rounded-full bg-[#F7C731] animate-pulse"></span>}
        <span>🚚 <strong>Envío local gratis desde $30.000</strong> | {LOCAL_COVERAGE}</span>
      </div>

      {/* Main Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-3">
            {/* Logo 3LD Estándar */}
            <button
              type="button"
              onClick={startShopping}
              className="flex items-center gap-2 cursor-pointer group select-none"
              aria-label="3LD - Inicio"
            >
              <img src="/logo.png" alt="3LD Logo" width={300} height={131} className="h-10 sm:h-12 w-auto shrink-0 object-contain transition group-hover:scale-105" />
            </button>

            {/* Desktop Search Bar */}
            <div className="hidden md:flex min-w-0 flex-1 max-w-md mx-6 relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => updateStoreSearch(e.target.value)}
                placeholder="Buscar productos (ej: Stitch, cortantes)…"
                className="w-full pl-10 pr-10 py-2 bg-slate-100/90 border border-slate-200 rounded-full text-xs focus:outline-none focus:ring-2 focus:ring-[#6B66C8] focus:bg-white transition"
              />
              <Search className="w-4 h-4 absolute left-3.5 top-2.5 text-slate-400" />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2">
              {/* Botón Único de Historias con Estrella Azul */}
              <button
                onClick={() => setIsStoriesOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-black bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-2xl transition shadow-xs active:scale-95"
                title="Ver historias interactivas de productos"
              >
                <Sparkles className="w-4 h-4 text-blue-600 fill-blue-500 animate-pulse" />
                <span className="font-extrabold text-[11px] sm:text-xs text-blue-700">Historias</span>
              </button>

              <button
                onClick={() => {
                  trackQuoteClick();
                  setIsQuoteModalOpen(true);
                }}
                className="hidden sm:flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#EFEBFC] text-[#6B66C8] border border-[#D5D0F7] rounded-full hover:bg-[#E2DCFA] transition active:scale-95"
              >
                <Layers className="w-4 h-4 text-[#6B66C8]" />
                <span>Cotizar STL</span>
              </button>

              {/* Cart Button */}
              <button
                onClick={() => setIsCartOpen(true)}
                aria-label={"Abrir carrito" + (cartItemsCount ? " (" + cartItemsCount + " artículos)" : "")} className="relative p-2.5 bg-[#6B66C8] text-white rounded-2xl hover:bg-[#5752B3] transition shadow-sm active:scale-95 flex items-center justify-center"
              >
                <ShoppingCart className="w-5 h-5" />
                {cartItemsCount > 0 && (
                  <span className="absolute -top-1 -right-1 bg-[#F88D86] text-white text-[11px] font-black w-5 h-5 rounded-full flex items-center justify-center shadow">
                    {cartItemsCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Mobile Search Bar */}
          <div className="pb-3 md:hidden">
            <div className="relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => updateStoreSearch(e.target.value)}
                placeholder="Buscar productos (ej: Stitch, cortantes)…"
                className="w-full pl-10 pr-8 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:bg-white transition"
              />
              <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
              {searchQuery && (
                <button onClick={() => setSearchQuery('')} className="absolute right-3 top-3 text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {showHome ? (
        <React.Suspense fallback={null}>
          <StorefrontHome products={products} categories={categories} loading={isLoadingProducts} onOpenProduct={openProductModal} />
        </React.Suspense>
      ) : <>
      {/* Category Navigation Bar (Multi-line on PC, Top 3 + Menu on Mobile) */}
      <section className="bg-white border-b border-slate-200 sticky top-16 z-30 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          {/* PC / Desktop: En una o más líneas con wrap */}
          <div className="hidden h-14 items-center gap-2 overflow-x-auto md:flex [&>button]:shrink-0">
            {categories
              .filter((cat) => cat.id === 'all' || (cat.productos_count ?? 0) > 0)
              .map((cat) => {
              const active = selectedCategory === cat.id || (selectedCategory === 'all' && cat.id === 'all');
              const count = cat.id === 'all' ? products.length : (cat.productos_count ?? 0);
              const isDestacada = Boolean(cat.es_destacada && cat.id !== 'all');
              return (
                <button
                  key={cat.id}
                  onClick={() => {
                    setSelectedCategory(cat.id);
                    setSelectedSubcategory('all');
                  }}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition active:scale-95 ${
                    active
                      ? isDestacada
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-md ring-2 ring-amber-400 ring-offset-2'
                        : 'bg-[#6B66C8] text-white shadow-sm ring-2 ring-[#6B66C8] ring-offset-1'
                      : isDestacada
                      ? 'bg-amber-50 text-amber-900 border-2 border-amber-400 shadow-sm hover:bg-amber-100 hover:border-amber-500 hover:scale-105'
                      : 'bg-slate-100 text-slate-700 hover:bg-[#EFEBFC] hover:text-[#6B66C8]'
                  }`}
                >
                  <span className="text-sm">{cat.icon}</span>
                  <span className={isDestacada ? 'font-extrabold' : ''}>{cat.name}</span>
                  {isDestacada && (
                    <span className="text-[10px] bg-amber-400/30 text-amber-950 px-1 py-0.2 rounded font-black tracking-wider uppercase text-[9px]">
                      Top
                    </span>
                  )}
                  {cat.id !== 'all' && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-0.5 ${
                      active ? 'bg-white/25 text-white' : isDestacada ? 'bg-amber-200/80 text-amber-900' : 'bg-slate-200/80 text-slate-600'
                    }`}>
                      {isLoadingProducts && products.length === 0 ? '·' : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Mobile / Celular: Menú Categorías al inicio + Destacadas */}
          <div className="flex h-12 md:hidden items-center gap-2 overflow-x-auto no-scrollbar scroll-smooth">
            {/* Botón Menú de Categorías al Inicio */}
            <button
              type="button"
              onClick={() => setIsMobileCatMenuOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-black whitespace-nowrap transition shrink-0 bg-[#6B66C8] text-white shadow-sm ring-2 ring-[#6B66C8] ring-offset-1 active:scale-95"
            >
              <Menu className="w-4 h-4 text-white" />
              <span>Categorías</span>
              <span className="bg-white/25 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full">
                {categories.filter((c) => c.id !== 'all' && (c.productos_count ?? 0) > 0).length || ''}
              </span>
            </button>

            {/* Las 3 más utilizadas / destacadas */}
            {mobileFeaturedCategories.map((cat) => {
              const active = selectedCategory === cat.id;
              const count = cat.productos_count ?? 0;
              const isDestacada = Boolean(cat.es_destacada && cat.id !== 'all');
              return (
                <button
                  key={cat.id}
                  onClick={() => {
                    setSelectedCategory(cat.id);
                    setSelectedSubcategory('all');
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition shrink-0 ${
                    active
                      ? isDestacada
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-md ring-2 ring-amber-400 ring-offset-2'
                        : 'bg-[#6B66C8] text-white shadow-sm ring-2 ring-[#6B66C8] ring-offset-1'
                      : isDestacada
                      ? 'bg-amber-50 text-amber-900 border-2 border-amber-400 shadow-sm'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {cat.image ? (
                    <img
                      src={cat.image}
                      alt=""
                      className="w-4 h-4 rounded-full object-cover shrink-0"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                        if (fallback) fallback.style.display = 'inline';
                      }}
                    />
                  ) : null}
                  <span className={cat.image ? 'hidden' : 'inline'}>{cat.icon}</span>
                  <span className="truncate max-w-[120px]">{cat.name}</span>
                  {isDestacada && (
                    <span className="text-[9px] bg-amber-400/30 text-amber-950 px-1 py-0.2 rounded font-black uppercase">
                      Top
                    </span>
                  )}
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-0.5 ${
                    active ? 'bg-white/25 text-white' : isDestacada ? 'bg-amber-200/80 text-amber-900' : 'bg-slate-200/80 text-slate-600'
                  }`}>
                    {isLoadingProducts && products.length === 0 ? '·' : count}
                  </span>
                </button>
              );
            })}

            {/* Si la activa no es 'all' y no está en las destacadas */}
            {selectedCategory !== 'all' && !mobileFeaturedCategories.some((c) => c.id === selectedCategory) && (
              <button
                onClick={() => setSelectedSubcategory('all')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition shrink-0 bg-[#6B66C8] text-white shadow-sm ring-2 ring-[#6B66C8] ring-offset-1"
              >
                <span>{currentCategoryData.icon}</span>
                <span className="truncate max-w-[120px]">{currentCategoryData.name}</span>
              </button>
            )}
          </div>

        </div>
      </section>

      {/* Subcategory Pills */}
      {currentCategoryData.subcategories.length > 0 && (
        <nav aria-label="Subcategorías" className="bg-[#F8F7FD] border-b border-slate-200 py-2 px-4">
          <div className="max-w-7xl mx-auto flex items-center gap-2 overflow-x-auto no-scrollbar">
            {currentCategoryData.subcategories.map((sub) => {
              const active = selectedSubcategory === sub || (selectedSubcategory === 'all' && sub === 'Todos');
              return (
                <button
                  key={sub}
                  aria-pressed={active}
                  onClick={() => setSelectedSubcategory(sub === 'Todos' ? 'all' : sub)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition active:scale-95 ${
                    active
                      ? 'bg-[#6B66C8] text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {sub}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Catalog Grid Section */}
      <main data-storefront-ready={!isLoadingProducts ? true : undefined} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex-1 w-full">
        {/* Controls Bar (Optimizada para espacio en Celular) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-2 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-black text-slate-900 tracking-tight">{currentCategoryData.name}</h1>
            {isLoadingProducts && products.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-500 text-xs font-semibold px-2.5 py-0.5 rounded-full animate-pulse">
                <Loader2 className="w-3 h-3 animate-spin text-[#6B66C8]" /> Cargando catálogo...
              </span>
            ) : (
              <span className="bg-slate-200 text-slate-700 text-xs font-bold px-2.5 py-0.5 rounded-full">
                {filteredProducts.length} artículo{filteredProducts.length === 1 ? '' : 's'}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-xs w-full sm:w-auto">
            <div className="flex items-center bg-white border border-slate-200 rounded-xl p-1 shadow-2xs w-full sm:w-auto justify-between">
              <button
                onClick={() => setStockFilter('all')}
                className={`flex-1 sm:flex-none px-2.5 py-1 rounded-lg font-bold transition text-center ${
                  stockFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos
              </button>
              <button
                onClick={() => setStockFilter('ready')}
                className={`flex-1 sm:flex-none px-2.5 py-1 rounded-lg font-bold transition text-center ${
                  stockFilter === 'ready' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ⚡ En Stock
              </button>
              <button
                onClick={() => setStockFilter('custom')}
                className={`flex-1 sm:flex-none px-2.5 py-1 rounded-lg font-bold transition text-center ${
                  stockFilter === 'custom' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🛠️ A Pedido
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <select
                aria-label="Ordenar productos" value={sortOption}
                onChange={(e) => setSortOption(e.target.value)}
                className="flex-1 sm:flex-none bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl px-2.5 py-2 focus:ring-2 focus:ring-cyan-500 focus:outline-none"
              >
                <option value="featured">Destacados</option>
                <option value="price-asc">Precio: Menor a Mayor</option>
                <option value="price-desc">Precio: Mayor a Menor</option>
                <option value="name-asc">Nombre: A - Z</option>
              </select>

              <button
                onClick={handleShareCatalog}
                className="flex items-center justify-center p-2.5 sm:px-3 sm:py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition shrink-0 active:scale-95"
                title="Compartir catálogo con los filtros actuales"
              >
                <Share2 className="w-4 h-4 text-cyan-600" />
                <span className="hidden sm:inline">Compartir</span>
              </button>

              <button
                onClick={handlePrintCatalog}
                disabled={isPreparingCatalog}
                className="flex items-center justify-center gap-1.5 p-2.5 sm:px-3.5 sm:py-2 bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 text-white text-xs font-black rounded-xl shadow-xs transition shrink-0 active:scale-95 disabled:opacity-75"
                title="Descargar o imprimir catálogo formal en PDF liviano"
              >
                <Printer className={`w-4 h-4 ${isPreparingCatalog ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">
                  {isPreparingCatalog ? 'Optimizando PDF...' : 'Descargar Catálogo PDF'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Product Cards Grid */}
        {isLoadingProducts && products.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col animate-pulse"
              >
                <div className="relative aspect-square bg-slate-200" />
                <div className="p-3 sm:p-4 flex flex-col flex-1 justify-between gap-3">
                  <div className="space-y-2">
                    <div className="h-4 bg-slate-200 rounded-md w-3/4" />
                    <div className="h-3 bg-slate-100 rounded-md w-1/2" />
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                    <div className="h-5 bg-slate-200 rounded-md w-16" />
                    <div className="h-8 bg-slate-200 rounded-xl w-14" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="text-center py-16 px-4 bg-white rounded-3xl border border-slate-200">
            <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-800">No encontramos productos con este criterio</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              ¿Buscás otro diseño? También podés consultar por fabricación a pedido.
            </p>
            <button
              onClick={() => setIsQuoteModalOpen(true)}
              className="mt-4 px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl hover:bg-slate-800 transition"
            >
              Pedir Cotización de Modelo 3D
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredProducts.slice(0, visibleProductLimit).map((product, index) => {
              const isComboProduct = product.category === 'Kits y Combos' || product.tipo === 'combo' || (Array.isArray(product.piezas) && product.piezas.some((pz: any) => Boolean(pz.producto_id)));
              const comboPiecesCount = product.piezas?.length || 0;
              return (
              <div
                key={product.id}
                className={`bg-white rounded-2xl border transition overflow-hidden flex flex-col group cursor-pointer ${isComboProduct ? 'border-purple-200 shadow-xs hover:border-purple-400 hover:shadow-md' : 'border-slate-200 shadow-xs hover:shadow-md'}`}
                onClick={() => {
                  openProductModal(product);
                }}
              >
                {/* Product Image */}
                <div className="relative aspect-square overflow-hidden bg-slate-100">
                  <img
                    src={getThumbnailUrl(product.image, 400)}
                    alt={product.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    loading={index < 4 ? "eager" : "lazy"} fetchPriority={index < 2 ? "high" : "auto"}
                    decoding="async"
                    onError={(e) => {
                      if (product.image && e.currentTarget.src !== product.image) {
                        e.currentTarget.src = product.image;
                      }
                    }}
                  />
                  {/* Stock status badge */}
                  <div className="absolute top-2 left-2 flex flex-col gap-1">
                    {isComboProduct ? (
                      <span className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md backdrop-blur-xs flex items-center gap-1 shadow-md">
                        <Sparkles className="w-3 h-3 text-amber-300 fill-amber-300" /> COMBO AHORRO ({comboPiecesCount} productos)
                      </span>
                    ) : isProductInStock(product) ? (
                      <span className="bg-emerald-500/90 text-white text-[10px] font-black px-2 py-0.5 rounded-md backdrop-blur-xs flex items-center gap-1 shadow-xs">
                        <Zap className="w-3 h-3" /> En Stock
                      </span>
                    ) : (
                      <span className="bg-cyan-600/90 text-white text-[10px] font-black px-2 py-0.5 rounded-md backdrop-blur-xs flex items-center gap-1 shadow-xs">
                        🛠️ Fabricación: 4 días hábiles
                      </span>
                    )}
                  </div>

                  {/* Component preview avatars for combo */}
                  {isComboProduct && product.piezas && product.piezas.length > 0 && (
                    <div className="absolute bottom-2 left-2 flex -space-x-1.5 overflow-hidden p-0.5 bg-black/50 backdrop-blur-md rounded-full border border-white/20 shadow-xs" title="Artículos incluidos en el combo">
                      {product.piezas.slice(0, 3).map((pz: any, pzIdx: number) => (
                        <img
                          key={pzIdx}
                          src={pz.imagen_url || product.image || '/placeholder.png'}
                          alt={pz.nombre}
                          className="w-5 h-5 rounded-full object-cover border border-white/80"
                          title={`${pz.cantidad || 1}x ${pz.nombre}`}
                        />
                      ))}
                      {product.piezas.length > 3 && (
                        <span className="w-5 h-5 rounded-full bg-slate-800 text-[9px] font-black text-white flex items-center justify-center border border-white/80">
                          +{product.piezas.length - 3}
                        </span>
                      )}
                    </div>
                  )}

                  {product.images && product.images.length > 1 && !isComboProduct && (
                    <span className="absolute bottom-2 right-2 bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs flex items-center gap-1">
                      📷 {product.images.length}
                    </span>
                  )}
                </div>

                {/* Product Info */}
                <div className="p-3 flex-1 flex flex-col justify-between">
                  <div>
                    <span className={`text-[10px] font-bold uppercase tracking-wide ${isComboProduct ? 'text-purple-600' : 'text-cyan-700'}`}>
                      {product.subcategory || product.category}
                    </span>
                    <h3 className={`text-xs font-bold line-clamp-2 mt-0.5 leading-snug transition ${isComboProduct ? 'text-slate-900 group-hover:text-purple-600' : 'text-slate-800 group-hover:text-cyan-600'}`}>
                      {product.title}
                    </h3>
                    {hasValidSize(product.size) && (
                      <p className="text-[11px] font-medium text-slate-500 mt-1 flex items-center gap-1">
                        <span>📐</span>
                        <span className="truncate">{product.size}</span>
                      </p>
                    )}
                  </div>

                    <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                      <div>
                        {isComboProduct ? (
                          <div className="flex flex-col">
                            {product.oldPrice && product.oldPrice > product.price && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-slate-400 line-through font-semibold">
                                  ${product.oldPrice.toLocaleString('es-AR')}
                                </span>
                                <span className="text-[9px] font-black text-emerald-600 bg-emerald-50 px-1 rounded border border-emerald-200">
                                  -{Math.round(((product.oldPrice - product.price) / product.oldPrice) * 100)}%
                                </span>
                              </div>
                            )}
                            <span className="text-sm font-black text-purple-700">
                              ${product.price.toLocaleString('es-AR')}
                            </span>
                            <span className="text-[9px] font-black text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded w-fit mt-0.5 tracking-tight border border-purple-200/60">
                              COMBO COMPLETO
                            </span>
                          </div>
                        ) : (
                          <div>
                            {product.oldPrice && (
                              <span className="text-[10px] text-slate-400 line-through mr-1 font-semibold">
                                ${product.oldPrice.toLocaleString('es-AR')}
                              </span>
                            )}
                            <div className="flex flex-col">
                              <div className="flex items-baseline gap-1">
                                {product.piezas && product.piezas.length > 0 && (
                                  <span className="text-[10px] font-bold text-slate-400 uppercase">
                                    Desde
                                  </span>
                                )}
                                <span className="text-sm font-black text-slate-900">
                                  ${((product.piezas && product.piezas.length > 0)
                                    ? (Math.min(...product.piezas.map(pz => Number(pz.precio) || 0).filter(pr => pr > 0)) || product.price)
                                    : product.price).toLocaleString('es-AR')}
                                </span>
                              </div>
                              {product.piezas && product.piezas.length > 0 && (
                                <span className="text-[10px] font-extrabold text-cyan-700 bg-cyan-50 px-1.5 py-0.5 rounded w-fit mt-0.5 tracking-tight border border-cyan-200/50">
                                  +VER PIEZAS
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => handleShareProduct(e, product)}
                        className="p-2 text-slate-400 hover:text-cyan-600 hover:bg-slate-100 rounded-xl transition active:scale-90"
                        title="Compartir producto"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (requiresPersonalization(product.title) || product.piezas?.length) {
                            openProductModal(product);
                          } else {
                            addToCart(product);
                          }
                        }}
                        className={`p-2 ${isComboProduct ? 'bg-purple-600 hover:bg-purple-700' : 'bg-slate-900 hover:bg-cyan-600'} text-white rounded-xl transition active:scale-90`}
                        title={requiresPersonalization(product.title) ? "Personalizar" : isComboProduct ? "Ver combo y agregar" : product.piezas?.length ? "Ver opciones y piezas" : "Agregar al Carrito"}
                      >
                        {requiresPersonalization(product.title) ? <span className="text-xs font-bold">Personalizar</span> : isComboProduct ? <Sparkles className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        )}

        {filteredProducts.length > visibleProductLimit && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-5 text-sm font-bold text-slate-900 hover:bg-slate-100"
              onClick={() => setCatalogBatch({ filterKey: catalogFilterKey, limit: visibleProductLimit + CATALOG_BATCH_SIZE })}
            >
              Mostrar más productos
            </button>
          </div>
        )}

        {/* ======================================================== */}
        {/* SECCIÓN DE RESEÑAS Y PRUEBA SOCIAL (SOCIAL PROOF) */}
        {/* ======================================================== */}
        <section className="mt-16 pt-10 border-t border-slate-200/80 print:hidden">
          <div className="text-center max-w-2xl mx-auto mb-8">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-bold mb-3 shadow-2xs">
              <div className="flex text-amber-400">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                ))}
              </div>
              <span>4.9 / 5.0 — Más de 1.200 clientes satisfechos</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Elegido por pasteleras, ceramistas y talleres en todo el país
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-2">
              Diseñamos cortantes con filo nítido y herramientas 3D pensadas para el uso real y diario en tu taller o cocina.
            </p>
          </div>

          {/* Grid de Reseñas Reales */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                name: 'Florencia R.',
                role: 'Pastelería & Cookies',
                city: 'La Plata, Bs. As.',
                initials: 'FR',
                bgColor: 'bg-emerald-100 text-emerald-800',
                product: 'Kit Cortantes Navideños + Personalizado',
                comment: 'Los cortantes tienen el filo biselado justo. La masa no se deforma al cortar y los detalles del marcador salen nítidos en la primera pasada. ¡Recomendadísimos!',
              },
              {
                name: 'Matías G.',
                role: 'Taller de Cerámica Barro Vivo',
                city: 'Córdoba Capital',
                initials: 'MG',
                bgColor: 'bg-amber-100 text-amber-800',
                product: 'Sellos con Mango Ergonómico',
                comment: 'El relieve es súper profundo y la ergonomía del mango te ahorra mucho cansancio en tiradas de 50 o 100 tazas. No se pega a la arcilla húmeda.',
              },
              {
                name: 'Valeria M.',
                role: 'Cotillón & Ambientaciones',
                city: 'Rosario, Santa Fe',
                initials: 'VM',
                bgColor: 'bg-cyan-100 text-cyan-800',
                product: 'Pedido por Mayor (50 Cortantes)',
                comment: 'Necesitaba un pedido urgente con personajes infantiles y lo despacharon en 48 hs exactas. Llegó embalado perfecto por Correo Argentino.',
              },
              {
                name: 'Sofía & Lucas',
                role: 'Emprendimiento Didáctico',
                city: 'Mendoza',
                initials: 'SL',
                bgColor: 'bg-purple-100 text-purple-800',
                product: 'Piezas Didácticas Montessori',
                comment: 'La terminación de las piezas es excelente, sin rebabas ni hilos plásticos. La atención por WhatsApp para consultar colores fue de diez.',
              },
            ].map((review, idx) => (
              <div
                key={idx}
                className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:shadow-md transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex text-amber-400">
                      {[...Array(5)].map((_, i) => (
                        <Star key={i} className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/60">
                      <ShieldCheck className="w-3 h-3" /> Verificada
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed font-medium italic">
                    "{review.comment}"
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${review.bgColor}`}>
                    {review.initials}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 truncate">{review.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{review.role} • {review.city}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Franja de Garantías y Beneficios */}
          <div className="mt-10 grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/70 text-center flex flex-col items-center">
              <div className="w-10 h-10 rounded-xl bg-cyan-100 text-cyan-800 flex items-center justify-center mb-2">
                <Zap className="w-5 h-5" />
              </div>
              <h4 className="text-xs font-black text-slate-900">Fabricación en 4 días hábiles</h4>
              <p className="text-[11px] text-slate-500 mt-1">Fabricamos de lunes a viernes. Entregas coordinadas martes y jueves después de las 17 h.</p>
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/70 text-center flex flex-col items-center">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center mb-2">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h4 className="text-xs font-black text-slate-900">PLA Atóxico y Seguro</h4>
              <p className="text-[11px] text-slate-500 mt-1">Material biodegradable de primera calidad.</p>
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/70 text-center flex flex-col items-center">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-800 flex items-center justify-center mb-2">
                <Truck className="w-5 h-5" />
              </div>
              <h4 className="text-xs font-black text-slate-900">Entregas en nuestra zona</h4>
              <p className="text-[11px] text-slate-500 mt-1">{LOCAL_COVERAGE}. Retiro sin cargo en el taller.</p>
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/70 text-center flex flex-col items-center">
              <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-800 flex items-center justify-center mb-2">
                <MessageCircle className="w-5 h-5" />
              </div>
              <h4 className="text-xs font-black text-slate-900">Atención Personalizada</h4>
              <p className="text-[11px] text-slate-500 mt-1">Respondemos tus dudas directo por WhatsApp.</p>
            </div>
          </div>
        </section>

        {/* Footer Comercial Público */}
        <footer className="mt-16 pt-8 pb-12 border-t border-slate-200 text-slate-600 text-xs print:hidden">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xl">✨</span>
              <div>
                <p className="font-black text-slate-900 text-sm">3LD Impresión 3D</p>
                <p className="text-[11px] text-slate-500">Diseño y Fabricación Digital para Emprendedores y Hogar</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] font-bold text-slate-600">
              <button onClick={() => setIsQuoteModalOpen(true)} className="hover:text-cyan-600 transition">Cotizar Modelo STL</button>
              <span>•</span>
              <a href={getAdvisorWhatsAppUrl()} target="_blank" rel="noopener noreferrer" className="hover:text-cyan-600 transition">WhatsApp Oficial</a>
              <span>•</span>
              <a href="/envios-devoluciones.html">Envíos y devoluciones</a>
              <a href="/envios-devoluciones.html#arrepentimiento" className="font-black underline">Botón de arrepentimiento</a>
              <a href="mailto:3lddidacticos@gmail.com">3lddidacticos@gmail.com</a>
              <a href="tel:+542257512597">2257 512597</a>
            </div>
            <p className="text-[10px] text-slate-400">© {new Date().getFullYear()} 3LD. Todos los derechos reservados.</p>
          </div>
        </footer>
      </main>
      </>}

      <a href="/envios-devoluciones.html#arrepentimiento" className="fixed bottom-3 left-3 z-40 bg-white border rounded-full px-3 py-2 text-xs font-bold shadow">Botón de arrepentimiento</a>

      {/* Cart Drawer */}
      {isCartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-labelledby="cart-title" className="flex h-dvh min-h-0 w-full max-w-[560px] flex-col overflow-hidden bg-white shadow-2xl" data-testid="cart-drawer-v2">
            <header className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-5 sm:px-7">
              <div><h2 id="cart-title" className="text-xl font-extrabold tracking-tight text-slate-900">Tu carrito</h2><p className="mt-1 text-sm text-slate-500">{cartItemsCount} {cartItemsCount === 1 ? 'artículo seleccionado' : 'artículos seleccionados'}</p></div>
              <button onClick={() => setIsCartOpen(false)} aria-label="Cerrar carrito" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="cart-scroll-content">
              {cart.length === 0 ? (
                <div className="px-7 py-20 text-center"><ShoppingCart className="mx-auto mb-4 h-10 w-10 text-slate-300" /><h3 className="font-bold">Tu carrito está vacío</h3><p className="mt-2 text-sm text-slate-500">Elegí algo que te guste y lo guardamos acá.</p><button onClick={() => setIsCartOpen(false)} className="mt-6 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white">Explorar productos</button></div>
              ) : (
                <div className="px-5 pb-6 sm:px-7">
                  <div className="py-4"><FreeShippingProgress subtotal={cartSubtotal} /></div>
                  <div aria-label="Productos del carrito" className="divide-y divide-slate-100">
                    {cart.map(item => {
                      const kitFigures = getKitFigureCount({ ...item, figuras_por_kit: products.find(p => String(p.id) === String(item.id))?.figuras_por_kit ?? item.figuras_por_kit });
                      return (
                      <article key={`${item.id}-${item.color}-${JSON.stringify([item.selectedPieceIds || [], item.personalizedName])}`} className="grid grid-cols-[72px_minmax(0,1fr)] gap-4 py-5 sm:grid-cols-[88px_minmax(0,1fr)]">
                        <img src={item.image} alt={item.title} className="h-[88px] w-full rounded-xl bg-slate-50 object-cover sm:h-[104px]" />
                        <div className="min-w-0">
                          <div className="flex items-start justify-between gap-2"><h3 className="text-sm font-bold leading-snug text-slate-900">{item.title}</h3><button onClick={() => removeCartItem(item.id, item.color, item.selectedPieceIds, item.personalizedName)} aria-label={`Quitar ${item.title}`} className="-mr-2 -mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></div>
                          {item.personalizedName && <p className="text-xs text-slate-700">Nombre: {item.personalizedName} · Foto por WhatsApp</p>}
                          {requiresPersonalization(item.title) && !item.personalizedName && <button type="button" className="text-xs font-bold text-cyan-800 underline" onClick={() => {
                            const product = products.find(product => String(product.id) === String(item.id));
                            if (product) { setIsCartOpen(false); openProductModal(product); }
                          }}>Falta personalizar. Quitá esta línea y agregá el artículo personalizado.</button>}

                          {kitFigures && <p className="mt-1 text-xs font-bold text-cyan-800" data-testid="cart-kit-label">Kit completo · {kitFigures} {kitFigures === 1 ? 'figura' : 'figuras'}</p>}
                          <p className="mt-1 text-xs text-slate-500">{item.color}</p>
                          {kitFigures && <p className="mt-2 text-xs text-slate-600">{item.qty} {item.qty === 1 ? 'kit' : 'kits'} · {item.qty * kitFigures} figuras en total · ${item.price.toLocaleString('es-AR')} por kit</p>}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center rounded-lg border border-slate-200"><button aria-label={`Reducir cantidad de ${item.title}`} onClick={() => updateCartQty(item.id, item.color, -1, item.selectedPieceIds, item.personalizedName)} className="h-8 w-8 text-slate-600 hover:bg-slate-50">−</button><span className="min-w-7 text-center text-sm font-bold">{item.qty}</span><button aria-label={`Aumentar cantidad de ${item.title}`} onClick={() => updateCartQty(item.id, item.color, 1, item.selectedPieceIds, item.personalizedName)} className="h-8 w-8 text-slate-600 hover:bg-slate-50">+</button></div>
                            <p className="text-sm font-extrabold text-slate-900">${(item.price * item.qty).toLocaleString('es-AR')}</p>
                          </div>
                        </div>
                      </article>
                    );})}
                  </div>

                  <fieldset className="mt-3 border-t border-slate-200 pt-5">
                    <legend className="float-left mb-3 w-full text-sm font-extrabold text-slate-900">¿Cómo lo recibís?</legend>
                    <div className="clear-both grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
                      <button type="button" aria-pressed={deliveryMethod === 'pickup'} onClick={() => setDeliveryMethod('pickup')} className={`rounded-lg px-3 py-3 text-sm font-bold transition ${deliveryMethod === 'pickup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}>Retiro en taller <span className="block text-xs font-normal text-emerald-700">Gratis</span></button>
                      <button type="button" aria-pressed={deliveryMethod === 'shipping'} onClick={() => setDeliveryMethod('shipping')} className={`rounded-lg px-3 py-3 text-sm font-bold transition ${deliveryMethod === 'shipping' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}>{correoEnabled ? 'Envío a domicilio' : 'Envío local'} <span className="block text-xs font-normal">{correoEnabled ? 'La Costa y todo el país' : 'La Costa'}</span></button>
                    </div>
                    {deliveryMethod === 'pickup' ? <p className="mt-3 text-xs leading-relaxed text-slate-500">Salta 3169, San Bernardo del Tuyú.</p> : (
                      <div className="mt-3 space-y-3">
                        <p className="text-xs text-slate-500">
                          {correoEnabled ? '{LOCAL_COVERAGE}. Correo Argentino a todo el país.' : 'Cobertura en La Costa, excepto Costa Esmeralda.'}
                        </p>
                        <form onSubmit={handleCalculateShipping} className="flex gap-2">
                          <label className="min-w-0 flex-1">
                            <span className="sr-only">Código postal de entrega</span>
                            <input
                              aria-describedby={isOutsideDeliveryArea ? 'delivery-coverage-notice' : undefined}
                              inputMode="numeric"
                              autoComplete="postal-code"
                              maxLength={4}
                              value={postalCode}
                              onChange={event => setPostalCode(event.target.value.replace(/[^0-9]/g, ''))}
                              placeholder="Código postal · ej. 7111"
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm focus:outline-cyan-500"
                            />
                          </label>
                          {correoEnabled && shippingProvider === 'correo' && (
                            <button disabled={isCalculatingShipping || !validPostalCode} className="rounded-lg bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-50">
                              {isCalculatingShipping ? 'Calculando…' : 'Calcular'}
                            </button>
                          )}
                        </form>
                        {correoEnabled && isLocalDestination && (
                          <label className="block text-sm text-slate-700">
                            Modalidad de entrega
                            <select value={shippingProvider} onChange={event => setPreferCorreo(event.target.value === 'correo')} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2">
                              <option value="local">Entrega local en La Costa</option>
                              <option value="correo">Correo Argentino a domicilio</option>
                            </select>
                          </label>
                        )}
                        {shippingProvider === 'correo' && shippingError?.key === shippingKey && <p role="alert" className="text-sm text-red-700">{shippingError.message}</p>}
                        {isOutsideDeliveryArea && <p id="delivery-coverage-notice" role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm leading-relaxed text-amber-900">Este código postal está fuera de nuestra zona de entrega. Podés retirar en el taller o consultarnos por WhatsApp antes de pagar.<a onClick={() => trackEvent({ tipo: 'whatsapp_click', metadata: { origen: 'carrito_fuera_cobertura', motivo: 'consulta_entrega', codigo_postal: postalCode.trim(), articulos: cartItemsCount, valor: cartSubtotal } })} href={`https://wa.me/5492257512597?text=${encodeURIComponent(`¡Hola 3LD! Quisiera consultar si podemos coordinar una entrega al código postal ${postalCode.trim()}. Vi que está fuera de la zona de entrega de la tienda.`)}`} target="_blank" rel="noopener noreferrer" className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 font-bold text-white transition hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"><MessageCircle className="h-4 w-4 shrink-0" />Consultar entrega por WhatsApp</a></p>}
                        {shippingQuote && <div role="status" className="text-sm text-slate-700">
                          {shippingQuote.serviceName} · <strong>{shippingQuote.price === 0 ? 'gratis' : `$${shippingQuote.price.toLocaleString('es-AR')}`}</strong>
                          {shippingQuote.estimatedDays && <p className="text-xs text-slate-500">{shippingQuote.estimatedDays}</p>}
                        </div>}
                      </div>
                    )}
                    <div className="mt-3"><DeliveryEstimate compact requiresManufacturing={cart.some(item => !isProductInStock(products.find(p => String(p.id) === String(item.id))))} method={deliveryMethod === 'shipping' && correoEnabled && shippingProvider === 'correo' ? 'courier' : deliveryMethod} /></div>
                  </fieldset>
                  <details className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-600"><summary className="cursor-pointer">Ver detalle del total</summary><dl className="mt-3 space-y-2"><div className="flex justify-between"><dt>Productos</dt><dd>${cartSubtotal.toLocaleString('es-AR')}</dd></div><div className="flex justify-between"><dt>Entrega</dt><dd>{deliveryMethod === 'pickup' || shippingQuote?.price === 0 ? 'Gratis' : shippingQuote ? `$${shippingQuote.price.toLocaleString('es-AR')}` : 'A calcular'}</dd></div></dl></details>
                </div>
              )}
            </div>

            {cart.length > 0 && (
              <footer className="max-h-[45dvh] shrink-0 overflow-y-auto border-t border-slate-200 bg-white px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-7" data-testid="cart-checkout-footer">
                <div className="mb-4 flex items-center justify-between gap-3"><div><p className="text-sm text-slate-500">{deliveryMethod === 'shipping' && !shippingQuote ? 'Subtotal · envío a calcular' : 'Total a pagar'}</p></div><p className="text-2xl font-extrabold tracking-tight text-slate-900">${(cartSubtotal + (deliveryMethod === 'shipping' ? (shippingQuote?.price || 0) : 0)).toLocaleString('es-AR')}</p></div>
                {hasPendingPersonalization && <p role="status" className="mb-2 text-sm text-amber-900">Completá la personalización para continuar con el pago online.</p>}
                {isMpEnabled && <button onClick={() => { trackEvent({ tipo: 'iniciar_pago', metadata: { canal: 'mercadopago' } }); if (!buyerInfo.nombre.trim() || !buyerInfo.telefono.trim()) setIsBuyerModalOpen(true); else handleMercadoPagoCheckout(); }} disabled={hasPendingPersonalization || isProcessingMp || (deliveryMethod === 'shipping' && !shippingQuote)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#009EE3] px-4 py-3.5 text-sm font-extrabold text-white transition hover:bg-[#0089c7] disabled:opacity-50"><CreditCard className="h-4 w-4" />{isProcessingMp ? 'Conectando…' : 'Continuar con Mercado Pago'}</button>}
                <button onClick={() => { setIsCartOpen(false); setIsWhatsAppReviewOpen(true); }} className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-bold ${isMpEnabled ? 'mt-1 text-emerald-800 hover:bg-emerald-50' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}><MessageCircle className="h-4 w-4" />{isMpEnabled ? 'O coordinar por WhatsApp' : 'Coordinar pedido por WhatsApp'}</button>
              </footer>
            )}
          </section>
        </div>
      )}

      {isWhatsAppReviewOpen && cart.length > 0 && <WhatsAppOrderReview
        notes={whatsAppNotes}
        onNotesChange={setWhatsAppNotes}
        items={cart.map(item => ({ ...item, figuras_por_kit: products.find(p => String(p.id) === String(item.id))?.figuras_por_kit ?? item.figuras_por_kit }))}
        delivery={deliveryMethod === 'pickup' ? 'Retiro en taller: Salta 3169, San Bernardo del Tuyú.' : `${shippingQuote?.serviceName || 'Entrega a domicilio a coordinar'}${postalCode ? ` · CP ${postalCode}` : ''}`}
        shippingCost={deliveryMethod === 'pickup' ? 0 : (shippingQuote?.price ?? null)}
        onBack={() => { setIsWhatsAppReviewOpen(false); setIsCartOpen(true); }}
        postalCode={deliveryMethod === 'shipping' ? destination : null}
        onContinue={async data => { await handleWhatsAppCheckout(data); setIsWhatsAppReviewOpen(false); setIsCartOpen(true); }}
      />}

      {/* Product Detail Modal (Unificado) */}
      <ProductStoreDetailModal
        product={activeProductModal}
        cartItems={cart}
        quoteShipping={quoteProductShipping}
        isOpen={!!activeProductModal}
        onClose={closeProductModal}
        onAddToCart={addToCart}
        onShare={(product) => setSocialShareProduct(product)}
      />

      {/* STL Quote Modal */}
      {isQuoteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-slate-900 font-black text-base">
                <Layers className="w-5 h-5 text-cyan-600" />
                <span>Cotizar Archivo 3D (STL)</span>
              </div>
              <button onClick={() => setIsQuoteModalOpen(null as any)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mt-3 leading-relaxed">
              Enviamos el enlace o archivo de tu modelo 3D por WhatsApp y te enviamos la cotización en minutos.
            </p>

            <button
              onClick={() => {
                const text = encodeURIComponent('¡Hola 3LD! 👋 Quisiera solicitar la cotización de una pieza 3D personalizada.');
                window.open(`https://wa.me/5492257512597?text=${text}`, '_blank');
              }}
              className="w-full mt-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-2xl shadow-md flex items-center justify-center gap-2 transition"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Cotizar por WhatsApp</span>
            </button>
          </div>
        </div>
      )}

      {/* MODAL DATOS DEL COMPRADOR (MERCADO PAGO) */}
      {isBuyerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-[#009EE3]/10 text-[#009EE3] rounded-xl">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900 leading-tight">Datos para el Cobro y Entrega</h3>
                  <p className="text-[11px] text-slate-500">Completá tus datos para redirigirte a Mercado Pago</p>
                </div>
              </div>
              <button onClick={() => setIsBuyerModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setIsBuyerModalOpen(false);
                handleMercadoPagoCheckout();
              }}
              className="space-y-3.5 mt-4 text-xs"
            >
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nombre y Apellido *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Florencia Rodríguez"
                  value={buyerInfo.nombre}
                  onChange={(e) => setBuyerInfo({ ...buyerInfo, nombre: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Teléfono / WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    placeholder="Ej: 11 2345-6789"
                    value={buyerInfo.telefono}
                    onChange={(e) => setBuyerInfo({ ...buyerInfo, telefono: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Email (Comprobante)</label>
                  <input
                    type="email"
                    placeholder="tu@email.com"
                    value={buyerInfo.email}
                    onChange={(e) => setBuyerInfo({ ...buyerInfo, email: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              </div>

              {deliveryMethod === 'pickup' ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start gap-2.5">
                  <Store className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold text-[12px] block">Retiro en Taller (Sin costo):</span>
                    <p className="font-semibold text-emerald-800 text-[11px]">Salta 3169, San Bernardo del Tuyú</p>
                    <p className="text-[10px] text-emerald-700 mt-0.5">Te notificaremos por WhatsApp y Email cuando tu pedido esté fabricado.</p>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Dirección de Entrega a Domicilio * {shippingQuote ? `(${shippingQuote.serviceName})` : ''}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Calle, número, piso/depto, localidad..."
                    value={buyerInfo.direccion}
                    onChange={(e) => setBuyerInfo({ ...buyerInfo, direccion: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:ring-2 focus:ring-sky-500 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">Notas o aclaraciones para el taller (Opcional)</label>
                <textarea
                  rows={2}
                  placeholder="Ej: Dejar en portería, color preferido..."
                  value={buyerInfo.notas}
                  onChange={(e) => setBuyerInfo({ ...buyerInfo, notas: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 focus:ring-2 focus:ring-sky-500 outline-none resize-none"
                />
              </div>

              <DeliveryEstimate
                requiresManufacturing={cart.some(item => !isProductInStock(products.find(p => String(p.id) === String(item.id))))}
                method={deliveryMethod === 'shipping' && correoEnabled && shippingProvider === 'correo' ? 'courier' : deliveryMethod}
              />

              {personalizationNotes && <section className="rounded-xl border border-slate-200 p-3">
                <h4 className="font-bold">Personalización del pedido</h4>
                <p className="whitespace-pre-line break-words text-xs text-slate-700">{personalizationNotes}</p>
                <p className="mt-1 text-xs text-slate-600">Después de pagar, adjuntá cada foto por WhatsApp e indicá el número de pedido y el nombre a imprimir.</p>
              </section>}
              <div className="p-3 bg-sky-50 rounded-2xl border border-sky-100 flex items-center justify-between text-xs">
                <span className="font-bold text-sky-900">Total a Pagar en Mercado Pago:</span>
                <span className="font-black text-base text-sky-600">
                  ${(cartSubtotal + (deliveryMethod === 'shipping' ? (shippingQuote?.price || 0) : 0)).toLocaleString('es-AR')}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBuyerModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200 transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isProcessingMp}
                  className="px-5 py-2.5 bg-[#009EE3] hover:bg-[#0089c7] text-white font-black rounded-xl shadow-md transition flex items-center gap-1.5"
                >
                  {isProcessingMp ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Cargando...</span>
                    </>
                  ) : (
                    <>
                      <span>Ir a Pagar 🔒</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PAGO EXITOSO MERCADO PAGO */}
      {paymentSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in zoom-in-95 duration-200">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 text-center">
            <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center mb-4 shadow-lg shadow-emerald-500/20">
              <ShieldCheck className="w-9 h-9" />
            </div>

            <span className="inline-block bg-emerald-100 text-emerald-800 text-[10px] font-black px-3 py-1 rounded-full border border-emerald-200 uppercase tracking-wider mb-2">
              ¡Pago Acreditado!
            </span>

            <h3 className="text-xl font-black text-slate-900 tracking-tight">¡Gracias por tu compra!</h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Tu pedido <strong>{paymentSuccessModal !== 'OK' ? `#${paymentSuccessModal}` : ''}</strong> fue recibido y ya se encuentra registrado en nuestro taller para su impresión y despacho.
            </p>

            <div className="mt-5 space-y-2">
              <button
                onClick={() => {
                  if (receiptOrder) {
                    handleDownloadReceiptTxt(receiptOrder);
                  } else if (paymentSuccessModal && paymentSuccessModal !== 'OK') {
                    handleOpenReceipt(paymentSuccessModal);
                  }
                }}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs rounded-xl shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Descargar Comprobante al Celular</span>
              </button>

              {paymentSuccessModal && paymentSuccessModal !== 'OK' && (
                <button
                  onClick={() => handleOpenReceipt(paymentSuccessModal)}
                  disabled={isLoadingReceipt}
                  className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-extrabold text-xs rounded-xl shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {isLoadingReceipt ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  <span>Ver / Imprimir Ticket Completo</span>
                </button>
              )}

              <a
                href={`https://wa.me/5492257512597?text=${encodeURIComponent(`¡Hola 3LD! 👋 Acabo de abonar mi pedido ${paymentSuccessModal !== 'OK' ? `#${paymentSuccessModal}` : ''} por la tienda web.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 bg-[#25D366] hover:bg-[#20ba5a] text-white font-extrabold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Avisar por WhatsApp</span>
              </a>

              <button
                onClick={() => setPaymentSuccessModal(null)}
                className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition"
              >
                Continuar Navegando
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL COMPROBANTE DE COMPRA / TICKET IMPRIMIBLE */}
      {receiptOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 max-h-[95vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 print:hidden">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/10 text-cyan-600 flex items-center justify-center">
                  <Printer className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900 leading-tight">Comprobante de Pedido</h3>
                  <p className="text-[11px] text-slate-500">Orden #{receiptOrder.numero}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleDownloadReceiptTxt(receiptOrder)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs active:scale-95"
                  title="Descargar comprobante en tu dispositivo"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar</span>
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir / PDF</span>
                </button>
                <button
                  onClick={() => setReceiptOrder(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Content Area */}
            <div className="p-2 sm:p-4 overflow-y-auto flex-1 text-slate-800 space-y-4 text-xs font-sans">
              {/* Header */}
              <div className="flex justify-between items-start border-b border-slate-200 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-black tracking-tight text-slate-900">3LD</span>
                    <span className="text-xs bg-cyan-100 text-cyan-800 font-extrabold px-2 py-0.5 rounded-md">Impresión 3D</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">Fabricación Aditiva & Prototipado</p>
                  <p className="text-[11px] text-slate-500">Salta 3169, San Bernardo del Tuyú</p>
                  <p className="text-[11px] text-slate-500">WhatsApp: +54 9 2257 51-2597</p>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg text-[10px] font-black uppercase mb-1">
                    {receiptOrder.mercadopago_status === 'approved' ? 'Pago Acreditado' : 'Pedido Registrado'}
                  </span>
                  <p className="text-xs font-bold text-slate-900">Orden: #{receiptOrder.numero}</p>
                  <p className="text-[11px] text-slate-500">
                    Fecha: {receiptOrder.fecha ? new Date(receiptOrder.fecha).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'}
                  </p>
                </div>
              </div>

              {/* Customer & Delivery Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <div>
                  <h4 className="font-black text-[11px] text-slate-500 uppercase tracking-wider mb-1">Datos del Cliente:</h4>
                  <p className="font-extrabold text-slate-900">{receiptOrder.cliente?.nombre || 'Consumidor Final'}</p>
                  {receiptOrder.cliente?.telefono && <p className="text-[11px] text-slate-600">Tel: {receiptOrder.cliente.telefono}</p>}
                  {receiptOrder.cliente?.email && <p className="text-[11px] text-slate-600">Email: {receiptOrder.cliente.email}</p>}
                </div>
                <div>
                  <h4 className="font-black text-[11px] text-slate-500 uppercase tracking-wider mb-1">Forma de Entrega:</h4>
                  <p className="font-extrabold text-slate-900">{receiptOrder.entrega_tipo || 'A coordinar'}</p>
                  <p className="text-[11px] text-slate-600">{receiptOrder.entrega_direccion || 'Salta 3169, San Bernardo'}</p>
                  {receiptOrder.notas?.includes('Foto por WhatsApp') && <a className="block text-sm font-bold text-emerald-800 underline" target="_blank" rel="noopener noreferrer" href={`https://wa.me/5492257512597?text=${encodeURIComponent(`Hola 3LD, les envío la foto para el pedido #${receiptOrder.numero}.`)}`}>Enviar foto del pedido por WhatsApp</a>}
                  {receiptOrder.notas && (
                    <p className="text-[10px] text-slate-500 italic mt-1 bg-white p-1 rounded border border-slate-100">
                      Nota: {receiptOrder.notas}
                    </p>
                  )}
                </div>
              </div>

              {/* Items Table */}
              <div>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[10px] font-black uppercase text-slate-400">
                      <th className="py-1.5">Cant.</th>
                      <th className="py-1.5">Descripción / Producto</th>
                      <th className="py-1.5 text-right">Precio Unit.</th>
                      <th className="py-1.5 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {receiptOrder.items?.map((item: any, idx: number) => (
                      <tr key={idx} className="text-xs">
                        <td className="py-2 font-black">{item.cantidad}x</td>
                        <td className="py-2">
                          <p className="font-bold text-slate-900">{item.descripcion}</p>
                          {item.notas && <p className="text-[10px] text-slate-500">{item.notas}</p>}
                        </td>
                        <td className="py-2 text-right font-medium">${Number(item.precio_unit).toLocaleString('es-AR')}</td>
                        <td className="py-2 text-right font-bold">${Number(item.subtotal).toLocaleString('es-AR')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="border-t border-slate-200 pt-3 space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal Productos:</span>
                  <span className="font-bold">${Number(receiptOrder.subtotal || 0).toLocaleString('es-AR')}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Costo de Entrega:</span>
                  <span className="font-bold">
                    {Number(receiptOrder.costo_envio || 0) === 0 ? '¡GRATIS!' : `$${Number(receiptOrder.costo_envio).toLocaleString('es-AR')}`}
                  </span>
                </div>
                <div className="flex justify-between text-base font-black text-slate-900 pt-2 border-t border-slate-200">
                  <span>TOTAL ABONADO:</span>
                  <span className="text-cyan-600">${Number(receiptOrder.total || 0).toLocaleString('es-AR')}</span>
                </div>
              </div>

              {/* Footer Note */}
              <div className="bg-cyan-50 p-2.5 rounded-xl border border-cyan-100 text-[10px] text-cyan-900 text-center leading-relaxed">
                ¡Gracias por confiar en <strong>3LD Impresión 3D</strong>! Conservá este comprobante. Te enviaremos actualizaciones del estado de producción a tu contacto.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Categories Bottom Sheet Modal */}
      {isMobileCatMenuOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150 p-0 sm:p-4">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in slide-in-from-bottom duration-200">
            {/* Drawer Header */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#6B66C8]/10 text-[#6B66C8]">
                  <Layers className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Categorías de la Tienda</h3>
                  <p className="text-[11px] text-slate-500 font-medium">{categories.length - 1} categorías disponibles</p>
                </div>
              </div>
              <button
                onClick={() => setIsMobileCatMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-full transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Categories Grid (2 Columnas con Foto en Celular) */}
            <div className="p-3 overflow-y-auto max-h-[75vh] flex-1">
              <div className="grid grid-cols-2 gap-2.5">
                {categories
                  .filter((cat) => cat.id === 'all' || (cat.productos_count ?? 0) > 0)
                  .map((cat) => {
                  const active = selectedCategory === cat.id || (selectedCategory === 'all' && cat.id === 'all');
                  return (
                    <button
                      key={cat.id}
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        setSelectedSubcategory('all');
                        setIsMobileCatMenuOpen(false);
                      }}
                      className={`group relative flex flex-col overflow-hidden rounded-2xl border transition-all text-left ${
                        active
                          ? 'border-[#6B66C8] ring-2 ring-[#6B66C8]/40 bg-[#EFEBFC] shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      {/* Imagen o Ícono destacado */}
                      <div className="relative aspect-4/3 w-full overflow-hidden bg-slate-100 flex items-center justify-center">
                        {cat.image ? (
                          <img
                            src={cat.image}
                            alt={cat.name}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                              const fallback = e.currentTarget.parentElement?.querySelector('.cat-emoji-fallback') as HTMLElement;
                              if (fallback) fallback.style.display = 'flex';
                            }}
                          />
                        ) : null}
                        <div
                          className={`cat-emoji-fallback flex h-full w-full items-center justify-center bg-gradient-to-br from-[#6B66C8]/10 to-[#6B66C8]/25 text-3xl ${
                            cat.image ? 'hidden' : ''
                          }`}
                        >
                          {cat.icon || '✨'}
                        </div>

                        {/* Cantidad de productos */}
                        {cat.productos_count !== undefined && cat.id !== 'all' && (
                          <span className="absolute top-1.5 right-1.5 rounded-full bg-slate-900/75 backdrop-blur-xs px-2 py-0.5 text-[10px] font-extrabold text-white shadow-2xs">
                            {cat.productos_count}
                          </span>
                        )}

                        {/* Tag Top / Destacada */}
                        {cat.es_destacada && (
                          <span className="absolute top-1.5 left-1.5 rounded-full bg-amber-500 text-white text-[9px] font-bold px-1.5 py-0.2 shadow-2xs flex items-center gap-0.5">
                            <Star className="w-2.5 h-2.5 fill-white text-white" /> Top
                          </span>
                        )}
                      </div>

                      {/* Info Nombre e Ícono */}
                      <div className="p-2.5 flex items-center justify-between gap-1">
                        <div className="min-w-0 flex-1">
                          <p className={`text-xs font-black truncate leading-tight ${active ? 'text-[#6B66C8]' : 'text-slate-900'}`}>
                            {cat.name}
                          </p>
                        </div>
                        <span className="text-xs shrink-0">{cat.icon}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav data-testid="store-mobile-navigation" className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-6 py-2 flex items-center justify-between shadow-lg">
        <button
          onClick={startShopping}
          className="flex flex-col items-center text-slate-700 hover:text-cyan-600 active:scale-95"
        >
          <Sparkles className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5">Inicio</span>
        </button>

        <button
          onClick={() => {
            setIsQuoteModalOpen(true);
          }}
          className="flex flex-col items-center text-slate-700 hover:text-cyan-600 active:scale-95"
        >
          <Layers className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5">Cotizar STL</span>
        </button>

        <button
          onClick={() => setIsCartOpen(true)}
          className="relative flex flex-col items-center text-slate-700 hover:text-cyan-600 active:scale-95"
        >
          <ShoppingCart className="w-5 h-5" />
          {cartItemsCount > 0 && (
            <span className="absolute -top-1 right-2 bg-cyan-500 text-white text-[9px] font-black w-4 h-4 rounded-full flex items-center justify-center">
              {cartItemsCount}
            </span>
          )}
          <span className="text-[10px] font-semibold mt-0.5">Carrito</span>
        </button>
      </nav>

      {/* Floating Advisor WhatsApp Button */}
      {!showHome && !isCartOpen && (
        <div className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-30 flex items-center group print:hidden">
          {/* Tooltip visible on hover */}
          <div className="pointer-events-none absolute right-full mr-3 whitespace-nowrap rounded-xl bg-slate-900/90 backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-white shadow-xl opacity-0 translate-x-2 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 flex items-center gap-1.5 border border-slate-700/50">
            <Headset className="w-3.5 h-3.5 text-emerald-400" />
            <span>Contactar a un asesor</span>
            <div className="absolute left-full top-1/2 -translate-y-1/2 border-4 border-transparent border-l-slate-900/90" />
          </div>

          <a
            href={getAdvisorWhatsAppUrl()}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackWhatsAppClick('asesor_flotante', activeProductModal || undefined)}
            aria-label="Contactar a un asesor por WhatsApp"
            className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] hover:bg-[#20ba5a] text-white shadow-lg shadow-emerald-600/30 hover:shadow-xl hover:shadow-emerald-600/50 transition-all duration-300 hover:scale-110 active:scale-95 border-2 border-white/40"
          >
            {/* Status indicator badge */}
            <span className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-200 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-400 border-2 border-white"></span>
            </span>
            <Headset className="w-7 h-7" />
          </a>
        </div>
      )}
      </div>

      {/* Styles for Window Print / PDF Export */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm;
          }
          html, body {
            background: white !important;
            color: black !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .print\\:hidden,
          header,
          footer,
          nav,
          section,
          main,
          aside {
            display: none !important;
          }
          .print\\:block {
            display: block !important;
          }
        }
      `}</style>

      {/* Printable 2-Column Catalog Container (visible ONLY during window.print()) */}
      {catalogThumbnails && <div className="hidden print:block p-4 bg-white text-slate-900 font-sans">
        {/* Catalog Formal Header */}
        <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">3LD IMPRESIÓN 3D</h1>
            <p className="text-xs font-bold text-slate-700">Catálogo de Productos & Soluciones 3D</p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              🌐 sistema.3ld.com.ar | 📱 WhatsApp: +54 9 2257 51-2597 | ✉️ ventas@3ld.com.ar
            </p>
          </div>
          <div className="text-right">
            <span className="inline-block bg-slate-100 text-slate-900 font-black text-xs px-3 py-1 rounded-full border border-slate-300 uppercase">
              {selectedCategory !== 'all' ? (currentCategoryData?.name || selectedCategory) : 'Catálogo Completo'}
            </span>
            {selectedSubcategory !== 'all' && (
              <p className="text-xs font-bold text-cyan-800 mt-0.5">Subcategoría: {selectedSubcategory}</p>
            )}
            <p className="text-[10px] text-slate-400 mt-1">
              Fecha: {new Date().toLocaleDateString('es-AR')} | {filteredProducts.length} artículos
            </p>
          </div>
        </div>

        {/* Product Cards Grid: Ordered by category when multiple categories exist */}
        {printCategoriesGrouped.groups.map((group, gIdx) => (
          <div key={group.categoryKey || gIdx} className="mb-6 last:mb-0">
            {printCategoriesGrouped.hasMultiple && (
              <div className="mb-3 pb-1 border-b-2 border-slate-900 flex items-center justify-between break-after-avoid">
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                  <span>📂 {group.categoryName}</span>
                </h2>
                <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full border border-slate-300">
                  {group.products.length} {group.products.length === 1 ? 'artículo' : 'artículos'}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 mb-3">
              {group.products.map((p) => (
                <div
                  key={p.id}
                  className="border border-slate-300 rounded-xl p-3 flex flex-col justify-between break-inside-avoid bg-white shadow-none text-slate-900"
                >
                  <div>
                    <div className="aspect-[4/3] w-full bg-slate-50 rounded-lg overflow-hidden mb-2 border border-slate-200 flex items-center justify-center p-1">
                      <img src={catalogThumbnails[p.image] || p.image} alt={p.title} className="w-full h-full object-contain" />
                    </div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[9px] font-extrabold text-cyan-800 uppercase tracking-wide">
                        {p.subcategory || p.category}
                      </span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${isProductInStock(p) ? 'bg-emerald-100 text-emerald-900 border border-emerald-200' : 'bg-slate-100 text-slate-700 border border-slate-200'}`}>
                        {isProductInStock(p) ? 'En Stock' : 'A Pedido'}
                      </span>
                    </div>
                    <h3 className="text-xs font-bold text-slate-900 leading-tight">{p.title}</h3>
                    <p className="text-[10px] text-slate-600 mt-1 leading-snug line-clamp-2">
                      {p.description}
                    </p>
                    {hasValidSize(p.size) && (
                      <p className="text-[9px] font-semibold text-slate-500 mt-1.5">
                        📏 Medidas: {p.size}
                      </p>
                    )}
                    {p.piezas && p.piezas.length > 0 && (
                      <div className="mt-2 pt-1.5 border-t border-slate-100 text-[9px] text-slate-700 space-y-0.5">
                        <p className="font-extrabold text-indigo-900 uppercase">{p.piezas.some(pieza => pieza.producto_id) ? 'Este combo incluye' : 'Piezas incluidas / opcionales'}:</p>
                        {p.piezas.map((pieza, pIdx) => (
                          <div key={pIdx} className="flex items-center justify-between">
                            <span>• {pieza.producto_id ? `${pieza.cantidad || 1} × ` : ''}{pieza.nombre}{pieza.medidas ? ` (${pieza.medidas})` : ''}</span>
                            <span className={pieza.producto_id ? "font-bold line-through" : "font-bold"}>${Number(pieza.precio).toLocaleString('es-AR')}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {(() => {
                      const parsedEscalas = Array.isArray(p.precios_cantidad)
                        ? p.precios_cantidad
                        : (typeof p.precios_cantidad === 'string' && (p.precios_cantidad as string).trim())
                        ? (() => { try { return JSON.parse(p.precios_cantidad as string) } catch { return [] } })()
                        : []
                      if (!parsedEscalas || parsedEscalas.length === 0) return null
                      return (
                        <div className="mt-2 pt-1.5 border-t border-slate-100 text-[9px] text-slate-700 space-y-0.5">
                          <p className="font-extrabold text-teal-800 uppercase flex items-center gap-1">
                            <span>📦 Precios por cantidad (escalas):</span>
                          </p>
                          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-0.5">
                            {parsedEscalas.map((esc: any, eIdx: number) => (
                              <div key={eIdx} className="flex items-center justify-between bg-teal-50/70 px-1.5 py-0.5 rounded border border-teal-200">
                                <span className="font-bold text-teal-950">≥ {esc.cantidad} un.</span>
                                <span className="font-black text-teal-800">${Number(esc.precio).toLocaleString('es-AR')}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })()}
                  </div>

                  <div className="mt-3 pt-2 border-t border-slate-200 flex items-center justify-between">
                    <div>
                      {p.oldPrice && (
                        <span className="text-[9px] text-slate-400 line-through mr-1 font-semibold">
                          ${p.oldPrice.toLocaleString('es-AR')}
                        </span>
                      )}
                      <span className="text-xs font-black text-slate-900">
                        {(() => {
                          const parsedEscalas = Array.isArray(p.precios_cantidad)
                            ? p.precios_cantidad
                            : (typeof p.precios_cantidad === 'string' && (p.precios_cantidad as string).trim())
                            ? (() => { try { return JSON.parse(p.precios_cantidad as string) } catch { return [] } })()
                            : []
                          if (p.piezas?.some(piece => piece.producto_id)) return null
                          const hasPiezas = p.piezas && p.piezas.length > 0
                          const hasEscalas = parsedEscalas && parsedEscalas.length > 0
                          if (hasPiezas || hasEscalas) {
                            return <span className="text-[10px] text-slate-400 font-bold mr-1">Desde</span>
                          }
                          return null
                        })()}
                        ${(() => {
                          const parsedEscalas = Array.isArray(p.precios_cantidad)
                            ? p.precios_cantidad
                            : (typeof p.precios_cantidad === 'string' && (p.precios_cantidad as string).trim())
                            ? (() => { try { return JSON.parse(p.precios_cantidad as string) } catch { return [] } })()
                            : []
                          if (p.piezas?.some(piece => piece.producto_id)) return p.price.toLocaleString('es-AR')
                          if (p.piezas && p.piezas.length > 0) {
                            return (Math.min(...p.piezas.map(pz => Number(pz.precio) || 0).filter(pr => pr > 0)) || p.price).toLocaleString('es-AR')
                          }
                          if (parsedEscalas && parsedEscalas.length > 0) {
                            const minEsc = Math.min(...parsedEscalas.map((e: any) => Number(e.precio) || 0).filter((pr: number) => pr > 0))
                            return (minEsc && minEsc > 0 ? minEsc : p.price).toLocaleString('es-AR')
                          }
                          return p.price.toLocaleString('es-AR')
                        })()}
                      </span>
                    </div>
                    <span className="text-[9px] font-bold text-slate-400">3LD Taller 3D</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* Footer */}
        <div className="mt-6 pt-3 border-t border-slate-300 flex items-center justify-between text-[9px] text-slate-500">
          <p>3LD Impresión 3D - Fabricación Digital & Piezas a Pedido</p>
          <p>Pedidos y cotizaciones vía WhatsApp (+54 9 2257 51-2597)</p>
        </div>
      </div>}

      <CustomerShareModal
        isOpen={!!socialShareProduct}
        onClose={() => setSocialShareProduct(null)}
        product={socialShareProduct}
      />

      {isStoriesOpen && (
        <React.Suspense fallback={null}>
          <TiendaStoriesModal
            isOpen={isStoriesOpen}
            onClose={() => setIsStoriesOpen(false)}
            products={products}
            onOpenProduct={(prod) => {
              setIsStoriesOpen(false);
              openProductModal(prod);
            }}
            onAddToCart={(prod) => {
              if (prod.piezas?.length) { setIsStoriesOpen(false); openProductModal(prod); } else addToCart(prod);
            }}
            favorites={favorites}
            onToggleFavorite={toggleFavorite}
          />
        </React.Suspense>
      )}
    </div>
  );
}
