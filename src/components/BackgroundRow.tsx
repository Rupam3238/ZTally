

import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { useT } from "../lib/i18n";
import type { BackgroundItem, Category } from "../lib/ipc";
import { catColor, useCatName, useStore } from "../lib/store";
import { fmtDur, pct } from "../lib/time";
import { Glyph } from "./bits";
import { Icon } from "./Icon";
import { PageCategorySelect } from "./PageCategorySelect";
import type { Target } from "../lib/actions";

export function DuringBar({ item }: { item: BackgroundItem }) {
  const { catById } = useStore();
  const catName = useCatName();
  const t = useT();
  return (
    <div className="during-bar" role="img" aria-label={t("bg.duringAria")}>
      {item.during.map(([id, ms]) => {
        const cat = id != null ? catById.get(id) : null;
        return <span key={id ?? "uncategorized"} style={{ flex: ms, background: catColor(cat) }} title={`${catName(cat)} · ${fmtDur(ms, { seconds: true })}`} />;
      })}
      {item.awayMs > 0 && <span className="away" style={{ flex: item.awayMs }} title={`${t("bg.away")} · ${fmtDur(item.awayMs, { seconds: true })}`} />}
      {item.untrackedMs > 0 && <span className="untracked" style={{ flex: item.untrackedMs }} title={`${t("bg.untracked")} · ${fmtDur(item.untrackedMs, { seconds: true })}`} />}
    </div>
  );
}

export function duringSummary(item: BackgroundItem, catById: Map<number, Category>, catName: (c: Category | null | undefined) => string, t: ReturnType<typeof useT>) {
  const [top] = item.during;
  const candidates = [
    { kind: "during" as const, id: top?.[0] ?? null, ms: top?.[1] ?? 0 },
    { kind: "away" as const, ms: item.awayMs },
    { kind: "untracked" as const, ms: item.untrackedMs },
  ];
  const dominant = candidates.reduce((a, b) => b.ms > a.ms ? b : a);
  if (dominant.kind === "away") return t("bg.mostlyAway", { time: fmtDur(dominant.ms, { seconds: true }) });
  if (dominant.kind === "untracked") return t("bg.mostlyUntracked", { time: fmtDur(dominant.ms, { seconds: true }) });
  const cat = dominant.id != null ? catById.get(dominant.id) : null;
  return t("bg.mostlyDuring", { category: catName(cat), time: fmtDur(dominant.ms, { seconds: true }) });
}

type BackgroundRowProps = {
  item: BackgroundItem;
  total: number;
  kind: Target["kind"];
  onMenu: (target: Target, x: number, y: number) => void;
  onDragStart?: (target: Target) => (e: ReactPointerEvent) => void;
};

export function BackgroundRow({ item, total, kind, onMenu, onDragStart }: BackgroundRowProps) {
  const { catById } = useStore();
  const catName = useCatName();
  const t = useT();
  const [open, setOpen] = useState(false);
  const cat = item.cat != null ? catById.get(item.cat) : null;
  const target: Target = { kind, key: item.key, label: item.label, cat: item.cat, mixed: false };
  return (
    <li
      className={`lrow bgrow ${open ? "open" : ""}`}
      onPointerDown={onDragStart?.(target)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(target, e.clientX, e.clientY);
      }}
    >
      <div
        className="lrow-main"
        onClick={() => item.titles.length > 0 && setOpen(!open)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && item.titles.length > 0 && (e.preventDefault(), setOpen(!open))}
        role={item.titles.length > 0 ? "button" : undefined}
        tabIndex={item.titles.length > 0 ? 0 : undefined}
        aria-expanded={item.titles.length > 0 ? open : undefined}
      >
        <Glyph label={item.label} cat={cat} site={!!item.via} />
        <div className="lrow-text">
          <div className="lrow-name">
            {item.label}
            {item.via && <span className="bg-via">{t("bg.in", { browser: item.via })}</span>}
          </div>
          <DuringBar item={item} />
          <div className="bg-sub">{duringSummary(item, catById, catName, t)}</div>
        </div>
        <div className="lrow-nums">
          <div className="lrow-dur">{fmtDur(item.ms)}</div>
          <div className="lrow-pct">{pct(item.ms, total)}%</div>
        </div>
      </div>
      <div className="lrow-actions bgrow-actions">
        <button
          className={`cat-chip ${cat ? "" : "unsorted"}`}
          style={{ ["--g" as string]: catColor(cat) }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(target, r.left, r.bottom + 4);
          }}
          title={t(cat ? "ledger.changeCategory" : "ledger.sortMe")}
        >
          {cat ? catName(cat) : t("ledger.sortMe")}
        </button>
        {item.titles.length > 0 && (
          <button
            className="icon-btn"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label={t("ledger.showTitles")}
          >
            <Icon name={open ? "x" : "week"} size={14} />
          </button>
        )}
      </div>
      {open && (
        <ul className="titles">
          {item.titles.map((page) => (
            <li key={page.title}>
              <span className="t">♪ {page.title}</span>
              <span className="mono dim">{fmtDur(page.ms)}</span>
              <PageCategorySelect scope={{ kind, key: item.key }} title={page.title} categoryId={page.cat} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
