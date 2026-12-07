import { CheckCircle2, Crown } from "lucide-react";
import AppLayout from "../layout/AppLayout";
import { AutomationLoader } from "../common/PageLoader";
import { useUpgrade } from "./UpgradeContext";
import { useSubscription } from "../../hooks/useSubscription";

// Shows children to Pro users; free users see what the feature does and an upgrade button.
export default function ProFeatureGate({ user, title, subtitle, icon: Icon, heading, description, benefits = [], children }) {
  const { isPro, loading } = useSubscription(user);
  const { openUpgrade } = useUpgrade();

  if (loading) {
    return (
      <AppLayout title={title} subtitle="Checking your plan">
        <AutomationLoader />
      </AppLayout>
    );
  }
  if (isPro) return children;

  return (
    <AppLayout title={title} subtitle={subtitle}>
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow">
            <Icon className="h-7 w-7" />
          </span>
          <p className="mt-5 inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-700">
            <Crown className="h-3.5 w-3.5" /> Pro feature
          </p>
          <h2 className="mt-3 text-2xl font-bold text-slate-950">{heading}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
          <div className="mx-auto mt-6 max-w-sm space-y-2 text-left text-sm font-medium text-slate-700">
            {benefits.map((item) => (
              <div key={item} className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" /> {item}
              </div>
            ))}
          </div>
          <button type="button" onClick={() => openUpgrade("manual")} className="btn-primary mx-auto mt-7">
            <Crown className="h-4 w-4" /> Upgrade to Pro
          </button>
        </div>
      </div>
    </AppLayout>
  );
}
