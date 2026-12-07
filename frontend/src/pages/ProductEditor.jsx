import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, Copy, ExternalLink, Eye, FileText, ImagePlus, IndianRupee,
  LoaderCircle, Lock, Smartphone, Trash2, UploadCloud, X,
} from "lucide-react";
import AppLayout from "../components/layout/AppLayout";
import ProductsProGate from "../components/products/ProductsProGate";
import ProductCheckoutCard, { PhoneFrame } from "../components/products/ProductCheckoutCard";
import { useAuth } from "../hooks/useAuth";
import api from "../api/api";
import {
  MAX_COVER_MB, MAX_PDF_MB, assetUrl, errorMessage, formatFileSize, formatRupees, productLink, uploadProductFile,
} from "../lib/products";

const STEPS = ["Product details", "File & price", "Payment & publish"];
const PRICE_CHIPS = [9900, 19900, 49900, 99900];
const emptyProduct = { title: "", description: "", button_text: "Buy now", price_paise: 19900, status: "draft", file_name: "", file_size: 0, cover_url: null, has_file: false, slug: "" };
const emptySeller = { display_name: "", upi_id: "", upi_name: "" };

function ProductEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth({ redirectOnFail: true });
  const [productId, setProductId] = useState(id || null);
  const [product, setProduct] = useState(emptyProduct);
  const [seller, setSeller] = useState(emptySeller);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [pendingCover, setPendingCover] = useState(null);
  const [coverPreview, setCoverPreview] = useState(null);
  const [pdfProgress, setPdfProgress] = useState(null);
  const [published, setPublished] = useState(false);
  const [mobilePreview, setMobilePreview] = useState(false);
  const free = product.price_paise === 0;

  const apply = useCallback((next) => setProduct((current) => ({ ...current, ...next })), []);

  useEffect(() => {
    if (authLoading || !user) return;
    const request = id ? api.get(`/products/${id}`) : api.get("/products");
    request.then(({ data }) => {
      if (id) setProduct({ ...emptyProduct, ...data.product });
      const saved = data.seller || {};
      setSeller({
        display_name: saved.display_name || user.user_metadata?.full_name || "",
        upi_id: saved.upi_id || "",
        upi_name: saved.upi_name || saved.display_name || user.user_metadata?.full_name || "",
      });
    }).catch((e) => setError(errorMessage(e, "Unable to load this product.")))
      .finally(() => setLoading(false));
  }, [authLoading, user, id]);

  useEffect(() => () => { if (coverPreview) URL.revokeObjectURL(coverPreview); }, [coverPreview]);

  const coverSrc = coverPreview || assetUrl(product.cover_url);
  const previewProduct = useMemo(() => ({ ...product, seller: { display_name: seller.display_name } }), [product, seller.display_name]);

  async function saveDetails() {
    const body = { title: product.title, description: product.description, button_text: product.button_text };
    if (!product.title.trim()) throw new Error("Add a product title.");
    let saved;
    if (productId) ({ data: { product: saved } } = await api.patch(`/products/${productId}`, body));
    else {
      ({ data: { product: saved } } = await api.post("/products", { ...body, price_paise: product.price_paise }));
      setProductId(saved.id);
      window.history.replaceState(null, "", `/products/${saved.id}`);
    }
    if (pendingCover) {
      ({ data: { product: saved } } = await uploadProductFile(saved.id, "cover", pendingCover));
      setPendingCover(null);
    }
    apply(saved);
    return saved;
  }

  async function run(label, action) {
    setError(""); setBusy(label);
    try { await action(); }
    catch (e) { setError(e.response ? errorMessage(e, "Something went wrong.") : e.message); }
    finally { setBusy(""); }
  }

  const next = () => run("next", async () => {
    if (step === 1) { await saveDetails(); setStep(2); }
    else if (step === 2) {
      if (!product.has_file) throw new Error("Upload the PDF buyers will download.");
      const { data } = await api.patch(`/products/${productId}`, { price_paise: product.price_paise });
      apply(data.product); setStep(3);
    }
  });

  const saveSeller = async () => {
    const { data } = await api.put("/products/settings", seller);
    setSeller({ display_name: data.seller.display_name || "", upi_id: data.seller.upi_id || "", upi_name: data.seller.upi_name || "" });
  };

  const finish = (status) => run(status, async () => {
    if (!free && status === "published" && !seller.upi_id.trim()) throw new Error("Add your UPI ID so buyers can pay you.");
    await saveSeller();
    const { data } = await api.patch(`/products/${productId}`, { status });
    apply(data.product);
    if (status === "published") setPublished(true);
    else navigate("/products");
  });

  function chooseCover(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError("Choose a JPG, PNG or WebP image.");
    if (file.size > MAX_COVER_MB * 1024 * 1024) return setError(`Cover images can be up to ${MAX_COVER_MB} MB.`);
    setError("");
    setCoverPreview(URL.createObjectURL(file));
    if (productId) run("cover", async () => { const { data } = await uploadProductFile(productId, "cover", file); apply(data.product); });
    else setPendingCover(file);
  }

  const removeCover = () => run("cover", async () => {
    setCoverPreview(null); setPendingCover(null);
    if (productId && product.cover_url) { const { data } = await api.delete(`/products/${productId}/cover`); apply(data.product); }
  });

  function choosePdf(file) {
    if (!file) return;
    if (file.type && file.type !== "application/pdf") return setError("Upload a PDF file.");
    if (file.size > MAX_PDF_MB * 1024 * 1024) return setError(`PDFs can be up to ${MAX_PDF_MB} MB.`);
    setPdfProgress(0);
    run("pdf", async () => {
      try {
        const { data } = await uploadProductFile(productId, "file", file, setPdfProgress);
        apply(data.product);
      } finally { setPdfProgress(null); }
    });
  }

  if (published) return <AppLayout title="Product published" compactHeader><PublishedPanel product={previewProduct} coverSrc={coverSrc} /></AppLayout>;

  return (
    <AppLayout title={productId ? "Edit product" : "Create product"} subtitle="Sell a PDF guide from a link you can share anywhere." compactHeader
      action={<Link to="/products" className="btn-secondary px-4 py-2 text-sm"><ArrowLeft className="h-4 w-4" />Products</Link>}>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 md:px-8">
        {loading ? <div className="flex justify-center py-24"><LoaderCircle className="h-8 w-8 animate-spin text-brand-600" /></div> : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0">
              <Stepper step={step} onJump={(target) => productId && target < step && setStep(target)} />
              <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
                {error && <div role="alert" className="mb-5 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}<button type="button" onClick={() => setError("")} aria-label="Dismiss"><X className="h-4 w-4" /></button></div>}

                {step === 1 && <div className="space-y-5">
                  <Field label="Product title" hint={`${product.title.length}/120`}>
                    <input className="input" maxLength={120} value={product.title} placeholder="Instagram Growth Playbook" autoFocus onChange={(e) => apply({ title: e.target.value })} />
                  </Field>
                  <Field label="Description" hint={`${product.description.length}/2000`}>
                    <textarea className="input min-h-32 resize-y leading-6" maxLength={2000} value={product.description} placeholder={"What the buyer gets, in a few lines.\n• 30 hook templates\n• Posting calendar"} onChange={(e) => apply({ description: e.target.value })} />
                  </Field>
                  <Field label="Buy button text">
                    <input className="input" maxLength={30} value={product.button_text} onChange={(e) => apply({ button_text: e.target.value })} />
                    <div className="mt-2 flex flex-wrap gap-2">{["Buy now", "Get the guide", "Download now", "Get instant access"].map((text) => <Chip key={text} active={product.button_text === text} onClick={() => apply({ button_text: text })}>{text}</Chip>)}</div>
                  </Field>
                  <Field label="Cover image (optional)" hint={`Up to ${MAX_COVER_MB} MB`}>
                    {coverSrc ? (
                      <div className="flex items-center gap-4 rounded-xl border border-slate-200 p-3">
                        <img src={coverSrc} alt="" className="h-16 w-20 rounded-lg object-cover" />
                        <div className="min-w-0 flex-1 text-sm"><p className="font-semibold text-slate-900">Cover added</p><p className="text-slate-500">Shown on your checkout page.</p></div>
                        <label className="btn-secondary cursor-pointer px-3 py-2 text-sm">Change<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => chooseCover(e.target.files?.[0])} /></label>
                        <button type="button" className="icon-button" aria-label="Remove cover" onClick={removeCover}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ) : <DropZone accept="image/png,image/jpeg,image/webp" icon={ImagePlus} title="Upload a cover image" subtitle="JPG, PNG or WebP · 4:3 works best" onFile={chooseCover} />}
                  </Field>
                </div>}

                {step === 2 && <div className="space-y-7">
                  <Field label="Your PDF" hint={`Up to ${MAX_PDF_MB} MB`}>
                    {pdfProgress !== null ? (
                      <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4">
                        <div className="flex items-center justify-between text-sm font-semibold text-brand-700"><span>Uploading…</span><span>{pdfProgress}%</span></div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-brand-100"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pdfProgress}%` }} /></div>
                      </div>
                    ) : product.has_file ? (
                      <div className="flex items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                        <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white text-rose-500 shadow-sm"><FileText className="h-5 w-5" /></span>
                        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{product.file_name}</p><p className="text-xs text-emerald-700"><Check className="mr-1 inline h-3 w-3" />Uploaded · {formatFileSize(product.file_size)}</p></div>
                        <label className="btn-secondary cursor-pointer px-3 py-2 text-sm">Replace<input type="file" accept="application/pdf" className="sr-only" onChange={(e) => choosePdf(e.target.files?.[0])} /></label>
                      </div>
                    ) : <DropZone accept="application/pdf" icon={UploadCloud} title="Drop your PDF here or browse" subtitle="Buyers download it after paying. It's never public." onFile={choosePdf} />}
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Lock className="h-3.5 w-3.5" />Stored privately. Each buyer gets a personal download link.</p>
                  </Field>

                  <Field label="Price">
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                      {[["paid", "Paid"], ["free", "Free (collect emails)"]].map(([value, label]) => (
                        <button key={value} type="button" onClick={() => apply({ price_paise: value === "free" ? 0 : (product.price_paise || 19900) })}
                          className={`rounded-md px-4 py-2 text-sm font-semibold transition ${(value === "free") === free ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{label}</button>
                      ))}
                    </div>
                    {!free && <>
                      <div className="relative mt-3 max-w-xs">
                        <IndianRupee className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input className="input pl-10 text-lg font-semibold" inputMode="decimal" value={product.price_paise ? String(product.price_paise / 100) : ""} placeholder="199"
                          onChange={(e) => { const rupees = e.target.value.replace(/[^\d.]/g, ""); apply({ price_paise: Math.round(Number(rupees || 0) * 100) }); }} />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">{PRICE_CHIPS.map((price) => <Chip key={price} active={product.price_paise === price} onClick={() => apply({ price_paise: price })}>{formatRupees(price)}</Chip>)}</div>
                      {product.price_paise > 0 && product.price_paise < 1000 && <p className="mt-2 text-xs font-medium text-amber-700">Paid products start at ₹10.</p>}
                    </>}
                    {free && <p className="mt-3 text-sm text-slate-500">Buyers enter their name and email, then download straight away. A simple way to grow your email list.</p>}
                  </Field>
                </div>}

                {step === 3 && <div className="space-y-5">
                  <Field label="Seller name" hint="Shown on your checkout page">
                    <input className="input" maxLength={80} value={seller.display_name} placeholder="Your name or brand" onChange={(e) => setSeller({ ...seller, display_name: e.target.value })} />
                  </Field>
                  {!free && <>
                    <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-4 text-sm leading-6 text-slate-700">
                      <p className="font-semibold text-slate-900">How you get paid</p>
                      <ol className="mt-1 list-decimal space-y-0.5 pl-5">
                        <li>Buyers pay you directly on UPI. JustDMs never holds your money.</li>
                        <li>They send their UPI reference, and you get an email.</li>
                        <li>You tap <b>Mark paid</b>, and JustDMs emails them the PDF.</li>
                      </ol>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="UPI ID"><input className="input" value={seller.upi_id} placeholder="yourname@okhdfcbank" autoCapitalize="none" spellCheck={false} onChange={(e) => setSeller({ ...seller, upi_id: e.target.value.trim() })} /></Field>
                      <Field label="Name on UPI"><input className="input" maxLength={80} value={seller.upi_name} placeholder="As shown in UPI apps" onChange={(e) => setSeller({ ...seller, upi_name: e.target.value })} /></Field>
                    </div>
                  </>}
                  <div className="rounded-xl border border-slate-200 p-4">
                    <p className="text-sm font-semibold text-slate-900">Ready to go</p>
                    <ul className="mt-2 space-y-1.5 text-sm">
                      <Ready ok={Boolean(product.title.trim())}>Title: {product.title || "missing"}</Ready>
                      <Ready ok={product.has_file}>PDF: {product.file_name || "not uploaded"}</Ready>
                      <Ready ok>{free ? "Free download" : `Price: ${formatRupees(product.price_paise)}`}</Ready>
                      {!free && <Ready ok={Boolean(seller.upi_id.trim())}>UPI: {seller.upi_id || "add your UPI ID"}</Ready>}
                    </ul>
                  </div>
                </div>}

                <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                  {step === 1
                    ? <Link to="/products" className="inline-flex items-center gap-2 px-2 py-2 text-sm font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />Cancel</Link>
                    : <button type="button" onClick={() => setStep(step - 1)} className="inline-flex items-center gap-2 px-2 py-2 text-sm font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />Back</button>}
                  <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={() => setMobilePreview(true)} className="btn-secondary px-4 py-2.5 text-sm lg:hidden"><Eye className="h-4 w-4" />Preview</button>
                    {step < 3 ? (
                      <button type="button" disabled={Boolean(busy) || pdfProgress !== null} onClick={next} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-60">
                        {busy === "next" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}Continue<ArrowRight className="h-4 w-4" />
                      </button>
                    ) : <>
                      <button type="button" disabled={Boolean(busy)} onClick={() => finish("draft")} className="btn-secondary px-5 py-2.5 text-sm">{busy === "draft" && <LoaderCircle className="h-4 w-4 animate-spin" />}{product.status === "published" ? "Unpublish" : "Save as draft"}</button>
                      <button type="button" disabled={Boolean(busy)} onClick={() => finish("published")} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-60">{busy === "published" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{product.status === "published" ? "Save changes" : "Publish"}</button>
                    </>}
                  </div>
                </div>
              </section>
            </div>

            <aside className="hidden lg:block"><div className="sticky top-28"><PhoneFrame><ProductCheckoutCard product={previewProduct} coverSrc={coverSrc} preview /></PhoneFrame></div></aside>
          </div>
        )}
      </div>

      {mobilePreview && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm lg:hidden" onClick={() => setMobilePreview(false)}>
          <div onClick={(e) => e.stopPropagation()} className="relative">
            <button type="button" onClick={() => setMobilePreview(false)} className="absolute -right-2 -top-2 z-20 flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-700 shadow-lg" aria-label="Close preview"><X className="h-4 w-4" /></button>
            <PhoneFrame label=""><ProductCheckoutCard product={previewProduct} coverSrc={coverSrc} preview /></PhoneFrame>
          </div>
        </div>
      )}
    </AppLayout>
  );
}

function Stepper({ step, onJump }) {
  return (
    <div>
      <p className="text-sm font-semibold text-slate-500">Step {step} of {STEPS.length} · <span className="text-slate-900">{STEPS[step - 1]}</span></p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {STEPS.map((label, index) => (
          <button key={label} type="button" onClick={() => onJump(index + 1)} aria-label={`Step ${index + 1}: ${label}`} className="group text-left">
            <span className={`block h-1.5 rounded-full transition-colors ${index + 1 <= step ? "bg-gradient-to-r from-cyan-400 via-brand-600 to-violet-600" : "bg-slate-200"}`} />
            <span className={`mt-2 hidden text-xs font-semibold sm:block ${index + 1 === step ? "text-brand-700" : "text-slate-400"}`}>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3"><span className="text-sm font-semibold text-slate-800">{label}</span>{hint && <span className="text-xs text-slate-400">{hint}</span>}</div>
      {children}
    </div>
  );
}

function Chip({ active, onClick, children }) {
  return <button type="button" onClick={onClick} className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>{children}</button>;
}

function Ready({ ok, children }) {
  return <li className={`flex items-center gap-2 ${ok ? "text-slate-700" : "text-amber-700"}`}><span className={`flex h-5 w-5 items-center justify-center rounded-full ${ok ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600"}`}>{ok ? <Check className="h-3 w-3" /> : "!"}</span><span className="truncate">{children}</span></li>;
}

function DropZone({ accept, icon: Icon, title, subtitle, onFile }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  return (
    <div role="button" tabIndex={0} onClick={() => input.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files?.[0]); }}
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${over ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-slate-50/60 hover:border-brand-300 hover:bg-brand-50/40"}`}>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-brand-600 shadow-sm"><Icon className="h-5 w-5" /></span>
      <span className="mt-3 text-sm font-semibold text-slate-900">{title}</span>
      <span className="mt-1 text-xs text-slate-500">{subtitle}</span>
      <input ref={input} type="file" accept={accept} className="sr-only" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

function PublishedPanel({ product, coverSrc }) {
  const [copied, setCopied] = useState(false);
  const link = productLink(product.slug);
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };
  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <CheckCircle2 className="h-12 w-12 text-emerald-500" />
        <h2 className="mt-4 text-2xl font-bold text-slate-950">Your product is live 🎉</h2>
        <p className="mt-2 text-slate-600">Share this link in your bio, stories or DMs. Buyers can check out right away.</p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <input readOnly value={link} className="input flex-1 bg-slate-50 font-medium" onFocus={(e) => e.target.select()} />
          <button type="button" onClick={copy} className="btn-primary px-5">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy link"}</button>
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <a href={link} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-brand-300"><ExternalLink className="h-5 w-5 text-brand-600" /><span><span className="block text-sm font-semibold">Open checkout page</span><span className="block text-xs text-slate-500">See what buyers see</span></span></a>
          <Link to="/automation" className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 transition hover:border-brand-300"><Smartphone className="h-5 w-5 text-brand-600" /><span><span className="block text-sm font-semibold">Send it by DM</span><span className="block text-xs text-slate-500">Add the link as a button in an automation</span></span></Link>
        </div>
        <Link to="/products" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" />Back to products</Link>
      </section>
      <aside className="hidden lg:block"><PhoneFrame label="Your checkout page"><ProductCheckoutCard product={product} coverSrc={coverSrc} preview /></PhoneFrame></aside>
    </div>
  );
}

export default function ProductEditor() {
  const { user } = useAuth({ redirectOnFail: true });
  return (
    <ProductsProGate user={user}>
      <ProductEditorPage />
    </ProductsProGate>
  );
}
