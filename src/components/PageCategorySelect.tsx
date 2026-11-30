import { api } from "../lib/ipc";
import { useT } from "../lib/i18n";
import { useCatName, useStore } from "../lib/store";
import { CatDot } from "./bits";
import { Select } from "./Select";

type Scope = { kind: "domain" | "app"; key: string };

export function PageCategorySelect({ scope, title, categoryId }: { scope: Scope; title: string; categoryId: number | null }) {
  const { categories, catById, bump, toast } = useStore();
  const t = useT();
  const catName = useCatName();
  const value = categoryId ?? 0;
  const options = [
    { value: 0, label: t(scope.kind === "domain" ? "ledger.siteDefault" : "ledger.appDefault") },
    ...categories.map((category) => ({
      value: category.id,
      label: catName(category),
      lead: <CatDot cat={category} />,
    })),
  ];

  const change = async (next: number) => {
    try {
      if (next === 0) {
        if (scope.kind === "domain") {
          await api.deletePageRule(scope.key, title);
          toast(t("ledger.pageDefault"));
        } else {
          await api.deleteAppPageRule(scope.key, title);
          toast(t("ledger.appPageDefault"));
        }
      } else {
        if (scope.kind === "domain") {
          await api.addPageRule(scope.key, title, next);
        } else {
          await api.addAppPageRule(scope.key, title, next);
        }
        toast(t("actions.assigned", { item: title, category: catName(catById.get(next)) }));
      }
      bump();
    } catch (e) {
      toast(String(e));
    }
  };

  return (
    <Select
      size="sm"
      className="page-category"
      value={value}
      options={options}
      onChange={change}
      ariaLabel={t("ledger.changeCategory")}
    />
  );
}
