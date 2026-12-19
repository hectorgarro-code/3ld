<?php

declare(strict_types=1);

namespace App\Repositories;

use PDO;

class TiendaRepository
{
    private PDO $db;

    public function __construct(PDO $db)
    {
        $this->db = $db;
    }

    /**
     * Obtener productos públicos para la tienda (es_tienda = 1 y activo = 1)
     */
    public function getProductoParaCompartir(int $id): ?array
    {
        $stmt = $this->db->prepare('SELECT nombre, imagen_url, precio_venta, precio_oferta, piezas FROM productos WHERE id = ? AND activo = 1 AND es_tienda = 1 AND es_vendible = 1');
        $stmt->execute([$id]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    public function getProductosPublicos(array $params = []): array
    {
        $q = $params['q'] ?? '';
        $categoria = $params['categoria'] ?? '';
        $subcategory = $params['subcategoria'] ?? '';
        $stockStatus = $params['stock_status'] ?? '';
        $sort = $params['sort'] ?? 'featured';

        $where = "WHERE p.activo = 1 AND p.es_tienda = 1 AND p.es_vendible = 1";
        $binds = [];

        if (!empty($q)) {
            $where .= " AND (p.nombre LIKE ? OR p.descripcion LIKE ? OR p.subcategoria LIKE ?)";
            $like = "%{$q}%";
            $binds = array_merge($binds, [$like, $like, $like]);
        }

        if (!empty($categoria) && $categoria !== 'all') {
            $where .= " AND (c.nombre LIKE ? OR c_sec.nombre LIKE ? OR c_parent.nombre LIKE ? OR p.subcategoria LIKE ?)";
            $binds[] = "%{$categoria}%";
            $binds[] = "%{$categoria}%";
            $binds[] = "%{$categoria}%";
            $binds[] = "%{$categoria}%";
        }

        if (!empty($subcategory) && $subcategory !== 'all') {
            $where .= " AND (c.nombre LIKE ? OR c_sec.nombre LIKE ? OR p.subcategoria LIKE ?)";
            $binds[] = "%{$subcategory}%";
            $binds[] = "%{$subcategory}%";
            $binds[] = "%{$subcategory}%";
        }

        if (!empty($stockStatus) && $stockStatus !== 'all') {
            if ($stockStatus === 'ready') {
                $where .= " AND p.estado_stock = 'ready' AND COALESCE(p.stock_actual, 0) > 0";
            } elseif ($stockStatus === 'custom') {
                $where .= " AND (p.estado_stock != 'ready' OR COALESCE(p.stock_actual, 0) <= 0)";
            } else {
                $where .= " AND p.estado_stock = ?";
                $binds[] = $stockStatus;
            }
        }

        $orderBy = "ORDER BY p.es_destacado DESC, p.id DESC";
        if ($sort === 'price-asc') {
            $orderBy = "ORDER BY p.precio_venta ASC";
        } elseif ($sort === 'price-desc') {
            $orderBy = "ORDER BY p.precio_venta DESC";
        } elseif ($sort === 'name-asc') {
            $orderBy = "ORDER BY p.nombre ASC";
        }

        try {
            $sql = "SELECT p.id, p.nombre AS title, p.subcategoria, p.subcategoria AS subcategory, p.descripcion, p.tipo,
                           CASE WHEN p.precio_oferta > 0 AND p.precio_oferta < p.precio_venta THEN p.precio_oferta ELSE p.precio_venta END AS price,
                           CASE WHEN p.precio_oferta > 0 AND p.precio_oferta < p.precio_venta THEN p.precio_venta ELSE NULL END AS oldPrice,
                           p.precios_cantidad, p.figuras_por_kit,
                           p.stock_actual,
                           CASE WHEN COALESCE(p.stock_actual, 0) > 0 AND p.estado_stock = 'ready' THEN 'ready' ELSE 'custom' END AS stockStatus,
                           p.imagen_url AS image, p.imagenes, p.colores, p.piezas, p.peso_gramos AS weightGrams,
                           p.dimensiones AS size, p.alto_mm, p.ancho_mm, p.profundidad_mm, p.es_destacado,
                           p.categoria_id, p.categoria_secundaria_id, p.seo_title, p.seo_description,
                           COALESCE(c.nombre, 'Sin categoría') AS category,
                           c_sec.nombre AS secondaryCategory,
                           ep.escalas AS estructura_escalas
                    FROM productos p
                    LEFT JOIN categorias_producto c ON c.id = p.categoria_id
                    LEFT JOIN categorias_producto c_parent ON c_parent.id = c.parent_id
                    LEFT JOIN categorias_producto c_sec ON c_sec.id = p.categoria_secundaria_id
                    LEFT JOIN estructuras_precio_cantidad ep ON ep.id = p.estructura_precio_id
                    {$where}
                    {$orderBy}";

            $stmt = $this->db->prepare($sql);
            $stmt->execute($binds);
            $items = $stmt->fetchAll(PDO::FETCH_ASSOC);

            $filamentColors = [];
            try {
                $stmtCol = $this->db->query("SELECT TRIM(color) AS name, MAX(color_hex) AS hex FROM filamentos WHERE activo = 1 AND stock_rollos > 0 GROUP BY LOWER(TRIM(color)) ORDER BY name ASC");
                $rawCols = $stmtCol->fetchAll(PDO::FETCH_ASSOC) ?: [];
                foreach ($rawCols as $rc) {
                    if (!empty($rc['name'])) {
                        $filamentColors[] = [
                            'name' => $rc['name'],
                            'hex'  => !empty($rc['hex']) ? $rc['hex'] : '#06b6d4',
                        ];
                    }
                }
            } catch (\Throwable $e) {
                $filamentColors = [];
            }

            foreach ($items as &$item) {
                if (!empty($item['estructura_escalas'])) {
                    $item['precios_cantidad'] = $item['estructura_escalas'];
                }
                $tiers = is_string($item['precios_cantidad'] ?? null) ? json_decode($item['precios_cantidad'], true) : ($item['precios_cantidad'] ?? []);
                $item['precios_cantidad'] = array_values(array_map(static fn($tier) => [
                    'cantidad' => (int)$tier['cantidad'], 'precio' => (float)$tier['precio'],
                ], array_filter(is_array($tiers) ? $tiers : [], static fn($tier) => is_array($tier)
                    && is_numeric($tier['cantidad'] ?? null) && (int)$tier['cantidad'] > 0
                    && is_numeric($tier['precio'] ?? null) && (float)$tier['precio'] > 0)));
                $stock = isset($item['stock_actual']) ? (float)$item['stock_actual'] : 0;
                if ($stock <= 0) {
                    $item['stockStatus'] = 'custom';
                }

                if (!empty($item['imagenes'])) {
                    $dec = is_string($item['imagenes']) ? json_decode($item['imagenes'], true) : $item['imagenes'];
                    $item['images'] = is_array($dec) ? $dec : (!empty($item['image']) ? [$item['image']] : []);
                } else {
                    $item['images'] = !empty($item['image']) ? [$item['image']] : [];
                }

                if (!empty($item['piezas'])) {
                    $decP = is_string($item['piezas']) ? json_decode($item['piezas'], true) : $item['piezas'];
                    $rawPiezas = is_array($decP) ? array_values($decP) : [];
                    $allowedFields = ['id', 'producto_id', 'nombre', 'precio', 'precio_original', 'cantidad', 'medidas', 'imagen_url', 'combinable'];
                    $sanitizedPiezas = [];
                    foreach ($rawPiezas as $p) {
                        if (is_array($p)) {
                            $clean = [];
                            foreach ($allowedFields as $field) {
                                if (array_key_exists($field, $p)) {
                                    $clean[$field] = $p[$field];
                                }
                            }
                            $sanitizedPiezas[] = $clean;
                        }
                    }
                    $item['piezas'] = $sanitizedPiezas;
                } else {
                    $item['piezas'] = [];
                }

                $item['colors'] = $filamentColors;

                if (empty($item['size']) || trim((string)$item['size']) === '' || trim((string)$item['size']) === '0') {
                    $alto = isset($item['alto_mm']) ? (float)$item['alto_mm'] : 0;
                    $ancho = isset($item['ancho_mm']) ? (float)$item['ancho_mm'] : 0;
                    $prof = isset($item['profundidad_mm']) ? (float)$item['profundidad_mm'] : 0;
                    if ($alto > 0 || $ancho > 0 || $prof > 0) {
                        $parts = [];
                        if ($alto > 0) $parts[] = ($alto >= 10 && $alto == round($alto) ? round($alto / 10, 1) : $alto) . ($alto >= 10 ? ' cm' : ' mm');
                        if ($ancho > 0) $parts[] = ($ancho >= 10 && $ancho == round($ancho) ? round($ancho / 10, 1) : $ancho) . ($ancho >= 10 ? ' cm' : ' mm');
                        if ($prof > 0) $parts[] = ($prof >= 10 && $prof == round($prof) ? round($prof / 10, 1) : $prof) . ($prof >= 10 ? ' cm' : ' mm');
                        $item['size'] = implode(' x ', $parts);
                    }
                }
            }
            unset($item);
            $componentIds = [];
            foreach ($items as $item) {
                foreach ($item['piezas'] as $piece) {
                    if (!empty($piece['producto_id'])) $componentIds[(int)$piece['producto_id']] = true;
                }
            }
            if ($componentIds) {
                $placeholders = implode(',', array_fill(0, count($componentIds), '?'));
                $stockQuery = $this->db->prepare("SELECT id, stock_actual FROM productos WHERE activo = 1 AND id IN ($placeholders)");
                $stockQuery->execute(array_keys($componentIds));
                $componentStock = $stockQuery->fetchAll(PDO::FETCH_KEY_PAIR);
                foreach ($items as &$item) {
                    $limits = [];
                    foreach ($item['piezas'] as $piece) {
                        if (empty($piece['producto_id'])) continue;
                        $available = max(0, (float)($componentStock[$piece['producto_id']] ?? 0));
                        $limits[] = (int)floor($available / max(1, (int)($piece['cantidad'] ?? 1)));
                    }
                    if ($limits) {
                        $item['stock_actual'] = min($limits);
                        $item['stockStatus'] = $item['stock_actual'] > 0 ? 'ready' : 'custom';
                    }
                }
                unset($item);
            }
            return $items;
        } catch (\PDOException $e) {
            $fallbackSql = "SELECT p.id, p.nombre AS title, '' AS subcategoria, p.descripcion,
                                   p.precio_venta AS price, NULL AS oldPrice,
                                   p.stock_actual,
                                   CASE WHEN COALESCE(p.stock_actual, 0) > 0 THEN 'ready' ELSE 'custom' END AS stockStatus,
                                   p.imagen_url AS image, p.imagenes, 50 AS weightGrams,
                                   NULL AS size, 0 AS es_destacado, p.seo_title, p.seo_description,
                                   c.nombre AS category
                            FROM productos p
                            LEFT JOIN categorias_producto c ON c.id = p.categoria_id
                            WHERE p.activo = 1 AND p.es_tienda = 1 AND p.es_vendible = 1
                            ORDER BY p.id DESC";
            $stmt = $this->db->prepare($fallbackSql);
            $stmt->execute();
            $items = $stmt->fetchAll(PDO::FETCH_ASSOC);
            foreach ($items as &$item) {
                $stock = isset($item['stock_actual']) ? (float)$item['stock_actual'] : 0;
                if ($stock <= 0) {
                    $item['stockStatus'] = 'custom';
                }

                if (!empty($item['imagenes'])) {
                    $dec = is_string($item['imagenes']) ? json_decode($item['imagenes'], true) : $item['imagenes'];
                    $item['images'] = is_array($dec) ? $dec : (!empty($item['image']) ? [$item['image']] : []);
                } else {
                    $item['images'] = !empty($item['image']) ? [$item['image']] : [];
                }
            }
            return $items;
        }
    }

    /**
     * Alternar estado es_tienda de un producto
     */
    public function toggleTiendaStatus(int $id, bool $esTienda): bool
    {
        $stmt = $this->db->prepare("UPDATE productos SET es_tienda = ?, updated_at = NOW() WHERE id = ?");
        return $stmt->execute([$esTienda ? 1 : 0, $id]);
    }

    /**
     * Acciones masivas sobre productos
     */
    public function bulkUpdate(array $ids, string $action, array $params): bool
    {
        if (empty($ids)) {
            return false;
        }

        $inClause = implode(',', array_fill(0, count($ids), '?'));

        switch ($action) {
            case 'visibility':
                $esTienda = !empty($params['es_tienda']) ? 1 : 0;
                $sql = "UPDATE productos SET es_tienda = ?, updated_at = NOW() WHERE id IN ({$inClause})";
                $stmt = $this->db->prepare($sql);
                return $stmt->execute(array_merge([$esTienda], $ids));

            case 'category':
                $categoriaId = isset($params['categoria_id']) && $params['categoria_id'] !== '' ? (int)$params['categoria_id'] : null;
                $subcategoria = $params['subcategoria'] ?? null;
                
                $setParts = [];
                $binds = [];
                if ($categoriaId !== null) {
                    $setParts[] = "categoria_id = ?";
                    $binds[] = $categoriaId;
                }
                if ($subcategoria !== null) {
                    $setParts[] = "subcategoria = ?";
                    $binds[] = $subcategoria;
                }
                if (empty($setParts)) {
                    return false;
                }
                $setParts[] = "updated_at = NOW()";
                $sql = "UPDATE productos SET " . implode(', ', $setParts) . " WHERE id IN ({$inClause})";
                $stmt = $this->db->prepare($sql);
                return $stmt->execute(array_merge($binds, $ids));

            case 'prices':
                $mode = $params['mode'] ?? 'percentage'; // 'percentage' | 'fixed'
                $value = (float)($params['value'] ?? 0);
                if ($mode === 'percentage') {
                    $multiplier = 1 + ($value / 100);
                    $sql = "UPDATE productos SET precio_venta = GREATEST(0, ROUND(precio_venta * ?, 2)), updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$multiplier], $ids));
                } else {
                    $sql = "UPDATE productos SET precio_venta = GREATEST(0, ?), updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$value], $ids));
                }

            case 'offers':
                $mode = $params['mode'] ?? 'clear'; // 'percentage' | 'fixed' | 'clear'
                if ($mode === 'clear') {
                    $sql = "UPDATE productos SET precio_oferta = NULL, updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute($ids);
                } elseif ($mode === 'percentage') {
                    $discountPct = (float)($params['value'] ?? 0); // e.g. 10 means 10% off
                    $multiplier = 1 - ($discountPct / 100);
                    $sql = "UPDATE productos SET precio_oferta = GREATEST(0, ROUND(precio_venta * ?, 2)), updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$multiplier], $ids));
                } else {
                    $value = (float)($params['value'] ?? 0);
                    $sql = "UPDATE productos SET precio_oferta = GREATEST(0, ?), updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$value], $ids));
                }

            case 'stock':
                $mode = $params['mode'] ?? 'add'; // 'add' | 'fixed'
                $value = (float)($params['value'] ?? 0);
                if ($mode === 'add') {
                    $sql = "UPDATE productos SET stock_actual = GREATEST(0, stock_actual + ?), updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$value], $ids));
                } else {
                    $sql = "UPDATE productos SET stock_actual = GREATEST(0, ?), updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$value], $ids));
                }

            case 'volume_pricing':
                $estructuraId = isset($params['estructura_precio_id']) && $params['estructura_precio_id'] !== '' ? (int)$params['estructura_precio_id'] : null;
                $escalas = isset($params['escalas']) && is_array($params['escalas']) ? $params['escalas'] : null;
                $jsonEscalas = $escalas !== null ? json_encode($escalas, JSON_UNESCAPED_UNICODE) : null;

                if ($estructuraId !== null && $jsonEscalas !== null) {
                    $sql = "UPDATE productos SET estructura_precio_id = ?, precios_cantidad = ?, updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$estructuraId, $jsonEscalas], $ids));
                } elseif ($estructuraId !== null) {
                    // Cargar escalas desde la estructura
                    $stEst = $this->db->prepare("SELECT escalas FROM estructuras_precio_cantidad WHERE id = ?");
                    $stEst->execute([$estructuraId]);
                    $escJson = $stEst->fetchColumn();
                    $sql = "UPDATE productos SET estructura_precio_id = ?, precios_cantidad = ?, updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute(array_merge([$estructuraId, $escJson ?: null], $ids));
                } else {
                    // Quitar estructura
                    $sql = "UPDATE productos SET estructura_precio_id = NULL, precios_cantidad = NULL, updated_at = NOW() WHERE id IN ({$inClause})";
                    $stmt = $this->db->prepare($sql);
                    return $stmt->execute($ids);
                }
        }

        return false;
    }

    /**
     * Actualizar detalles específicos de la tienda en un producto
     */
    public function updateTiendaProduct(int $id, array $data): bool
    {
        $fields = [];
        $binds  = [];

        if (array_key_exists('precio_costo', $data)) {
            $fields[] = "precio_costo = ?";
            $binds[]  = (float)$data['precio_costo'];
        }
        if (array_key_exists('precio_venta', $data) || array_key_exists('price', $data)) {
            $fields[] = "precio_venta = ?";
            $binds[]  = (float)($data['precio_venta'] ?? $data['price']);
        }
        if (array_key_exists('precio_oferta', $data) || array_key_exists('oldPrice', $data)) {
            $fields[] = "precio_oferta = ?";
            $val = $data['precio_oferta'] ?? $data['oldPrice'];
            $binds[]  = ($val !== null && $val !== '') ? (float)$val : null;
        }
        if (array_key_exists('stock_actual', $data)) {
            $stockActual = (float)$data['stock_actual'];
            $fields[] = "stock_actual = ?";
            $binds[]  = $stockActual;
            $stockStatus = $data['stockStatus'] ?? ($stockActual > 0 ? 'ready' : 'custom');
            if ($stockActual <= 0) {
                $stockStatus = 'custom';
            }
            $fields[] = "estado_stock = ?";
            $binds[]  = $stockStatus;
        } elseif (isset($data['stockStatus'])) {
            $fields[] = "estado_stock = ?";
            $binds[]  = $data['stockStatus'];
        }
        if (array_key_exists('subcategoria', $data)) {
            $fields[] = "subcategoria = ?";
            $binds[]  = $data['subcategoria'] ?? null;
        }
        if (array_key_exists('peso_gramos', $data) || array_key_exists('weightGrams', $data)) {
            $fields[] = "peso_gramos = ?";
            $binds[]  = (int)($data['peso_gramos'] ?? $data['weightGrams'] ?? 50);
        }
        if (array_key_exists('dimensiones', $data) || array_key_exists('size', $data)) {
            $fields[] = "dimensiones = ?";
            $binds[]  = $data['dimensiones'] ?? $data['size'] ?? null;
        }
        if (array_key_exists('es_tienda', $data)) {
            $fields[] = "es_tienda = ?";
            $binds[]  = !empty($data['es_tienda']) ? 1 : 0;
        }
        if (array_key_exists('es_destacado', $data)) {
            $fields[] = "es_destacado = ?";
            $binds[]  = !empty($data['es_destacado']) ? 1 : 0;
        }
        if (array_key_exists('estructura_precio_id', $data)) {
            $fields[] = "estructura_precio_id = ?";
            $val = $data['estructura_precio_id'];
            $binds[]  = ($val !== null && $val !== '' && (int)$val > 0) ? (int)$val : null;
        }
        if (array_key_exists('precios_cantidad', $data)) {
            $fields[] = "precios_cantidad = ?";
            $val = $data['precios_cantidad'];
            $binds[]  = is_array($val) ? json_encode(array_values($val), JSON_UNESCAPED_UNICODE) : (empty($val) ? null : (string)$val);
        }

        if (empty($fields)) {
            return true;
        }

        $fields[] = "updated_at = NOW()";
        $binds[]  = $id;
        $sql = "UPDATE productos SET " . implode(', ', $fields) . " WHERE id = ?";
        $stmt = $this->db->prepare($sql);
        return $stmt->execute($binds);
    }

    /**
     * Obtener categorías públicas de la tienda con sus íconos y subcategorías
     */
    public function getCategoriasPublicas(): array
    {
        try {
            $allCats = $this->db->query("SELECT id, nombre AS name, icono AS icon, imagen_url AS image, es_destacada, parent_id
                                       FROM categorias_producto
                                       ORDER BY es_destacada DESC, nombre ASC")->fetchAll(PDO::FETCH_ASSOC);
            $categoriesById = array_column($allCats, null, 'id');
            $childrenByParent = [];
            foreach ($allCats as $cat) {
                if (!empty($cat['parent_id'])) {
                    $childrenByParent[$cat['parent_id']][] = $cat;
                }
            }

            $productsByCategory = [];
            $categoryIdsByAncestor = [];
            $textSubsByCategory = [];
            $products = $this->db->query("SELECT id, categoria_id, categoria_secundaria_id, subcategoria
                                          FROM productos WHERE activo = 1 AND es_tienda = 1 AND es_vendible = 1");
            while ($product = $products->fetch(PDO::FETCH_ASSOC)) {
                foreach (array_unique([$product['categoria_id'], $product['categoria_secundaria_id']]) as $assignedId) {
                    if (!isset($categoriesById[$assignedId])) {
                        continue;
                    }
                    foreach (explode(',', (string)$product['subcategoria']) as $label) {
                        $label = trim($label);
                        if ($label !== '') {
                            $textSubsByCategory[$assignedId][$label] = $label;
                        }
                    }
                    $visited = [];
                    $categoryId = $assignedId;
                    while (isset($categoriesById[$categoryId]) && !isset($visited[$categoryId])) {
                        $visited[$categoryId] = true;
                        $productsByCategory[$categoryId][$product['id']] = true;
                        $categoryIdsByAncestor[$categoryId][$assignedId] = true;
                        $categoryId = $categoriesById[$categoryId]['parent_id'];
                    }
                }
            }

            $result = [];
            foreach ($allCats as $cat) {
                $catId = (int)$cat['id'];
                // Only root categories in the main list
                if (!empty($cat['parent_id'])) {
                    continue;
                }

                $productCount = count($productsByCategory[$catId] ?? []);
                if ($productCount === 0) {
                    continue;
                }

                $subcategoryIds = [];
                foreach ($childrenByParent[$catId] ?? [] as $child) {
                    if (!empty($productsByCategory[$child['id']])) {
                        $subcategoryIds[$child['name']] = array_keys($categoryIdsByAncestor[$child['id']]);
                    }
                }
                $subs = array_unique(array_merge(array_keys($subcategoryIds), array_values($textSubsByCategory[$catId] ?? [])));
                $subs = array_values(array_filter(array_map('strval', $subs), static fn(string $label) => $label !== 'Todos'));

                $result[] = [
                    'id' => $cat['name'],
                    'categoria_id' => $catId,
                    'name' => $cat['name'],
                    'icon' => $cat['icon'] ?: '✨',
                    'image' => $cat['image'] ?? null,
                    'imagen_url' => $cat['image'] ?? null,
                    'es_destacada' => (bool)$cat['es_destacada'],
                    'subcategories' => !empty($subs) ? array_merge(['Todos'], array_values(array_unique($subs))) : [],
                    'category_ids' => array_keys($categoryIdsByAncestor[$catId]),
                    'subcategory_ids' => (object)$subcategoryIds,
                    'productos_count' => $productCount,
                ];
            }
            return $result;
        } catch (\Throwable $e) {
            return [];
        }
    }
}

