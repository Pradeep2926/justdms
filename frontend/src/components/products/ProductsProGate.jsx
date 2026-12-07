import { FileText } from "lucide-react";
import ProFeatureGate from "../subscription/ProFeatureGate";

export default function ProductsProGate({ user, children }) {
  return (
    <ProFeatureGate
      user={user}
      title="Digital Products"
      subtitle="Sell PDF guides with a checkout link. Buyers pay you on UPI."
      icon={FileText}
      heading="Sell your PDF guides on Instagram"
      description="Upload a PDF, set a price and share one checkout link. Buyers pay you directly on UPI and get their download once you confirm."
      benefits={["Unlimited products and orders", "Money goes straight to your UPI", "Buyers get the PDF by email automatically"]}
    >
      {children}
    </ProFeatureGate>
  );
}
