import axios from "axios";
export const api = axios.create({ baseURL: "/api" });
export const errorStatus = (e: unknown) =>
  axios.isAxiosError(e) ? e.response?.status : undefined;
export const errorText = (e: unknown) =>
  axios.isAxiosError(e)
    ? e.response?.data?.message ||
      "Backend tidak dapat dihubungi. Periksa terminal NestJS."
    : "Permintaan gagal.";
