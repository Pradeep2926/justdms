import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Check, CheckCircle2, Clock3, Copy, ExternalLink, FileText, ImageIcon, IndianRupee, LoaderCircle,
  Package, Pencil, Plus, ReceiptText, ShoppingBag, Trash2, X,
} from "lucide-react";
import AppLayout from "../components/layout/AppLayout";
import ProductsProGate from "../components/products/ProductsProGate";
import { confirmAction } from "../components/common/AppDialog";
import { useAuth } from "../hooks/useAuth";
import api from "../api/api";
import { assetUrl, errorMessage, formatRupees, productLink } from "../lib/products";

const ORDER_STATUS = {
  pending_payment: { label: "Awaiting payment", className: "bg-slate-100 text-slate-600" },
  payment_review: { label: "Check payment", className: "bg-amber-100 text-amber-800" },
  paid: { label: "Paid", className: "bg-emerald-100 text-emerald-700" },
  rejected: { label: "Rejected", className: "bg-rose-100 text-rose-700" },
};

function ProductsPage() {
  const { user, loading: authLoading } = useAuth({ redirectOnFail: true });
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "orders" ? "orders" : "products";
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);

  const notify = (message, type = "success") => { setNotice({ message, type }); window.setTimeout(() => setNotice(null), 3500); };
  const load = useCallback(async () => {
    try {
      const [{ data: productData }, { data: orderData }] = await Promise.all([api.get("/products"), api.get("/products/orders")]);
      setProducts(productData.products || []);
      setOrders(orderData.orders || []);
    } catch (e) { notify(errorMessage(e, "Unable to load products."), "error"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (!authLoading && user) load(); }, [authLoading, user, load]);

  const totals = useMemo(() => {
    const paid = orders.filter((order) => order.status === "paid");
    return {
      revenue: paid.reduce((sum, order) => sum + order.amount_paise, 0),
      sales: paid.length,
      review: orders.filter((order) => order.status === "payment_review").length,
    };
  }, [orders]);

  async function removeProduct(product) {
    if (!(await confirmAction(`Delete “${product.title}”? Buyers who already paid keep their download.`))) return;
    try { await api.delete(`/products/${product.id}`); setProducts((list) => list.filter((item) => item.id !== product.id)); notify("Product deleted."); }
    catch (e) { notify(errorMessage(e, "Unable to delete the product."), "error"); }
  }

  async function updateOrder(order, status) {
    const question = status === "paid"
      ? `Mark ${order.buyer_name}'s order as paid? Check your UPI app for ${formatRupees(order.amount_paise)} first. They'll get the download by email.`
      : `Reject ${order.buyer_name}'s payment? They'll be told it wasn't received and can submit it again.`;
    if (!(await confirmAction(question))) return;
    try {
      await api.patch(`/products/orders/${order.id}`, { status });
      notify(status === "paid" ? "Marked paid. The buyer has been emailed their download." : "Payment rejected.");
      await load();
    } catch (e) { notify(errorMessage(e, "Unable to update the order."), "error"); }
  }

  return (
    <AppLayout title="Digital Products" subtitle="Sell PDF guides with a checkout link. Buyers pay you on UPI."
      action={<Link to="/products/new" className="btn-primary px-5 py-2.5 text-sm"><Plus className="h-4 w-4" />New product</Link>}>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 md:px-8">
        {notice && <div role="status" className={`fixed right-4 top-20 z-50 flex items-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold shadow-lg ${notice.type === "error" ? "bg-rose-600 text-white" : "bg-slate-900 text-white"}`}>{notice.type === "error" ? <X className="h-4 w-4" /> : <Check className="h-4 w-4" />}{notice.message}</div>}

        <div className="grid gap-4 sm:grid-cols-3">
          <Stat icon={IndianRupee} label="Revenue" value={formatRupees(totals.revenue)} />
          <Stat icon={ShoppingBag} label="Paid orders" value={totals.sales} />
          <Stat icon={Clock3} label="Payments to check" value={totals.review} highlight={totals.review > 0} onClick={totals.review ? () => setParams({ tab: "orders" }) : undefined} />
        </div>

        <div className="flex gap-1 border-b border-slate-200">
          {[["products", "Products", Package], ["orders", "Orders", ReceiptText]].map(([value, label, Icon]) => (
            <button key={value} type="button" onClick={() => setParams(value === "orders" ? { tab: "orders" } : {})}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition ${tab === value ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
              <Icon className="h-4 w-4" />{label}
              {value === "orders" && totals.review > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-white">{totals.review}</span>}
            </button>
          ))}
        </div>

        {loading ? <div className="flex justify-center py-20"><LoaderCircle className="h-8 w-8 animate-spin text-brand-600" /></div>
          : tab === "products"
            ? (products.length ? <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{products.map((product) => <ProductTile key={product.id} product={product} onDelete={() => removeProduct(product)} onCopied={() => notify("Link copied.")} />)}</div> : <EmptyProducts />)
            : <OrdersList orders={orders} onUpdate={updateOrder} />}
      </div>
    </AppLayout>
  );
}

function Stat({ icon: Icon, label, value, highlight = false, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className={`flex items-center gap-4 rounded-2xl border bg-white p-5 text-left shadow-sm ${highlight ? "border-amber-300 ring-1 ring-amber-200" : "border-slate-200"} ${onClick ? "transition hover:border-amber-400" : ""}`}>
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${highlight ? "bg-amber-100 text-amber-700" : "bg-brand-50 text-brand-600"}`}><Icon className="h-5 w-5" /></span>
      <span><span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span><span className="block text-2xl font-bold text-slate-950">{value}</span></span>
    </Tag>
  );
}

function ProductTile({ product, onDelete, onCopied }) {
  const live = product.status === "published";
  const copy = async () => { try { await navigator.clipboard.writeText(productLink(product.slug)); onCopied(); } catch { /* clipboard blocked */ } };
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <Link to={`/products/${product.id}`} className="relative block aspect-[4/3] bg-gradient-to-br from-cyan-50 via-brand-50 to-violet-100">
        {product.cover_url ? <img src={assetUrl(product.cover_url)} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-brand-300"><ImageIcon className="h-10 w-10" /></span>}
        <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-bold shadow-sm ${live ? "bg-emerald-500 text-white" : "bg-white text-slate-600"}`}>{live ? "● Live" : "Draft"}</span>
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="line-clamp-2 font-bold text-slate-950">{product.title}</h3>
          <span className="shrink-0 font-bold text-slate-950">{product.price_paise ? formatRupees(product.price_paise) : "Free"}</span>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><FileText className="h-3.5 w-3.5" />{product.has_file ? product.file_name : "No PDF yet"}</p>
        <div className="mt-3 flex gap-4 text-xs text-slate-500">
          <span><b className="text-slate-900">{product.stats?.paid_orders || 0}</b> sales</span>
          <span><b className="text-slate-900">{formatRupees(product.stats?.revenue_paise || 0)}</b> earned</span>
          {product.stats?.awaiting_review > 0 && <span className="font-semibold text-amber-700">{product.stats.awaiting_review} to check</span>}
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
          {live
            ? <button type="button" onClick={copy} className="btn-secondary flex-1 px-3 py-2 text-sm"><Copy className="h-4 w-4" />Copy link</button>
            : <Link to={`/products/${product.id}`} className="btn-secondary flex-1 px-3 py-2 text-sm">Finish setup</Link>}
          {live && <a href={productLink(product.slug)} target="_blank" rel="noreferrer" className="icon-button" aria-label="Open checkout page"><ExternalLink className="h-4 w-4" /></a>}
          <Link to={`/products/${product.id}`} className="icon-button" aria-label="Edit product"><Pencil className="h-4 w-4" /></Link>
          <button type="button" onClick={onDelete} className="icon-button hover:text-rose-600" aria-label="Delete product"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
    </article>
  );
}

function EmptyProducts() {
  return (
    <div className="rounded-2xl border border-dashed border-brand-200 bg-white/70 px-6 py-14 text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 via-brand-600 to-violet-600 text-white shadow-glow"><FileText className="h-7 w-7" /></span>
      <h2 className="mt-5 text-xl font-bold text-slate-950">Sell your first PDF guide</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">Upload a guide, set a price and share one link. Buyers pay you on UPI, and JustDMs delivers the PDF.</p>
      <div className="mx-auto mt-6 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
        {[["1", "Upload your PDF", "Add a title, cover and price."], ["2", "Share the link", "In your bio, stories or an auto-DM."], ["3", "Confirm & deliver", "Mark paid. The PDF is emailed."]].map(([n, title, text]) => (
          <div key={n} className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-xs font-bold text-brand-600">STEP {n}</span><p className="mt-1 text-sm font-semibold text-slate-900">{title}</p><p className="text-xs text-slate-500">{text}</p></div>
        ))}
      </div>
      <Link to="/products/new" className="btn-primary mt-7 px-6"><Plus className="h-4 w-4" />Create a product</Link>
    </div>
  );
}

function OrdersList({ orders, onUpdate }) {
  const [filter, setFilter] = useState("all");
  const shown = orders.filter((order) => filter === "all" || (filter === "review" ? ["payment_review", "pending_payment"].includes(order.status) : order.status === filter));
  if (!orders.length) return <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-14 text-center"><ReceiptText className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 font-semibold text-slate-900">No orders yet</p><p className="mt-1 text-sm text-slate-500">When someone buys from your link, the order shows up here.</p></div>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[["all", "All"], ["review", "Needs action"], ["paid", "Paid"], ["rejected", "Rejected"]].map(([value, label]) => (
          <button key={value} type="button" onClick={() => setFilter(value)} className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${filter === value ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-600"}`}>{label}</button>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {shown.length === 0 && <p className="px-5 py-10 text-center text-sm text-slate-500">No orders in this view.</p>}
        {shown.map((order) => {
          const status = ORDER_STATUS[order.status] || ORDER_STATUS.pending_payment;
          const actionable = ["payment_review", "pending_payment", "rejected"].includes(order.status);
          return (
            <div key={order.id} className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 last:border-0 md:flex-row md:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-slate-950">{order.buyer_name}</p>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${status.className}`}>{status.label}</span>
                  <span className="text-xs text-slate-400">#{order.code}</span>
                </div>
                <p className="truncate text-sm text-slate-500">{order.buyer_email} · {order.product_title}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {new Date(order.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                  {order.payment_reference && <> · UTR <b className="font-mono text-slate-800">{order.payment_reference}</b></>}
                  {order.screenshot_url && <> · <a href={order.screenshot_url} target="_blank" rel="noreferrer" className="font-semibold text-brand-700">View screenshot</a></>}
                  {order.has_screenshot && !order.screenshot_url && <> · Screenshot attached</>}
                  {order.status === "paid" && <> · {order.download_count} download{order.download_count === 1 ? "" : "s"}</>}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-lg font-bold text-slate-950">{order.amount_paise ? formatRupees(order.amount_paise) : "Free"}</span>
                {actionable && <>
                  <button type="button" onClick={() => onUpdate(order, "paid")} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"><CheckCircle2 className="h-4 w-4" />Mark paid</button>
                  {order.status !== "rejected" && <button type="button" onClick={() => onUpdate(order, "rejected")} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-600">Reject</button>}
                </>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Products() {
  const { user } = useAuth({ redirectOnFail: true });
  return (
    <ProductsProGate user={user}>
      <ProductsPage />
    </ProductsProGate>
  );
}
