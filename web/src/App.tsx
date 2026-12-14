import { useEffect, useState } from "react";
import { Configuracion } from "./Configuracion.tsx";
import { Estado } from "./Estado.tsx";
import { WhatsApp } from "./WhatsApp.tsx";

const TABS = [
  { id: "estado", label: "Estado" },
  { id: "configuracion", label: "Configuración" },
  { id: "whatsapp", label: "WhatsApp" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const fromHash = (): Tab => (TABS.find((t) => `#${t.id}` === location.hash)?.id ?? "estado");

export function App() {
  const [tab, setTab] = useState<Tab>(fromHash);
  useEffect(() => {
    const onHash = () => setTab(fromHash());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  return (
    <>
      <header className="top">
        <div className="brand">
          <span aria-hidden>🍞</span> MigaCam
        </div>
        <nav>
          {TABS.map((t) => (
            <a key={t.id} href={`#${t.id}`} className={tab === t.id ? "active" : ""}>
              {t.label}
            </a>
          ))}
        </nav>
      </header>
      <main>
        {tab === "estado" && <Estado />}
        {tab === "configuracion" && <Configuracion />}
        {tab === "whatsapp" && <WhatsApp />}
      </main>
    </>
  );
}
