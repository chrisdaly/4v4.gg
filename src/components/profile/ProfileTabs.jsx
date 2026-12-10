import React from "react";

/**
 * The profile's section tabs. They sit between the summary strip and the
 * content they switch, rather than in the page nav's top corner where they
 * read as site chrome and got missed.
 */
export default function ProfileTabs({ tabs, activeTab, onTab }) {
  return (
    <div className="pt reveal" role="tablist" aria-label="Profile sections" style={{ "--delay": "0.09s" }}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          className="pt-tab"
          aria-selected={t.key === activeTab}
          onClick={() => onTab(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
