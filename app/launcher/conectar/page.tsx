import { ConnectLauncher } from "@/components/connect-launcher";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Conectar o app do Windows" };

// O Backlog Launcher abre esta página dentro dele; o token criado aqui vai direto para o app
export default async function ConnectLauncherPage({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const user = await requireUser();
  const { app } = await searchParams;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-[24px] font-semibold">Conectar o app do Windows</h1>
      <p className="max-w-sm text-[14px] text-text-2">
        O Backlog Launcher vai mandar para o seu backlog ({user.email}) o que está instalado neste PC e importar sua lista de desejos da Steam.
      </p>
      <ConnectLauncher auto={app === "1"} />
    </main>
  );
}
