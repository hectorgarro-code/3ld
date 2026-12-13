import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent, PointerEvent, ReactNode } from 'react'
import { ArrowDown, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { trackQuoteClick } from '@/lib/analyticsTracker'
import { LOCAL_FREE_SHIPPING_THRESHOLD } from '@/lib/freeShipping'
import { LOCAL_COVERAGE } from '@/lib/storePurchase'
import { getThumbnailUrl } from '@/lib/utils'
import type { Category, StoreProduct } from '@/pages/tienda/TiendaPage'
import './storefront-home.css'

const media = {
  flowers: '/portada/cortantes-florales-v1.webp',
  clay: '/portada/arcilla-v1.webp',
  school: '/portada/escolares-v1.webp',
  pink: '/portada/cortantes-rosa-v1.webp',
  vanity: '/portada/organizador-v1.webp',
  holidays: '/portada/cortantes-navidad-v1.webp',
  keys: '/portada/hogar-v1.webp',
}

const banners = [
  { name: 'Mundos 3LD', title: 'Ideas para manos curiosas.', eyebrow: 'Tienda 3LD', copy: 'Didácticos, herramientas para crear y objetos que le dan color a tu casa.', cta: 'Explorá las categorías', href: '#categorias', image: media.flowers, alt: 'Cortantes y galletas con forma de flor', style: 'worlds' },
  { name: 'Taller 3LD', title: 'Crear también es un oficio.', eyebrow: 'Del taller a tu mesa', copy: 'De la primera textura en arcilla al último detalle de una galleta.', cta: 'Explorá cerámica', href: '#ceramica', image: media.clay, alt: 'Manos trabajando arcilla en un taller', style: 'studio' },
  { name: 'Por actividad', title: '¿Qué querés hacer hoy?', copy: 'Preparar la mochila, trabajar con arcilla, hacer galletas o darle un lugar a cada cosa.', cta: 'Elegí una actividad', href: '#actividades', image: '', alt: '', style: 'guide' },
  { name: 'Vidriera de temporada', title: 'La Navidad se amasa.', eyebrow: 'Colección de Navidad', copy: 'Sets de cortantes para preparar galletitas y decorar la mesa de las fiestas.', cta: 'Ver sets de Navidad', href: '#fiestas', image: media.holidays, alt: 'Cortantes y galletas estampadas de Navidad', style: 'season' },
]

const activities = [
  { label: 'Preparar la mochila', icon: '✎', category: 'Didácticos / Escolares', description: 'Útiles y materiales para la escuela.' },
  { label: 'Dar textura', icon: '◒', category: 'Cerámica', description: 'Herramientas para trabajar texturas en arcilla.' },
  { label: 'Hacer galletas', icon: '✿', category: 'Cortantes', description: 'Elegí entre flores, personajes y motivos de temporada.' },
  { label: 'Ordenar la casa', icon: '⌂', category: 'Hogar y Jardín', description: 'Encontrá objetos para decorar y ordenar tu casa.' },
]

const primary = [
  { label: 'Didácticos', category: 'Didácticos / Escolares', photo: media.school },
  { label: 'Cerámica', category: 'Cerámica', photo: media.clay },
  { label: 'Cortantes', category: 'Cortantes', photo: media.pink },
  { label: 'Hogar', category: 'Hogar y Jardín', photo: media.keys },
]

const shippingMinimum = LOCAL_FREE_SHIPPING_THRESHOLD.toLocaleString('es-AR')
const currency = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2, minimumFractionDigits: 0 })
const quoteUrl = 'https://wa.me/5492257512597?text=' + encodeURIComponent('Hola, 3LD. Quiero cotizar la impresión de un archivo 3D.')

function categoryKey(name: string) {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase()
}

function catalogUrl(category?: string) {
  return category ? '/tienda?categoria=' + encodeURIComponent(category) : '/tienda'
}

function belongsTo(product: StoreProduct, category?: Category) {
  if (!category) return false
  const ids = [Number(product.categoria_id), Number(product.categoria_secundaria_id)]
  if (category.category_ids?.length && ids.some(Boolean)) {
    return ids.some(id => category.category_ids?.includes(id))
  }
  const names = [product.category, product.secondaryCategory ?? ''].map(categoryKey)
  return [category.name, ...category.subcategories.filter(name => name !== 'Todos')].some(name => names.includes(categoryKey(name)))
}

function visitRank(id: StoreProduct['id'], seed: number) {
  let hash = seed
  for (const char of String(id)) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193)
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d)
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b)
  return (hash ^ (hash >>> 16)) >>> 0
}

function StoreImage({ src, alt = '', eager = false }: { src: string; alt?: string; eager?: boolean }) {
  return <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} />
}

function BannerCarousel({ openCeramics }: { openCeramics: () => void }) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [visible, setVisible] = useState(() => !document.hidden)

  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updateMotion = () => setPlaying(!motion.matches)
    document.addEventListener('visibilitychange', update)
    motion.addEventListener('change', updateMotion)
    return () => {
      document.removeEventListener('visibilitychange', update)
      motion.removeEventListener('change', updateMotion)
    }
  }, [])

  useEffect(() => {
    if (!playing || hovered || focused || !visible) return
    const interval = window.setTimeout(() => setIndex((index + 1) % banners.length), 6500)
    return () => window.clearTimeout(interval)
  }, [focused, hovered, index, playing, visible])

  const change = (direction: number) => setIndex(current => (current + banners.length + direction) % banners.length)

  return (
    <section aria-label="Destacados de 3LD" className="home-hero"
      onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}>
      <div className="home-hero-stage" aria-live={playing ? 'off' : 'polite'}>
        {banners.map((banner, slot) => (
          <div key={banner.name} className={'home-banner ' + banner.style} aria-hidden={slot !== index} inert={slot !== index}>
            <div className="home-banner-copy">
              {banner.eyebrow && <p className="home-eyebrow">{banner.eyebrow}</p>}
              <p className="home-banner-title">{banner.title}</p>
              <p>{banner.copy}</p>
              <a className="home-action" href={banner.href} onClick={banner.href === '#ceramica' ? openCeramics : undefined}>
                {banner.cta}<ArrowDown size={15} aria-hidden="true" />
              </a>
            </div>
            <div className="home-banner-media">
              {banner.image
                ? <StoreImage src={banner.image} alt={banner.alt} eager={slot === 0} />
                : <div className="home-banner-collage" aria-hidden="true">{[media.school, media.pink, media.vanity].map(src => <StoreImage key={src} src={src} />)}</div>}
            </div>
          </div>
        ))}
      </div>
      <div className="home-hero-controls">
        <button type="button" className="home-round" aria-label="Banner anterior" onClick={() => change(-1)}><ChevronLeft size={19} /></button>
        <div className="home-dots" role="group" aria-label="Elegir un banner">
          {banners.map((banner, slot) => <button key={banner.name} type="button" aria-label={banner.name} aria-current={slot === index} onClick={() => setIndex(slot)} />)}
        </div>
        <button type="button" className="home-round" aria-label="Banner siguiente" onClick={() => change(1)}><ChevronRight size={19} /></button>
        <button type="button" className="home-round" aria-label={playing ? 'Pausar rotación' : 'Reproducir banners'} onClick={() => setPlaying(current => !current)}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
      </div>
    </section>
  )
}

function CategoryTrack({ children }: { children: ReactNode }) {
  const drag = useRef<{ pointer: number; start: number; scroll: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return
    event.currentTarget.removeAttribute('data-dragging')
    drag.current = null
  }

  return (
    <div className="home-category-track" role="group" aria-labelledby="home-categories-title" aria-describedby="home-categories-hint"
      onDragStart={event => event.preventDefault()}
      onPointerDown={event => {
        suppressClick.current = false
        if (event.pointerType !== 'mouse' || event.button !== 0) return
        // La barra nativa se puede arrastrar sin interferencia del gesto en tarjetas.
        const target = event.target as Element
        if (!target.closest('a')) return
        drag.current = { pointer: event.pointerId, start: event.clientX, scroll: event.currentTarget.scrollLeft, moved: false }
      }}
      onPointerMove={event => {
        const gesture = drag.current
        if (!gesture || gesture.pointer !== event.pointerId) return
        const distance = event.clientX - gesture.start
        if (!gesture.moved && Math.abs(distance) < 6) return
        if (!gesture.moved) {
          gesture.moved = true
          suppressClick.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
          event.currentTarget.setAttribute('data-dragging', '')
        }
        event.currentTarget.scrollLeft = gesture.scroll - distance
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onPointerLeave={event => { if (!drag.current?.moved) finish(event) }}
      onClickCapture={event => {
        if (suppressClick.current && event.detail !== 0) {
          event.preventDefault()
          suppressClick.current = false
        }
      }}>
      {children}
    </div>
  )
}

function ProductCard({ product, onOpen }: { product: StoreProduct; onOpen: (product: StoreProduct) => void }) {
  const image = product.image || product.images?.[0]
  const price = Number(product.price)
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onOpen(product)
  }
  return (
    <a className="home-product" href={'/tienda?producto=' + encodeURIComponent(product.id)} onClick={open}>
      <div className="home-product-media">{image && <StoreImage src={getThumbnailUrl(image, 400)} />}</div>
      <div className="home-product-copy">
        <strong>{product.title}</strong>
        {price > 0 && <span>{currency.format(price)}</span>}
      </div>
    </a>
  )
}

type Props = {
  products: StoreProduct[]
  categories: Category[]
  loading: boolean
  onOpenProduct: (product: StoreProduct) => void
}

export default function StorefrontHome({ products, categories, loading, onOpenProduct }: Props) {
  const [activity, setActivity] = useState(0)
  const [seed] = useState(() => Math.floor(Math.random() * 0xffffffff))
  const shelf = useRef<HTMLDivElement>(null)
  const ceramics = useRef<HTMLDetailsElement>(null)
  const openCeramics = () => { if (ceramics.current) ceramics.current.open = true }

  const publicCategories = useMemo(() => categories.filter(category => category.id !== 'all'), [categories])
  const findCategory = (name: string) => publicCategories.find(category => categoryKey(category.name) === categoryKey(name))
    ?? (name === 'Cerámica' ? publicCategories.find(category => categoryKey(category.name).includes('ceramica')) : undefined)
  const featured = useMemo(() => products.filter(product => product.image || product.images?.[0])
    .map(product => ({ product, rank: visitRank(product.id, seed) }))
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 8).map(entry => entry.product), [products, seed])

  const cutterCategory = findCategory('Cortantes')
  const seasonal = products.filter(product => belongsTo(product, cutterCategory) &&
    /navidad|naviden|pesebr|presepi/.test(categoryKey([product.title, product.subcategory, product.subcategoria, product.secondaryCategory].filter(Boolean).join(' '))))
  const keychainCategory = findCategory('Llaveros')
  const keychains = products.filter(product => belongsTo(product, keychainCategory) && /llavero/i.test(product.title))
  const currentActivity = activities[activity]
  const activityCategory = findCategory(currentActivity.category)
  const visibleActivityProducts = products.filter(product => belongsTo(product, activityCategory)).slice(0, 3)
  const ceramicCategory = findCategory('Cerámica')
  const primaryCategories = primary.map(item => ({ ...item, match: findCategory(item.category) }))
  const mainIds = new Set(primaryCategories.map(item => item.match?.id))
  const otherCategories = publicCategories.filter(category => !mainIds.has(category.id))

  function slideProducts(direction: number) {
    const row = shelf.current
    if (!row || row.children.length < 2) return
    const max = row.scrollWidth - row.clientWidth
    const step = row.children[1].getBoundingClientRect().left - row.children[0].getBoundingClientRect().left
    const atEdge = direction > 0 ? row.scrollLeft >= max - 3 : row.scrollLeft <= 3
    row.scrollTo({
      left: atEdge ? (direction > 0 ? 0 : max) : row.scrollLeft + direction * step * 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }

  const cards = (items: StoreProduct[]) => items.map(product => <ProductCard key={product.id} product={product} onOpen={onOpenProduct} />)

  return (
    <main className="storefront-home" data-storefront-ready>
      <h1 className="sr-only">Tienda 3LD</h1>
      <nav className="home-navigation" aria-label="Ir a una sección">
        <a href="#categorias">Categorías</a><a href="#actividades">Actividades</a><a href="#llaveros">Llaveros</a>
        <a href="/tienda">Catálogo <ArrowUpRight size={14} /></a>
      </nav>
      <BannerCarousel openCeramics={openCeramics} />

      <section id="categorias" className="home-section" aria-labelledby="home-categories-title">
        <div className="home-section-head">
          <h2 id="home-categories-title">Comprá por categoría</h2>
          <p id="home-categories-hint">Deslizá para ver más <ArrowRight size={14} aria-hidden="true" /></p>
        </div>
        <CategoryTrack>
          {primaryCategories.map(({ label, category, photo, match }, index) => (
            <a className={'home-category color-' + index} key={label}
              href={match ? catalogUrl(match.name) : category === 'Cerámica' ? '#ceramica' : catalogUrl()}
              onClick={!match && category === 'Cerámica' ? openCeramics : undefined}>
              <StoreImage src={photo} />
              <span>{label}{match ? <ArrowUpRight size={13} /> : <ArrowDown size={13} />}</span>
            </a>
          ))}
          {otherCategories.map((category, index) => {
            const product = products.find(item => belongsTo(item, category) && (item.image || item.images?.[0]))
            const photo = category.image || product?.image || product?.images?.[0]
            return (
              <a className={'home-category color-' + index % 4} href={catalogUrl(category.name)} key={category.id}>
                {photo ? <StoreImage src={getThumbnailUrl(photo, 400)} /> : <div className="home-category-icon" aria-hidden="true">{category.icon}</div>}
                <span>{category.name}<ArrowUpRight size={13} /></span>
              </a>
            )
          })}
        </CategoryTrack>
      </section>

      <section className="home-section home-selection" aria-labelledby="home-products-title">
        <div className="home-section-head">
          <h2 id="home-products-title">De la tienda</h2>
          <div className="home-shelf-controls">
            {featured.length > 4 && <>
              <button className="home-round" type="button" aria-label="Productos anteriores" aria-controls="home-products" onClick={() => slideProducts(-1)}><ChevronLeft size={18} /></button>
              <button className="home-round" type="button" aria-label="Productos siguientes" aria-controls="home-products" onClick={() => slideProducts(1)}><ChevronRight size={18} /></button>
            </>}
            <a className="home-text-link" href="/tienda">Ver todo <ArrowUpRight size={14} /></a>
          </div>
        </div>
        {featured.length > 0 ? <div id="home-products" className="home-product-track" ref={shelf}>{cards(featured)}</div>
          : <p>{loading ? 'Cargando productos…' : 'Encontrá los artículos disponibles en el catálogo.'}</p>}
      </section>

      <section id="actividades" className="home-section" aria-labelledby="home-activities-title">
        <h2 id="home-activities-title">Elegí por actividad</h2>
        <div className="home-activities" role="group" aria-label="Filtrar por actividad">
          {activities.map((item, index) => <button type="button" key={item.label} aria-controls="home-activity-result" aria-pressed={index === activity} onClick={() => setActivity(index)}>
            <span aria-hidden="true">{item.icon}</span>{item.label}
          </button>)}
        </div>
        <div className="home-activity-result" id="home-activity-result" aria-live="polite">
          <div className="home-activity-copy">
            <h3>{currentActivity.category}</h3>
            <p>{currentActivity.category === 'Cerámica' && !activityCategory ? 'Colección en preparación.' : currentActivity.description}</p>
            <a className="home-action home-action-soft"
              aria-label={'Ver más de ' + currentActivity.category}
              href={activityCategory ? catalogUrl(activityCategory.name) : currentActivity.category === 'Cerámica' ? '#ceramica' : catalogUrl()}
              onClick={!activityCategory && currentActivity.category === 'Cerámica' ? openCeramics : undefined}>
              Ver más {activityCategory ? <ArrowUpRight size={14} /> : currentActivity.category === 'Cerámica' ? <ArrowDown size={14} /> : <ArrowUpRight size={14} />}
            </a>
          </div>
          {visibleActivityProducts.length > 0 && <div className="home-product-grid">{cards(visibleActivityProducts)}</div>}
          {currentActivity.category === 'Cerámica' && visibleActivityProducts.length === 0 && <div className="home-clay-photo"><StoreImage src={media.clay} alt="Imagen de referencia de trabajo con arcilla" /></div>}
        </div>
      </section>

      <section id="fiestas" className="home-section home-sets" aria-labelledby="home-sets-title">
        <div className="home-section-head"><h2 id="home-sets-title">Sets para estas fiestas</h2><a href={catalogUrl(cutterCategory?.name)} className="home-text-link">Ver más cortantes <ArrowUpRight size={14} /></a></div>
        {seasonal.length > 0 && <div className="home-product-grid">{cards(seasonal.slice(0, 3))}</div>}
      </section>

      <section className="home-section home-perks" aria-label="Envío y cerámica">
        <details className="home-perk shipping-perk">
          <summary><span><strong>Envío local gratis</strong><small>Desde ${shippingMinimum}</small></span><span className="home-perk-icon" aria-hidden="true" /></summary>
          <p>{LOCAL_COVERAGE}.</p>
        </details>
        <details className="home-perk clay-perk" id="ceramica" ref={ceramics}>
          <summary><span><strong>Herramientas para cerámica</strong><small>{ceramicCategory ? 'Ver la colección' : 'Colección en preparación'}</small></span><span className="home-perk-icon" aria-hidden="true" /></summary>
          {ceramicCategory ? <a className="home-text-link" href={catalogUrl(ceramicCategory.name)}>Ver herramientas <ArrowUpRight size={14} /></a> : <p>Un espacio para las herramientas de 3LD y ejemplos de texturas en arcilla.</p>}
        </details>
      </section>

      <section id="llaveros" className="home-section home-keychains" aria-labelledby="home-keychains-title">
        <div className="home-section-head">
          <div><h2 id="home-keychains-title">Llaveros personalizados</h2><p>Nombres, iniciales y recuerdos para egresados.</p></div>
          <a className="home-action" href={catalogUrl(keychainCategory?.name)}>Ver todos los llaveros <ArrowUpRight size={14} /></a>
        </div>
        {keychains.length > 0 && <div className="home-product-grid">{cards(keychains.slice(0, 3))}</div>}
      </section>

      <section id="cotizar" className="home-quote" aria-labelledby="home-quote-title">
        <div><h2 id="home-quote-title">Cotizá tu archivo 3D</h2><p>Mandanos tu archivo STL o un enlace al modelo. Si ya sabés el tamaño y la cantidad, contanos en el mensaje.</p></div>
        <a className="home-action" href={quoteUrl} target="_blank" rel="noopener noreferrer" onClick={() => trackQuoteClick()}>Cotizar por WhatsApp <ArrowUpRight size={15} /></a>
      </section>
      <footer className="home-footer">
        <a href="/tienda">Catálogo</a>
        <a href="/envios-devoluciones.html">Envíos y devoluciones</a>
        <a href="/envios-devoluciones.html#arrepentimiento">Botón de arrepentimiento</a>
        <a href="mailto:3lddidacticos@gmail.com">3lddidacticos@gmail.com</a>
        <a href="tel:+542257512597">2257 512597</a>
        <span>© {new Date().getFullYear()} 3LD</span>
      </footer>
    </main>
  )
}
