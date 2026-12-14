import { Input } from "@ui-sdk/react/input";
import { Button } from "@ui-sdk/react/button";
import { Search, X, LayoutPanelLeft } from "lucide-react";
import { entries, groups, names, type Name } from "./catalog";
import { examples } from "./examples";
import css from "./stand.module.css";

export function CatalogNav({
  name,
  composition,
  search,
  setSearch,
  expanded,
  select,
}: {
  name: Name;
  composition: boolean;
  search: string;
  setSearch: (s: string) => void;
  expanded: boolean;
  select: (name: Name, composition?: boolean) => void;
}) {
  const query = search.trim().toLowerCase();
  const found = names.filter((n) =>
    [n, entries[n][0], entries[n][2]].join(" ").toLowerCase().includes(query),
  );

  return (
    <nav className={css.nav} inert={expanded} aria-label="Каталог A2UI">
      <div className={css.search}>
        <Search size={16} />
        <Input
          aria-label="Поиск по каталогу"
          placeholder="Поиск по каталогу"
          value={search}
          onValueChange={setSearch}
        />
        {search && (
          <Button aria-label="Очистить поиск" onClick={() => setSearch("")}>
            <X size={14} />
          </Button>
        )}
      </div>
      <div className={css.list}>
        {composition ? (
          <>
            <small>Карточки · {examples.length}</small>
            {examples
              .filter((e) => e.name.toLowerCase().includes(query))
              .map((e) => (
                <Button
                  key={e.name}
                  data-stand-example={e.name}
                  aria-current={e.components.includes(name)}
                  onClick={() => select(e.components[0] as Name, true)}
                >
                  <LayoutPanelLeft size={16} />
                  {e.name}
                </Button>
              ))}
          </>
        ) : (
          groups.map((g) => {
            const list = found.filter((n) => entries[n][0] === g);
            return list.length ? (
              <div key={g}>
                <small>
                  {g}
                  <span>{list.length}</span>
                </small>
                {list.map((n) => {
                  const Glyph = entries[n][1];
                  return (
                    <Button
                      key={n}
                      data-component={n}
                      aria-current={n === name}
                      onClick={() => select(n)}
                    >
                      <Glyph size={16} />
                      {n}
                    </Button>
                  );
                })}
              </div>
            ) : null;
          })
        )}
        {(composition
          ? !examples.some((e) => e.name.toLowerCase().includes(query))
          : !found.length) && <p>Ничего не найдено</p>}
      </div>
    </nav>
  );
}
