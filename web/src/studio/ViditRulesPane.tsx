"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { loadCompliancePacks } from "@/compliance/load";
import { activatePacks, publishedPacks } from "@/compliance/resolve";
import {
  RULE_STATE_EVENT,
  disabledRuleCount,
  readRuleState,
  resetRuleState,
  ruleOn,
  setPackRules,
  setRuleOn,
  type RuleState,
} from "@/compliance/ruleState";
import type { RulePack } from "@/compliance/types";

const PACK_ORDER = ["in", "in-ka", "in-ka-bengaluru"];
const PACK_LABEL: Record<string, string> = {
  in: "NBC 2016",
  "in-ka": "Karnataka",
  "in-ka-bengaluru": "Bengaluru",
};

function subscribe(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(RULE_STATE_EVENT, onStoreChange);
  window.addEventListener("focus", onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(RULE_STATE_EVENT, onStoreChange);
    window.removeEventListener("focus", onStoreChange);
  };
}

function useRuleState() {
  return useSyncExternalStore(subscribe, readRuleState, () => ({}) as RuleState);
}

function packList() {
  const packs = [...publishedPacks().values()];
  return packs.sort((a, b) => {
    const ai = PACK_ORDER.indexOf(a.id);
    const bi = PACK_ORDER.indexOf(b.id);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a.name.localeCompare(b.name);
  });
}

function liveCount(pack: RulePack, state: RuleState) {
  return pack.rules.filter((rule) => ruleOn(pack.id, rule.topic, state)).length;
}

export function ViditRulesPane() {
  const flags = useRuleState();
  const [packs, setPacks] = useState<RulePack[]>(packList);
  const [packId, setPackId] = useState(PACK_ORDER[0]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    void loadCompliancePacks().then((remote) => {
      if (!alive) return;
      if (remote) activatePacks(remote);
      setPacks(packList());
    });
    return () => {
      alive = false;
    };
  }, []);

  const pack = packs.find((item) => item.id === packId) ?? packs[0];
  const rules = useMemo(() => {
    if (!pack) return [];
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return pack.rules;
    return pack.rules.filter((rule) => {
      const text = `${rule.title} ${rule.summary} ${rule.topic} ${rule.source.code} ${rule.source.clause} ${rule.category}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [pack, query]);

  const total = packs.reduce((sum, item) => sum + item.rules.length, 0);
  const off = disabledRuleCount(flags);

  if (!pack) return <p className="fine">The rule packs could not be loaded.</p>;

  return (
    <section className="vidit-settings-rules" aria-label="Building rules">
      <h3>Building rules</h3>
      <p>Turn NBC 2016, Karnataka, and Bengaluru guidelines on or off. A city rule that is off falls back to the parent pack. Saved in this browser.</p>

      <div className="vidit-settings-stats" aria-label="Rule totals">
        <div>
          <strong>{total}</strong>
          <span>Rules</span>
        </div>
        <div>
          <strong>{total - off}</strong>
          <span>On</span>
        </div>
        <div>
          <strong>{off}</strong>
          <span>Off</span>
        </div>
        <div>
          <strong>{packs.length}</strong>
          <span>Packs</span>
        </div>
      </div>

      <div className="vidit-settings-nav" role="tablist" aria-label="Rule packs">
        {packs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === pack.id} onClick={() => setPackId(item.id)}>
            {PACK_LABEL[item.id] ?? item.name}
            <small>
              {liveCount(item, flags)}/{item.rules.length}
            </small>
          </button>
        ))}
      </div>

      <div className="vidit-settings-tools">
        <label>
          Search
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a guideline, clause, or topic" />
        </label>
        <div className="vidit-settings-group-actions">
          <button type="button" onClick={() => setPackRules(pack.id, pack.rules.map((rule) => rule.topic), true)}>
            Turn pack on
          </button>
          <button type="button" onClick={() => setPackRules(pack.id, pack.rules.map((rule) => rule.topic), false)}>
            Turn pack off
          </button>
          <button type="button" onClick={() => resetRuleState()}>
            Restore every rule
          </button>
        </div>
      </div>

      <p className="fine">
        {pack.name} · version {pack.version}
        {pack.extends ? ` · extends ${PACK_LABEL[pack.extends] ?? pack.extends}` : ""}
      </p>

      <div className="vidit-settings-grid">
        {rules.map((rule) => {
          const on = ruleOn(pack.id, rule.topic, flags);
          return (
            <article key={`${pack.id}-${rule.topic}`} className={`vidit-settings-card${on ? "" : " is-hidden"}`}>
              <header>
                <div>
                  <h4>{rule.title}</h4>
                  <p>{rule.summary}</p>
                </div>
                <span>{on ? "On" : "Off"}</span>
              </header>
              <p className="fine">
                {rule.source.code} · {rule.source.clause} · {rule.severity}
              </p>
              <div className="vidit-settings-toggles">
                <label>
                  <input type="checkbox" checked={on} onChange={(event) => setRuleOn(pack.id, rule.topic, event.target.checked)} />
                  Enable
                </label>
              </div>
            </article>
          );
        })}
      </div>
      {!rules.length ? <p className="fine">No guideline matches that search.</p> : null}
    </section>
  );
}
