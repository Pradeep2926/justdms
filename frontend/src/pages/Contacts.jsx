import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft, ChevronRight, ContactRound, Download, ExternalLink, Flame, Instagram, LoaderCircle,
  Mail, MousePointerClick, Phone, Search, UserCheck, UserPlus, Users,
} from "lucide-react";
import AppLayout from "../components/layout/AppLayout";
import ProFeatureGate from "../components/subscription/ProFeatureGate";
import { useAuth } from "../hooks/useAuth";
import api from "../api/api";

const SEGMENTS = [
  { id: "all", label: "All contacts" },
  { id: "leads", label: "Leads" },
  { id: "new_followers", label: "New followers" },
  { id: "followers", label: "Followers" },
  { id: "hot", label: "Hot leads" },
  { id: "clicked_not_following", label: "Clicked, not following" },
];

const PAGE_SIZE = 25;

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function SummaryCard({ icon: Icon, label, value, tone }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
          <p className="text-2xl font-bold text-slate-950">{value ?? "—"}</p>
        </div>
      </div>
    </div>
  );
}

function ContactsPage() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [segment, setSegment] = useState("all");
  const [source, setSource] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => { setPage(1); }, [query, segment, source]);

  const params = useCallback(() => {
    const p = new URLSearchParams({ segment, page: String(page), pageSize: String(PAGE_SIZE) });
    if (query.trim()) p.set("search", query.trim());
    if (source) p.set("source", source);
    return p;
  }, [segment, page, query, source]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api.get(`/contacts?${params().toString()}`)
      .then(({ data: next }) => { if (!cancelled) setData(next); })
      .catch((e) => { if (!cancelled) setError(e.response?.data?.error || "Unable to load contacts."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [params]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const p = params();
      p.delete("page");
      p.delete("pageSize");
      const { data: blob } = await api.get(`/contacts/export.csv?${p.toString()}`, { responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "justdms-contacts.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Unable to export contacts.");
    } finally {
      setExporting(false);
    }
  };

  const total = data?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const summary = data?.summary;

  return (
    <AppLayout
      title="Contacts"
      subtitle="Everyone who engaged with your automations"
      action={(
        <button type="button" onClick={exportCsv} disabled={exporting || !total} className="btn-secondary px-4 py-2.5 text-sm disabled:opacity-50">
          {exporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          Export CSV
        </button>
      )}
    >
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 md:px-8">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <SummaryCard icon={Users} label="Total contacts" value={summary?.total} tone="bg-blue-50 text-blue-600" />
          <SummaryCard icon={UserCheck} label="Following you" value={summary?.followers} tone="bg-emerald-50 text-emerald-600" />
          <SummaryCard icon={UserPlus} label="New followers (30d)" value={summary?.new_followers} tone="bg-violet-50 text-violet-600" />
          <SummaryCard icon={Flame} label="Hot leads" value={summary?.hot_leads} tone="bg-orange-50 text-orange-600" />
          <SummaryCard icon={ContactRound} label="Leads captured" value={summary?.leads} tone="bg-pink-50 text-pink-600" />
        </div>

        <div className="flex flex-wrap gap-2">
          {SEGMENTS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSegment(s.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${segment === s.id ? "bg-brand-600 text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:border-brand-200 hover:text-brand-700"}`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input className="input h-12 pl-12" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search username, name, email or phone" />
          </label>
          <select className="input h-12" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All automations</option>
            {(data?.sources || []).map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>

        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(180px,1.4fr)_minmax(140px,1fr)_110px_90px_120px_110px_60px] items-center gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-3 text-xs font-bold uppercase tracking-wide text-slate-500 lg:grid">
            <span>Contact</span>
            <span>Source</span>
            <span>Follows you</span>
            <span>Engaged</span>
            <span>Got resource</span>
            <span>Last active</span>
            <span />
          </div>

          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin" /> Loading contacts…</div>
          ) : total === 0 ? (
            <div className="py-16 text-center">
              <Users className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 font-semibold text-slate-700">No contacts here yet</p>
              <p className="mt-1 text-sm text-slate-500">People appear when they comment or reply to one of your automations.</p>
            </div>
          ) : (
            <div className={loading ? "opacity-60 transition" : ""}>
              {data.contacts.map((c) => (
                <div key={c.id} className="grid gap-2 border-b border-slate-100 px-5 py-4 last:border-b-0 lg:grid-cols-[minmax(180px,1.4fr)_minmax(140px,1fr)_110px_90px_120px_110px_60px] lg:items-center lg:gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400 text-sm font-bold uppercase text-white">
                      {(c.username || "?").slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {c.username ? `@${c.username}` : "Instagram user"}
                        {c.name && <span className="ml-1.5 font-normal text-slate-500">· {c.name}</span>}
                      </p>
                      {(c.email || c.phone) && (
                        <p className="flex flex-wrap gap-x-3 text-xs text-slate-600">
                          {c.email && <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 hover:text-brand-700"><Mail className="h-3 w-3" />{c.email}</a>}
                          {c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 hover:text-brand-700"><Phone className="h-3 w-3" />{c.phone}</a>}
                        </p>
                      )}
                      <p className="text-xs text-slate-500">
                        First seen {formatDate(c.first_seen)}
                        {c.hot_lead && <span className="ml-2 inline-flex items-center gap-0.5 font-semibold text-orange-600"><Flame className="h-3 w-3" />Hot</span>}
                        {c.clicks > 0 && <span className="ml-2 inline-flex items-center gap-0.5 font-semibold text-blue-600"><MousePointerClick className="h-3 w-3" />{c.clicks}</span>}
                      </p>
                    </div>
                  </div>
                  <p className="truncate text-sm text-slate-600" title={c.sources.join(", ")}>
                    {c.first_source}{c.sources.length > 1 && <span className="text-slate-400"> +{c.sources.length - 1}</span>}
                  </p>
                  <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${c.following ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                    {c.following ? "Following" : "Not yet"}
                  </span>
                  <span className="text-sm font-semibold text-slate-700">{c.engagements}×</span>
                  <span className={`text-sm ${c.received_resource ? "font-semibold text-emerald-700" : "text-slate-400"}`}>{c.received_resource ? "Delivered" : "—"}</span>
                  <span className="text-sm text-slate-500">{formatDate(c.last_active)}</span>
                  {c.username ? (
                    <a href={`https://instagram.com/${c.username}`} target="_blank" rel="noreferrer" title="Open Instagram profile" className="icon-button justify-self-start lg:justify-self-end">
                      <Instagram className="h-4 w-4" /><ExternalLink className="h-3 w-3" />
                    </a>
                  ) : <span />}
                </div>
              ))}
            </div>
          )}
        </div>

        {total > PAGE_SIZE && (
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <p className="text-sm text-slate-500">
              Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}
            </p>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-secondary disabled:opacity-50" disabled={page === 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="h-4 w-4" /> Previous
              </button>
              <span className="px-2 text-sm font-semibold text-slate-700">Page {page} of {pageCount}</span>
              <button type="button" className="btn-secondary disabled:opacity-50" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
                Next <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}

export default function Contacts() {
  const { user } = useAuth({ redirectOnFail: true });
  return (
    <ProFeatureGate
      user={user}
      title="Contacts"
      subtitle="Everyone who engaged with your automations"
      icon={Users}
      heading="See everyone who engaged with you"
      description="Every person who commented, replied or clicked your automations, in one list: who follows you, who got your link, and your hottest leads."
      benefits={["Filter followers, hot leads and link clickers", "See which automation brought each person", "Export your contacts to CSV"]}
    >
      <ContactsPage />
    </ProFeatureGate>
  );
}
