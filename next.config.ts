import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fotos do motel de demonstracao: vao junto com o servidor para o botao
  // "Criar motel de demonstracao" conseguir le-las (src/app/painel/demo).
  outputFileTracingIncludes: {
    "/painel": ["./public/demo/fotos/**/*"],
    "/painel/**": ["./public/demo/fotos/**/*"],
  },
  // Cabecalhos de seguranca basicos em todas as paginas.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
