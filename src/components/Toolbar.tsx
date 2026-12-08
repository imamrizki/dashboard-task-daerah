import {
  ChartBar,
  LayoutGrid,
  Radar,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { ServerItem } from "../../shared/types";
import type { CredFilter, DbFilter } from "../lib/data";
import { productColor } from "../lib/productColors";
import { useStore, type View } from "../store";

const VIEWS: { id: View; label: string; Icon: LucideIcon }[] = [
  { id: "cards", label: "Kartu", Icon: LayoutGrid },
  { id: "table", label: "Tabel", Icon: Table2 },
  { id: "stats", label: "Statistik", Icon: ChartBar },
];

export function Toolbar({
  items,
  filtered,
}: {
  items: ServerItem[];
  filtered: ServerItem[];
}) {
  const { filters, view, setFilter, setView, vault, checking, checkReach } =
    useStore();
  const shown = filtered.length;

  // Cek TCP (tanpa login) untuk host SSH unik dari daftar yang sedang tampil.
  const checkShown = () => {
    const seen = new Map<string, { ip: string; port: number }>();
    for (const i of filtered)
      if (i.ssh) seen.set(i.hostId!, { ip: i.ssh.host, port: i.ssh.port });
    void checkReach([...seen.values()]);
  };

  const servers = [
    ...new Set(items.map((i) => i.server).filter(Boolean)),
  ].sort();
  const products = new Map<string, number>();
  for (const i of items)
    products.set(i.produk, (products.get(i.produk) ?? 0) + 1);
  const productList = [...products.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );

  // Pil produk satu baris yang bisa digeser: roda mouse vertikal menggeser ke samping, dan pil aktif selalu terlihat.
  const pillsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = pillsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (
        el.scrollWidth <= el.clientWidth ||
        Math.abs(e.deltaX) > Math.abs(e.deltaY)
      )
        return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  useEffect(() => {
    pillsRef.current
      ?.querySelector(".pill.active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [filters.product]);

  return (
    <div className="task-filters server-filters">
      <section className="toolbar">
        <input
          className="search"
          type="search"
          placeholder="Cari daerah, kode area, IP SSH, IP DB, versi, PIC…"
          value={filters.query}
          onChange={(e) => setFilter({ query: e.target.value })}
          aria-label="Cari"
        />
        <select
          value={filters.server}
          onChange={(e) => setFilter({ server: e.target.value })}
          aria-label="Filter server"
        >
          <option value="ALL">Semua Server</option>
          {servers.map((s) => (
            <option key={s} value={s}>
              Server: {s}
            </option>
          ))}
        </select>
        <select
          value={filters.db}
          onChange={(e) => setFilter({ db: e.target.value as DbFilter })}
          aria-label="Filter engine database"
        >
          <option value="ALL">Semua Engine DB</option>
          <option value="3306">MySQL (Port 3306)</option>
          <option value="1521">Oracle (Port 1521)</option>
        </select>
        <select
          value={filters.cred}
          onChange={(e) => setFilter({ cred: e.target.value as CredFilter })}
          disabled={!vault?.unlocked}
          title={
            vault?.unlocked
              ? "Filter berdasarkan kredensial di vault"
              : "Buka vault untuk memakai filter ini"
          }
          aria-label="Filter kredensial"
        >
          <option value="ALL">Semua Kredensial</option>
          <option value="ready">Siap konek</option>
          <option value="none">Belum ada kredensial</option>
        </select>
        <button
          onClick={checkShown}
          disabled={checking}
          title="Tes TCP ke port SSH (tanpa login, aman dari lockout)"
        >
          <Radar className={checking ? "spin" : ""} />
          {checking ? "Mengecek…" : "Cek koneksi"}
        </button>
        <div className="segmented" role="tablist" aria-label="Tampilan">
          {VIEWS.map(({ id, label, Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={view === id}
              className={view === id ? "active" : ""}
              onClick={() => setView(id)}
            >
              <Icon /> {label}
            </button>
          ))}
        </div>
      </section>

      <div className="server-pills-row">
        <section className="pills" aria-label="Filter produk" ref={pillsRef}>
          <button
            className={`pill ${filters.product === "ALL" ? "active" : ""}`}
            onClick={() => setFilter({ product: "ALL" })}
          >
            Semua Produk <span className="pill-badge">{items.length}</span>
          </button>
          {productList.map(([p, n]) => (
            <button
              key={p}
              className={`pill ${filters.product === p ? "active" : ""}`}
              style={{ "--pill-c": productColor(p) } as React.CSSProperties}
              onClick={() => setFilter({ product: p })}
            >
              {p} <span className="pill-badge">{n}</span>
            </button>
          ))}
        </section>
        <span className="muted small server-count" role="status">
          {shown} dari {items.length}
        </span>
      </div>
    </div>
  );
}
