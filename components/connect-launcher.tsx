"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Loader2, MonitorSmartphone } from "lucide-react";
import { createLauncherConnection } from "@/app/actions";

// Cria o token e entrega para o app pelo endereço backlog-launcher:// (o app intercepta a navegação)
export function ConnectLauncher({ auto }: { auto: boolean }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const ran = useRef(false);

  function connect() {
    start(async () => {
      const token = await createLauncherConnection();
      setDone(true);
      window.location.href = `backlog-launcher://connect?token=${encodeURIComponent(token)}`;
    });
  }

  useEffect(() => {
    if (auto && !ran.current) {
      ran.current = true;
      connect();
    }
  }, [auto]);

  return (
    <button onClick={connect} disabled={pending} className="btn-accent press mt-2 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-semibold">
      {pending ? <Loader2 size={17} className="animate-spin" /> : done ? <Check size={17} /> : <MonitorSmartphone size={17} />}
      {done ? "Conectado" : "Conectar este PC"}
    </button>
  );
}
