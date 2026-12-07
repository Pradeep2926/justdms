import { FileText, ImageIcon, ShieldCheck } from "lucide-react";
import { formatFileSize, formatRupees } from "../../lib/products";

// The product as buyers see it. The editor shows the same card inside a phone
// frame, so the preview always matches the real checkout page.
export default function ProductCheckoutCard({ product, coverSrc, onBuy, preview = false, children }) {
  const title = product.title?.trim() || "Your product title";
  const description = product.description?.trim() || "Your product description will appear here.";
  const free = !product.price_paise;
  const seller = product.seller?.display_name;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex-1 overflow-y-auto">
        <div className="p-4 pb-0">
          <div className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-gradient-to-br from-cyan-50 via-brand-50 to-violet-100">
            {coverSrc
              ? <img src={coverSrc} alt="" className="h-full w-full object-cover" />
              : <div className="flex h-full items-center justify-center text-brand-300"><ImageIcon className="h-10 w-10" /></div>}
          </div>
        </div>
        <div className="p-4">
          {seller && <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">by {seller}</p>}
          <h1 className={`mt-1 text-xl font-bold leading-tight ${product.title?.trim() ? "text-slate-950" : "text-slate-400"}`}>{title}</h1>
          <p className={`mt-2 whitespace-pre-line text-sm leading-6 ${product.description?.trim() ? "text-slate-600" : "text-slate-400"}`}>{description}</p>
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-500"><FileText className="h-5 w-5" /></span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-slate-900">{product.file_name || "Your PDF guide"}</span>
              <span className="block text-xs text-slate-500">PDF{product.file_size ? ` · ${formatFileSize(product.file_size)}` : ""} · {product.price_paise ? "Download once payment is confirmed" : "Free download"}</span>
            </span>
          </div>
          {children}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-3">
        <div>
          <p className="text-lg font-bold text-slate-950">{free ? "Free" : formatRupees(product.price_paise)}</p>
          <p className="flex items-center gap-1 text-[11px] text-slate-400"><ShieldCheck className="h-3 w-3" />Secure checkout</p>
        </div>
        <button type="button" onClick={preview ? undefined : onBuy} tabIndex={preview ? -1 : 0}
          className={`rounded-full bg-gradient-to-r from-cyan-400 via-brand-600 to-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-glow ${preview ? "pointer-events-none" : "transition hover:brightness-110"}`}>
          {product.button_text?.trim() || (free ? "Get it free" : "Buy now")}
        </button>
      </div>
    </div>
  );
}

export function PhoneFrame({ children, label = "Live preview" }) {
  return (
    <div className="mx-auto w-full max-w-[300px]">
      <p className="mb-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <div className="relative rounded-[2.6rem] border-[10px] border-slate-900 bg-slate-900 shadow-2xl">
        <div className="absolute left-1/2 top-2 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-slate-900" />
        <div className="h-[560px] overflow-hidden rounded-[2rem] bg-white pt-8">{children}</div>
      </div>
    </div>
  );
}
