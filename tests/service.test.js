import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createService, validateConfiguration, normalizeBookId, escapeSearchPattern } from "../supabase.js";

const config = { VITE_SUPABASE_URL: "https://example.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture", VITE_ORDERS_ID_TYPE: "int8" };

test("환경변수는 공개 키와 확인된 ID 자료형만 허용한다", () => {
  assert.equal(validateConfiguration(config).url, config.VITE_SUPABASE_URL);
  assert.throws(() => validateConfiguration({ ...config, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_not_allowed" }));
  const jwt = role => `e30.${btoa(JSON.stringify({ role }))}.fixture`;
  assert.throws(() => validateConfiguration({ ...config, VITE_SUPABASE_PUBLISHABLE_KEY: jwt("service_role") }));
  assert.ok(validateConfiguration({ ...config, VITE_SUPABASE_PUBLISHABLE_KEY: jwt("anon") }));
  assert.throws(() => validateConfiguration({ ...config, VITE_ORDERS_ID_TYPE: "unknown" }));
});

test("int8 ID는 손실 없이 문자열로 처리한다", () => {
  assert.equal(normalizeBookId("9223372036854775807"), "9223372036854775807");
  assert.equal(normalizeBookId(6), "6");
  for (const id of [0, -1, 1.5, 9007199254740992, "1 OR 1=1", "9223372036854775808"]) assert.throws(() => normalizeBookId(id));
});

test("실제 SDK는 검색을 값 인수로 전송하고 500건 이후도 읽는다", async () => {
  const requests = [];
  const keyword = "' OR 1=1 -- %_\\";
  const client = createClient(config.VITE_SUPABASE_URL, config.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (input) => {
      const url = new URL(input);
      requests.push(url);
      const rows = requests.length === 1 ? Array.from({ length: 500 }, (_, i) => ({ id: String(i + 1), title: keyword, author: "저자", price: 18000 })) : [];
      return new Response(JSON.stringify(rows), { headers: { "Content-Type": "application/json" } });
    } }
  });
  const api = createService(client);
  const rows = await api.listBooks(keyword);
  assert.equal(rows.length, 500);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].searchParams.get("title"), `ilike.%${escapeSearchPattern(keyword)}%`);
  assert.equal(requests[0].searchParams.get("select"), "id::text,title,author,price");
  assert.equal(requests[1].searchParams.get("offset"), "500");
  assert.ok(!requests[0].searchParams.has("or"));
});

test("주문은 Auth가 확인한 ID와 다섯 필드만 INSERT한다", async () => {
  const user = { id: "00000000-0000-4000-8000-000000000001" };
  let inserted;
  const api = createService({
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from: table => { assert.equal(table, "orders"); return { insert: async data => { inserted = data; return { error: null }; } }; }
  });
  const book = { id: "9223372036854775807", title: "<img src=x onerror=alert(1)>", price: 18000 };
  await api.placeOrder(book, 2, user.id);
  assert.deepEqual(inserted, { user: user.id, book: book.id, book_title: book.title, quantity: 2, unit_price: 18000 });
  assert.ok(!("id" in inserted) && !("created" in inserted));
  for (const quantity of [0, -1, 1.5, NaN, 2147483648]) await assert.rejects(api.placeOrder(book, quantity, user.id));
  await assert.rejects(api.placeOrder(book, 1, "another-user"), { code: "session_changed" });
});

test("회원가입 시 자동 세션이 생겨도 로그인과 별도로 처리한다", async () => {
  let signOuts = 0;
  const api = createService({ auth: {
    signUp: async args => { assert.equal(args.email, "reader@example.test"); return { data: { user: { identities: [{}] }, session: { user: {} } } }; },
    signOut: async args => { assert.equal(args.scope, "local"); signOuts++; return { error: null }; }
  } });
  const result = await api.signUp("reader@example.test", "fixture-only", "https://example.test/");
  assert.equal(signOuts, 1);
  assert.equal(result.requiresEmailConfirmation, false);
});

test("이메일 인증 및 중복 가입의 모호한 응답을 보존한다", async () => {
  const api = createService({ auth: { signUp: async () => ({ data: { user: { identities: [] }, session: null }, error: null }) } });
  assert.deepEqual(await api.signUp("reader@example.test", "fixture-only", "https://example.test/"), { requiresEmailConfirmation: true, possiblyRegistered: true });
});
