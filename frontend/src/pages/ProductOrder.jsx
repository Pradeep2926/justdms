import { useCallback, useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import {
  AlertTriangle, Check, CheckCircle2, Clock3, Copy, Download, FileText, ImageIcon, LoaderCircle, RefreshCw, Smartphone, Upload,
} from "lucide-react";
import api from "../api/api";
import { assetUrl, errorMessage, formatFileSize, formatRupees, orderDownloadUrl } from "../lib/products";

export default function ProductOrder() {
  const { token } = useParams();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => api.get(`/products/public/orders/${encodeURIComponent(token)}`)
    .then(({ data: next }) => { setData(next); document.title = `Order #${next.order.code} · JustDMs`; })
    .catch((e) => setError(errorMessage(e, "Order not found."))), [token]);
  useEffect(() => { load(); }, [load]);

  // While the creator checks the payment, look for updates now and then.
  useEffect(() => {
    if (data?.order.status !== "payment_review") return undefined;
    const timer = window.setInterval(load, 20000);
    return () => window.clearInterval(timer);
  }, [data?.order.status, load]);

  return (
    <div className="min-h-screen bg-[linear-gradient(135deg,#ecfeff_0%,#eef2ff_45%,#f5f3ff_100%)] px-4 py-6 sm:py-10">
      <main className="mx-auto w-full max-w-md">
        {!data && !error && <div className="flex min-h-[60vh] items-center justify-center"><LoaderCircle className="h-8 w-8 animate-spin text-brand-600" /></div>}
        {error && <div className="rounded-3xl bg-white p-8 text-center shadow-xl"><p className="text-xl font-bold text-slate-950">Order not found</p><p className="mt-2 text-sm text-slate-500">{error}</p></div>}
        {data && <>
          <ProductSummary product={data.product} order={data.order} />
          <section className="mt-4 rounded-3xl bg-white p-6 shadow-xl">
            {data.order.status === "paid" && <Paid data={data} token={token} />}
            {data.order.status === "payment_review" && <Review data={data} onRefresh={load} />}
            {["pending_payment", "rejected"].includes(data.order.status) && <Pay data={data} token={token} onSubmitted={load} fresh={Boolean(location.state?.justOrdered)} />}
          </section>
          <OrderLinkNote />
        </>}
        <p className="py-6 text-center text-xs text-slate-400">Powered by <a href="https://justdms.in" className="font-semibold text-brand-600">JustDMs</a></p>
      </main>
    </div>
  );
}

function ProductSummary({ product, order }) {
  return (
    <div className="flex items-center gap-4 rounded-3xl bg-white p-4 shadow-xl">
      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-cyan-50 via-brand-50 to-violet-100">
        {product.cover_url ? <img src={assetUrl(product.cover_url)} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-brand-300"><ImageIcon className="h-6 w-6" /></span>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold text-slate-950">{product.title}</p>
        <p className="text-sm text-slate-500">{product.seller?.display_name ? `by ${product.seller.display_name} · ` : ""}Order #{order.code}</p>
      </div>
      <p className="shrink-0 text-lg font-bold text-slate-950">{order.amount_paise ? formatRupees(order.amount_paise) : "Free"}</p>
    </div>
  );
}

function Steps({ current }) {
  const steps = ["Pay", "Confirm", "Download"];
  return (
    <ol className="mb-6 grid grid-cols-3 gap-2">
      {steps.map((label, index) => (
        <li key={label} className="text-center">
          <span className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${index < current ? "bg-emerald-500 text-white" : index === current ? "bg-brand-600 text-white ring-4 ring-brand-100" : "bg-slate-100 text-slate-400"}`}>{index < current ? <Check className="h-4 w-4" /> : index + 1}</span>
          <span className={`mt-1.5 block text-xs font-semibold ${index === current ? "text-brand-700" : "text-slate-400"}`}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function Pay({ data, token, onSubmitted, fresh }) {
  const { order, payment } = data;
  const [reference, setReference] = useState("");
  const [screenshot, setScreenshot] = useState("");
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const mobile = typeof navigator !== "undefined" && /Android|iPhone|iPad/i.test(navigator.userAgent);

  const copy = async () => { try { await navigator.clipboard.writeText(payment.upi_id); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };
  const pickScreenshot = (file) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 3 * 1024 * 1024) { setError("Choose a PNG, JPG or WebP image under 3 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => setScreenshot(reader.result);
    reader.readAsDataURL(file);
  };
  async function submit(event) {
    event.preventDefault();
    setError(""); setSubmitting(true);
    try { await api.post(`/products/public/orders/${encodeURIComponent(token)}/payment`, { payment_reference: reference, screenshot }); await onSubmitted(); }
    catch (e) { setError(errorMessage(e, "Unable to submit your payment.")); setSubmitting(false); }
  }

  return (
    <div>
      <Steps current={0} />
      {order.status === "rejected" && <div className="mb-5 flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><AlertTriangle className="h-5 w-5 shrink-0" /><p>The creator couldn't find your earlier payment. If you paid, check the UPI reference and submit it again.</p></div>}
      {fresh && order.status === "pending_payment" && <p className="mb-4 text-sm text-slate-600">Hi {order.buyer_name}! Pay below, then tell us your UPI reference to unlock your PDF.</p>}
      <div className="rounded-2xl bg-gradient-to-br from-brand-600 via-violet-600 to-fuchsia-600 p-5 text-white">
        <p className="text-sm text-white/80">Pay {payment?.upi_name || "the creator"}</p>
        <p className="mt-1 text-4xl font-bold tracking-tight">{formatRupees(order.amount_paise)}</p>
        {payment?.upi_url && <a href={payment.upi_url} className={`mt-4 flex items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-bold text-brand-700 shadow-lg ${mobile ? "" : "md:hidden"}`}><Smartphone className="h-4 w-4" />Pay with any UPI app</a>}
        {payment?.upi_id && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-white/15 px-4 py-3">
            <span className="min-w-0"><span className="block text-[11px] uppercase tracking-wide text-white/70">UPI ID</span><span className="block truncate font-mono text-sm font-semibold">{payment.upi_id}</span></span>
            <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-3 py-1.5 text-xs font-bold hover:bg-white/30">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}</button>
          </div>
        )}
        <p className="mt-3 text-xs text-white/75">Add “#{order.code}” in the payment note so the creator can find it.</p>
      </div>

      <form onSubmit={submit} className="mt-6">
        <p className="font-semibold text-slate-950">Paid? Confirm it here</p>
        <label className="mt-3 block"><span className="mb-1.5 block text-sm font-medium text-slate-700">UPI reference / UTR number</span><input className="input font-mono" inputMode="numeric" maxLength={64} placeholder="12-digit number from your UPI app" value={reference} onChange={(e) => setReference(e.target.value.trim())} /></label>
        <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600 hover:border-brand-300">
          {screenshot ? <img src={screenshot} alt="Payment screenshot" className="h-12 w-12 rounded-lg object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-50 text-slate-400"><Upload className="h-5 w-5" /></span>}
          <span><span className="block font-semibold text-slate-800">{screenshot ? "Screenshot added" : "Add a payment screenshot"}</span><span className="block text-xs">Optional · PNG or JPG</span></span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pickScreenshot(e.target.files?.[0])} />
        </label>
        {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
        <button type="submit" disabled={submitting || (!reference && !screenshot)} className="btn-primary mt-5 w-full py-3.5 text-base disabled:opacity-50">{submitting && <LoaderCircle className="h-5 w-5 animate-spin" />}I've paid</button>
      </form>
    </div>
  );
}

function Review({ data, onRefresh }) {
  const [checking, setChecking] = useState(false);
  const refresh = async () => { setChecking(true); await onRefresh(); setChecking(false); };
  return (
    <div className="text-center">
      <Steps current={1} />
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-50 text-amber-500"><Clock3 className="h-8 w-8" /></span>
      <h1 className="mt-4 text-xl font-bold text-slate-950">Payment sent for confirmation</h1>
      <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-slate-500">The creator is checking your payment. Your download unlocks here, and we'll email it to you as soon as it's confirmed.</p>
      <button type="button" onClick={refresh} disabled={checking} className="btn-secondary mt-5 px-5 py-2.5 text-sm"><RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />Check again</button>
      <p className="mt-3 text-xs text-slate-400">Order #{data.order.code}</p>
    </div>
  );
}

function Paid({ data, token }) {
  const { order, product } = data;
  const exhausted = order.downloads_left <= 0;
  return (
    <div className="text-center">
      <Steps current={3} />
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-500"><CheckCircle2 className="h-9 w-9" /></span>
      <h1 className="mt-4 text-xl font-bold text-slate-950">{order.amount_paise ? "Payment confirmed!" : "It's yours!"}</h1>
      <p className="mt-2 text-sm text-slate-500">Thanks, {order.buyer_name}. Your PDF is ready.</p>
      <div className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-rose-500 shadow-sm"><FileText className="h-5 w-5" /></span>
        <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900">{product.file_name || "Your PDF"}</span><span className="block text-xs text-slate-500">{formatFileSize(product.file_size)}</span></span>
      </div>
      {exhausted
        ? <p className="mt-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">This order has reached its download limit. Contact the creator if you need it again.</p>
        : <a href={orderDownloadUrl(token)} className="btn-primary mt-5 w-full py-3.5 text-base"><Download className="h-5 w-5" />Download PDF</a>}
      <p className="mt-3 text-xs text-slate-400">{order.downloads_left} download{order.downloads_left === 1 ? "" : "s"} left · Order #{order.code}</p>
    </div>
  );
}

function OrderLinkNote() {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };
  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-white/70 px-4 py-3 text-xs text-slate-600">
      <span>This page is your receipt. Save the link to come back anytime.</span>
      <button type="button" onClick={copy} className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-700">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy link"}</button>
    </div>
  );
}
