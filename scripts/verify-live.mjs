import { loadEnv } from "vite";
import { createConfiguredService } from "../supabase.js";

try {
  const api = createConfiguredService({ ...loadEnv("development", process.cwd(), "VITE_"), ...process.env });
  const books = await api.listBooks("", { signal: AbortSignal.timeout(15000) });
  if (books.length === 0) throw Object.assign(new Error("도서 등록 여부와 books 읽기 RLS 정책을 확인해 주세요."), { code: "empty_books_check_rls" });
  console.log(`공개 키로 도서 ${books.length}권 조회 성공`);
  for (const keyword of [books[0]?.title?.slice(0, 2) || "도서", "' OR 1=1 --", "%", "_"]) {
    const result = await api.listBooks(keyword, { signal: AbortSignal.timeout(15000) });
    if (!result.every(book => book.title.toLocaleLowerCase().includes(keyword.toLocaleLowerCase()))) throw new Error("검색 결과 확인 실패");
  }
  console.log("부분 제목·특수문자 검색 확인 성공");
  console.log("읽기 전용 검사입니다. 회원·주문 생성과 실제 RLS 회원별 격리는 별도 확인이 필요합니다.");
} catch (error) {
  console.error("Supabase 읽기 전용 연결 검사 실패", { code: error.code || "network", status: Number(error.status) || 0 });
  process.exitCode = 1;
}
