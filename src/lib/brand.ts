// MARCA DA PLATAFORMA — troque aqui e muda em todas as telas.
// O nome aparece em duas cores: `first` em branco e `second` em dourado.
// "Eden" fica inteiro em dourado (first vazio). Isto é o nome do aplicativo;
// o nome de cada motel cliente vem do banco e não muda aqui.
export const BRAND = {
  first: "",
  second: "Eden",
  tagline: "Motel & Suítes",
  get name() {
    return `${this.first}${this.second}`;
  },
};
