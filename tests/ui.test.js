import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { createBookstoreApp } from "../app.js";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const userA = { id: "00000000-0000-4000-8000-000000000001", email: "a@example.test" };
const userB = { id: "00000000-0000-4000-8000-000000000002", email: "b@example.test" };
const session = user => ({ user, expires_at: Math.floor(Date.now() / 1000) + 3600 });
const wait = () => new Promise(resolve => setTimeout(resolve, 20));

async function fixture(t, signedIn = false) {
  const dom = new JSDOM(html, { url: "https://example.test/" });
  const state = { user: signedIn ? userA : null, calls: [], orders: [], books: [{ id: "1", title: '<img src=x onerror="alert(1)">', author: "저자", price: 18000 }] };
  const api = {
    listBooks: async keyword => { state.calls.push(["books", keyword]); return state.books; },
    listMyOrders: async id => { state.calls.push(["orders", id]); return state.orders; },
    getSession: async () => state.user ? session(state.user) : null,
    getUser: async () => state.user,
    onAuthChange: callback => { state.changeAuth = callback; return () => {}; },
    signUp: async () => ({ requiresEmailConfirmation: true }),
    signIn: async () => { state.user = userA; return session(userA); },
    signOut: async () => { state.user = null; state.changeAuth("SIGNED_OUT", null); },
    placeOrder: async (book, quantity, id) => { state.calls.push(["insert", book, quantity, id]); state.orders = [{ id: "1", user: id, book: book.id, book_title: book.title, quantity, unit_price: book.price, created: "2026-12-15T08:00:00Z" }]; }
  };
  const app = createBookstoreApp(api, null, dom.window.document);
  t.after(() => { app.dispose(); dom.window.close(); });
  await app.ready;
  await wait();
  return { dom, state, api, app, $: selector => dom.window.document.querySelector(selector) };
}

test("기존 카드와 안전한 텍스트 출력, 자동 검색을 유지한다", async t => {
  const { $, dom, state } = await fixture(t);
  assert.equal($(".book-title").textContent, state.books[0].title);
  assert.equal($(".book-title img"), null);
  assert.equal($(".book-price").textContent, "18,000원");
  $("#book-search").value = "도서";
  $("#book-search").dispatchEvent(new dom.window.Event("input"));
  await new Promise(resolve => setTimeout(resolve, 280));
  assert.deepEqual(state.calls.at(-1), ["books", "도서"]);
  assert.equal($(".quantity-label").htmlFor, $(".order-quantity").id);
});

test("로그인·모의 주문·합계·날짜·로그아웃 목록 삭제", async t => {
  const { $, dom, state } = await fixture(t);
  $(".order-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  assert.ok($("#order-message").textContent.includes("로그인 후"));
  $("#login-email").value = userA.email;
  $("#login-password").value = "fixture-password";
  $("#login-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await wait();
  assert.equal($("#session-email").textContent, userA.email);
  assert.equal($("#my-orders-empty").hidden, false);
  $(".order-quantity").value = "1.5";
  $(".order-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  assert.equal(state.calls.filter(call => call[0] === "insert").length, 0);
  $(".order-quantity").value = "2";
  $(".order-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await wait();
  assert.ok($("#order-message").textContent.includes("모의 주문이 완료되었습니다"));
  assert.equal($(".my-order-total").textContent, "36,000원");
  assert.ok($(".my-order-created").textContent.includes("17:00"));
  $("#logout-button").click();
  assert.equal($("#my-orders-list").children.length, 0);
  await wait();
  assert.equal($("#my-orders-content").hidden, true);
});

test("이전 검색·계정의 늦은 응답을 표시하지 않는다", async t => {
  const { $, api, app, state } = await fixture(t, true);
  let resolveOld;
  api.listMyOrders = () => new Promise(resolve => { resolveOld = resolve; });
  const oldRequest = app.loadMyOrders();
  state.user = userB;
  api.listMyOrders = async () => [];
  state.changeAuth("SIGNED_IN", session(userB));
  await wait();
  resolveOld([{ user: userA.id, book_title: "이전 회원 비공개 주문", quantity: 1, unit_price: 18000, created: "2026-12-15T08:00:00Z" }]);
  await oldRequest;
  assert.ok(!$("#my-orders-list").textContent.includes("비공개"));
  let resolveSearch;
  api.listBooks = () => new Promise(resolve => { resolveSearch = resolve; });
  const oldSearch = app.loadBooks("이전");
  api.listBooks = async () => [{ id: "2", title: "최신", author: "저자", price: 1 }];
  await app.loadBooks("최신");
  resolveSearch([{ id: "3", title: "이전", author: "저자", price: 1 }]);
  await oldSearch;
  assert.equal($(".book-title").textContent, "최신");
});

test("서버 오류와 RLS 설정 오류를 숨기지 않는다", async t => {
  const { $, api, app } = await fixture(t, true);
  api.listMyOrders = async () => [{ user: userB.id }];
  await app.loadMyOrders();
  assert.ok($("#my-orders-error").textContent.includes("RLS"));
  assert.equal($("#my-orders-list").children.length, 0);
  api.listBooks = async () => { throw { code: "PGRST205", status: 404 }; };
  await app.loadBooks();
  assert.equal($("#books-error").hidden, false);
});
