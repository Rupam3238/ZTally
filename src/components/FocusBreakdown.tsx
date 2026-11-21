import type { FocusSessionBreakdown } from "../lib/ipc";
import { useT } from "../lib/i18n";
import { catColor, useCatName, useStore } from "../lib/store";
import { fmtDur, pct } from "../lib/time";

export function FocusBreakdown({ breakdown }: { breakdown: FocusSessionBreakdown }) {
  const { catById } = useStore();
  const catName = useCatName();
  const t = useT();
  const total = breakdown.categorizedMs;
  const parts = [
    { key: "productive", ms: breakdown.focusMs, color: "var(--good)" },
    { key: "neutral", ms: breakdown.neutralMs, color: "var(--faint)" },
    { key: "distracting", ms: breakdown.driftMs, color: "var(--serious)" },
  ];

  return (
    <div className="focus-breakdown">
      <div className="focus-breakdown-caption">{t("focusReport.categoryTime", { time: fmtDur(total) })}</div>
      {total > 0 ? (
        <>
          <div className="focus-breakdown-bar" role="img" aria-label={t("focusReport.quality")}>
            {parts.filter((part) => part.ms > 0).map((part) => (
              <span key={part.key} style={{ flex: part.ms, background: part.color }} />
            ))}
          </div>
          <div className="focus-breakdown-stats">
            {parts.map((part) => (
              <div className="focus-breakdown-stat" key={part.key}>
                <span><i style={{ background: part.color }} />{t(`kinds.${part.key}`)}</span>
                <strong>{fmtDur(part.ms)} <small>{pct(part.ms, total)}%</small></strong>
              </div>
            ))}
          </div>
          <div className="focus-breakdown-categories">
            <h4>{t("week.categories")}</h4>
            {breakdown.categories.map((category, index) => {
              const cat = category.id == null ? null : catById.get(category.id);
              return (
                <div className="focus-breakdown-category" key={category.id ?? `uncategorized-${index}`}>
                  <div className="focus-breakdown-category-name">
                    <i style={{ background: catColor(cat) }} />
                    <span>{catName(cat)}</span>
                    <small>{t(`kinds.${category.kind}`)}</small>
                  </div>
                  <div className="focus-breakdown-category-time">
                    <strong>{fmtDur(category.ms)}</strong>
                    <span>{pct(category.ms, total)}%</span>
                  </div>
                  <div className="focus-breakdown-category-bar">
                    <span style={{ width: `${Math.min(100, (category.ms / total) * 100)}%`, background: catColor(cat) }} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <p className="focus-breakdown-empty">{t("focusReport.noTrackedActivity")}</p>
      )}
    </div>
  );
}
