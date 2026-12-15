"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { IconClipboardList, IconPuzzle, IconTag } from "@tabler/icons-react";
import { useSession } from "@/lib/session-context";
import {
  ApiError,
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  fetchCategories,
  fetchProducts,
  updateCategory,
  updateProduct,
  type Category,
  type Product,
} from "@/lib/api";
import ImagenProductoInput from "./imagen-producto-input";
import PromotionsSection from "./promotions-section";
import ModifiersSection from "./modifiers-section";
import Card from "../_components/Card";
import Button from "../_components/Button";
import Tabs from "../_components/Tabs";
import Modal from "../_components/Modal";
import ToggleSwitch from "../_components/ToggleSwitch";
import SidePanel from "../_components/SidePanel";
import Badge from "../_components/Badge";
import { conTipoConocido } from "../_components/TipoNoHabilitado";


type Tab = "catalogo" | "promociones" | "modificadores";

const SECTION_HEADER = "text-[13px] font-semibold uppercase tracking-wide text-admin-ink-soft";
const LINK_BTN_SECONDARY =
  "inline-flex h-tabla items-center justify-center rounded-[var(--radius-admin-control)] border border-admin-border bg-white px-3 text-xs font-bold text-admin-ink-soft transition hover:bg-admin-bg";

function CatalogoPage() {
  const { user, token } = useSession();
  const canWrite = user.rol === "GERENTE" || user.rol === "DUENO";
  const [tab, setTab] = useState<Tab>("catalogo");
  const esB2b = user.tenant.tipoStorefront === "RETAIL_B2B";
  const tabActivo: Tab = esB2b ? "catalogo" : tab;

  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  // Acordeón: null = ninguna categoría expandida (default al cargar, para no
  // pedir productos de todas las categorías de una vez). Distinto del viejo
  // "selectedCategoryId siempre apunta a la primera categoría" — aquí no hay
  // selección por default, solo expansión explícita del usuario.
  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [categoryPanelOpen, setCategoryPanelOpen] = useState(false);

  async function loadCategories() {
    try {
      const data = await fetchCategories(token);
      setCategories(data);
    } catch (err) {
      setCategoriesError(err instanceof ApiError ? err.message : "No se pudieron cargar las categorías");
    }
  }

  function toggleExpanded(categoryId: string) {
    setExpandedCategoryId((current) => (current === categoryId ? null : categoryId));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    loadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreateCategory(nombre: string) {
    await createCategory(token, { nombre });
    await loadCategories();
  }

  async function handleToggleActiva(category: Category) {
    setCategories((prev) =>
      prev ? prev.map((c) => (c.id === category.id ? { ...c, activa: !category.activa } : c)) : prev,
    );
    await updateCategory(token, category.id, { activa: !category.activa });
  }

  async function handleReorder(index: number, direction: -1 | 1) {
    if (!categories) return;
    const target = index + direction;
    if (target < 0 || target >= categories.length) return;

    const a = categories[index];
    const b = categories[target];

    const reordered = [...categories];
    reordered[index] = { ...a, orden: b.orden };
    reordered[target] = { ...b, orden: a.orden };
    reordered.sort((x, y) => x.orden - y.orden || x.nombre.localeCompare(y.nombre));
    setCategories(reordered);

    await Promise.all([
      updateCategory(token, a.id, { orden: b.orden }),
      updateCategory(token, b.id, { orden: a.orden }),
    ]);
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCategory(token, deleteTarget.id);
      const remaining = (categories ?? []).filter((c) => c.id !== deleteTarget.id);
      setCategories(remaining);
      setExpandedCategoryId((current) => (current === deleteTarget.id ? null : current));
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "No se pudo eliminar la categoría");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* B2B no usa promociones ni modificadores: sin pestañas (solo Categorías y productos). */}
      {!esB2b && (
        <Tabs
          items={[
            { key: "catalogo", label: "Categorías y productos", icon: <IconClipboardList size={16} /> },
            { key: "promociones", label: "Promociones", icon: <IconTag size={16} /> },
            { key: "modificadores", label: "Modificadores", icon: <IconPuzzle size={16} /> },
          ]}
          active={tab}
          onChange={(key) => setTab(key as Tab)}
        />
      )}

      {tabActivo === "promociones" ? (
        <PromotionsSection token={token} canWrite={canWrite} />
      ) : tabActivo === "modificadores" ? (
        <ModifiersSection token={token} canWrite={canWrite} />
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className={SECTION_HEADER}>Categorías</h2>
              {canWrite && (
                <Button variant="primary" size="barra" onClick={() => setCategoryPanelOpen(true)}>
                  + Nueva categoría
                </Button>
              )}
            </div>
            {categoriesError && <p className="text-sm text-red-600">{categoriesError}</p>}
            {categories === null ? (
              <p className="text-sm text-admin-ink-soft">Cargando...</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {categories.length === 0 && (
                  <li>
                    <Card className="text-sm text-admin-ink-soft">Aún no tienes categorías.</Card>
                  </li>
                )}
                {categories.map((category, index) => {
                  const expanded = expandedCategoryId === category.id;
                  return (
                    <li key={category.id}>
                      <Card padding={12} className="flex flex-col gap-0">
                        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-3">
                          <button
                            onClick={() => toggleExpanded(category.id)}
                            aria-expanded={expanded}
                            className="flex flex-1 items-center gap-2 text-left"
                          >
                            <span
                              aria-hidden
                              className={`text-xs text-admin-ink-soft transition-transform ${expanded ? "rotate-90" : ""}`}
                            >
                              ▶
                            </span>
                            <span
                              className={
                                category.activa
                                  ? "text-[15px] font-semibold text-admin-ink"
                                  : "text-[15px] font-semibold text-admin-ink/40"
                              }
                            >
                              {category.nombre}
                            </span>
                            {!category.activa && <Badge variant="neutro">Inactiva</Badge>}
                          </button>

                          {canWrite && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <IconButton label="Subir" disabled={index === 0} onClick={() => handleReorder(index, -1)}>
                                ↑
                              </IconButton>
                              <IconButton
                                label="Bajar"
                                disabled={index === categories.length - 1}
                                onClick={() => handleReorder(index, 1)}
                              >
                                ↓
                              </IconButton>
                              <Button variant="secondary" size="tabla" onClick={() => handleToggleActiva(category)}>
                                {category.activa ? "Desactivar" : "Activar"}
                              </Button>
                              <Button
                                variant="danger"
                                size="tabla"
                                onClick={() => setDeleteTarget(category)}
                                disabled={category._count.products > 0}
                                title={category._count.products > 0 ? "Tiene productos" : undefined}
                              >
                                Eliminar
                              </Button>
                              {category._count.products > 0 && (
                                <span className="text-[13px] text-admin-ink-soft">Tiene productos</span>
                              )}
                            </div>
                          )}
                        </div>

                        {expanded && (
                          <div className="mt-3 border-t border-admin-border pt-3">
                            <ProductsSection
                              key={category.id}
                              token={token}
                              categoryId={category.id}
                              categories={categories}
                              canWrite={canWrite}
                            />
                          </div>
                        )}
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <NewCategoryPanel
            open={categoryPanelOpen}
            onClose={() => setCategoryPanelOpen(false)}
            onCreate={handleCreateCategory}
          />

          <Modal
            open={deleteTarget !== null}
            onClose={() => {
              setDeleteTarget(null);
              setDeleteError(null);
            }}
            title={`¿Eliminar la categoría ${deleteTarget?.nombre ?? ""}?`}
            footer={
              <>
                <Button variant="primary" onClick={handleDeleteConfirm} disabled={deleting}>
                  {deleting ? "Eliminando..." : "Eliminar"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDeleteTarget(null);
                    setDeleteError(null);
                  }}
                  disabled={deleting}
                >
                  Cancelar
                </Button>
              </>
            }
          >
            <p className="text-sm text-admin-ink-soft">Esta acción no se puede deshacer.</p>
            {deleteError && <p className="text-sm text-red-600">{deleteError}</p>}
          </Modal>
        </>
      )}
    </div>
  );
}

function IconButton({
  children,
  label,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-tabla w-tabla items-center justify-center rounded-[var(--radius-admin-control)] bg-admin-bg text-sm text-admin-ink-soft transition hover:bg-admin-border disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function NewCategoryPanel({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (nombre: string) => Promise<void>;
}) {
  const [nombre, setNombre] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  function resetForm() {
    setNombre("");
    setError(null);
  }

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time the panel opens
    resetForm();
  }, [open]);

  async function handleSubmit(keepOpen: boolean) {
    setSubmitting(true);
    setError(null);
    try {
      await onCreate(nombre.trim());
      setNombre("");
      if (keepOpen) {
        firstFieldRef.current?.focus();
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo crear la categoría");
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = nombre.trim().length > 0 && !submitting;

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Nueva categoría"
      footer={
        <>
          <Button variant="secondary" onClick={() => handleSubmit(true)} disabled={!canSubmit}>
            Agregar y crear otro
          </Button>
          <Button variant="primary" onClick={() => handleSubmit(false)} disabled={!canSubmit}>
            Agregar categoría
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Nombre
          <input
            ref={firstFieldRef}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Bebidas"
            className="admin-input"
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </SidePanel>
  );
}

function ProductsSection({
  token,
  categoryId,
  categories,
  canWrite,
}: {
  token: string;
  categoryId: string;
  categories: Category[];
  canWrite: boolean;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [productPanelOpen, setProductPanelOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function load() {
    try {
      const data = await fetchProducts(token, categoryId);
      setProducts(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudieron cargar los productos");
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch this category's products when selection changes
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryId]);

  async function handleToggleDisponible(product: Product) {
    setProducts((prev) =>
      prev ? prev.map((p) => (p.id === product.id ? { ...p, disponible: !product.disponible } : p)) : prev,
    );
    await updateProduct(token, product.id, { disponible: !product.disponible });
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProduct(token, deleteTarget.id);
      setProducts((prev) => (prev ? prev.filter((p) => p.id !== deleteTarget.id) : prev));
      setDeleteTarget(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDeleteError("Este producto está en una promoción activa. Desactívala primero para poder eliminarlo.");
      } else if (err instanceof ApiError && err.status === 404) {
        setDeleteError("No se pudo eliminar el producto.");
      } else {
        setDeleteError(err instanceof ApiError ? err.message : "No se pudo eliminar el producto.");
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className={SECTION_HEADER}>Productos</h2>
        {canWrite && (
          <Button variant="primary" size="barra" onClick={() => setProductPanelOpen(true)}>
            + Agregar producto
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {products === null ? (
        <p className="text-sm text-admin-ink-soft">Cargando...</p>
      ) : products.length === 0 ? (
        <Card className="text-sm text-admin-ink-soft">Esta categoría no tiene productos.</Card>
      ) : (
        <Card padding={0} className="overflow-hidden">
          <ul className="flex flex-col divide-y divide-admin-border">
            {products.map((product) =>
              editingId === product.id ? (
                <li key={product.id} className="p-4">
                  <ProductForm
                    initial={product}
                    categories={categories}
                    onCancel={() => setEditingId(null)}
                    onSubmit={async (payload) => {
                      await updateProduct(token, product.id, payload);
                      await load();
                      setEditingId(null);
                    }}
                  />
                </li>
              ) : (
                <li
                  key={product.id}
                  className="flex flex-col gap-2 px-4 py-3 transition hover:bg-admin-bg md:h-16 md:flex-row md:items-center md:justify-between md:py-0"
                >
                  <div className="flex flex-col">
                    <span
                      className={
                        product.disponible
                          ? "text-[15px] font-semibold text-admin-ink"
                          : "text-[15px] font-semibold text-admin-ink/40"
                      }
                    >
                      {product.nombre}
                    </span>
                    <span className="text-sm text-admin-ink-soft">
                      ${product.precio}
                      {product.erpId ? ` · ERP ${product.erpId}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Link href={`/dashboard/catalogo/productos/${product.id}`} className={LINK_BTN_SECONDARY}>
                      Ver detalle
                    </Link>
                    {canWrite && (
                      <>
                        <Button variant="secondary" size="tabla" onClick={() => setEditingId(product.id)}>
                          Editar
                        </Button>
                        <ToggleSwitch
                          checked={product.disponible}
                          onChange={() => handleToggleDisponible(product)}
                          label={product.disponible ? "Marcar no disponible" : "Marcar disponible"}
                        />
                        <Button variant="danger" size="tabla" onClick={() => setDeleteTarget(product)}>
                          Eliminar
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ),
            )}
          </ul>
        </Card>
      )}

      <NewProductPanel
        open={productPanelOpen}
        defaultCategoryId={categoryId}
        categories={categories}
        onClose={() => setProductPanelOpen(false)}
        onCreate={async (payload) => {
          await createProduct(token, payload);
          await load();
        }}
      />

      <Modal
        open={deleteTarget !== null}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title={`¿Eliminar el producto ${deleteTarget?.nombre ?? ""}?`}
        footer={
          <>
            <Button variant="primary" onClick={handleDeleteConfirm} disabled={deleting}>
              {deleting ? "Eliminando..." : "Eliminar"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              disabled={deleting}
            >
              Cancelar
            </Button>
          </>
        }
      >
        <p className="text-sm text-admin-ink-soft">Esta acción no se puede deshacer.</p>
        {deleteError && <p className="text-sm text-red-600">{deleteError}</p>}
      </Modal>
    </section>
  );
}

interface ProductFormValues {
  nombre: string;
  descripcion?: string;
  precio: number;
  fotoUrl?: string;
  // ID del ERP: '' al editar quita el ID; al crear, undefined si está vacío.
  erpId?: string;
  categoryId: string;
}

function ProductForm({
  initial,
  categories,
  onSubmit,
  onCancel,
}: {
  initial: Product;
  categories: Category[];
  onSubmit: (payload: ProductFormValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const { token } = useSession();
  const [nombre, setNombre] = useState(initial.nombre);
  const [descripcion, setDescripcion] = useState(initial.descripcion ?? "");
  const [precio, setPrecio] = useState<number | string>(initial.precio);
  const [fotoUrl, setFotoUrl] = useState(initial.fotoUrl ?? "");
  const [erpId, setErpId] = useState(initial.erpId ?? "");
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const precioNumber = Number(precio);
    if (!nombre.trim() || !Number.isFinite(precioNumber) || precioNumber <= 0 || !categoryId) return;

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        nombre: nombre.trim(),
        descripcion: descripcion.trim() || undefined,
        precio: precioNumber,
        fotoUrl: fotoUrl.trim() || undefined,
        erpId: erpId.trim(),
        categoryId,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar el producto");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <p className="text-[17px] font-bold text-admin-ink">Editar producto</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Nombre
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Pizza Hawaiana"
            className="admin-input"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Precio
          <input
            type="number"
            min="0"
            step="0.01"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            placeholder="129.90"
            className="admin-input"
          />
        </label>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
        Categoría
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="admin-input">
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
        Descripción (opcional)
        <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="admin-input" />
      </label>
      <ImagenProductoInput token={token} value={fotoUrl} onChange={setFotoUrl} />
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
        ID del ERP (opcional)
        <input value={erpId} onChange={(e) => setErpId(e.target.value)} placeholder="Ej. PAN-0042" className="admin-input" />
        <span className="text-xs font-normal text-admin-ink-soft">
          Para integraciones. No puede repetirse en otro producto de tu negocio; vacío = sin ID.
        </span>
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" disabled={submitting}>
          Guardar cambios
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}

function NewProductPanel({
  open,
  defaultCategoryId,
  categories,
  onClose,
  onCreate,
}: {
  open: boolean;
  defaultCategoryId: string;
  categories: Category[];
  onClose: () => void;
  onCreate: (payload: ProductFormValues) => Promise<void>;
}) {
  const { token } = useSession();
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [precio, setPrecio] = useState("");
  const [fotoUrl, setFotoUrl] = useState("");
  const [erpId, setErpId] = useState("");
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);

  function resetForm() {
    setNombre("");
    setDescripcion("");
    setPrecio("");
    setFotoUrl("");
    setErpId("");
    setCategoryId(defaultCategoryId);
    setError(null);
  }

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form (preselecting the category it was opened from) each time the panel opens
    resetForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultCategoryId]);

  const precioNumber = Number(precio);
  const canSubmit =
    nombre.trim().length > 0 && Number.isFinite(precioNumber) && precioNumber > 0 && !!categoryId && !submitting;

  async function handleSubmit(keepOpen: boolean) {
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        nombre: nombre.trim(),
        descripcion: descripcion.trim() || undefined,
        precio: precioNumber,
        fotoUrl: fotoUrl.trim() || undefined,
        erpId: erpId.trim() || undefined,
        categoryId,
      });
      setNombre("");
      setDescripcion("");
      setPrecio("");
      setFotoUrl("");
      setErpId("");
      setCategoryId(defaultCategoryId);
      if (keepOpen) {
        firstFieldRef.current?.focus();
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo guardar el producto");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Nuevo producto"
      footer={
        <>
          <Button variant="secondary" onClick={() => handleSubmit(true)} disabled={!canSubmit}>
            Agregar y crear otro
          </Button>
          <Button variant="primary" onClick={() => handleSubmit(false)} disabled={!canSubmit}>
            Agregar producto
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Nombre
          <input
            ref={firstFieldRef}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Pizza Hawaiana"
            className="admin-input"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Precio
          <input
            type="number"
            min="0"
            step="0.01"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            placeholder="129.90"
            className="admin-input"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Categoría
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="admin-input">
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          Descripción (opcional)
          <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="admin-input" />
        </label>
        <ImagenProductoInput token={token} value={fotoUrl} onChange={setFotoUrl} onRemove={() => setFotoUrl("")} />
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-admin-ink">
          ID del ERP (opcional)
          <input value={erpId} onChange={(e) => setErpId(e.target.value)} placeholder="Ej. PAN-0042" className="admin-input" />
          <span className="text-xs font-normal text-admin-ink-soft">
            Para integraciones. No puede repetirse en otro producto de tu negocio; vacío = sin ID.
          </span>
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </SidePanel>
  );
}

export default conTipoConocido(CatalogoPage);
