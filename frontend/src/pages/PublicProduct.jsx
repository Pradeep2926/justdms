import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowRight, LoaderCircle, Lock, X } from "lucide-react";
import ProductCheckoutCard from "../components/products/ProductCheckoutCard";
import api from "../api/api";
import { assetUrl, errorMessage, formatRupees } from "../lib/products";

export default function PublicProduct() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);
  const [error, setError] = useState("");
  const [checkout, setCheckout] = useState(false);
  const [buyer, setBuyer] = useState({ buyer_name: "", buyer_email: "", website: "" });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    api.get(`/products/public/${encodeURIComponent(slug)}`)
      .then(({ data }) => { setProduct(data.product); document.title = `${data.product.title} · JustDMs`; })
      .catch((e) => setError(errorMessage(e, "This product isn't available.")));
  }, [slug]);

  async function placeOrder(event) {
    event.preventDefault();
    setFormError(""); setSubmitting(true);
    try {
      const { data } = await api.post(`/products/public/${encodeURIComponent(slug)}/orders`, buyer);
      navigate(`/order/${data.token}`, { state: { justOrdered: true } });
    } catch (e) { setFormError(errorMessage(e, "Unable to start checkout.")); setSubmitting(false); }
  }

  return (
    <div className="min-h-screen bg-[linear-gradient(135deg,#ecfeff_0%,#eef2ff_45%,#f5f3ff_100%)] sm:py-10">
      <main className="relative mx-auto min-h-screen w-full max-w-md overflow-hidden bg-white shadow-2xl sm:min-h-0 sm:rounded-3xl">
        {!product && !error && <div className="flex min-h-[70vh] items-center justify-center"><LoaderCircle className="h-8 w-8 animate-spin text-brand-600" /></div>}
        {error && <div className="flex min-h-[70vh] flex-col items-center justify-center p-8 text-center"><p className="text-xl font-bold text-slate-950">Not available</p><p className="mt-2 text-sm text-slate-500">{error}</p></div>}
        {product && <div className="flex min-h-screen flex-col sm:min-h-[640px]"><ProductCheckoutCard product={product} coverSrc={assetUrl(product.cover_url)} onBuy={() => setCheckout(true)} /></div>}

        {checkout && product && (
          <div className="absolute inset-0 z-10 flex items-end bg-slate-950/50 backdrop-blur-[2px]" onClick={() => !submitting && setCheckout(false)}>
            <form onSubmit={placeOrder} onClick={(e) => e.stopPropagation()} className="w-full animate-[slideUp_.2s_ease-out] rounded-t-3xl bg-white p-6 shadow-2xl">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-wide text-brand-600">Checkout</p><h2 className="mt-1 text-lg font-bold leading-snug text-slate-950">{product.title}</h2></div>
                <button type="button" onClick={() => setCheckout(false)} className="icon-button" aria-label="Close"><X className="h-4 w-4" /></button>
              </div>
              <div className="space-y-3">
                <label className="block"><span className="mb-1.5 block text-sm font-semibold text-slate-700">Your name</span><input className="input" required autoComplete="name" maxLength={120} value={buyer.buyer_name} onChange={(e) => setBuyer({ ...buyer, buyer_name: e.target.value })} /></label>
                <label className="block"><span className="mb-1.5 block text-sm font-semibold text-slate-700">Email</span><input className="input" required type="email" autoComplete="email" value={buyer.buyer_email} onChange={(e) => setBuyer({ ...buyer, buyer_email: e.target.value })} /><span className="mt-1 block text-xs text-slate-500">Your PDF is sent here.</span></label>
                <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={buyer.website} onChange={(e) => setBuyer({ ...buyer, website: e.target.value })} />
              </div>
              {formError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{formError}</p>}
              <button type="submit" disabled={submitting} className="btn-primary mt-5 w-full py-3.5 text-base disabled:opacity-60">
                {submitting ? <LoaderCircle className="h-5 w-5 animate-spin" /> : null}
                {product.price_paise ? `Continue to pay ${formatRupees(product.price_paise)}` : "Get my free PDF"}<ArrowRight className="h-4 w-4" />
              </button>
              <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-slate-400"><Lock className="h-3 w-3" />{product.price_paise ? "You'll pay the creator directly on UPI" : "No payment needed"}</p>
            </form>
          </div>
        )}
        <p className="py-4 text-center text-xs text-slate-400">Powered by <a href="https://justdms.in" className="font-semibold text-brand-600">JustDMs</a></p>
      </main>
    </div>
  );
}
