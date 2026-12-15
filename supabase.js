import { createClient } from "@supabase/supabase-js";

const PAGE_SIZE = 500;
const INT4_MAX = 2147483647;
const INT8_MAX = 9223372036854775807n;

function configurationError(message) {
  return Object.assign(new Error(message), { code: "configuration" });
}

export function validateConfiguration(env) {
  const url = String(env.VITE_SUPABASE_URL || "").trim().replace(/\/$/, "");
  const key = String(env.VITE_SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) {
    throw configurationError(".env의 VITE_SUPABASE_URL에 Supabase 프로젝트 URL을 설정해 주세요.");
  }
  let publicKey = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if (!publicKey && key.split(".").length === 3) {
    try {
      const encoded = key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      publicKey = JSON.parse(atob(encoded)).role === "anon";
    } catch { publicKey = false; }
  }
  if (!publicKey) throw configurationError("브라우저에는 publishable 또는 anon 공개 키만 사용할 수 있습니다. .env의 공개 키를 확인해 주세요.");
  if (env.VITE_ORDERS_ID_TYPE !== "int8") {
    throw configurationError("orders.id의 실제 자료형을 확인한 뒤 VITE_ORDERS_ID_TYPE=int8을 설정해 주세요.");
  }
  return { url, key };
}

export function normalizeBookId(value) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error("정확하지 않은 도서 ID입니다.");
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text) || BigInt(text) > INT8_MAX) throw new Error("도서 ID를 확인해 주세요.");
  return text;
}

export function escapeSearchPattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function unwrap(result) {
  if (result.error) throw result.error;
  return result.data;
}

async function getAllPages(makeQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = unwrap(await makeQuery().range(from, from + PAGE_SIZE - 1)) || [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

export function createService(client, url = "") {
  return {
    url,
    async listBooks(keyword, { signal } = {}) {
      return getAllPages(() => {
        // int8는 DB에서 text로 변환하여 JavaScript 숫자의 정밀도 손실을 막습니다.
        let query = client.from("books").select("id::text,title,author,price")
          .order("title", { ascending: true }).order("id", { ascending: true });
        // .or()나 SQL 문자열을 만들지 않고 SDK의 값 필터를 사용합니다.
        if (keyword) query = query.ilike("title", `%${escapeSearchPattern(keyword)}%`);
        return query.abortSignal(signal);
      });
    },
    async listMyOrders(userId, { signal } = {}) {
      // eq는 조회 범위 지정입니다. 실제 권한은 서버의 RLS 정책이 보장해야 합니다.
      return getAllPages(() => client.from("orders")
        .select("id::text,user,book::text,book_title,quantity,unit_price,created")
        .eq("user", userId).order("created", { ascending: false }).order("id", { ascending: false })
        .abortSignal(signal));
    },
    async getSession() {
      return unwrap(await client.auth.getSession())?.session || null;
    },
    async getUser() {
      return unwrap(await client.auth.getUser())?.user || null;
    },
    onAuthChange(callback) {
      const { data } = client.auth.onAuthStateChange(callback);
      return () => data.subscription.unsubscribe();
    },
    async signUp(email, password, redirectUrl) {
      const data = unwrap(await client.auth.signUp({ email, password, options: { emailRedirectTo: redirectUrl } }));
      // 이메일 확인을 끈 프로젝트에서도 회원가입과 로그인은 별도로 처리합니다.
      if (data.session) unwrap(await client.auth.signOut({ scope: "local" }));
      return { requiresEmailConfirmation: !data.session, possiblyRegistered: data.user?.identities?.length === 0 };
    },
    async signIn(email, password) {
      return unwrap(await client.auth.signInWithPassword({ email, password }))?.session || null;
    },
    async signOut() {
      unwrap(await client.auth.signOut({ scope: "local" }));
    },
    async placeOrder(book, quantity, expectedUserId) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > INT4_MAX) {
        throw Object.assign(new Error("수량은 1 이상 2,147,483,647 이하의 정수여야 합니다."), { code: "invalid_quantity" });
      }
      if (!Number.isInteger(book.price) || book.price < 0 || book.price > INT4_MAX || typeof book.title !== "string" || !book.title.trim()) {
        throw Object.assign(new Error("도서 정보를 확인해 주세요."), { code: "invalid_book" });
      }
      const user = unwrap(await client.auth.getUser())?.user;
      if (!user || user.id !== expectedUserId) throw Object.assign(new Error("로그인 상태가 변경되었습니다."), { code: "session_changed" });
      // id, created, updated는 보내지 않고 DB의 기본값을 사용합니다.
      // user는 요청자가 입력한 값이 아니라 Supabase Auth가 검증한 회원 ID입니다.
      unwrap(await client.from("orders").insert({
        user: user.id, book: normalizeBookId(book.id), book_title: book.title,
        quantity, unit_price: book.price
      }));
    }
  };
}

export function createConfiguredService(env = import.meta.env) {
  const { url, key } = validateConfiguration(env);
  const client = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" },
    global: {
      fetch: (input, options = {}) => fetch(input, {
        ...options,
        signal: options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)])
          : AbortSignal.timeout(15000)
      })
    }
  });
  return createService(client, url);
}
