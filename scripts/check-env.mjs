import { loadEnv } from "vite";
import { validateConfiguration } from "../supabase.js";

try {
  validateConfiguration({ ...loadEnv("production", process.cwd(), "VITE_"), ...process.env });
  console.log("공개 Supabase 설정과 확인된 orders.id 자료형 검사 통과");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
