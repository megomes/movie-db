import type { NextConfig } from "next";

// Build do container (Cloud Run) liga o modo standalone e não checa o TypeScript de novo.
// O build da Vercel não muda.
const standalone = process.env.NEXT_OUTPUT === "standalone";

const nextConfig: NextConfig = {
  ...(standalone ? { output: "standalone" as const, typescript: { ignoreBuildErrors: true } } : {}),
};

export default nextConfig;
