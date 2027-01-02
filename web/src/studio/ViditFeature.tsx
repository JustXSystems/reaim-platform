"use client";

import { useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  FEATURE_EVENT,
  featureOn,
  featureShown,
  readViditFeatures,
  serverViditFeatures,
  type FeatureId,
} from "./viditFeatures";

function subscribeFeatures(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(FEATURE_EVENT, onStoreChange);
  window.addEventListener("focus", onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(FEATURE_EVENT, onStoreChange);
    window.removeEventListener("focus", onStoreChange);
  };
}

export function useViditFeatures() {
  return useSyncExternalStore(subscribeFeatures, readViditFeatures, serverViditFeatures);
}

export function useViditFeature(id: FeatureId) {
  const features = useViditFeatures();
  return { shown: featureShown(features, id), on: featureOn(features, id), features };
}

export function ViditGate({ id, children }: { id: FeatureId; children: ReactNode }) {
  const { shown } = useViditFeature(id);
  if (!shown) return null;
  return children;
}

export function ViditButton({
  feature,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { feature: FeatureId }) {
  const { shown, on } = useViditFeature(feature);
  if (!shown) return null;
  return <button {...props} disabled={disabled || !on} />;
}
