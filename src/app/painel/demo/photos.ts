// Fotos das suites de demonstracao: imagens da suite 3D do proprio projeto
// (modelos e texturas CC0 da Poly Haven). Ficam em public/demo/fotos.
export const DEMO_PHOTOS = ["suite-1.webp", "suite-2.webp", "suite-3.webp", "suite-4.webp", "suite-5.webp", "suite-6.webp"];

/** Quais fotos vao para cada suite (a primeira e a capa). */
export const DEMO_PHOTOS_BY_SUITE: Record<string, string[]> = {
  "101": ["suite-1.webp", "suite-3.webp"],
  "102": ["suite-5.webp", "suite-6.webp"],
  "103": ["suite-4.webp", "suite-1.webp", "suite-3.webp"],
  "201": ["suite-5.webp", "suite-4.webp", "suite-6.webp"],
  "202": ["suite-1.webp", "suite-4.webp", "suite-3.webp"],
  "301": ["suite-2.webp", "suite-4.webp", "suite-1.webp", "suite-6.webp"],
  "302": ["suite-4.webp", "suite-2.webp", "suite-5.webp", "suite-3.webp"],
};
