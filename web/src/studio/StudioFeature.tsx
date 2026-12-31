"use client";

import { useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  FEATURE_EVENT,
  serverStudioFeatures,
  featureOn,
  featureShown,
  readStudioFeatures,
  type FeatureId,
} from "./studioFeatures";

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

export function useStudioFeatures() {
  return useSyncExternalStore(subscribeFeatures, readStudioFeatures, serverStudioFeatures);
}

export function useFeature(id: FeatureId) {
  const features = useStudioFeatures();
  return { shown: featureShown(features, id), on: featureOn(features, id), features };
}

export function Feature({ id, children }: { id: FeatureId; children: ReactNode }) {
  const { shown } = useFeature(id);
  if (!shown) return null;
  return children;
}

export function FeatureButton({
  feature,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { feature: FeatureId }) {
  const { shown, on } = useFeature(feature);
  if (!shown) return null;
  return <button {...props} disabled={disabled || !on} />;
}
